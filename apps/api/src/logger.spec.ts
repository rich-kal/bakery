import { describe, expect, it } from 'vitest';
import type { Options } from 'pino-http';
import { isPinoPrettyAvailable, loggerParams, redactUrl } from './logger.js';

describe('redactUrl: osobní údaje z dotazu do logu nejdou', () => {
  it('URL bez dotazu nechá být', () => {
    expect(redactUrl('/api/pickup')).toBe('/api/pickup');
  });

  it('hledaný text (jméno, telefon) skryje, datum nechá', () => {
    expect(redactUrl('/api/pickup?date=2026-12-11&q=Nov%C3%A1kov%C3%A1')).toBe(
      '/api/pickup?date=2026-12-11&q=[skryto]',
    );
    expect(redactUrl('/api/pickup?q=777+123+456')).toBe('/api/pickup?q=[skryto]');
  });

  it('neznámý parametr je ve výchozím stavu skrytý', () => {
    expect(redactUrl('/api/x?phone=777123456&from=2026-12-01&to=2026-12-07')).toBe(
      '/api/x?phone=[skryto]&from=2026-12-01&to=2026-12-07',
    );
  });
});

describe('loggerParams: bez pino-pretty API nespadne', () => {
  const transportOf = (params: ReturnType<typeof loggerParams>) => (params.pinoHttp as Options).transport;

  it('v produkci loguje JSON (bez transportu)', () => {
    expect(transportOf(loggerParams({ production: true, prettyAvailable: true }))).toBeUndefined();
  });

  it('lokálně s pino-pretty čitelný výstup', () => {
    expect(transportOf(loggerParams({ production: false, prettyAvailable: true }))).toMatchObject({
      target: 'pino-pretty',
    });
  });

  it('lokálně bez pino-pretty (instalace bez dev závislostí) spadne zpět na JSON', () => {
    expect(transportOf(loggerParams({ production: false, prettyAvailable: false }))).toBeUndefined();
  });

  it('isPinoPrettyAvailable: nenalezený modul = false, nalezený = true', () => {
    const missing = () => {
      throw Object.assign(new Error("Cannot find module 'pino-pretty'"), { code: 'MODULE_NOT_FOUND' });
    };
    expect(isPinoPrettyAvailable(missing)).toBe(false);
    expect(isPinoPrettyAvailable(() => '/x/pino-pretty/index.js')).toBe(true);
    // V repozitáři je pino-pretty v devDependencies, výchozí resolver ho najde.
    expect(isPinoPrettyAvailable()).toBe(true);
  });
});
