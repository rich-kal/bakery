import { describe, expect, it } from 'vitest';
import { bufferFor, productionLine, toBake } from './production.js';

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

describe('pravidlo 5 pro konkrétní den: rezerva jen v den, kdy se výrobek prodává na pultu', () => {
  const sells = { open: true, onBakeDay: true };

  it('otevřeno a výrobek se peče: rezerva podle výrobku (stejně jako bufferFor/toBake)', () => {
    expect(productionLine(40, 5, 0.2, sells)).toEqual({ buffer: 8, toBake: 48 });
    expect(productionLine(0, 3, 0, sells)).toEqual({ buffer: 3, toBake: 3 });
  });

  it('zavřený den: rezerva 0, napéct = objednáno', () => {
    expect(productionLine(0, 3, 0.1, { open: false, onBakeDay: true })).toEqual({ buffer: 0, toBake: 0 });
    expect(productionLine(12, 3, 0.5, { open: false, onBakeDay: true })).toEqual({ buffer: 0, toBake: 12 });
  });

  it('výrobek se ten den nepeče: rezerva 0, napéct = objednáno', () => {
    expect(productionLine(2, 9, 0.5, { open: true, onBakeDay: false })).toEqual({ buffer: 0, toBake: 2 });
    expect(productionLine(2, 9, 0.5, { open: false, onBakeDay: false })).toEqual({ buffer: 0, toBake: 2 });
  });

  it('neplatné vstupy odmítne i bez rezervy', () => {
    expect(() => productionLine(-1, 0, 0, { open: false, onBakeDay: false })).toThrow();
    expect(() => productionLine(1, 0, -0.1, { open: false, onBakeDay: true })).toThrow();
  });
});
