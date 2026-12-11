import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FixedClock } from '../src/common/clock.js';
import { createTestApp } from './test-app.js';

/**
 * Validace vstupu veřejného katalogu a dostupnosti bez databáze (Prisma je podvržená).
 * Chování nad skutečnými daty ověřuje test/catalog.spec.ts.
 */
describe('veřejné API katalogu: validace vstupu', () => {
  let app: INestApplication;
  const settings = { cutoffTime: '14:00', daysAhead: 7, openDays: [1, 2, 3, 4, 5, 6] };
  const prisma = {
    settings: { findUnique: vi.fn().mockResolvedValue(settings) },
    closedDay: { findMany: vi.fn().mockResolvedValue([]) },
    product: { findMany: vi.fn().mockResolvedValue([]) },
    orderItem: { groupBy: vi.fn().mockResolvedValue([]) },
  };

  beforeAll(async () => {
    // Středa 9. 1. 2030, 10:00 v Praze.
    ({ app } = await createTestApp({
      prisma: prisma as never,
      clock: new FixedClock(new Date('2030-01-09T09:00:00Z')),
    }));
  });

  afterAll(async () => {
    await app.close();
  });

  const get = (url: string) => request(app.getHttpServer()).get(url);

  it.each([
    '/api/public/catalog',
    '/api/public/catalog?date=2030-02-30',
    '/api/public/catalog?date=10.1.2030',
    '/api/public/catalog?date=2030-01-10T00:00:00Z',
    '/api/public/catalog?date=2030-01-10&foo=1',
    '/api/public/availability?from=2030-13-01',
    '/api/public/availability?to=zitra',
  ])('%s → 400 VALIDATION_ERROR', async (url) => {
    const res = await get(url).expect(400);
    expect(res.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR', message: expect.any(String) });
  });

  it('availability: from po to → 400', async () => {
    const res = await get('/api/public/availability?from=2030-01-12&to=2030-01-11').expect(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR', message: expect.stringContaining('from') });
  });

  it('availability: rozsah delší než daysAhead → 400', async () => {
    await get('/api/public/availability?from=2030-01-10&to=2030-01-18').expect(400);
    await get('/api/public/availability?from=2030-01-10&to=2030-01-17').expect(200);
  });

  it('availability bez parametrů: zítra až dnes + daysAhead', async () => {
    const res = await get('/api/public/availability').expect(200);
    expect(res.body.from).toBe('2030-01-10');
    expect(res.body.to).toBe('2030-01-16');
    expect(res.body.days).toHaveLength(7);
  });

  it.each(['/api/public/availability', '/api/public/catalog?date=2030-01-10'])(
    '%s bez nastavení pekárny → 503 BAKERY_NOT_CONFIGURED (stejný tvar jako objednávka)',
    async (url) => {
      prisma.settings.findUnique.mockResolvedValueOnce(null);
      const res = await get(url).expect(503);
      expect(res.body).toEqual({ statusCode: 503, code: 'BAKERY_NOT_CONFIGURED', message: expect.any(String) });
    },
  );

  it('Swagger: pojmenované operace a typované odpovědi bez interních polí výrobku', async () => {
    const doc = (await get('/api/docs-json').expect(200)).body;

    expect(doc.paths['/api/public/availability'].get.operationId).toBe('getAvailability');
    expect(doc.paths['/api/public/catalog'].get.operationId).toBe('getCatalog');
    expect(doc.paths['/api/public/catalog'].get.responses['409'].content['application/json'].schema).toEqual({
      $ref: '#/components/schemas/OrderErrorDto',
    });
    expect(Object.keys(doc.components.schemas.CatalogProductDto.properties).sort()).toEqual([
      'description',
      'id',
      'name',
      'priceHalere',
      'remaining',
      'unit',
    ]);
  });
});
