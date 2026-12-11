import { describe, expect, it } from 'vitest';
import { CODE_ALPHABET, CODE_LENGTH, generateCode, isReservationCode } from './reservation-code.js';

/** Deterministická „náhoda“: vrací zadané hodnoty dokola. */
const sequence = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length] as number;
};

describe('pravidlo 6: kód rezervace', () => {
  it('abeceda neobsahuje zaměnitelné znaky', () => {
    for (const ch of ['0', 'O', 'Q', '1', 'I', 'L', 'S', 'Z', 'B', 'G']) {
      expect(CODE_ALPHABET).not.toContain(ch);
    }
  });

  it('abeceda má 26 různých velkých písmen a číslic', () => {
    expect(CODE_ALPHABET).toHaveLength(26);
    expect(new Set(CODE_ALPHABET).size).toBe(26);
    expect(CODE_ALPHABET).toMatch(/^[2-9A-Z]+$/);
  });

  it('kód má 4 znaky', () => {
    expect(CODE_LENGTH).toBe(4);
    expect(generateCode(sequence(0.5))).toHaveLength(4);
  });

  it('je deterministický pro danou náhodu (krajní hodnoty abecedy)', () => {
    expect(generateCode(sequence(0))).toBe('2222');
    expect(generateCode(sequence(0.999999))).toBe('YYYY');
    const at = (ch: string) => (CODE_ALPHABET.indexOf(ch) + 0.5) / CODE_ALPHABET.length;
    expect(generateCode(sequence(at('K'), at('7'), at('P'), at('2')))).toBe('K7P2');
  });

  it('každý znak abecedy je dosažitelný', () => {
    const seen = new Set<string>();
    for (let i = 0; i < CODE_ALPHABET.length; i++) {
      seen.add(generateCode(sequence((i + 0.5) / CODE_ALPHABET.length)).charAt(0));
    }
    expect(seen.size).toBe(CODE_ALPHABET.length);
  });

  it('s Math.random dává vždy platný kód', () => {
    for (let i = 0; i < 1000; i++) {
      expect(isReservationCode(generateCode(Math.random))).toBe(true);
    }
  });

  it.each([1, -0.1, Number.NaN, 2])('random() mimo [0, 1) (%s) je doménová chyba', (value) => {
    expect(() => generateCode(() => value)).toThrowError(expect.objectContaining({ code: 'INVALID_ARGUMENT' }));
  });

  it('isReservationCode rozpozná tvar kódu', () => {
    expect(isReservationCode('K7P2')).toBe(true);
    expect(isReservationCode('k7p2')).toBe(false);
    expect(isReservationCode('K7P')).toBe(false);
    expect(isReservationCode('K7P22')).toBe(false);
    expect(isReservationCode('K0P2')).toBe(false);
  });
});
