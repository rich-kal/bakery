import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { authCookieFor, fakeUserTable, makeUser, type TestUser } from './auth.helpers.js';
import { ALLOWED_ORIGIN, createTestApp } from './test-app.js';

/**
 * CSRF u zápisů bez těla (review PR #45): `POST /api/pickup/:id/picked-up` a `…/undo` z cizí
 * stránky s cookie personálu se nesmí vykonat. Bez DB: objednávky jsou spy, které nesmí být zavolané.
 */
describe('výdej: ochrana proti CSRF u zápisů bez těla', () => {
  let app: INestApplication;
  let staff: TestUser;
  const order = { findUnique: vi.fn(), updateMany: vi.fn() };

  beforeAll(async () => {
    staff = await makeUser('STAFF');
    ({ app } = await createTestApp({ prisma: { user: fakeUserTable([staff]) as never, order: order as never } }));
  });

  beforeEach(() => {
    order.findUnique.mockReset().mockResolvedValue(null);
    order.updateMany.mockReset();
  });

  afterAll(async () => {
    await app.close();
  });

  const post = (path: string) => request(app.getHttpServer()).post(path).set('Cookie', authCookieFor(app, staff.id));

  it.each(['/api/pickup/obj-1/picked-up', '/api/pickup/obj-1/undo'])(
    '%s ze sesterské subdomény (same-site, bez těla a Content-Type) → 403, na DB se nesáhne',
    async (path) => {
      const res = await post(path)
        .set('Sec-Fetch-Site', 'same-site')
        .set('Origin', 'https://journal.berich.cz')
        .expect(403);
      expect(res.body).toMatchObject({ statusCode: 403, code: 'CROSS_SITE_REQUEST' });
      expect(order.findUnique).not.toHaveBeenCalled();
      expect(order.updateMany).not.toHaveBeenCalled();
    },
  );

  it('cizí web (cross-site) → 403; starší prohlížeč jen s Origin → 403', async () => {
    await post('/api/pickup/obj-1/picked-up')
      .set('Sec-Fetch-Site', 'cross-site')
      .set('Origin', 'https://zly.example')
      .expect(403);
    await post('/api/pickup/obj-1/picked-up').set('Origin', 'https://journal.berich.cz').expect(403);
    expect(order.findUnique).not.toHaveBeenCalled();
  });

  it('formulář (text/plain) z cizí stránky skončí už na 415', async () => {
    await post('/api/pickup/obj-1/picked-up').set('Content-Type', 'text/plain').send('x').expect(415);
    expect(order.findUnique).not.toHaveBeenCalled();
  });

  it('vlastní web (same-origin, bez těla) projde až k objednávce (tady neexistuje → 404)', async () => {
    const res = await post('/api/pickup/obj-1/picked-up')
      .set('Sec-Fetch-Site', 'same-origin')
      .set('Origin', ALLOWED_ORIGIN)
      .expect(404);
    expect(res.body).toMatchObject({ code: 'ORDER_NOT_FOUND' });
    expect(order.findUnique).toHaveBeenCalledOnce();
  });

  it('bez cookie → 401 i z vlastního webu', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/pickup/obj-1/undo')
      .set('Sec-Fetch-Site', 'same-origin')
      .expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
    await request(app.getHttpServer()).get('/api/pickup').expect(401);
  });

  it('neplatné datum → 400 VALIDATION_ERROR', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/pickup?date=2026-02-30')
      .set('Cookie', authCookieFor(app, staff.id))
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });
});
