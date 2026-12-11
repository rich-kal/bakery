import { describe, expect, it } from 'vitest';
import { formatCzk, isHalere, lineTotal, parseCzk, sumHalere } from './money.js';

/** Nezlomitelná mezera v naformátované částce. */
const NBSP = String.fromCharCode(0xa0);
const s = (text: string): string => text.replace(/ /g, NBSP);

describe('isHalere', () => {
  it('celé nezáporné číslo je platná cena', () => {
    expect(isHalere(0)).toBe(true);
    expect(isHalere(1250)).toBe(true);
  });

  it('desetinné číslo, NaN, nekonečno a ne-číslo nejsou haléře', () => {
    expect(isHalere(12.5)).toBe(false);
    expect(isHalere(Number.NaN)).toBe(false);
    expect(isHalere(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isHalere('1250')).toBe(false);
    expect(isHalere(2 ** 53)).toBe(false);
  });

  it('záporné jen s allowNegative', () => {
    expect(isHalere(-100)).toBe(false);
    expect(isHalere(-100, true)).toBe(true);
  });
});

describe('lineTotal a sumHalere', () => {
  it('spočítá cenu položky a součet objednávky v celých haléřích', () => {
    // 3× rohlík 3,50 Kč + 1× chléb 64,90 Kč
    const total = sumHalere([lineTotal(350, 3), lineTotal(6490, 1)]);
    expect(total).toBe(7540);
    expect(formatCzk(total)).toBe(s('75,40 Kč'));
  });

  it('kde float selže, haléře ne (0,10 + 0,20 = 0,30)', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(sumHalere([10, 20])).toBe(30);
  });

  it('prázdný součet je 0', () => {
    expect(sumHalere([])).toBe(0);
  });

  it('odmítne desetinnou cenu i počet kusů', () => {
    expect(() => lineTotal(12.5, 2)).toThrow(RangeError);
    expect(() => lineTotal(350, 1.5)).toThrow(RangeError);
    expect(() => lineTotal(350, -1)).toThrow(RangeError);
    expect(() => sumHalere([100, 0.5])).toThrow(RangeError);
  });
});

describe('formatCzk', () => {
  it.each([
    [0, '0,00 Kč'],
    [5, '0,05 Kč'],
    [350, '3,50 Kč'],
    [1250, '12,50 Kč'],
    [6490, '64,90 Kč'],
    [125000, '1 250,00 Kč'],
    [123456789, '1 234 567,89 Kč'],
    [-1250, '-12,50 Kč'],
  ])('%i haléřů → %s', (halere, expected) => {
    expect(formatCzk(halere)).toBe(s(expected));
  });

  it('odmítne float', () => {
    expect(() => formatCzk(12.5)).toThrow(RangeError);
  });
});

describe('parseCzk', () => {
  it.each([
    ['12', 1200],
    ['12,5', 1250],
    ['12,50', 1250],
    ['12.50', 1250],
    ['0,05', 5],
    ['3,50 Kč', 350],
    ['1 250,00', 125000],
    [s('1 250,00 Kč'), 125000],
    ['64,-', 6400],
    [' 0 ', 0],
    ['-12,50', -1250],
  ])('„%s“ → %i haléřů', (input, expected) => {
    expect(parseCzk(input)).toBe(expected);
  });

  it.each([[''], ['abc'], ['12,505'], ['12,'], [',50'], ['1,2,3'], ['12 Kč 50'], ['1e3']])('odmítne „%s“', (input) => {
    expect(parseCzk(input)).toBeNull();
  });

  it('formát a parsování jsou inverzní', () => {
    for (const halere of [0, 1, 99, 100, 350, 6490, 125000]) {
      expect(parseCzk(formatCzk(halere))).toBe(halere);
    }
  });
});
