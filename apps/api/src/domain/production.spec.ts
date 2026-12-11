import { describe, expect, it } from 'vitest';
import { bufferFor, toBake } from './production.js';

describe('pravidlo 5: napéct = objednáno + max(rezervaKs, ceil(objednáno * rezervaPct))', () => {
  it('nic objednáno: napéct jen pevnou rezervu', () => {
    expect(toBake(0, 0, 0)).toBe(0);
    expect(toBake(0, 5, 0.1)).toBe(5);
    expect(toBake(0, 0, 0.2)).toBe(0);
  });

  it('jen kusy', () => {
    expect(toBake(40, 5, 0)).toBe(45);
  });

  it('jen procenta', () => {
    expect(toBake(40, 0, 0.1)).toBe(44);
  });

  it('bere větší z obou rezerv', () => {
    expect(toBake(40, 5, 0.2)).toBe(48); // 8 > 5
    expect(toBake(20, 5, 0.1)).toBe(25); // 5 > 2
    expect(toBake(50, 5, 0.1)).toBe(55); // remíza
  });

  it('procenta se zaokrouhlují nahoru', () => {
    expect(bufferFor(3, 0, 0.1)).toBe(1); // 0.3 → 1
    expect(bufferFor(11, 0, 0.1)).toBe(2); // 1.1 → 2
    expect(toBake(7, 0, 0.15)).toBe(9); // 1.05 → 2
  });

  it('nepřesnost plovoucí čárky nepřidá kus navíc', () => {
    expect(bufferFor(10, 0, 0.1)).toBe(1);
    expect(bufferFor(100, 0, 0.07)).toBe(7); // 7.000000000000001
    expect(bufferFor(50, 0, 0.14)).toBe(7); // 7.000000000000001
    expect(bufferFor(100, 0, 0.29)).toBe(29); // 28.999999999999996
    expect(toBake(100, 0, 0.07)).toBe(107);
  });

  it('rezerva nad 100 % funguje (např. jistota na pultu)', () => {
    expect(toBake(4, 0, 1.5)).toBe(10);
  });

  it.each([
    [-1, 0, 0],
    [1.5, 0, 0],
    [10, -1, 0],
    [10, 0.5, 0],
    [10, 0, -0.1],
    [10, 0, Number.NaN],
    [10, 0, Number.POSITIVE_INFINITY],
  ])('neplatný vstup (%s, %s, %s) je doménová chyba', (ordered, pcs, pct) => {
    expect(() => toBake(ordered, pcs, pct)).toThrowError(expect.objectContaining({ code: 'INVALID_ARGUMENT' }));
  });
});
