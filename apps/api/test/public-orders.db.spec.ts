import type { INestApplication } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Clock } from '../src/common/clock.js';

/** Hodiny, které test posouvá (uzávěrka, dnešek pro personál). */
class MovableClock extends Clock {
  constructor(public instant: Date) {
    super();
  }
  now(): Date {
    return new Date(this.instant.getTime());
  }
}
import { type CalendarDate, toDbDate } from '../src/domain/index.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { OrderCreationService } from '../src/orders/order-creation.service.js';
import { OrderSecrets } from '../src/orders/order-secrets.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { OrderingSettings, type OrderingSettingsSnapshot } from '../src/orders/ordering-settings.js';
import { orderBody as body, postOrder } from './public-orders.helpers.js';
import { createTestApp } from './test-app.js';

const databaseUrl = process.env['DATABASE_URL'];

/**
 * Proti skutečné DB (CI: Postgres 17; lokálně DATABASE_URL). Nastavení a hodiny jsou podstrčené
 * (Settings je sdílený řádek, nesaháme na něj); výrobky a objednávky si test zakládá sám
 * a na konci je smaže. Den vyzvednutí je v roce 2031, aby se nepletl s demo daty.
 */
describe.runIf(databaseUrl)('POST /api/public/orders proti DB', () => {
  const pickupDate = '2031-03-05' as CalendarDate; // středa
  const now = new Date('2031-03-04T09:00:00Z'); // út 10:00 Praha, před uzávěrkou
  const settings: OrderingSettingsSnapshot = {
    rules: { cutoffTime: '14:00', daysAhead: 7, openDays: [1, 2, 3, 4, 5, 6, 7] },
    pickupSlots: ['06:30-09:00', '09:00-12:00'],
    closedDays: [],
  };
  const clock = new MovableClock(now);
  const codes: string[] = [];
  const realSecrets = new OrderSecrets();
  const secrets = {
    reservationCode: () => codes.shift() ?? realSecrets.reservationCode(),
    cancelToken: () => realSecrets.cancelToken(),
  };

  let app: INestApplication;
  let logs: Record<string, unknown>[];
  let db: PrismaClient;
  const productIds: string[] = [];
  const runId = `t${Date.now().toString(36)}`;

  beforeAll(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
    ({ app, logs } = await createTestApp({
      clock,
      override: (b) =>
        b
          .overrideProvider(OrderingSettings)
          .useValue({ forDay: async () => settings })
          .overrideProvider(OrderSecrets)
          .useValue(secrets),
    }));
  });

  afterAll(async () => {
    await db.order.deleteMany({ where: { items: { some: { productId: { in: productIds } } } } });
    await db.product.deleteMany({ where: { id: { in: productIds } } });
    await db.$disconnect();
    await app?.close();
  });

  async function product(overrides: { dailyLimit?: number | null; bakeDays?: number[]; priceHalere?: number } = {}) {
    const p = await db.product.create({
      data: {
        name: `Rohlík ${runId}-${productIds.length}`,
        priceHalere: 350,
        bakeDays: [1, 2, 3, 4, 5, 6, 7],
        ...overrides,
      },
    });
    productIds.push(p.id);
    return p;
  }

  /** Objednávka zapsaná přímo do DB (jiný zákazník dřív). */
  async function existingOrder(
    productId: string,
    quantity: number,
    status: 'NEW' | 'PICKED_UP' | 'CANCELLED' | 'NO_SHOW',
  ) {
    await db.order.create({
      data: {
        code: realSecrets.reservationCode(),
        pickupDate: toDbDate(pickupDate),
        pickupSlot: '06:30-09:00',
        customerName: 'Dřívější zákazník',
        phone: '+420602000000',
        cancelToken: realSecrets.cancelToken(),
        status,
        items: { create: [{ productId, quantity, priceHalere: 350 }] },
      },
    });
  }

  /** Kolik spojení do naší DB právě čeká na zámek (INSERT na unikátní index). */
  async function waitingOnLock(): Promise<number> {
    const rows = await db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%INSERT INTO%Order%'`;
    return rows[0]?.n ?? 0;
  }

  async function orderedInDb(productId: string): Promise<number> {
    const agg = await db.orderItem.aggregate({
      where: { productId, order: { pickupDate: toDbDate(pickupDate), status: { in: ['NEW', 'PICKED_UP'] } } },
      _sum: { quantity: true },
    });
    return agg._sum.quantity ?? 0;
  }

  const post = (payload: unknown) => postOrder(app.getHttpServer(), payload);

  it('vytvoří objednávku: 201, kód, token, ceny v haléřích, telefon normalizovaný, source WEB', async () => {
    const rohlik = await product({ priceHalere: 350 });
    const chleba = await product({ priceHalere: 6490, dailyLimit: 20 });

    const res = await post(
      body({
        items: [
          { productId: rohlik.id, quantity: 6 },
          { productId: chleba.id, quantity: 1 },
        ],
        phone: '+420 777 123 456',
        note: '  bez sezamu ',
      }),
    ).expect(201);

    expect(res.body.code).toMatch(/^[23456789ACDEFHJKMNPRTUVWXY]{4}$/);
    expect(res.body.cancelToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(res.body).toMatchObject({
      pickupDate,
      pickupSlot: '06:30-09:00',
      status: 'NEW',
      source: 'WEB',
      totalHalere: 6 * 350 + 6490,
    });
    expect(res.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ productId: rohlik.id, quantity: 6, unitPriceHalere: 350, totalHalere: 2100 }),
        expect.objectContaining({ productId: chleba.id, quantity: 1, unitPriceHalere: 6490, totalHalere: 6490 }),
      ]),
    );

    const saved = await db.order.findFirstOrThrow({
      where: { cancelToken: res.body.cancelToken },
      include: { items: true },
    });
    expect(saved).toMatchObject({
      code: res.body.code,
      phone: '+420777123456',
      email: 'jana@example.cz',
      note: 'bez sezamu',
      source: 'WEB',
      status: 'NEW',
    });
    expect(saved.pickupDate).toEqual(toDbDate(pickupDate));
    // Čas vytvoření je z Clock, ne z hodin DB (počítání objednávek po uzávěrce).
    expect(saved.createdAt).toEqual(now);
    // Cena v okamžiku objednávky: pozdější zdražení se na položce neprojeví.
    await db.product.update({ where: { id: rohlik.id }, data: { priceHalere: 400 } });
    const item = await db.orderItem.findFirstOrThrow({ where: { orderId: saved.id, productId: rohlik.id } });
    expect(item.priceHalere).toBe(350);
  });

  it('překročení kapacity → 409 s výrobkem a zbývajícím počtem; zrušené a nevyzvednuté se nepočítají', async () => {
    const p = await product({ dailyLimit: 10 });
    await existingOrder(p.id, 3, 'NEW');
    await existingOrder(p.id, 4, 'PICKED_UP');
    await existingOrder(p.id, 9, 'CANCELLED');
    await existingOrder(p.id, 9, 'NO_SHOW');

    const res = await post(body({ items: [{ productId: p.id, quantity: 4 }] })).expect(409);
    expect(res.body).toMatchObject({
      statusCode: 409,
      code: 'CAPACITY_EXCEEDED',
      details: { productId: p.id, productName: p.name, remaining: 3, requested: 4 },
    });
    await post(body({ items: [{ productId: p.id, quantity: 3 }] })).expect(201);
    expect(await orderedInDb(p.id)).toBe(10);
  });

  it('souběh: limit 5, zbývá 3, dvě objednávky po 3 naráz → právě jedna 201, druhá 409, v DB nikdy víc než 5', async () => {
    // Víc kol, aby závod bez zámku spolehlivě nastal (bez zámku test padá, viz PR).
    for (let round = 0; round < 5; round++) {
      const p = await product({ dailyLimit: 5 });
      await existingOrder(p.id, 2, 'NEW');

      const payload = body({ items: [{ productId: p.id, quantity: 3 }] });
      const results = await Promise.all([post(payload), post(payload)]);

      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      const conflict = results.find((r) => r.status === 409)!;
      expect(conflict.body).toMatchObject({ code: 'CAPACITY_EXCEEDED', details: { productId: p.id, remaining: 0 } });
      expect(await orderedInDb(p.id)).toBe(5);
    }
  });

  it('dvě objednávky se stejnými výrobky v opačném pořadí naráz neskončí deadlockem', async () => {
    const a = await product({ dailyLimit: 100 });
    const b = await product({ dailyLimit: 100 });
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        post(
          body({
            items:
              i % 2 === 0
                ? [
                    { productId: a.id, quantity: 1 },
                    { productId: b.id, quantity: 1 },
                  ]
                : [
                    { productId: b.id, quantity: 1 },
                    { productId: a.id, quantity: 1 },
                  ],
          }),
        ),
      ),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201, 201]);
    expect(await orderedInDb(a.id)).toBe(6);
    expect(await orderedInDb(b.id)).toBe(6);
  });

  it('výrobek, který se ten den nepeče, nebo neaktivní → 409 PRODUCT_NOT_AVAILABLE', async () => {
    const weekendOnly = await product({ bakeDays: [6, 7] });
    const res = await post(body({ items: [{ productId: weekendOnly.id, quantity: 1 }] })).expect(409);
    expect(res.body).toMatchObject({ code: 'PRODUCT_NOT_AVAILABLE', details: { productId: weekendOnly.id } });

    const inactive = await product();
    await db.product.update({ where: { id: inactive.id }, data: { active: false } });
    await post(body({ items: [{ productId: inactive.id, quantity: 1 }] })).expect(409);
  });

  it('neznámé výdejní okno → 400, den mimo rozsah → 409 DAY_NOT_ORDERABLE', async () => {
    const p = await product();
    const items = [{ productId: p.id, quantity: 1 }];
    expect((await post(body({ items, pickupSlot: '12:00-13:00' })).expect(400)).body.code).toBe('UNKNOWN_SLOT');
    const res = await post(body({ items, pickupDate: '2031-03-04' })).expect(409);
    expect(res.body).toMatchObject({ code: 'DAY_NOT_ORDERABLE', details: { reason: 'TOO_EARLY' } });
  });

  it('zákazník po uzávěrce → 409 AFTER_CUTOFF', async () => {
    const p = await product();
    const original = clock.instant;
    clock.instant = new Date('2031-03-04T13:00:00Z'); // 14:00 Praha
    try {
      const res = await post(body({ items: [{ productId: p.id, quantity: 1 }] })).expect(409);
      expect(res.body.details).toEqual({ reason: 'AFTER_CUTOFF' });
    } finally {
      clock.instant = original;
    }
  });

  it('kód rezervace: obsazený kód dne se přeskočí', async () => {
    const p = await product();
    codes.push('K7P2');
    await post(body({ items: [{ productId: p.id, quantity: 1 }] })).expect(201);
    codes.push('K7P2', 'K7P3');
    const res = await post(body({ items: [{ productId: p.id, quantity: 1 }] })).expect(201);
    expect(res.body.code).toBe('K7P3');
  });

  it('kolize kódu se souběžnou objednávkou: z adapter-pg přijde P2002 a celá transakce se zopakuje', async () => {
    const p = await product();
    const prisma = app.get(PrismaService);
    const transaction = vi.spyOn(prisma, '$transaction');
    let commitBlocker!: () => void;
    const blockerReleased = new Promise<void>((resolve) => (commitBlocker = resolve));

    // Souběžná objednávka s kódem K7PA, zapsaná, ale ještě necommitnutá: služba ji mezi obsazenými
    // kódy nevidí, vybere stejný kód a její INSERT čeká na unikátní index, dokud ta druhá necommitne.
    const blocker = db.$transaction(
      async (tx) => {
        await tx.order.create({
          data: {
            code: 'K7PA',
            pickupDate: toDbDate(pickupDate),
            pickupSlot: '06:30-09:00',
            customerName: 'Souběžný zákazník',
            phone: '+420602000000',
            cancelToken: realSecrets.cancelToken(),
            items: { create: [{ productId: p.id, quantity: 1, priceHalere: 350 }] },
          },
        });
        await blockerReleased;
      },
      { timeout: 20_000 },
    );

    try {
      codes.push('K7PA', 'K7PA', 'K7PC');
      const pending = post(body({ items: [{ productId: p.id, quantity: 1 }] })).then((r) => r);
      // Počkáme, až INSERT služby opravdu visí na zámku unikátního indexu.
      await expect.poll(async () => waitingOnLock(), { timeout: 10_000, interval: 50 }).toBeGreaterThan(0);
      commitBlocker();
      await blocker;

      const res = await pending;
      expect(res.status).toBe(201);
      expect(res.body.code).toBe('K7PC');
      expect(transaction).toHaveBeenCalledTimes(2);
      const firstAttempt = transaction.mock.results[0]!.value as Promise<unknown>;
      await expect(firstAttempt).rejects.toMatchObject({ code: 'P2002' });
    } finally {
      commitBlocker();
      await blocker.catch(() => undefined);
      transaction.mockRestore();
      codes.length = 0;
    }
  });

  it('honeypot: odpověď jako úspěch, ale nic se neuloží; log bez osobních údajů', async () => {
    const p = await product({ dailyLimit: 5 });
    const res = await post(body({ items: [{ productId: p.id, quantity: 2 }], website: 'http://spam.example' })).expect(
      201,
    );
    expect(res.body.code).toMatch(/^[23456789ACDEFHJKMNPRTUVWXY]{4}$/);
    expect(res.body).toMatchObject({ totalHalere: 700, items: [expect.objectContaining({ productId: p.id })] });
    expect(await db.order.count({ where: { items: { some: { productId: p.id } } } })).toBe(0);
    expect(await db.order.count({ where: { cancelToken: res.body.cancelToken } })).toBe(0);
    expect(logs.some((l) => l['event'] === 'honeypot')).toBe(true);
  });

  it('personál přes stejnou službu: na dnešek i po uzávěrce, zdroj PHONE', async () => {
    const p = await product({ dailyLimit: 5 });
    const original = clock.instant;
    clock.instant = new Date('2031-03-05T14:00:00Z'); // st 15:00 Praha, den vyzvednutí
    try {
      const order = await app.get(OrderCreationService).create(
        {
          pickupDate,
          pickupSlot: '09:00-12:00',
          items: [{ productId: p.id, quantity: 5 }],
          customerName: 'Pan Novák',
          phone: '602 111 222',
        },
        { actor: 'staff', source: 'PHONE' },
      );
      expect(order).toMatchObject({ source: 'PHONE', status: 'NEW', totalHalere: 1750 });
      // Kapacita platí i pro personál.
      await expect(
        app.get(OrderCreationService).create(
          {
            pickupDate,
            pickupSlot: '09:00-12:00',
            items: [{ productId: p.id, quantity: 1 }],
            customerName: 'X',
            phone: '602 111 222',
          },
          { actor: 'staff', source: 'PHONE' },
        ),
      ).rejects.toMatchObject({ code: 'CAPACITY_EXCEEDED' });
    } finally {
      clock.instant = original;
    }
  });

  it('osobní údaje (jméno, telefon, e-mail) nejsou v logu', () => {
    const all = JSON.stringify(logs);
    for (const pii of [
      'Nováková',
      '777123456',
      '777 123 456',
      'jana@example.cz',
      'Pan Novák',
      '602111222',
      '602 111 222',
    ]) {
      expect(all).not.toContain(pii);
    }
    expect(logs.some((l) => l['event'] === 'order.created')).toBe(true);
  });
});
