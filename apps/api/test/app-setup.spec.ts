import { Body, Controller, type INestApplication, Post } from '@nestjs/common';
import { IsInt, IsString, Min } from 'class-validator';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Public } from '../src/auth/decorators.js';
import { ALLOWED_ORIGIN, createTestApp, type TestApp } from './test-app.js';

class EchoDto {
  @IsString()
  name!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

// Testovací endpoint jen pro ověření globální ValidationPipe; v aplikaci neexistuje.
@Public()
@Controller('test-echo')
class EchoController {
  @Post()
  echo(@Body() dto: EchoDto): { dto: EchoDto; isDto: boolean } {
    return { dto, isDto: dto instanceof EchoDto };
  }
}

describe('nastavení aplikace', () => {
  let testApp: TestApp;
  let app: INestApplication;

  beforeAll(async () => {
    testApp = await createTestApp({ prisma: { $queryRaw: vi.fn() }, controllers: [EchoController] });
    app = testApp.app;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('ValidationPipe', () => {
    it('platné DTO projde a je transformované na instanci třídy', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/test-echo')
        .send({ name: 'Rohlík', quantity: 3 })
        .expect(201);

      expect(res.body).toEqual({ dto: { name: 'Rohlík', quantity: 3 }, isDto: true });
    });

    it('neznámé pole v DTO vrátí 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/test-echo')
        .send({ name: 'Rohlík', quantity: 3, isAdmin: true })
        .expect(400);

      expect(JSON.stringify(res.body.message)).toContain('isAdmin');
    });

    it('neplatná hodnota vrátí 400', async () => {
      await request(app.getHttpServer()).post('/api/test-echo').send({ name: 'Rohlík', quantity: 0 }).expect(400);
    });
  });

  it('globální prefix /api: bez něj endpoint neexistuje', async () => {
    await request(app.getHttpServer()).get('/health').expect(404);
  });

  it('helmet nastaví bezpečnostní hlavičky', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(200);

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  describe('CORS', () => {
    it('povolí origin z CORS_ORIGINS', async () => {
      const res = await request(app.getHttpServer()).get('/api/health').set('Origin', ALLOWED_ORIGIN).expect(200);

      expect(res.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
    });

    it('cizí origin nepovolí', async () => {
      const res = await request(app.getHttpServer())
        .options('/api/health')
        .set('Origin', 'https://evil.example')
        .set('Access-Control-Request-Method', 'POST');

      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('Swagger', () => {
    it('OpenAPI JSON je na /api/docs-json a obsahuje health endpointy', async () => {
      const res = await request(app.getHttpServer()).get('/api/docs-json').expect(200);

      expect(res.body.openapi).toMatch(/^3\./);
      expect(Object.keys(res.body.paths)).toEqual(expect.arrayContaining(['/api/health', '/api/ready']));
    });

    it('UI je na /api/docs', async () => {
      const res = await request(app.getHttpServer()).get('/api/docs/').expect(200);

      expect(res.text).toContain('swagger');
    });
  });

  describe('logování', () => {
    function requestLog(id: string): Record<string, unknown> | undefined {
      return testApp.logs.find((line) => (line['req'] as { id?: string } | undefined)?.id === id);
    }

    it('převezme korelační ID z x-request-id a vrátí ho v odpovědi i v logu', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/health')
        .set('x-request-id', 'test-korelace-1')
        .expect(200);

      expect(res.headers['x-request-id']).toBe('test-korelace-1');
      expect(requestLog('test-korelace-1')).toBeDefined();
    });

    it('bez x-request-id vygeneruje UUID', async () => {
      const res = await request(app.getHttpServer()).get('/api/health').expect(200);

      const id = res.headers['x-request-id'] as string;
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      expect(requestLog(id)).toBeDefined();
    });

    it('nevalidní x-request-id nahradí vlastním', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/health')
        .set('x-request-id', 'a'.repeat(500))
        .expect(200);

      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('skryje hlavičky authorization a cookie', async () => {
      await request(app.getHttpServer())
        .get('/api/health')
        .set('x-request-id', 'test-redakce')
        .set('Authorization', 'Bearer tajny-token')
        .set('Cookie', 'session=tajna-session')
        .expect(200);

      const line = requestLog('test-redakce');
      expect(line).toBeDefined();
      const serialized = JSON.stringify(line);
      expect(serialized).not.toContain('tajny-token');
      expect(serialized).not.toContain('tajna-session');
      expect((line?.['req'] as { headers: Record<string, string> }).headers['authorization']).toBe('[skryto]');
    });

    it('skryje referer (URL stránky s hledáním nebo tokenem storna) i hledaný text v URL', async () => {
      await request(app.getHttpServer())
        .get('/api/health?q=Nov%C3%A1kov%C3%A1')
        .set('x-request-id', 'test-referer')
        .set('Referer', 'https://pekarna.berich.cz/admin/vydej?q=777123456#Nov%C3%A1kov%C3%A1')
        .expect(200);

      const line = requestLog('test-referer');
      expect(line).toBeDefined();
      const serialized = JSON.stringify(line);
      expect(serialized).not.toContain('777123456');
      expect(serialized).not.toContain('Nov');
      const req = line?.['req'] as { url: string; headers: Record<string, string> };
      expect(req.headers['referer']).toBe('[skryto]');
      expect(req.url).toBe('/api/health?q=[skryto]');
    });
  });
});
