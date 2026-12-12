import { describe, expect, it } from 'vitest';
import { redactUrl } from './logger.js';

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
