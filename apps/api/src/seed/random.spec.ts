import { describe, expect, it } from 'vitest';
import { mulberry32, Rng } from './random.js';

describe('mulberry32 / Rng', () => {
  it('stejný seed dá stejnou posloupnost z [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const values = Array.from({ length: 1000 }, () => a());
    expect(values).toEqual(Array.from({ length: 1000 }, () => b()));
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
    expect(mulberry32(43)()).not.toBe(values[0]);
  });

  it('int, weighted a shuffle drží rozsah a prvky', () => {
    const rng = new Rng(mulberry32(1));
    const ints = Array.from({ length: 500 }, () => rng.int(2, 4));
    expect(new Set(ints)).toEqual(new Set([2, 3, 4]));
    expect(Array.from({ length: 50 }, () => rng.weighted(['a', 'b'], (x) => (x === 'a' ? 0 : 1)))).not.toContain('a');
    expect(rng.shuffle([1, 2, 3, 4]).sort()).toEqual([1, 2, 3, 4]);
    expect(() => rng.pick([])).toThrow(RangeError);
    expect(() => rng.weighted(['a'], () => 0)).toThrow(RangeError);
  });
});
