/**
 * Deterministická náhoda pro seed: stejný `seed` → stejná posloupnost čísel na každém stroji.
 * Jen pro demo data, ne pro nic bezpečnostního (tokeny se generují z `crypto`).
 */

/** Rozhraní `Math.random`: číslo z intervalu [0, 1). */
export type RandomFn = () => number;

/** PRNG mulberry32 (32bitový stav, dostatečně rovnoměrný pro demo data). */
export function mulberry32(seed: number): RandomFn {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pomocné funkce nad `RandomFn`. */
export class Rng {
  constructor(readonly next: RandomFn) {}

  /** Celé číslo z intervalu [min, max] včetně. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** `true` s pravděpodobností `p`. */
  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('pick() z prázdného pole');
    return items[Math.floor(this.next() * items.length)] as T;
  }

  /** Vybere prvek podle vah (váha <= 0 = nikdy). */
  weighted<T>(items: readonly T[], weight: (item: T) => number): T {
    const total = items.reduce((sum, item) => sum + Math.max(0, weight(item)), 0);
    if (total <= 0) throw new RangeError('weighted() bez kladné váhy');
    let r = this.next() * total;
    for (const item of items) {
      r -= Math.max(0, weight(item));
      if (r < 0) return item;
    }
    return items[items.length - 1] as T;
  }

  /** Nová zamíchaná kopie pole (Fisher–Yates). */
  shuffle<T>(items: readonly T[]): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
    }
    return copy;
  }
}
