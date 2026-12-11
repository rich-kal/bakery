import { describe, expect, it } from 'vitest';
import { assertCapacity, remaining } from './capacity.js';
import { DomainError } from './errors.js';

describe('pravidlo 2: zbývající kapacita', () => {
  it('bez limitu vrací null', () => {
    expect(remaining(null, 0)).toBeNull();
    expect(remaining(null, 500)).toBeNull();
  });

  it('limit minus objednáno', () => {
    expect(remaining(30, 0)).toBe(30);
    expect(remaining(30, 12)).toBe(18);
    expect(remaining(30, 30)).toBe(0);
  });

  it('nikdy záporné (limit snížený pod objednané)', () => {
    expect(remaining(10, 14)).toBe(0);
  });

  it('limit 0 = nic', () => {
    expect(remaining(0, 0)).toBe(0);
  });

  it.each([
    [10, -1],
    [10, 2.5],
    [-5, 0],
    [1.5, 0],
  ])('neplatný vstup (limit %s, objednáno %s) je doménová chyba', (limit, ordered) => {
    expect(() => remaining(limit, ordered)).toThrowError(expect.objectContaining({ code: 'INVALID_ARGUMENT' }));
  });
});

describe('pravidlo 2: kontrola kapacity před zápisem', () => {
  it('vejde se přesně do limitu', () => {
    expect(() => assertCapacity(30, 25, 5)).not.toThrow();
  });

  it('bez limitu se vejde cokoli', () => {
    expect(() => assertCapacity(null, 1000, 1000)).not.toThrow();
  });

  it('poslední kus navíc vyhodí CAPACITY_EXCEEDED se zbývajícím počtem', () => {
    let error: unknown;
    try {
      assertCapacity(30, 25, 6);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject({ code: 'CAPACITY_EXCEEDED', details: { remaining: 5, requested: 6 } });
  });

  it('neplatný požadovaný počet je doménová chyba', () => {
    expect(() => assertCapacity(30, 0, -1)).toThrowError(expect.objectContaining({ code: 'INVALID_ARGUMENT' }));
  });
});
