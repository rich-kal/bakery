import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { sameOriginWrites } from './same-origin-writes.js';

const OWN = 'https://pekarna.berich.cz';
const DEV = 'http://localhost:4200';

function run(method: string, headers: Record<string, string>, protocol = 'https', host = 'pekarna.berich.cz') {
  const req = {
    method,
    protocol,
    headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    get: (name: string) => (name.toLowerCase() === 'host' ? host : undefined),
  } as unknown as Request;
  const json = vi.fn();
  const res = { status: vi.fn(() => ({ json })) } as unknown as Response;
  const next = vi.fn() as NextFunction;
  sameOriginWrites([DEV])(req, res, next);
  return { passed: (next as ReturnType<typeof vi.fn>).mock.calls.length === 1, res, json };
}

describe('CSRF: zápisy jen z vlastního webu (Sec-Fetch-Site / Origin)', () => {
  it.each(['GET', 'HEAD', 'OPTIONS'])('%s projde vždy (nic nemění)', (method) => {
    expect(run(method, { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://zly.berich.cz' }).passed).toBe(true);
  });

  it('Sec-Fetch-Site: same-origin projde (prohlížeč, vlastní web)', () => {
    expect(run('POST', { 'Sec-Fetch-Site': 'same-origin', Origin: OWN }).passed).toBe(true);
    expect(run('POST', { 'Sec-Fetch-Site': 'same-origin' }).passed).toBe(true);
  });

  it('sesterská subdoména (same-site) bez povoleného Origin → 403 CROSS_SITE_REQUEST', () => {
    const { passed, res, json } = run('POST', { 'Sec-Fetch-Site': 'same-site', Origin: 'https://journal.berich.cz' });
    expect(passed).toBe(false);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403, code: 'CROSS_SITE_REQUEST' }));
  });

  it.each([
    [{ 'Sec-Fetch-Site': 'cross-site', Origin: 'https://zly.example' }],
    [{ 'Sec-Fetch-Site': 'cross-site' }],
    [{ 'Sec-Fetch-Site': 'same-site' }],
    [{ Origin: 'https://journal.berich.cz' }], // starší prohlížeč bez Sec-Fetch-*
    [{ Origin: 'null' }], // sandboxovaný iframe, data: URL
    [{ Origin: 'http://pekarna.berich.cz' }], // jiné schéma = jiný origin
  ])('cizí původ %j → 403', (headers) => {
    expect(run('POST', headers).passed).toBe(false);
  });

  it.each(['PUT', 'PATCH', 'DELETE'])('%s z cizího webu → 403', (method) => {
    expect(run(method, { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://zly.example' }).passed).toBe(false);
  });

  it('Origin = vlastní origin požadavku (protokol + host za proxy) projde i bez Sec-Fetch-Site', () => {
    expect(run('POST', { Origin: OWN }).passed).toBe(true);
    expect(run('POST', { Origin: 'http://localhost:3200' }, 'http', 'localhost:3200').passed).toBe(true);
  });

  it('Origin z CORS_ORIGINS (Angular dev server) projde i jako same-site', () => {
    expect(run('POST', { 'Sec-Fetch-Site': 'same-site', Origin: DEV }).passed).toBe(true);
  });

  it('bez Sec-Fetch-Site i bez Origin (curl, server) projde: nemá cookie personálu z prohlížeče', () => {
    expect(run('POST', {}).passed).toBe(true);
  });
});
