import { DomainError } from './errors.js';
import { pragueDate } from './time.js';

/** Stavy objednávky (pravidlo 4). Odpovídá Prisma enumu `OrderStatus`. */
export const ORDER_STATUSES = ['NEW', 'PICKED_UP', 'NO_SHOW', 'CANCELLED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Stavy, které blokují kapacitu a počítají se do plánu výroby (pravidla 2 a 5). */
export const COUNTED_STATUSES: readonly OrderStatus[] = ['NEW', 'PICKED_UP'];

const ALLOWED: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  NEW: ['PICKED_UP', 'NO_SHOW', 'CANCELLED'],
  PICKED_UP: [],
  NO_SHOW: [],
  CANCELLED: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED[from].includes(to);
}

/**
 * Pravidlo 4: jediné povolené přechody jsou `NEW → PICKED_UP | NO_SHOW | CANCELLED`.
 * Vrátí cílový stav, jinak vyhodí `DomainError('INVALID_TRANSITION')`.
 */
export function transition(from: OrderStatus, to: OrderStatus): OrderStatus {
  if (!canTransition(from, to)) {
    throw new DomainError('INVALID_TRANSITION', `Objednávku nelze převést ze stavu ${from} do ${to}.`, { from, to });
  }
  return to;
}

/** Počítá se objednávka v tomto stavu do kapacity a plánu výroby? */
export function isCounted(status: OrderStatus): boolean {
  return COUNTED_STATUSES.includes(status);
}

/**
 * Oprava omylu u pultu: vrátí vyzvednutou objednávku zpět na `NEW` (`PICKED_UP → NEW`).
 *
 * Není to přechod životního cyklu (pravidlo 4 ho nezná a `transition` ho dál zakazuje), ale
 * výjimka jen pro personál: prodavačka klepla na „Vyzvednuto“ u špatné objednávky. Proto
 * platí jen týž den v Praze, kdy se vyzvednutí zapsalo; později je to už úprava historie
 * (plán výroby počítá vyzvednuté kusy do historie dnů v týdnu) a patří do úpravy objednávky.
 * Kusy se do kapacity počítají v `NEW` i `PICKED_UP` stejně, kapacitu oprava nemění.
 *
 * Vrátí `NEW`, jinak vyhodí `DomainError('INVALID_TRANSITION')` s `details.reason`:
 * `NOT_PICKED_UP` (jiný stav než `PICKED_UP`) nebo `NOT_SAME_DAY`.
 */
export function undoPickup(from: OrderStatus, pickedUpAt: Date | null, now: Date): OrderStatus {
  if (from !== 'PICKED_UP') {
    throw new DomainError('INVALID_TRANSITION', `Vyzvednutí nejde vrátit, objednávka je ve stavu ${from}.`, {
      from,
      to: 'NEW',
      reason: 'NOT_PICKED_UP',
    });
  }
  if (pickedUpAt === null || pragueDate(pickedUpAt) !== pragueDate(now)) {
    throw new DomainError('INVALID_TRANSITION', 'Vyzvednutí jde vrátit jen v den, kdy se zapsalo.', {
      from,
      to: 'NEW',
      reason: 'NOT_SAME_DAY',
    });
  }
  return 'NEW';
}
