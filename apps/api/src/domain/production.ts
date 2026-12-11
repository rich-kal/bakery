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

/** Řádek plánu výroby pro jeden výrobek a den. */
export interface ProductionLine {
  /** Rezerva na pult v kusech. */
  buffer: number;
  /** Napéct: objednáno + rezerva. */
  toBake: number;
}

/**
 * Pravidlo 5 pro konkrétní den: rezerva na pult se peče jen tehdy, když se ten den na pultu
 * prodává, tedy pekárna má otevřeno (`open`) a výrobek se ten den podle sortimentu peče
 * (`onBakeDay`). V zavřený den nebo u výrobku mimo jeho dny pečení (objednávky zapsané personálem,
 * vyřazený výrobek) je rezerva 0 a napéct = objednáno.
 */
export function productionLine(
  ordered: number,
  bufferPcs: number,
  bufferPct: number,
  day: { open: boolean; onBakeDay: boolean },
): ProductionLine {
  const buffer = bufferFor(ordered, bufferPcs, bufferPct);
  if (!day.open || !day.onBakeDay) return { buffer: 0, toBake: ordered };
  return { buffer, toBake: toBake(ordered, bufferPcs, bufferPct) };
}
