import { describe, expect, it } from 'vitest';
import { isReservationCode } from '../domain/index.js';
import { cryptoRandom, OrderSecrets } from './order-secrets.js';

describe('náhodné hodnoty objednávky', () => {
  const secrets = new OrderSecrets();

  it('cancelToken má 256 bitů, je URL-safe a pokaždé jiný', () => {
    const tokens = new Set(Array.from({ length: 200 }, () => secrets.cancelToken()));
    expect(tokens.size).toBe(200);
    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    }
  });

  it('kód rezervace odpovídá pravidlu 6', () => {
    for (let i = 0; i < 200; i++) expect(isReservationCode(secrets.reservationCode())).toBe(true);
  });

  it('cryptoRandom vrací čísla z [0, 1)', () => {
    for (let i = 0; i < 1000; i++) {
      const r = cryptoRandom();
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(1);
    }
  });
});
