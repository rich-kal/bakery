import { DomainError } from './errors.js';
import { assertPieces } from './quantity.js';

/**
 * Tolerance pro zaokrouhlení nahoru: `100 * 0.07` je v plovoucí čárce 7.000000000000001
 * a prosté `Math.ceil` by dalo 8. Rezerva je v kusech, takže chybu pod miliardtinu kusu
 * bezpečně zahodíme.
 */
const EPSILON = 1e-9;

/** Rezerva na pult: `max(bufferPcs, ceil(ordered * bufferPct))` (pravidlo 5). */
export function bufferFor(ordered: number, bufferPcs: number, bufferPct: number): number {
  assertPieces(ordered, 'ordered');
  assertPieces(bufferPcs, 'bufferPcs');
  if (!Number.isFinite(bufferPct) || bufferPct < 0) {
    throw new DomainError('INVALID_ARGUMENT', `bufferPct musí být nezáporné číslo, je ${bufferPct}.`, { bufferPct });
  }
  const pctPieces = Math.ceil(ordered * bufferPct - EPSILON);
  return Math.max(bufferPcs, pctPieces);
}

/**
 * Pravidlo 5 (plán výroby): `napéct = objednáno + rezerva`. `ordered` je součet kusů
 * v objednávkách ve stavech NEW a PICKED_UP (viz `COUNTED_STATUSES`).
 */
export function toBake(ordered: number, bufferPcs: number, bufferPct: number): number {
  return ordered + bufferFor(ordered, bufferPcs, bufferPct);
}
