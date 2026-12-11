import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { nextIp, orderBody, postOrder } from './public-orders.helpers.js';
import { createTestApp } from './test-app.js';

/**
 * Výchozí stav je „vyžaduje přihlášení“; veřejné jsou jen tyto endpointy (kromě všeho pod
 * `/api/public/`). Nový veřejný endpoint mimo `/api/public/` sem patří výslovně.
 */
const PUBLIC_OUTSIDE_PUBLIC_PREFIX = new Set([
  'GET /api/health',
  'GET /api/ready',
  'POST /api/auth/login',
  'POST /api/auth/logout',
]);

const isPublic = (method: string, path: string) =>
  path.startsWith('/api/public/') || PUBLIC_OUTSIDE_PUBLIC_PREFIX.has(`${method} ${path}`);

// Jen jedna aplikace na soubor: nestjs-pino drží logger globálně.
describe('veřejné a neveřejné endpointy (bez cookie)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    // DB není potřeba: veřejné endpointy, které na ni sáhnou, smí skončit chybou, jen ne 401.
    ({ app } = await createTestApp({
      prisma: {
        $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
        user: { findUnique: vi.fn().mockResolvedValue(null) } as never,
      },
    }));
  });

  afterAll(async () => {
    await app.close();
  });

  const server = () => app.getHttpServer();

  it('health, ready a dokumentace fungují bez přihlášení', async () => {
    await request(server()).get('/api/health').expect(200, { status: 'ok' });
    await request(server()).get('/api/ready').expect(200, { status: 'ok' });
    await request(server()).get('/api/docs/').expect(200);
    await request(server()).get('/api/docs-json').expect(200);
  });

  it('POST /api/public/orders bez cookie dojde až na validaci (400, ne 401)', async () => {
    const res = await postOrder(server(), orderBody({ consent: false })).expect(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('katalog a dostupnost bez cookie dojdou až na validaci (400, ne 401)', async () => {
    await request(server()).get('/api/public/catalog').expect(400);
    await request(server()).get('/api/public/availability?from=nesmysl').expect(400);
  });

  it('POST /api/auth/login bez cookie projde guardem (401 INVALID_CREDENTIALS, ne UNAUTHENTICATED)', async () => {
    const res = await request(server())
      .post('/api/auth/login')
      .set('X-Forwarded-For', nextIp())
      .send({ email: 'nikdo@test.pekarna.cz', password: 'x' })
      .expect(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('každý endpoint z OpenAPI: veřejné bez cookie nevrátí 401, ostatní vrátí 401 UNAUTHENTICATED', async () => {
    const doc = (await request(server()).get('/api/docs-json').expect(200)).body as {
      paths: Record<string, Record<string, unknown>>;
    };
    const checked: string[] = [];
    for (const [path, operations] of Object.entries(doc.paths)) {
      for (const method of Object.keys(operations)) {
        const url = path.replace(/\{[^}]+\}/g, 'x');
        const verb = method as 'get' | 'post' | 'put' | 'patch' | 'delete';
        const res = await request(server())[verb](url).set('X-Forwarded-For', nextIp()).send({});
        const label = `${method.toUpperCase()} ${path}`;
        checked.push(label);
        if (isPublic(method.toUpperCase(), path)) {
          expect(res.body?.code, label).not.toBe('UNAUTHENTICATED');
        } else {
          expect({ label, status: res.status, code: res.body?.code }).toEqual({
            label,
            status: 401,
            code: 'UNAUTHENTICATED',
          });
        }
      }
    }
    // Pojistka, že test opravdu prošel obě skupiny.
    expect(checked).toEqual(expect.arrayContaining(['POST /api/public/orders', 'GET /api/health', 'GET /api/me']));
  });
});
