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

  it('32 znaků stačí', () => {
    expect(loadAuthConfig({ JWT_SECRET: secret, NODE_ENV: 'production' })).toEqual({
      jwtSecret: secret,
      secureCookie: true,
    });
  });

  describe('Secure cookie', () => {
    const secure = (env: NodeJS.ProcessEnv) => loadAuthConfig({ JWT_SECRET: secret, ...env }).secureCookie;

    it('výchozí je Secure: produkce, chybějící i neznámý NODE_ENV', () => {
      expect(secure({ NODE_ENV: 'production' })).toBe(true);
      expect(secure({})).toBe(true);
      expect(secure({ NODE_ENV: 'produciton' })).toBe(true);
      expect(secure({ NODE_ENV: 'staging' })).toBe(true);
    });

    it('vypnutá jen výslovně: NODE_ENV development/test nebo COOKIE_SECURE=false', () => {
      expect(secure({ NODE_ENV: 'development' })).toBe(false);
      expect(secure({ NODE_ENV: 'test' })).toBe(false);
      expect(secure({ NODE_ENV: 'production', COOKIE_SECURE: 'false' })).toBe(false);
    });

    it('COOKIE_SECURE=true má přednost i ve vývoji; jiná hodnota = chyba startu', () => {
      expect(secure({ NODE_ENV: 'development', COOKIE_SECURE: 'true' })).toBe(true);
      expect(secure({ NODE_ENV: 'development', COOKIE_SECURE: '' })).toBe(false);
      expect(() => secure({ COOKIE_SECURE: 'ano' })).toThrow(/COOKIE_SECURE/);
    });
  });
});
