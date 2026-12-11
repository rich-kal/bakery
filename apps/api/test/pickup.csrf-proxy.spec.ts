import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { authCookieFor, fakeUserTable, makeUser, type TestUser } from './auth.helpers.js';
import { createTestApp } from './test-app.js';

/**
 * CSRF za Apache (ProxyPreserveHost On, X-Forwarded-Proto https), prázdné CORS_ORIGINS:
 * starší prohlížeč bez `Sec-Fetch-Site` pošle jen `Origin`, který musí sedět na vlastní
 * origin požadavku `protokol://host`. Supertest jde z loopbacku = důvěryhodná proxy.
 */
describe('výdej: CSRF za proxy, Origin = vlastní origin', () => {
  let app: INestApplication;
  let staff: TestUser;
  const order = { findUnique: vi.fn(), updateMany: vi.fn() };

  beforeAll(async () => {
    staff = await makeUser('STAFF');
    ({ app } = await createTestApp({
      corsOrigins: [],
      prisma: { user: fakeUserTable([staff]) as never, order: order as never },
    }));
  });

  beforeEach(() => {
    order.findUnique.mockReset().mockResolvedValue(null);
  });

  afterAll(async () => {
    await app.close();
  });

  const post = () =>
    request(app.getHttpServer())
      .post('/api/pickup/obj-1/picked-up')
      .set('Cookie', authCookieFor(app, staff.id))
      .set('Origin', 'https://pekarna.berich.cz')
      .set('Host', 'pekarna.berich.cz');

  it('s X-Forwarded-Proto: https projde až k objednávce (tady neexistuje → 404)', async () => {
    const res = await post().set('X-Forwarded-Proto', 'https').expect(404);
    expect(res.body.code).toBe('ORDER_NOT_FOUND');
    expect(order.findUnique).toHaveBeenCalledOnce();
  });

  it('bez X-Forwarded-Proto je origin požadavku http://… → 403, na DB se nesáhne', async () => {
    const res = await post().expect(403);
    expect(res.body.code).toBe('CROSS_SITE_REQUEST');
    expect(order.findUnique).not.toHaveBeenCalled();
  });
});
