import { DomainError } from './errors.js';
import { assertPieces } from './quantity.js';

/**
 * Pravidlo 2 (kapacita): kolik kusů výrobku na den ještě zbývá. `null` = bez limitu.
 * `ordered` je součet kusů v objednávkách ve stavech NEW a PICKED_UP.
 * Nikdy nevrátí záporné číslo (limit mohl majitel snížit pod už objednané množství).
 */
export function remaining(dailyLimit: number | null, ordered: number): number | null {
  assertPieces(ordered, 'ordered');
  if (dailyLimit === null) return null;
  assertPieces(dailyLimit, 'dailyLimit');
  return Math.max(0, dailyLimit - ordered);
}

/**
 * Ověří, že se `requested` kusů vejde do limitu, jinak `DomainError('CAPACITY_EXCEEDED')`.
 * Volá se uvnitř DB transakce se zámkem (2.5), `ordered` musí být načtené v ní.
 */
export function assertCapacity(dailyLimit: number | null, ordered: number, requested: number): void {
  assertPieces(requested, 'requested');
  const left = remaining(dailyLimit, ordered);
  if (left !== null && requested > left) {
    throw new DomainError('CAPACITY_EXCEEDED', `Zbývá jen ${left} ks, požadováno ${requested} ks.`, {
      remaining: left,
      requested,
    });
  }
}
