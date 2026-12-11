import { describe, expect, it } from 'vitest';
import { JWT_SECRET_MIN_LENGTH, loadAuthConfig } from './auth-config.js';

describe('loadAuthConfig', () => {
  const secret = 'x'.repeat(JWT_SECRET_MIN_LENGTH);

  it('chybějící JWT_SECRET → start selže', () => {
    expect(() => loadAuthConfig({})).toThrow(/JWT_SECRET/);
  });

  it('JWT_SECRET kratší než 32 znaků → start selže, tajemství není ve zprávě', () => {
    const short = 'kratke-tajemstvi-31-znaku-xxxxx';
    expect(short).toHaveLength(31);
    expect(() => loadAuthConfig({ JWT_SECRET: short })).toThrow(/32/);
    try {
      loadAuthConfig({ JWT_SECRET: short });
    } catch (err) {
      expect((err as Error).message).not.toContain(short);
    }
  });

  it('32 znaků stačí; Secure cookie jen v produkci', () => {
    expect(loadAuthConfig({ JWT_SECRET: secret })).toEqual({ jwtSecret: secret, secureCookie: false });
    expect(loadAuthConfig({ JWT_SECRET: secret, NODE_ENV: 'production' }).secureCookie).toBe(true);
  });
});
