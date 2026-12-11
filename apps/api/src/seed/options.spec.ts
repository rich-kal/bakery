import { describe, expect, it } from 'vitest';
import { resolveSeedOptions, SeedConfigError } from './options.js';

const passwords = { SEED_OWNER_PASSWORD: 'owner-secret', SEED_STAFF_PASSWORD: 'staff-secret' };
const fixedNow = () => new Date('2026-12-11T08:00:00Z');

describe('resolveSeedOptions', () => {
  it('vrátí hesla a čas', () => {
    expect(resolveSeedOptions({ ...passwords }, [], fixedNow)).toEqual({
      ownerPassword: 'owner-secret',
      staffPassword: 'staff-secret',
      now: fixedNow(),
    });
  });

  it('bez hesla skončí chybou (výchozí heslo není)', () => {
    expect(() => resolveSeedOptions({ SEED_OWNER_PASSWORD: 'x' }, [])).toThrow(/SEED_STAFF_PASSWORD/);
    expect(() => resolveSeedOptions({ ...passwords, SEED_OWNER_PASSWORD: '  ' }, [])).toThrow(SeedConfigError);
  });

  it('v produkci jen s --force a ne s heslem z .env.example', () => {
    const env = { ...passwords, NODE_ENV: 'production' };
    expect(() => resolveSeedOptions(env, [])).toThrow(/--force/);
    expect(resolveSeedOptions(env, ['--force'], fixedNow).ownerPassword).toBe('owner-secret');
    expect(() => resolveSeedOptions({ ...env, SEED_STAFF_PASSWORD: 'change-me' }, ['--force'])).toThrow(/change-me/);
    // Mimo produkci je hodnota z .env.example pro lokální vývoj v pořádku.
    expect(resolveSeedOptions({ ...passwords, SEED_STAFF_PASSWORD: 'change-me' }, []).staffPassword).toBe('change-me');
  });

  it('--now posune „dnes“, neplatná hodnota je chyba', () => {
    const now = resolveSeedOptions({ ...passwords }, ['--now=2027-01-04T09:00:00+01:00']).now;
    expect(now.toISOString()).toBe('2027-01-04T08:00:00.000Z');
    expect(() => resolveSeedOptions({ ...passwords }, ['--now=zitra'])).toThrow(SeedConfigError);
  });
});
