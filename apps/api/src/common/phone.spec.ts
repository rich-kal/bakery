import { describe, expect, it } from 'vitest';
import { formatPhone, normalizePhone } from './phone.js';

describe('normalizePhone', () => {
  it.each([
    ['777 123 456'],
    ['777123456'],
    ['+420 777 123 456'],
    ['+420777123456'],
    ['00420777123456'],
    ['00420 777 123 456'],
    ['420777123456'],
    ['777-123-456'],
    ['(+420) 777.123.456'],
    ['  777 123 456  '],
  ])('%s → +420777123456', (input) => {
    expect(normalizePhone(input)).toBe('+420777123456');
  });

  it('pevná linka začínající 2 je platná', () => {
    expect(normalizePhone('224 123 456')).toBe('+420224123456');
  });

  it.each([
    [''],
    ['   '],
    ['77712345'], // 8 číslic
    ['7771234567'], // 10 číslic
    ['+420 77712345'],
    ['+421 777 123 456'], // Slovensko
    ['+49 30 1234567'],
    ['0042177712345'],
    ['077 712 345'], // začíná 0
    ['177 712 345'], // začíná 1
    ['777 12a 456'],
    ['+420+777123456'],
    ['++420777123456'],
    ['4207771234567'],
  ])('odmítne „%s“', (input) => {
    expect(normalizePhone(input)).toBeNull();
  });
});

describe('formatPhone', () => {
  it('rozdělí normalizované číslo do trojic', () => {
    expect(formatPhone('+420777123456')).toBe('+420 777 123 456');
  });

  it('nenormalizované číslo vrátí beze změny', () => {
    expect(formatPhone('777123456')).toBe('777123456');
  });
});
