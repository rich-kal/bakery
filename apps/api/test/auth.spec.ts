import { Controller, Get, type INestApplication, UseFilters } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_COOKIE } from '../src/auth/auth-cookie.js';
import type { AuthUser } from '../src/auth/auth-user.js';
import { CurrentUser, Roles } from '../src/auth/decorators.js';
import { OrderErrorFilter } from '../src/orders/order-error.filter.js';
import { authCookieFor, cookieHeader, fakeUserTable, makeUser, sessionCookie, type TestUser } from './auth.helpers.js';
import { nextIp, orderBody, postOrder } from './public-orders.helpers.js';
import { createTestApp } from './test-app.js';

// Skutečný argon2 obalený spy: ověříme, že se heslo ověřuje i u neznámého e-mailu.
vi.mock('argon2', async (importOriginal) => {
  const original = await importOriginal<typeof import('argon2')>();
  return { ...original, verify: vi.fn(original.verify) };
});

// Testovací endpointy jen pro ověření rolí; v aplikaci neexistují.
@Controller('test-roles')
class RolesTestController {
  @Get('any')
  any(@CurrentUser() user: AuthUser) {
    return { role: user.role };
  }

  @Get('owner')
  @Roles('OWNER')
  owner() {
    return { ok: true };
  }

  @Get('staff-or-owner')
  @Roles('OWNER', 'STAFF')
  staffOrOwner() {
    return { ok: true };
  }
}

// Neveřejný controller s filtrem objednávek (jako budoucí objednávky personálu): chyby guardu
// musí projít filtrem beze změny.
@Controller('test-staff-orders')
@UseFilters(OrderErrorFilter)
class StaffOrdersTestController {
  @Get()
  @Roles('OWNER')
  list() {
    return { ok: true };
  }
}

// Jen jedna aplikace na soubor: nestjs-pino drží logger globálně.
describe('přihlášení personálu (bez DB, uživatelé podstrčení)', () => {
  let app: INestApplication;
  let logs: Record<string, unknown>[];
  let owner: TestUser;
  let staff: TestUser;
  const users: TestUser[] = [];

  beforeAll(async () => {
    owner = await makeUser('OWNER');
    staff = await makeUser('STAFF');
    users.push(owner, staff);
    ({ app, logs } = await createTestApp({
      prisma: { user: fakeUserTable(users) as never },
      controllers: [RolesTestController, StaffOrdersTestController],
    }));
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.mocked(argon2.verify).mockClear();
  });

  const server = () => app.getHttpServer();
  const login = (email: string, password: string, ip = nextIp()) =>
    request(server()).post('/api/auth/login').set('X-Forwarded-For', ip).send({ email, password });

  describe('POST /api/auth/login', () => {
    it('správné heslo → 200 s uživatelem a httpOnly cookie (SameSite=Strict, Path=/api, 12 h)', async () => {
      const res = await login(staff.email, staff.password).expect(200);

      expect(res.body).toEqual({ id: staff.id, name: staff.name, email: staff.email, role: 'STAFF' });
      const setCookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
      const line = setCookie.find((c) => c.startsWith(`${AUTH_COOKIE}=`));
      expect(line).toBeDefined();
      expect(line).toMatch(/; HttpOnly/);
      expect(line).toMatch(/; SameSite=Strict/);
      expect(line).toMatch(/; Path=\/api(;|$)/);
      expect(line).toMatch(/; Max-Age=43200/);
      // V testech (NODE_ENV=test) výslovně bez Secure; výchozí Secure viz auth-config.spec.ts.
      expect(line).not.toMatch(/; Secure/);
      expect(res.body).not.toHaveProperty('passwordHash');
    });

    it('e-mail nezáleží na velikosti písmen a mezerách okolo', async () => {
      await login(`  ${owner.email.toUpperCase()} `, owner.password).expect(200);
    });

    it('špatné heslo i neznámý e-mail → stejná 401 INVALID_CREDENTIALS bez cookie', async () => {
      const wrong = await login(staff.email, 'spatne-heslo').expect(401);
      const unknown = await login('nikdo@test.pekarna.cz', staff.password).expect(401);

      expect(wrong.body).toEqual({
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Nesprávný e-mail nebo heslo.',
      });
      expect(unknown.body).toEqual(wrong.body);
      expect(wrong.headers['set-cookie']).toBeUndefined();
      expect(unknown.headers['set-cookie']).toBeUndefined();
    });

    it('neznámý e-mail: heslo se stejně ověří argon2id hashem (stejná doba odezvy)', async () => {
      await login('nikdo@test.pekarna.cz', 'cokoli').expect(401);

      expect(argon2.verify).toHaveBeenCalledOnce();
      const [hashUsed] = vi.mocked(argon2.verify).mock.calls[0]!;
      // Stejné parametry jako skutečné hashe uživatelů (výchozí argon2id).
      expect(hashUsed.replace(/\$[^$]+\$[^$]+$/, '')).toBe(staff.passwordHash.replace(/\$[^$]+\$[^$]+$/, ''));
    });

    it('chybějící nebo neplatné pole → 400 VALIDATION_ERROR', async () => {
      const missing = await request(server())
        .post('/api/auth/login')
        .set('X-Forwarded-For', nextIp())
        .send({ email: staff.email })
        .expect(400);
      expect(missing.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
      expect(missing.body.details.messages.join('\n')).toContain('password');

      const extra = await request(server())
        .post('/api/auth/login')
        .set('X-Forwarded-For', nextIp())
        .send({ email: staff.email, password: staff.password, role: 'OWNER' })
        .expect(400);
      expect(extra.body.code).toBe('VALIDATION_ERROR');
    });

    it('6. pokus za minutu ze stejné IP → 429 TOO_MANY_REQUESTS; jiná IP projde', async () => {
      const ip = '203.0.113.50';
      for (let i = 0; i < 5; i++) await login(staff.email, 'spatne', ip).expect(401);
      const res = await login(staff.email, staff.password, ip).expect(429);
      expect(res.body).toMatchObject({ statusCode: 429, code: 'TOO_MANY_REQUESTS' });
      await login(staff.email, staff.password, '203.0.113.51').expect(200);
    });

    it('limit loginu a limit objednávek mají oddělené čítače', async () => {
      const ip = '203.0.113.60';
      for (let i = 0; i < 5; i++) await login(staff.email, 'spatne', ip).expect(401);
      await login(staff.email, 'spatne', ip).expect(429);
      // Objednávka ze stejné IP na limit loginu nenarazí (spadne až na validaci).
      await postOrder(server(), orderBody({ consent: false }), ip).expect(400);
    });
  });

  describe('GET /api/me', () => {
    it('s cookie z loginu → přihlášený uživatel', async () => {
      const res = await login(owner.email, owner.password).expect(200);
      const token = sessionCookie(res.headers['set-cookie']);
      expect(token).toBeTruthy();

      const me = await request(server()).get('/api/me').set('Cookie', cookieHeader(token!)).expect(200);
      expect(me.body).toEqual({ id: owner.id, name: owner.name, email: owner.email, role: 'OWNER' });
    });

    it('bez cookie → 401 UNAUTHENTICATED', async () => {
      const res = await request(server()).get('/api/me').expect(401);
      expect(res.body).toEqual({ statusCode: 401, code: 'UNAUTHENTICATED', message: 'Přihlaste se prosím.' });
    });

    it('neplatný, cizím klíčem podepsaný, prošlý, nepodepsaný (alg=none) nebo HS384/HS512 token → 401', async () => {
      const foreign = new JwtService({ secret: 'cizi-tajemstvi-cizi-tajemstvi-0123456789' }).sign({ sub: owner.id });
      const expired = app.get(JwtService).sign({ sub: owner.id }, { expiresIn: -10 });
      const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
      const unsigned = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: owner.id })}.`;

      // Stejný klíč, ale jiný algoritmus než HS256: whitelist algoritmů je odmítne.
      const secret = process.env['JWT_SECRET']!;
      const hs384 = new JwtService({ secret }).sign({ sub: owner.id }, { algorithm: 'HS384' });
      const hs512 = new JwtService({ secret }).sign({ sub: owner.id }, { algorithm: 'HS512' });
      // Kontrola testu: stejným klíčem a HS256 token projde.
      const hs256 = new JwtService({ secret }).sign({ sub: owner.id }, { algorithm: 'HS256' });
      await request(server()).get('/api/me').set('Cookie', cookieHeader(hs256)).expect(200);

      for (const token of ['nesmysl', foreign, expired, unsigned, hs384, hs512]) {
        const res = await request(server()).get('/api/me').set('Cookie', cookieHeader(token)).expect(401);
        expect(res.body.code).toBe('UNAUTHENTICATED');
      }
    });

    it('platný token smazaného uživatele → 401', async () => {
      await request(server()).get('/api/me').set('Cookie', authCookieFor(app, 'smazany-uzivatel')).expect(401);
    });
  });

  describe('POST /api/auth/logout', () => {
    it('smaže cookie (stejná Path) a vrátí 204', async () => {
      const res = await request(server())
        .post('/api/auth/logout')
        .set('Cookie', authCookieFor(app, staff.id))
        .expect(204);

      const line = ([] as string[])
        .concat(res.headers['set-cookie'] ?? [])
        .find((c) => c.startsWith(`${AUTH_COOKIE}=`));
      expect(line).toMatch(new RegExp(`^${AUTH_COOKIE}=;`));
      expect(line).toMatch(/; Path=\/api(;|$)/);
      expect(line).toMatch(/Expires=Thu, 01 Jan 1970/);
    });

    it('funguje i bez přihlášení', async () => {
      await request(server()).post('/api/auth/logout').expect(204);
    });
  });

  describe('role (@Roles)', () => {
    const get = (path: string, userId?: string) => {
      const req = request(server()).get(`/api/test-roles/${path}`);
      return userId ? req.set('Cookie', authCookieFor(app, userId)) : req;
    };

    it('endpoint bez @Roles: stačí přihlášení (STAFF i OWNER), nepřihlášený 401', async () => {
      await get('any', staff.id).expect(200, { role: 'STAFF' });
      await get('any', owner.id).expect(200, { role: 'OWNER' });
      await get('any').expect(401);
    });

    it("@Roles('OWNER'): OWNER projde, STAFF 403 FORBIDDEN, nepřihlášený 401", async () => {
      await get('owner', owner.id).expect(200);
      const res = await get('owner', staff.id).expect(403);
      expect(res.body).toEqual({ statusCode: 403, code: 'FORBIDDEN', message: 'K této akci nemáte oprávnění.' });
      await get('owner').expect(401);
    });

    it("@Roles('OWNER', 'STAFF'): projdou obě role", async () => {
      await get('staff-or-owner', owner.id).expect(200);
      await get('staff-or-owner', staff.id).expect(200);
    });

    it('neveřejný controller s OrderErrorFilter: 401 UNAUTHENTICATED a 403 FORBIDDEN beze změny', async () => {
      const anonymous = await request(server()).get('/api/test-staff-orders').expect(401);
      expect(anonymous.body).toEqual({ statusCode: 401, code: 'UNAUTHENTICATED', message: 'Přihlaste se prosím.' });
      const forbidden = await request(server())
        .get('/api/test-staff-orders')
        .set('Cookie', authCookieFor(app, staff.id))
        .expect(403);
      expect(forbidden.body).toEqual({ statusCode: 403, code: 'FORBIDDEN', message: 'K této akci nemáte oprávnění.' });
      await request(server()).get('/api/test-staff-orders').set('Cookie', authCookieFor(app, owner.id)).expect(200);
    });

    it('roli guard čte z DB, ne z tokenu: změna role platí hned', async () => {
      const promoted = await makeUser('STAFF', { id: 'user-povyseny', email: 'povyseny@test.pekarna.cz' });
      users.push(promoted);
      const cookie = authCookieFor(app, promoted.id);
      await request(server()).get('/api/test-roles/owner').set('Cookie', cookie).expect(403);
      promoted.role = 'OWNER';
      await request(server()).get('/api/test-roles/owner').set('Cookie', cookie).expect(200);
    });
  });

  it('hesla ani tokeny se nelogují (login OK i špatný, me, logout)', async () => {
    const firstLog = logs.length;
    const ok = await login(owner.email, owner.password).expect(200);
    const token = sessionCookie(ok.headers['set-cookie'])!;
    await login(owner.email, 'spatne-tajne-heslo-xyz').expect(401);
    await login('neexistujici@test.pekarna.cz', 'jine-tajne-heslo-xyz').expect(401);
    await request(server()).get('/api/me').set('Cookie', cookieHeader(token)).expect(200);
    await request(server()).post('/api/auth/logout').set('Cookie', cookieHeader(token)).expect(204);

    const written = JSON.stringify(logs.slice(firstLog));
    expect(written).toContain('auth.login');
    expect(written).toContain('auth.login_failed');
    for (const secret of [
      owner.password,
      'spatne-tajne-heslo-xyz',
      'jine-tajne-heslo-xyz',
      token,
      owner.passwordHash,
    ]) {
      expect(written).not.toContain(secret);
    }
    // Neúspěšný pokus nerozlišuje důvod a neloguje e-mail.
    expect(written).not.toContain('neexistujici@test.pekarna.cz');
    const failed = logs.slice(firstLog).filter((line) => line['event'] === 'auth.login_failed');
    expect(failed).toHaveLength(2);
    expect(failed[0]!['msg']).toBe(failed[1]!['msg']);
  });
});
