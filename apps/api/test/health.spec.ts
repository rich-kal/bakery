import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestApp } from './test-app.js';

describe('health a readiness', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
    vi.unstubAllEnvs();
  });

  it('GET /api/health vrátí 200 bez dotazu do DB', async () => {
    const queryRaw = vi.fn();
    ({ app } = await createTestApp({ prisma: { $queryRaw: queryRaw } }));

    const res = await request(app.getHttpServer()).get('/api/health').expect(200);

    expect(res.body).toEqual({ status: 'ok' });
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('GET /api/ready vrátí 200, když DB odpoví na SELECT 1', async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ '?column?': 1 }]);
    ({ app } = await createTestApp({ prisma: { $queryRaw: queryRaw } }));

    const res = await request(app.getHttpServer()).get('/api/ready').expect(200);

    expect(res.body).toEqual({ status: 'ok' });
    expect(queryRaw).toHaveBeenCalledOnce();
  });

  it('GET /api/ready vrátí 503, když DB dotaz selže', async () => {
    const queryRaw = vi.fn().mockRejectedValue(new Error('connection refused'));
    ({ app } = await createTestApp({ prisma: { $queryRaw: queryRaw } }));

    await request(app.getHttpServer()).get('/api/ready').expect(503);
  });

  it('GET /api/ready vrátí 503 se skutečnou PrismaService a nedostupnou DB', async () => {
    // Port 1 nikdo neposlouchá: spojení selže hned, bez čekání na timeout.
    vi.stubEnv('DATABASE_URL', 'postgresql://nikdo:nic@127.0.0.1:1/nic?schema=public');
    ({ app } = await createTestApp());

    await request(app.getHttpServer()).get('/api/ready').expect(503);
    // Liveness na DB nezávisí.
    await request(app.getHttpServer()).get('/api/health').expect(200);
  });

  // Běží, když je k dispozici databáze (CI: služba Postgres 17; lokálně DATABASE_URL v prostředí).
  it.runIf(process.env['DATABASE_URL'])('GET /api/ready vrátí 200 se skutečnou DB', async () => {
    ({ app } = await createTestApp());

    await request(app.getHttpServer()).get('/api/ready').expect(200, { status: 'ok' });
  });
});
