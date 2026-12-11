import type { INestApplication } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { cookieHeader, makeUser, sessionCookie, type TestUser } from './auth.helpers.js';
import { nextIp } from './public-orders.helpers.js';
import { createTestApp } from './test-app.js';

const databaseUrl = process.env['DATABASE_URL'];

/**
 * Login → me → logout proti skutečné DB (CI: Postgres 17). Uživatele si test zakládá sám
 * (unikátní e-mail za běh) a na konci je smaže; demo účty ze seedu nepoužívá.
 */
describe.runIf(databaseUrl)('přihlášení proti DB', () => {
  const runId = `t${Date.now().toString(36)}`;
  let app: INestApplication;
  let db: PrismaClient;
  let staff: TestUser;

  beforeAll(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
    staff = await makeUser('STAFF', { email: `prodej-${runId}@test.pekarna.cz` });
    const created = await db.user.create({
      data: { email: staff.email, name: staff.name, role: staff.role, passwordHash: staff.passwordHash },
    });
    staff.id = created.id;
    ({ app } = await createTestApp());
  });

  afterAll(async () => {
    await db.user.deleteMany({ where: { email: { contains: runId } } });
    await db.$disconnect();
    await app?.close();
  });

  it('login → cookie → /api/me → logout → smazaná cookie', async () => {
    const server = app.getHttpServer();
    const res = await request(server)
      .post('/api/auth/login')
      .set('X-Forwarded-For', nextIp())
      .send({ email: staff.email, password: staff.password })
      .expect(200);
    expect(res.body).toEqual({ id: staff.id, name: staff.name, email: staff.email, role: 'STAFF' });
    const token = sessionCookie(res.headers['set-cookie'])!;

    await request(server)
      .get('/api/me')
      .set('Cookie', cookieHeader(token))
      .expect(200, { id: staff.id, name: staff.name, email: staff.email, role: 'STAFF' });

    const out = await request(server).post('/api/auth/logout').set('Cookie', cookieHeader(token)).expect(204);
    expect(sessionCookie(out.headers['set-cookie'])).toBe('');
  });

  it('špatné heslo a neznámý e-mail → 401 INVALID_CREDENTIALS', async () => {
    for (const [email, password] of [
      [staff.email, 'spatne'],
      [`nikdo-${runId}@test.pekarna.cz`, staff.password],
    ]) {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', nextIp())
        .send({ email, password })
        .expect(401);
      expect(res.body.code).toBe('INVALID_CREDENTIALS');
    }
  });

  it('po smazání účtu přestane platit i vydaný token', async () => {
    const temp = await makeUser('OWNER', { email: `docasny-${runId}@test.pekarna.cz` });
    await db.user.create({
      data: { email: temp.email, name: temp.name, role: temp.role, passwordHash: temp.passwordHash },
    });
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', nextIp())
      .send({ email: temp.email, password: temp.password })
      .expect(200);
    const cookie = cookieHeader(sessionCookie(res.headers['set-cookie'])!);
    await request(app.getHttpServer()).get('/api/me').set('Cookie', cookie).expect(200);

    await db.user.delete({ where: { email: temp.email } });
    await request(app.getHttpServer()).get('/api/me').set('Cookie', cookie).expect(401);
  });
});
