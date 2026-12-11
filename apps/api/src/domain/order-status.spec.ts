import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.js';
import { canTransition, isCounted, ORDER_STATUSES, type OrderStatus, transition } from './order-status.js';

const allowed: ReadonlyArray<[OrderStatus, OrderStatus]> = [
  ['NEW', 'PICKED_UP'],
  ['NEW', 'NO_SHOW'],
  ['NEW', 'CANCELLED'],
];

const all = ORDER_STATUSES.flatMap((from) => ORDER_STATUSES.map((to) => [from, to] as [OrderStatus, OrderStatus]));
const forbidden = all.filter(([f, t]) => !allowed.some(([af, at]) => af === f && at === t));

describe('pravidlo 4: přechody stavů objednávky', () => {
  it.each(allowed)('%s → %s je povolený', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
    expect(transition(from, to)).toBe(to);
  });

  it('zakázaných přechodů je 13 (16 dvojic minus 3 povolené)', () => {
    expect(forbidden).toHaveLength(13);
  });

  it.each(forbidden)('%s → %s vyhodí INVALID_TRANSITION', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
    let error: unknown;
    try {
      transition(from, to);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject({ code: 'INVALID_TRANSITION', details: { from, to } });
  });

  it('stav CONFIRMED neexistuje (rozhodnutí vlastníka, #15)', () => {
    expect(ORDER_STATUSES).toEqual(['NEW', 'PICKED_UP', 'NO_SHOW', 'CANCELLED']);
  });

  it('do kapacity a plánu se počítá jen NEW a PICKED_UP', () => {
    expect(ORDER_STATUSES.filter(isCounted)).toEqual(['NEW', 'PICKED_UP']);
  });
});
