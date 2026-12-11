import { describe, expect, it } from 'vitest';
import { FixedClock, SystemClock } from './clock.js';

describe('Clock', () => {
  it('SystemClock vrací aktuální čas', () => {
    const before = Date.now();
    const now = new SystemClock().now().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });

  it('FixedClock vrací pořád stejný okamžik a nejde přes něj změnit', () => {
    const clock = new FixedClock(new Date('2030-01-09T09:00:00Z'));
    clock.now().setFullYear(2000);
    expect(clock.now().toISOString()).toBe('2030-01-09T09:00:00.000Z');
  });
});
