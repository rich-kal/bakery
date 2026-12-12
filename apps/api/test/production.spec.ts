import type { INestApplication } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Clock } from '../src/common/clock.js';
import { type CalendarDate, toDbDate } from '../src/domain/time.js';
import {
  type OrderSource,
  type OrderStatus,
  type Prisma,
  PrismaClient,
  type Settings,
} from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import type { ProductionHistoryDto, ProductionPlanDto } from '../src/production/production.dto.js';
import { authCookieFor, makeUser } from './auth.helpers.js';
import { createTestApp } from './test-app.js';

/** Hodiny, které test posouvá (uzávěrka, výchozí „zítra“). */
class MovableClock extends Clock {
  constructor(public instant: Date) {
    super();
  }
  now(): Date {
    return new Date(this.instant.getTime());
  }
}

const databaseUrl = process.env['DATABASE_URL'];
const d = (value: string) => value as CalendarDate;

/**
 * Plán výroby a historie proti skutečné DB (CI: Postgres 17; lokálně DATABASE_URL s migracemi).
 * Data si test zakládá v roce 2032 (seed ani jiné testy tam nesahají) a po sobě je smaže;
 * nastavení pekárny (singleton) vrátí. Ostatní výrobky v DB ignoruje (filtruje podle svých id).
 * Pozůstatky přerušeného běhu (objednávky a zavřené dny v roce 2032, výrobky s `PRODUCT_MARK`)
 * na začátku smaže, aby další běh nespadl na unikátních klíčích.
 */
const PRODUCT_MARK = 'test:production-spec';
const YEAR_2032 = { gte: new Date('2032-01-01T00:00:00Z'), lt: new Date('2033-01-01T00:00:00Z') };
describe.runIf(databaseUrl)('plán výroby a historie (DB)', () => {
  // Čtvrtek 11. 3. 2032; uzávěrka středa 10. 3. 14:00 Praha = 13:00 UTC (zimní čas).
  const DAY = d('2032-03-11');
  const CUTOFF = new Date('2032-03-10T13:00:00Z');
  const BEFORE_CUTOFF = new Date('2032-03-10T09:00:00Z');
  // Historie: čtvrtky před DAY; 26. 2. je zavřeno (svátek), proto se vezme ještě 5. 2.
  const HOLIDAY = d('2032-02-26');
  const HISTORY = ['2032-03-04', '2032-02-19', '2032-02-12', '2032-02-05'];
  // Letní čas: čtvrtek 15. 7. 2032, uzávěrka středa 14. 7. 14:00 Praha = 12:00 UTC.
  const SUMMER_DAY = d('2032-07-15');
  const SUMMER_CUTOFF = new Date('2032-07-14T12:00:00Z');

  const runId = `t${Date.now().toString(36)}`;
  const clock = new MovableClock(BEFORE_CUTOFF);
  let app: INestApplication;
  let db: PrismaClient;
  let originalSettings: Settings | null;
  let staffCookie: string;
  let ownerCookie: string;
  const userIds: string[] = [];
  const ids = { kusy: '', procenta: '', remiza: '', prazdny: '', jinyDen: '', neaktivni: '', mimoDen: '' };

  let seq = 0;
  async function order(
    date: string,
    status: OrderStatus,
    items: { productId: string; quantity: number }[],
    extra: { source?: OrderSource; createdAt?: Date } = {},
  ) {
    seq += 1;
    await db.order.create({
      data: {
        code: `${runId.slice(-2).toUpperCase()}${String(seq).padStart(2, '0')}`,
        pickupDate: toDbDate(d(date)),
        pickupSlot: '06:30-09:00',
        customerName: 'Test Výroba',
        phone: '+420777000000',
        status,
        source: extra.source ?? 'WEB',
        createdAt: extra.createdAt ?? new Date('2032-03-01T10:00:00Z'),
        cancelToken: `production-spec-${runId}-${seq}`,
        items: { create: items.map((item) => ({ ...item, priceHalere: 100 })) },
      },
    });
  }

  beforeAll(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
    await db.order.deleteMany({ where: { pickupDate: YEAR_2032 } });
    await db.closedDay.deleteMany({ where: { date: YEAR_2032 } });
    await db.product.deleteMany({ where: { description: PRODUCT_MARK, items: { none: {} } } });
    originalSettings = await db.settings.findUnique({ where: { id: 1 } });
    const rules = { cutoffTime: '14:00', daysAhead: 7, openDays: [1, 2, 3, 4, 5, 6] };
    await db.settings.upsert({
      where: { id: 1 },
      create: { ...rules, bakeryName: 'Test', phone: '+420777000000', address: 'Test 1' },
      update: rules,
    });
    await db.closedDay.upsert({
      where: { date: toDbDate(HOLIDAY) },
      create: { date: toDbDate(HOLIDAY), reason: 'Test: svátek' },
      update: {},
    });

    const product = (name: string, data: Partial<Prisma.ProductCreateInput> = {}) =>
      db.product
        .create({
          data: {
            name: `${name} ${runId}`,
            description: PRODUCT_MARK,
            priceHalere: 100,
            bakeDays: [1, 2, 3, 4, 5, 6],
            ...data,
          },
        })
        .then((p) => p.id);
    ids.kusy = await product('A kusy', { bufferPcs: 5, bufferPct: 0.1, sortOrder: -50 });
    ids.procenta = await product('B procenta', { bufferPcs: 2, bufferPct: 0.2, sortOrder: -49 });
    ids.remiza = await product('C remíza', { bufferPcs: 5, bufferPct: 0.1, sortOrder: -48 });
    ids.prazdny = await product('D bez objednávek', { bufferPcs: 3, sortOrder: -47 });
    ids.jinyDen = await product('E jen v pátek', { bakeDays: [5], bufferPcs: 9, sortOrder: -46 });
    ids.neaktivni = await product('F vyřazený', { active: false, bufferPcs: 4, bufferPct: 0.5, sortOrder: -45 });
    ids.mimoDen = await product('G v pátek, objednaný na čtvrtek', { bakeDays: [5], bufferPcs: 6, sortOrder: -44 });

    // Plán na DAY.
    // A: 20 NEW + 10 PICKED_UP před uzávěrkou, po ní telefon 3 a pult 1 (přesně v uzávěrce).
    //    Nepočítá se: zrušená 7, nevyzvednutá 4, zrušený telefon po uzávěrce 6.
    await order(DAY, 'NEW', [{ productId: ids.kusy, quantity: 20 }]);
    await order(DAY, 'PICKED_UP', [{ productId: ids.kusy, quantity: 10 }]);
    await order(DAY, 'CANCELLED', [{ productId: ids.kusy, quantity: 7 }]);
    await order(DAY, 'NO_SHOW', [{ productId: ids.kusy, quantity: 4 }]);
    await order(DAY, 'NEW', [{ productId: ids.kusy, quantity: 3 }], {
      source: 'PHONE',
      createdAt: new Date('2032-03-10T15:30:00Z'),
    });
    await order(DAY, 'NEW', [{ productId: ids.kusy, quantity: 1 }], { source: 'COUNTER', createdAt: CUTOFF });
    await order(DAY, 'CANCELLED', [{ productId: ids.kusy, quantity: 6 }], {
      source: 'PHONE',
      createdAt: new Date('2032-03-10T16:00:00Z'),
    });
    // Těsně před uzávěrkou: do orderedAfterCutoff nepatří.
    await order(DAY, 'NEW', [{ productId: ids.procenta, quantity: 40 }], {
      createdAt: new Date(CUTOFF.getTime() - 1),
    });
    await order(DAY, 'NEW', [
      { productId: ids.remiza, quantity: 50 },
      { productId: ids.neaktivni, quantity: 2 },
    ]);
    // Personál zapsal na čtvrtek výrobek, který se peče jen v pátek.
    await order(DAY, 'NEW', [{ productId: ids.mimoDen, quantity: 3 }], { source: 'PHONE' });
    // Letní čas: přesně v uzávěrce (po) a ms před ní (před).
    await order(SUMMER_DAY, 'NEW', [{ productId: ids.kusy, quantity: 2 }], {
      source: 'PHONE',
      createdAt: SUMMER_CUTOFF,
    });
    await order(SUMMER_DAY, 'NEW', [{ productId: ids.kusy, quantity: 10 }], {
      createdAt: new Date(SUMMER_CUTOFF.getTime() - 1),
    });
    // Jiný den se do plánu nepočítá.
    await order('2032-03-12', 'NEW', [{ productId: ids.kusy, quantity: 100 }]);

    // Historie výrobku A.
    await order('2032-03-04', 'PICKED_UP', [{ productId: ids.kusy, quantity: 8 }]);
    await order('2032-03-04', 'NO_SHOW', [{ productId: ids.kusy, quantity: 2 }]);
    await order('2032-03-04', 'NEW', [{ productId: ids.kusy, quantity: 1 }]);
    await order('2032-03-04', 'CANCELLED', [{ productId: ids.kusy, quantity: 5 }]);
    await order(HOLIDAY, 'PICKED_UP', [{ productId: ids.kusy, quantity: 99 }]);
    await order('2032-02-19', 'PICKED_UP', [{ productId: ids.kusy, quantity: 4 }]);
    await order('2032-02-05', 'NO_SHOW', [{ productId: ids.kusy, quantity: 1 }]);
    await order('2032-01-29', 'PICKED_UP', [{ productId: ids.kusy, quantity: 77 }]); // pátý čtvrtek, mimo
    await order('2032-03-03', 'PICKED_UP', [{ productId: ids.kusy, quantity: 55 }]); // středa, mimo
    // Vyřazený výrobek s historií se v historii ukáže.
    await order('2032-02-12', 'PICKED_UP', [{ productId: ids.neaktivni, quantity: 6 }]);

    ({ app } = await createTestApp({ clock }));
    for (const role of ['STAFF', 'OWNER'] as const) {
      const user = await makeUser(role, { email: `vyroba-${role.toLowerCase()}-${runId}@test.pekarna.cz` });
      const created = await db.user.create({
        data: { email: user.email, name: user.name, role: user.role, passwordHash: user.passwordHash },
      });
      userIds.push(created.id);
      if (role === 'STAFF') staffCookie = authCookieFor(app, created.id);
      else ownerCookie = authCookieFor(app, created.id);
    }
  });

  afterAll(async () => {
    try {
      const productIds = Object.values(ids).filter(Boolean);
      await db.order.deleteMany({ where: { items: { some: { productId: { in: productIds } } } } });
      await db.product.deleteMany({ where: { id: { in: productIds } } });
      await db.closedDay.deleteMany({ where: { date: toDbDate(HOLIDAY) } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
      if (originalSettings) {
        await db.settings.update({ where: { id: 1 }, data: originalSettings });
      } else {
        await db.settings.deleteMany({ where: { id: 1 } });
      }
    } finally {
      await db.$disconnect();
      await app?.close();
    }
  });

  const get = (url: string, cookie = staffCookie) => request(app.getHttpServer()).get(url).set('Cookie', cookie);
  /** Jen výrobky tohoto testu, podle klíče z `ids` (ostatní výrobky v DB ignoruje). */
  const mine = <T extends { productId: string }>(products: T[]): Partial<Record<keyof typeof ids, T>> => {
    const byId = new Map(Object.entries(ids).map(([key, id]) => [id, key as keyof typeof ids]));
    return Object.fromEntries(
      products.filter((p) => byId.has(p.productId)).map((p) => [byId.get(p.productId)!, p]),
    ) as Partial<Record<keyof typeof ids, T>>;
  };
  const planOf = (body: unknown) => mine((body as ProductionPlanDto).products);
  const historyOf = (body: unknown) => mine((body as ProductionHistoryDto).products);

  describe('GET /api/production', () => {
    it('napéct = objednáno + max(kusy, ceil(% objednaného)); NO_SHOW a CANCELLED se nepočítají', async () => {
      clock.instant = BEFORE_CUTOFF;
      const res = await get(`/api/production?date=${DAY}`).expect(200);
      const plan = planOf(res.body);

      expect(plan.kusy).toEqual({
        productId: ids.kusy,
        name: `A kusy ${runId}`,
        unit: 'ks',
        onBakeDay: true,
        ordered: 34, // 20 + 10 + 3 + 1
        orderedAfterCutoff: 4,
        bufferPcs: 5,
        bufferPct: 0.1,
        buffer: 5, // max(5, ceil(3.4) = 4)
        toBake: 39,
      });
      expect(plan.procenta).toMatchObject({ ordered: 40, buffer: 8, toBake: 48, orderedAfterCutoff: 0 }); // 8 > 2
      expect(plan.remiza).toMatchObject({ ordered: 50, buffer: 5, toBake: 55 }); // remíza 5 = 5
      expect(plan.prazdny).toMatchObject({ ordered: 0, buffer: 3, toBake: 3, onBakeDay: true });
    });

    it('výrobek, který se ten den nepeče, v plánu není; vyřazený s objednávkami ano (onBakeDay false)', async () => {
      const res = await get(`/api/production?date=${DAY}`).expect(200);
      const plan = planOf(res.body);
      expect(plan.jinyDen).toBeUndefined();
      // Mimo den pečení (vyřazený nebo jiný den v týdnu) se rezerva nepeče, ani když je nastavená.
      expect(plan.neaktivni).toMatchObject({ onBakeDay: false, ordered: 2, bufferPcs: 4, buffer: 0, toBake: 2 });
      expect(plan.mimoDen).toMatchObject({ onBakeDay: false, ordered: 3, bufferPcs: 6, buffer: 0, toBake: 3 });
      // Pořadí podle sortOrder.
      const order = (res.body.products as { productId: string }[]).map((p) => p.productId);
      expect(order.filter((id) => Object.values(ids).includes(id))).toEqual([
        ids.kusy,
        ids.procenta,
        ids.remiza,
        ids.prazdny,
        ids.neaktivni,
        ids.mimoDen,
      ]);
    });

    it('uzamčení: před uzávěrkou locked false, od uzávěrky true; cutoffAt je D-1 14:00 Praha', async () => {
      clock.instant = new Date(CUTOFF.getTime() - 1000);
      let res = await get(`/api/production?date=${DAY}`).expect(200);
      expect(res.body).toMatchObject({ date: DAY, open: true, locked: false, cutoffAt: CUTOFF.toISOString() });

      clock.instant = CUTOFF;
      res = await get(`/api/production?date=${DAY}`).expect(200);
      expect(res.body.locked).toBe(true);
      expect(planOf(res.body).kusy).toMatchObject({ ordered: 34, orderedAfterCutoff: 4 });
    });

    it('uzamčení v letním čase: uzávěrka 14:00 Praha = 12:00 UTC, objednávka přesně v ní je po uzávěrce', async () => {
      clock.instant = new Date(SUMMER_CUTOFF.getTime() - 1000);
      let res = await get(`/api/production?date=${SUMMER_DAY}`).expect(200);
      expect(res.body).toMatchObject({ locked: false, cutoffAt: '2032-07-14T12:00:00.000Z' });

      clock.instant = SUMMER_CUTOFF;
      res = await get(`/api/production?date=${SUMMER_DAY}`).expect(200);
      expect(res.body.locked).toBe(true);
      expect(planOf(res.body).kusy).toMatchObject({ ordered: 12, orderedAfterCutoff: 2 });
      clock.instant = BEFORE_CUTOFF;
    });

    it('bez data: zítřek v Praze; zavřený den má open false', async () => {
      // Pátek 27. 2. 2032 00:30 v Praze (v UTC ještě čtvrtek) → zítra je sobota 28. 2.
      clock.instant = new Date('2032-02-26T23:30:00Z');
      let res = await get('/api/production').expect(200);
      expect(res.body.date).toBe('2032-02-28');
      expect(res.body.open).toBe(true);
      expect(res.body.locked).toBe(false); // uzávěrka až v pátek 14:00

      res = await get(`/api/production?date=${HOLIDAY}`).expect(200);
      expect(res.body.open).toBe(false);
      // Zavřený den: rezerva 0, napéct = objednáno; výrobek bez objednávek napéct 0.
      expect(planOf(res.body).kusy).toMatchObject({ ordered: 99, bufferPcs: 5, buffer: 0, toBake: 99 });
      expect(planOf(res.body).prazdny).toMatchObject({ onBakeDay: true, ordered: 0, buffer: 0, toBake: 0 });
      res = await get('/api/production?date=2032-03-14').expect(200); // neděle, mimo openDays
      expect(res.body.open).toBe(false);
      clock.instant = BEFORE_CUTOFF;
    });

    it('jeden agregační dotaz na objednávky a jeden na výrobky (žádné N+1)', async () => {
      const prisma = app.get(PrismaService);
      const raw = vi.spyOn(prisma, '$queryRaw');
      const findMany = vi.spyOn(prisma.product, 'findMany');
      try {
        await get(`/api/production?date=${DAY}`).expect(200);
        expect(raw).toHaveBeenCalledTimes(1);
        expect(findMany).toHaveBeenCalledTimes(1);
      } finally {
        raw.mockRestore();
        findMany.mockRestore();
      }
    });

    it('OWNER i STAFF smí; bez přihlášení 401; neplatné datum 400', async () => {
      await get(`/api/production?date=${DAY}`, ownerCookie).expect(200);
      const anon = await request(app.getHttpServer()).get(`/api/production?date=${DAY}`).expect(401);
      expect(anon.body.code).toBe('UNAUTHENTICATED');
      for (const bad of ['2032-02-30', '11.3.2032', 'zitra']) {
        const res = await get(`/api/production?date=${bad}`).expect(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
      }
    });
  });

  describe('GET /api/production/history', () => {
    it('poslední 4 stejné dny v týdnu, svátek přeskočí; objednáno bez zrušených, vyzvednuto, nevyzvednuto', async () => {
      const res = await get(`/api/production/history?date=${DAY}`).expect(200);
      expect(res.body.date).toBe(DAY);
      expect(res.body.dates).toEqual(HISTORY);
      const history = historyOf(res.body);
      expect(history.kusy).toEqual({
        productId: ids.kusy,
        name: `A kusy ${runId}`,
        unit: 'ks',
        days: [
          { date: '2032-03-04', ordered: 11, pickedUp: 8, noShow: 2 },
          { date: '2032-02-19', ordered: 4, pickedUp: 4, noShow: 0 },
          { date: '2032-02-12', ordered: 0, pickedUp: 0, noShow: 0 },
          { date: '2032-02-05', ordered: 1, pickedUp: 0, noShow: 1 },
        ],
      });
      expect(history.procenta?.days.map((day) => day.ordered)).toEqual([0, 0, 0, 0]);
      expect(history.neaktivni?.days[2]).toEqual({ date: '2032-02-12', ordered: 6, pickedUp: 6, noShow: 0 });
      expect(history.jinyDen).toBeUndefined();
    });

    it('jeden agregační dotaz na všechny dny', async () => {
      const prisma = app.get(PrismaService);
      const raw = vi.spyOn(prisma, '$queryRaw');
      try {
        await get(`/api/production/history?date=${DAY}`).expect(200);
        expect(raw).toHaveBeenCalledTimes(1);
      } finally {
        raw.mockRestore();
      }
    });

    it('bez přihlášení 401, neplatné datum 400', async () => {
      await request(app.getHttpServer()).get(`/api/production/history?date=${DAY}`).expect(401);
      const res = await get('/api/production/history?date=2032-13-01').expect(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });
  });
});
