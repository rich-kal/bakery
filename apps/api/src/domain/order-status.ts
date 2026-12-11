import { DomainError } from './errors.js';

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
