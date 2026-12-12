import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Clock } from '../src/common/clock.js';
import { loadTestClockStart, SettableClock, TestClockConfigError } from '../src/common/test-clock.js';
import { createTestApp } from './test-app.js';

describe('loadTestClockStart (pevný čas pro e2e)', () => {
  it('bez TEST_CLOCK_NOW vrátí null (systémový čas)', () => {
    expect(loadTestClockStart({ NODE_ENV: 'production' })).toBeNull();
    expect(loadTestClockStart({ NODE_ENV: 'test', TEST_CLOCK_NOW: '  ' })).toBeNull();
  });

  it('při NODE_ENV=test vrátí zadaný okamžik', () => {
    const start = loadTestClockStart({ NODE_ENV: 'test', TEST_CLOCK_NOW: '2030-03-05T09:00:00+01:00' });
    expect(start?.toISOString()).toBe('2030-03-05T08:00:00.000Z');
  });

  it.each(['production', 'development', undefined])('odmítne TEST_CLOCK_NOW při NODE_ENV=%s', (nodeEnv) => {
    expect(() => loadTestClockStart({ NODE_ENV: nodeEnv, TEST_CLOCK_NOW: '2030-03-05T09:00:00+01:00' })).toThrow(
      TestClockConfigError,
    );
  });

  it.each(['zítra', '2030-03-05', '2030-03-05T09:00:00', '2030-13-05T09:00:00Z'])('odmítne neplatný čas %s', (raw) => {
    expect(() => loadTestClockStart({ NODE_ENV: 'test', TEST_CLOCK_NOW: raw })).toThrow(TestClockConfigError);
  });

  it('SettableClock vrací kopii a jde posunout', () => {
    const clock = new SettableClock(new Date('2030-03-05T08:00:00Z'));
    clock.now().setFullYear(2000);
    expect(clock.now().toISOString()).toBe('2030-03-05T08:00:00.000Z');
    clock.set(new Date('2030-03-06T09:00:00Z'));
    expect(clock.now().toISOString()).toBe('2030-03-06T09:00:00.000Z');
  });
});

describe('PUT /api/test/clock', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
    vi.unstubAllEnvs();
  });

  it('bez TEST_CLOCK_NOW endpoint neexistuje a čas je systémový', async () => {
    ({ app } = await createTestApp());
    await request(app.getHttpServer()).put('/api/test/clock').send({ now: '2030-03-06T10:00:00+01:00' }).expect(404);
    expect(Math.abs(app.get(Clock).now().getTime() - Date.now())).toBeLessThan(5_000);
  });

  it('s TEST_CLOCK_NOW (NODE_ENV=test) posune čas API', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('TEST_CLOCK_NOW', '2030-03-05T09:00:00+01:00');
    ({ app } = await createTestApp());
    expect(app.get(Clock).now().toISOString()).toBe('2030-03-05T08:00:00.000Z');

    const res = await request(app.getHttpServer())
      .put('/api/test/clock')
      .send({ now: '2030-03-06T10:00:00+01:00' })
      .expect(200);

    expect(res.body).toEqual({ now: '2030-03-06T09:00:00.000Z' });
    expect(app.get(Clock).now().toISOString()).toBe('2030-03-06T09:00:00.000Z');
  });

  it('s TEST_CLOCK_NOW odmítne čas bez zóny', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('TEST_CLOCK_NOW', '2030-03-05T09:00:00+01:00');
    ({ app } = await createTestApp());
    await request(app.getHttpServer()).put('/api/test/clock').send({ now: '2030-03-06T10:00:00' }).expect(400);
    expect(app.get(Clock).now().toISOString()).toBe('2030-03-05T08:00:00.000Z');
  });

  it('v produkci s TEST_CLOCK_NOW aplikace nenastartuje', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('TEST_CLOCK_NOW', '2030-03-05T09:00:00+01:00');
    await expect(createTestApp()).rejects.toThrow(TestClockConfigError);
  });
});
