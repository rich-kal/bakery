import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { API_PREFIX } from '../src/app.setup.js';
import { serializeOpenApiDocument } from '../src/openapi/openapi.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './test-app.js';

// Skutečný adaptér obalený spy, aby šlo ověřit, že generování nevytváří spojení do DB.
vi.mock('@prisma/adapter-pg', async (importOriginal) => {
  const original = await importOriginal<typeof import('@prisma/adapter-pg')>();
  return {
    PrismaPg: vi.fn(function (...args: ConstructorParameters<typeof original.PrismaPg>) {
      return new original.PrismaPg(...args);
    }),
  };
});

const committedSpec = fileURLToPath(new URL('../../../libs/api-client/openapi.json', import.meta.url));

/** Stejně jako `npm run api:spec` (src/openapi/generate.ts). */
async function previewApp(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.forRoot(), { preview: true, logger: false, abortOnError: false });
  app.setGlobalPrefix(API_PREFIX);
  return app;
}

describe('OpenAPI dokument (api:spec)', () => {
  const apps: INestApplication[] = [];

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
    vi.unstubAllEnvs();
  });

  it('se vygeneruje bez databáze: v režimu preview nevznikne PrismaService', async () => {
    // Nedostupná adresa: kdyby generování sahalo na DB, test by čekal na timeout nebo spadl.
    vi.stubEnv('DATABASE_URL', 'postgresql://nikdo:nic@127.0.0.1:1/nic?schema=public');
    const app = await previewApp();
    apps.push(app);

    // Preview nevolá konstruktory providerů: adaptér (a tím pool spojení do DB) nevznikne.
    expect(PrismaPg).not.toHaveBeenCalled();
    // Kontrola, že spy opravdu zachytí vytvoření PrismaService (líné spojení, na DB nesahá).
    await new PrismaService().$disconnect();
    expect(PrismaPg).toHaveBeenCalledOnce();
    expect(JSON.parse(serializeOpenApiDocument(app))).toMatchObject({ info: { title: 'Pekárna API' } });
  });

  it('je deterministický (dvě generování dají stejný text)', async () => {
    const first = await previewApp();
    const second = await previewApp();
    apps.push(first, second);

    expect(serializeOpenApiDocument(first)).toBe(serializeOpenApiDocument(second));
  });

  it('odpovídá dokumentu, který API servíruje na /api/docs-json', async () => {
    const preview = await previewApp();
    const { app } = await createTestApp({ prisma: {} });
    apps.push(preview, app);

    const res = await request(app.getHttpServer()).get('/api/docs-json').expect(200);

    expect(res.body).toEqual(JSON.parse(serializeOpenApiDocument(preview)));
  });

  it('health endpointy mají pojmenované operace a typovanou odpověď', async () => {
    const app = await previewApp();
    apps.push(app);
    const doc = JSON.parse(serializeOpenApiDocument(app));

    expect(doc.paths['/api/health'].get.operationId).toBe('getHealth');
    expect(doc.paths['/api/ready'].get.operationId).toBe('getReady');
    expect(doc.paths['/api/health'].get.responses['200'].content['application/json'].schema).toEqual({
      $ref: '#/components/schemas/HealthDto',
    });
    expect(doc.components.schemas.HealthStatus).toEqual({ type: 'string', enum: ['ok'] });
  });

  it('commitnutý libs/api-client/openapi.json je aktuální (jinak `npm run api:spec && npm run api:client`)', async () => {
    const app = await previewApp();
    apps.push(app);

    expect(readFileSync(committedSpec, 'utf8')).toBe(serializeOpenApiDocument(app));
  });
});
