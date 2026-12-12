import type { INestApplication } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Clock } from '../src/common/clock.js';
import { type CalendarDate, toDbDate } from '../src/domain/index.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import type { OrderStatus } from '../src/generated/prisma/enums.js';
import { authCookieFor, makeUser } from './auth.helpers.js';
import { createTestApp } from './test-app.js';

const databaseUrl = process.env['DATABASE_URL'];

class MovableClock extends Clock {
  constructor(public instant: Date) {
    super();
  }
  now(): Date {
    return new Date(this.instant.getTime());
  }
}

/**
 * Výdej proti skutečné DB. Den 2031-06-12 (čtvrtek) se nepotká s demo daty ani s ostatními
 * testy; uživatele, výrobky a objednávky si test zakládá sám a na konci je smaže.
 */
describe.runIf(databaseUrl)('výdej /api/pickup proti DB', () => {
  const day = '2031-06-12' as CalendarDate;
  // 00:30 v Praze 12. 6. (letní čas, UTC+2), v UTC je ještě 11. 6.: „dnes“ se musí počítat v Praze.
  const now = new Date('2031-06-11T22:30:00Z');
  const clock = new MovableClock(now);
  const runId = `t${Date.now().toString(36)}`;

  let app: INestApplication;
  let logs: Record<string, unknown>[];
  let db: PrismaClient;
  let cookie: string;
  const productIds: string[] = [];
  const ids: Record<string, string> = {};
  let codeSeq = 0;

  async function order(
    key: string,
    data: { name: string; slot: string; phone?: string; code?: string; status?: OrderStatus; pickedUpAt?: Date },
    items: { productId: string; quantity: number; priceHalere: number }[],
  ) {
    codeSeq += 1;
    const created = await db.order.create({
      data: {
        code: data.code ?? `Q${String(codeSeq).padStart(3, '0')}`,
        pickupDate: toDbDate(day),
        pickupSlot: data.slot,
        customerName: data.name,
        phone: data.phone ?? `+42060200${String(codeSeq).padStart(4, '0')}`,
        cancelToken: `${runId}-${key}`,
        status: data.status ?? 'NEW',
        source: 'WEB',
        pickedUpAt: data.pickedUpAt ?? null,
        items: { create: items },
      },
    });
    ids[key] = created.id;
  }

  beforeAll(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
    const staff = await makeUser('STAFF', { email: `vydej-${runId}@test.pekarna.cz` });
    const user = await db.user.create({
      data: { email: staff.email, name: staff.name, role: staff.role, passwordHash: staff.passwordHash },
    });
    for (const [name, sortOrder] of [
      [`Rohlík ${runId}`, 2],
      [`Chléb ${runId}`, 1],
    ] as const) {
      const p = await db.product.create({
        data: { name, priceHalere: 0, bakeDays: [1, 2, 3, 4, 5, 6, 7], sortOrder },
      });
      productIds.push(p.id);
    }
    const [rohlik, chleba] = productIds as [string, string];

    await order('hana', { name: 'Hana Malá', slot: '06:30-09:00' }, [
      { productId: rohlik, quantity: 2, priceHalere: 350 },
    ]);
    await order('chalupa', { name: 'Chalupa Jiří', slot: '06:30-09:00' }, [
      { productId: rohlik, quantity: 1, priceHalere: 350 },
    ]);
    await order('pozde', { name: 'Adam Brzký', slot: '14:00-17:00' }, [
      { productId: rohlik, quantity: 1, priceHalere: 350 },
    ]);
    await order('cermak', { name: 'Čermák Ondřej', slot: '06:30-09:00', status: 'NO_SHOW' }, [
      { productId: rohlik, quantity: 1, priceHalere: 350 },
    ]);
    await order('cyril', { name: 'Cyril Dvořák', slot: '06:30-09:00', status: 'CANCELLED' }, [
      { productId: rohlik, quantity: 1, priceHalere: 350 },
    ]);
    await order('jana', { name: 'Jana Nováková', slot: '06:30-09:00', phone: '+420777123456', code: 'K7P2' }, [
      { productId: rohlik, quantity: 6, priceHalere: 350 },
      { productId: chleba, quantity: 1, priceHalere: 4900 },
    ]);
    await order('adam', { name: 'Adam Dlouhý', slot: '09:00-12:00' }, [
      { productId: chleba, quantity: 1, priceHalere: 4900 },
    ]);
    // Jiný den: do výdeje 12. 6. nepatří.
    const other = await db.order.create({
      data: {
        code: 'ZZZZ',
        pickupDate: toDbDate('2031-06-13' as CalendarDate),
        pickupSlot: '06:30-09:00',
        customerName: 'Jana Zítřejší',
        phone: '+420777123456',
        cancelToken: `${runId}-zitra`,
        items: { create: [{ productId: rohlik, quantity: 1, priceHalere: 350 }] },
      },
    });
    ids['zitra'] = other.id;

    ({ app, logs } = await createTestApp({ clock }));
    cookie = authCookieFor(app, user.id);
  });

  afterAll(async () => {
    await db.order.deleteMany({ where: { cancelToken: { startsWith: runId } } });
    await db.product.deleteMany({ where: { id: { in: productIds } } });
    await db.user.deleteMany({ where: { email: { contains: runId } } });
    await db.$disconnect();
    await app?.close();
  });

  const list = (query = '') => request(app.getHttpServer()).get(`/api/pickup${query}`).set('Cookie', cookie);
  const post = (key: string, action: 'picked-up' | 'undo') =>
    request(app.getHttpServer())
      .post(`/api/pickup/${ids[key] ?? key}/${action}`)
      .set('Cookie', cookie);

  it('bez data = dnes v Praze; řazení podle okna a jména česky (C < Č < H < Ch), bez zrušených', async () => {
    clock.instant = now;
    const res = await list().expect(200);
    expect(res.body.date).toBe(day);
    expect(res.body.orders.map((o: { customerName: string }) => o.customerName)).toEqual([
      'Čermák Ondřej',
      'Hana Malá',
      'Chalupa Jiří',
      'Jana Nováková',
      'Adam Dlouhý',
      'Adam Brzký',
    ]);
  });

  it('objednávka: kód, jméno, formátovaný telefon, okno, položky podle sortimentu, cena celkem, stav, zdroj', async () => {
    const res = await list(`?date=${day}&q=K7P2`).expect(200);
    expect(res.body.orders).toEqual([
      {
        id: ids['jana'],
        code: 'K7P2',
        customerName: 'Jana Nováková',
        phone: '+420 777 123 456',
        pickupDate: day,
        pickupSlot: '06:30-09:00',
        items: [
          { name: `Chléb ${runId}`, unit: 'ks', quantity: 1 },
          { name: `Rohlík ${runId}`, unit: 'ks', quantity: 6 },
        ],
        totalHalere: 6 * 350 + 4900,
        status: 'NEW',
        source: 'WEB',
        pickedUpAt: null,
      },
    ]);
  });

  it.each([
    ['k7p2', ['K7P2']],
    ['novakova', ['K7P2']],
    ['CERMAK', ['Čermák Ondřej']],
    ['777 12', ['K7P2']],
    ['+420 777 123 456', ['K7P2']],
    ['adam', ['Adam Dlouhý', 'Adam Brzký']],
    ['dvorak', []], // zrušená se nevydává
    ['nikdo', []],
  ])('hledání „%s“', async (q, expected) => {
    const res = await list(`?date=${day}&q=${encodeURIComponent(q)}`).expect(200);
    const found = res.body.orders.map((o: { code: string; customerName: string }) =>
      o.code === 'K7P2' ? o.code : o.customerName,
    );
    expect(found).toEqual(expected);
  });

  it('vyzvednutí: NEW → PICKED_UP s časem z hodin; podruhé beze změny (idempotentní)', async () => {
    clock.instant = new Date('2031-06-12T05:15:00Z'); // 7:15 Praha
    const first = await post('hana', 'picked-up').expect(200);
    expect(first.body).toMatchObject({ status: 'PICKED_UP', pickedUpAt: '2031-06-12T05:15:00.000Z' });

    clock.instant = new Date('2031-06-12T05:20:00Z');
    const again = await post('hana', 'picked-up').expect(200);
    expect(again.body).toMatchObject({ status: 'PICKED_UP', pickedUpAt: '2031-06-12T05:15:00.000Z' });
    const row = await db.order.findUniqueOrThrow({ where: { id: ids['hana']! } });
    expect(row.pickedUpAt?.toISOString()).toBe('2031-06-12T05:15:00.000Z');
  });

  it('souběh: dvě klepnutí najednou (dva tablety) → obě 200, řádek změní jen jeden UPDATE', async () => {
    clock.instant = new Date('2031-06-12T05:30:00Z');
    const prisma = app.get(PrismaService);
    const updated: number[] = [];
    const original = prisma.order.updateMany.bind(prisma.order);
    const spy = vi.spyOn(prisma.order, 'updateMany').mockImplementation((async (args: never) => {
      const result = await original(args);
      updated.push(result.count);
      return result;
    }) as never);
    try {
      const [a, b] = await Promise.all([post('pozde', 'picked-up'), post('pozde', 'picked-up')]);
      expect([a.status, b.status]).toEqual([200, 200]);
      for (const res of [a, b]) {
        expect(res.body).toMatchObject({ status: 'PICKED_UP', pickedUpAt: '2031-06-12T05:30:00.000Z' });
      }
    } finally {
      spy.mockRestore();
    }
    // Druhé volání buď UPDATE vůbec nepustilo (už PICKED_UP), nebo jeho podmínka status = NEW nic nenašla.
    expect(updated.reduce((sum, n) => sum + n, 0)).toBe(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: ids['pozde']! } })).status).toBe('PICKED_UP');
  });

  it.each([
    ['cyril', 'CANCELLED'],
    ['cermak', 'NO_SHOW'],
  ])('vyzvednutí objednávky %s (%s) → 409 INVALID_TRANSITION, stav se nezmění', async (key, status) => {
    const res = await post(key, 'picked-up').expect(409);
    expect(res.body).toMatchObject({ code: 'INVALID_TRANSITION', details: { from: status, to: 'PICKED_UP' } });
    expect((await db.order.findUniqueOrThrow({ where: { id: ids[key]! } })).status).toBe(status);
  });

  it('neexistující objednávka → 404 ORDER_NOT_FOUND', async () => {
    const res = await post('neexistuje', 'picked-up').expect(404);
    expect(res.body.code).toBe('ORDER_NOT_FOUND');
    await post('neexistuje', 'undo').expect(404);
  });

  it('undo týž den: PICKED_UP → NEW, smaže čas vyzvednutí; podruhé beze změny', async () => {
    clock.instant = new Date('2031-06-12T05:00:00Z');
    await post('chalupa', 'picked-up').expect(200);
    clock.instant = new Date('2031-06-12T21:59:00Z'); // 23:59 Praha, pořád týž den
    const res = await post('chalupa', 'undo').expect(200);
    expect(res.body).toMatchObject({ status: 'NEW', pickedUpAt: null });
    await post('chalupa', 'undo').expect(200);
    expect(await db.order.findUniqueOrThrow({ where: { id: ids['chalupa']! } })).toMatchObject({
      status: 'NEW',
      pickedUpAt: null,
    });
  });

  it('undo druhý den v Praze → 409 NOT_SAME_DAY; undo zrušené → 409 NOT_PICKED_UP', async () => {
    clock.instant = new Date('2031-06-12T06:00:00Z');
    await post('adam', 'picked-up').expect(200);
    clock.instant = new Date('2031-06-12T22:00:00Z'); // 00:00 Praha 13. 6.
    const late = await post('adam', 'undo').expect(409);
    expect(late.body).toMatchObject({ code: 'INVALID_TRANSITION', details: { reason: 'NOT_SAME_DAY' } });
    expect((await db.order.findUniqueOrThrow({ where: { id: ids['adam']! } })).status).toBe('PICKED_UP');

    const cancelled = await post('cyril', 'undo').expect(409);
    expect(cancelled.body).toMatchObject({ details: { from: 'CANCELLED', reason: 'NOT_PICKED_UP' } });
  });

  it('osobní údaje (jméno, telefon, hledaný text) nejsou v logu', async () => {
    await list(`?date=${day}&q=${encodeURIComponent('Nováková 777')}`).expect(200);
    const all = JSON.stringify(logs);
    for (const pii of ['Nováková', 'Novakova', 'Hana Malá', '777123456', '777 123 456', 'Chalupa']) {
      expect(all).not.toContain(pii);
    }
    expect(all).toContain('pickup.picked_up');
    expect(all).toContain('q=[skryto]');
  });
});
