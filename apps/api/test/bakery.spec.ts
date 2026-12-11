import type { INestApplication } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient, type Settings } from '../src/generated/prisma/client.js';
import { createTestApp } from './test-app.js';

/**
 * Integrační test `GET /api/public/bakery` proti skutečné DB (CI: Postgres 17; lokálně
 * DATABASE_URL s migracemi). Nastavení pekárny (singleton) přepíše a na konci vrátí.
 */
const databaseUrl = process.env['DATABASE_URL'];

describe.runIf(databaseUrl)('GET /api/public/bakery (DB)', () => {
  let prisma: PrismaClient;
  let app: INestApplication;
  let originalSettings: Settings | null;

  const testSettings = {
    bakeryName: 'Test Pekárna',
    phone: '+420 777 000 111',
    address: 'Testovací 1, Praha',
    // Schválně neseřazené, s duplicitou a jedním neplatným oknem.
    pickupSlots: ['14:00-17:00', '06:30-09:00', '09:00-12:00', '06:30-09:00', '12:00-10:00'],
    cutoffTime: '13:30',
    daysAhead: 5,
    closingTime: '18:00',
    openDays: [1, 2, 3, 4, 5, 6],
  };

  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
    originalSettings = await prisma.settings.findUnique({ where: { id: 1 } });
    await prisma.settings.upsert({ where: { id: 1 }, create: testSettings, update: testSettings });
    ({ app } = await createTestApp());
  });

  afterAll(async () => {
    await app?.close();
    if (prisma) {
      if (originalSettings) {
        await prisma.settings.upsert({ where: { id: 1 }, create: originalSettings, update: originalSettings });
      } else {
        await prisma.settings.deleteMany({ where: { id: 1 } });
      }
      await prisma.$disconnect();
    }
  });

  const get = () => request(app.getHttpServer()).get('/api/public/bakery');

  it('vrátí kontakt a pravidla ze Settings, okna seřazená podle začátku a s českým popiskem', async () => {
    const res = await get().expect(200);

    expect(res.body).toEqual({
      name: 'Test Pekárna',
      phone: '+420 777 000 111',
      address: 'Testovací 1, Praha',
      pickupSlots: [
        { id: '06:30-09:00', from: '06:30', to: '09:00', label: '6:30–9:00' },
        { id: '09:00-12:00', from: '09:00', to: '12:00', label: '9:00–12:00' },
        { id: '14:00-17:00', from: '14:00', to: '17:00', label: '14:00–17:00' },
      ],
      cutoffTime: '13:30',
      daysAhead: 5,
      closingTime: '18:00',
    });
  });

  it('odpověď má přesně veřejné klíče (žádné interní nastavení jako openDays nebo id)', async () => {
    const res = await get().expect(200);

    expect(Object.keys(res.body).sort()).toEqual(
      ['address', 'closingTime', 'cutoffTime', 'daysAhead', 'name', 'phone', 'pickupSlots'].sort(),
    );
    for (const slot of res.body.pickupSlots) expect(Object.keys(slot).sort()).toEqual(['from', 'id', 'label', 'to']);
  });

  it('posílá krátkou veřejnou cache hlavičku', async () => {
    const res = await get().expect(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
  });

  it('id okna projde validací objednávky (stejná funkce), neplatné okno z nastavení ne', async () => {
    const order = (pickupSlot: string) =>
      request(app.getHttpServer())
        .post('/api/public/orders')
        .send({
          pickupDate: '2030-01-10',
          pickupSlot,
          items: [{ productId: 'neexistuje', quantity: 1 }],
          customerName: 'Test',
          phone: '777000111',
          consent: true,
        });
    const { body } = await get().expect(200);
    // Okno je platné: chyba přijde až za ním (den nebo výrobek), ne UNKNOWN_SLOT.
    expect((await order(body.pickupSlots[0].id)).body.code).not.toBe('UNKNOWN_SLOT');
    expect((await order('12:00-10:00')).body.code).toBe('UNKNOWN_SLOT');
  });

  it('bez Settings → 503 BAKERY_NOT_CONFIGURED ve stejném tvaru jako objednávka a katalog, bez cache', async () => {
    await prisma.settings.deleteMany({ where: { id: 1 } });
    try {
      const res = await get().expect(503);
      expect(res.body).toEqual({ statusCode: 503, code: 'BAKERY_NOT_CONFIGURED', message: expect.any(String) });
      expect(res.headers['cache-control']).not.toBe('public, max-age=60');

      const catalog = await request(app.getHttpServer()).get('/api/public/availability').expect(503);
      expect(Object.keys(catalog.body).sort()).toEqual(Object.keys(res.body).sort());
      expect(catalog.body.code).toBe(res.body.code);
    } finally {
      await prisma.settings.upsert({ where: { id: 1 }, create: testSettings, update: testSettings });
    }
  });
});
