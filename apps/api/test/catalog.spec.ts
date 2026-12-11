import type { INestApplication } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { orderedPieces } from '../src/common/ordered-pieces.js';
import { Clock } from '../src/common/clock.js';
import { type CalendarDate, toDbDate } from '../src/domain/time.js';
import { type OrderStatus, type Prisma, PrismaClient, type Settings } from '../src/generated/prisma/client.js';
import { createTestApp } from './test-app.js';

/**
 * Integrační test veřejného katalogu a dostupnosti proti skutečné DB (CI: Postgres 17;
 * lokálně DATABASE_URL s aplikovanými migracemi). Data si zakládá sám v roce 2030, kam
 * nesahá seed ani jiné testy, a po sobě je smaže; nastavení pekárny (singleton) vrátí.
 * Ostatní výrobky v DB test ignoruje (filtruje podle svých id).
 */
const databaseUrl = process.env['DATABASE_URL'];

/** Hodiny, které jde v testu přetočit. */
class TestClock extends Clock {
  instant = new Date(0);
  now(): Date {
    return new Date(this.instant.getTime());
  }
  /** Nastaví čas jako místní čas v Praze (leden = zimní čas, UTC+1). */
  setPrague(isoLocal: string): void {
    this.instant = new Date(`${isoLocal}+01:00`);
  }
}

const d = (value: string) => value as CalendarDate;

describe.runIf(databaseUrl)('veřejné API: katalog a dostupnost (DB)', () => {
  let prisma: PrismaClient;
  let app: INestApplication;
  const clock = new TestClock();
  let originalSettings: Settings | null;
  const ids: Record<'chleb' | 'rohlik' | 'vanocka' | 'pondelni' | 'neaktivni', string> = {
    chleb: '',
    rohlik: '',
    vanocka: '',
    pondelni: '',
    neaktivni: '',
  };
  const orderIds: string[] = [];
  const CLOSED = '2030-01-14';

  let seq = 0;
  async function order(date: string, status: OrderStatus, items: { productId: string; quantity: number }[]) {
    seq += 1;
    const created = await prisma.order.create({
      data: {
        code: `T${String(seq).padStart(3, '0')}`,
        pickupDate: toDbDate(d(date)),
        pickupSlot: '06:30-09:00',
        customerName: 'Test Katalog',
        phone: '+420777000000',
        status,
        cancelToken: `catalog-spec-${Date.now()}-${seq}`,
        items: { create: items.map((item) => ({ ...item, priceHalere: 100 })) },
      },
    });
    orderIds.push(created.id);
  }

  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
    originalSettings = await prisma.settings.findUnique({ where: { id: 1 } });
    const rules = { cutoffTime: '14:00', daysAhead: 7, openDays: [1, 2, 3, 4, 5, 6] };
    await prisma.settings.upsert({
      where: { id: 1 },
      create: { ...rules, bakeryName: 'Test', phone: '+420777000000', address: 'Test 1' },
      update: rules,
    });
    await prisma.closedDay.create({ data: { date: toDbDate(d(CLOSED)), reason: 'Test: dovolená' } });

    const product = (data: Prisma.ProductCreateInput) => prisma.product.create({ data }).then((p) => p.id);
    ids.chleb = await product({
      name: 'Test chléb',
      priceHalere: 4900,
      unit: 'ks',
      bakeDays: [1, 2, 3, 4, 5, 6, 7],
      sortOrder: -1003,
      description: 'Kmínový 1 kg',
    });
    ids.rohlik = await product({
      name: 'Test rohlík',
      priceHalere: 350,
      bakeDays: [1, 2, 3, 4, 5, 6],
      dailyLimit: 100,
      bufferPcs: 10,
      bufferPct: 0.1,
      sortOrder: -1002,
    });
    ids.vanocka = await product({
      name: 'Test vánočka',
      priceHalere: 12900,
      bakeDays: [5, 6],
      dailyLimit: 10,
      sortOrder: -1001,
    });
    ids.pondelni = await product({ name: 'Test pondělní', priceHalere: 1000, bakeDays: [1], sortOrder: -1000 });
    ids.neaktivni = await product({
      name: 'Test neaktivní',
      priceHalere: 1000,
      bakeDays: [1, 2, 3, 4, 5, 6, 7],
      active: false,
      sortOrder: -1004,
    });

    // Pátek 11. 1. 2030: vánočka ve všech stavech, započítají se jen NEW + PICKED_UP (2 + 3).
    await order('2030-01-11', 'NEW', [
      { productId: ids.vanocka, quantity: 2 },
      { productId: ids.rohlik, quantity: 7 },
    ]);
    await order('2030-01-11', 'PICKED_UP', [{ productId: ids.vanocka, quantity: 3 }]);
    await order('2030-01-11', 'NO_SHOW', [{ productId: ids.vanocka, quantity: 4 }]);
    await order('2030-01-11', 'CANCELLED', [
      { productId: ids.vanocka, quantity: 5 },
      { productId: ids.rohlik, quantity: 50 },
    ]);
    // Jiný den se nepočítá.
    await order('2030-01-12', 'NEW', [{ productId: ids.vanocka, quantity: 9 }]);
    // Limit snížený pod objednané: zbývá 0, ne záporné číslo.
    await order('2030-01-12', 'NEW', [{ productId: ids.rohlik, quantity: 120 }]);

    ({ app } = await createTestApp({ clock }));
  });

  afterAll(async () => {
    await app?.close();
    if (prisma) {
      await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
      await prisma.product.deleteMany({ where: { id: { in: Object.values(ids).filter(Boolean) } } });
      await prisma.closedDay.deleteMany({ where: { date: toDbDate(d(CLOSED)) } });
      if (originalSettings) {
        await prisma.settings.update({ where: { id: 1 }, data: originalSettings });
      } else {
        await prisma.settings.deleteMany({ where: { id: 1 } });
      }
      await prisma.$disconnect();
    }
  });

  const get = (url: string) => request(app.getHttpServer()).get(url);
  const mine = (products: { id: string }[]) => {
    const own = new Set(Object.values(ids));
    return products.filter((p) => own.has(p.id));
  };

  describe('GET /api/public/availability', () => {
    it('vrátí dny s důvody z domény (středa 10:00, uzávěrka 14:00, neděle zavřeno)', async () => {
      clock.setPrague('2030-01-09T10:00');
      const res = await get('/api/public/availability?from=2030-01-09&to=2030-01-16').expect(200);

      expect(res.body).toEqual({
        from: '2030-01-09',
        to: '2030-01-16',
        days: [
          { date: '2030-01-09', orderable: false, reason: 'TOO_EARLY' },
          { date: '2030-01-10', orderable: true, reason: null },
          { date: '2030-01-11', orderable: true, reason: null },
          { date: '2030-01-12', orderable: true, reason: null },
          { date: '2030-01-13', orderable: false, reason: 'NOT_OPEN_WEEKDAY' },
          { date: '2030-01-14', orderable: false, reason: 'CLOSED_DAY' },
          { date: '2030-01-15', orderable: true, reason: null },
          { date: '2030-01-16', orderable: true, reason: null },
        ],
      });
    });

    it('po uzávěrce zítřek nejde, dál než daysAhead také ne', async () => {
      clock.setPrague('2030-01-09T14:00');
      const res = await get('/api/public/availability?from=2030-01-10&to=2030-01-17').expect(200);

      expect(res.body.days[0]).toEqual({ date: '2030-01-10', orderable: false, reason: 'AFTER_CUTOFF' });
      expect(res.body.days[7]).toEqual({ date: '2030-01-17', orderable: false, reason: 'TOO_FAR_AHEAD' });
    });
  });

  describe('GET /api/public/catalog', () => {
    it('ve čtvrtek jen výrobky, které se ten den pečou (bez vánočky, pondělního a neaktivního), podle sortOrder', async () => {
      clock.setPrague('2030-01-09T10:00');
      const res = await get('/api/public/catalog?date=2030-01-10').expect(200);

      expect(res.body.date).toBe('2030-01-10');
      expect(mine(res.body.products)).toEqual([
        {
          id: ids.chleb,
          name: 'Test chléb',
          description: 'Kmínový 1 kg',
          priceHalere: 4900,
          unit: 'ks',
          remaining: null,
        },
        { id: ids.rohlik, name: 'Test rohlík', description: null, priceHalere: 350, unit: 'ks', remaining: 100 },
      ]);
    });

    it('v pátek je i vánočka; remaining počítá jen NEW + PICKED_UP toho dne', async () => {
      clock.setPrague('2030-01-09T10:00');
      const res = await get('/api/public/catalog?date=2030-01-11').expect(200);
      const products = mine(res.body.products);

      expect(products.map((p) => p.id)).toEqual([ids.chleb, ids.rohlik, ids.vanocka]);
      expect(products.map((p) => (p as unknown as { remaining: number | null }).remaining)).toEqual([null, 93, 5]);
    });

    it('nevrací interní pole výrobku', async () => {
      clock.setPrague('2030-01-09T10:00');
      const res = await get('/api/public/catalog?date=2030-01-12').expect(200);

      for (const product of res.body.products) {
        expect(Object.keys(product).sort()).toEqual(['description', 'id', 'name', 'priceHalere', 'remaining', 'unit']);
      }
      const sobota = mine(res.body.products) as unknown as { id: string; remaining: number | null }[];
      expect(sobota.find((p) => p.id === ids.vanocka)?.remaining).toBe(1);
      expect(sobota.find((p) => p.id === ids.rohlik)?.remaining).toBe(0);
    });

    it.each([
      ['2030-01-14', 'CLOSED_DAY'],
      ['2030-01-13', 'NOT_OPEN_WEEKDAY'],
      ['2030-01-09', 'TOO_EARLY'],
      ['2030-01-17', 'TOO_FAR_AHEAD'],
    ])('den %s → 409 %s', async (date, reason) => {
      clock.setPrague('2030-01-09T10:00');
      const res = await get(`/api/public/catalog?date=${date}`).expect(409);
      expect(res.body).toMatchObject({ statusCode: 409, code: 'DAY_NOT_ORDERABLE', details: { reason } });
      expect(res.body.message).toEqual(expect.any(String));
    });

    it('po uzávěrce → 409 AFTER_CUTOFF', async () => {
      clock.setPrague('2030-01-09T14:00');
      const res = await get('/api/public/catalog?date=2030-01-10').expect(409);
      expect(res.body).toMatchObject({
        details: { reason: 'AFTER_CUTOFF' },
        message: expect.stringContaining('uzávěrka'),
      });

      clock.setPrague('2030-01-09T13:59');
      await get('/api/public/catalog?date=2030-01-10').expect(200);
    });
  });

  describe('orderedPieces', () => {
    it('sečte kusy ve stavech NEW + PICKED_UP podle výrobku jedním dotazem', async () => {
      const all = await orderedPieces(prisma, d('2030-01-11'));
      expect(all.get(ids.vanocka)).toBe(5);
      expect(all.get(ids.rohlik)).toBe(7);
      expect(all.has(ids.chleb)).toBe(false);

      const onlyVanocka = await orderedPieces(prisma, d('2030-01-11'), [ids.vanocka]);
      expect([...onlyVanocka]).toEqual([[ids.vanocka, 5]]);
      expect(await orderedPieces(prisma, d('2030-01-11'), [])).toEqual(new Map());
    });

    it('funguje i uvnitř transakce (tx klient), jak ji použije vytvoření objednávky', async () => {
      const inTx = await prisma.$transaction((tx) => orderedPieces(tx, d('2030-01-12'), [ids.vanocka, ids.rohlik]));
      expect(inTx).toEqual(
        new Map([
          [ids.vanocka, 9],
          [ids.rohlik, 120],
        ]),
      );
    });
  });
});
