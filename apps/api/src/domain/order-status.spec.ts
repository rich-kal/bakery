import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.js';
import { canTransition, isCounted, ORDER_STATUSES, type OrderStatus, transition, undoPickup } from './order-status.js';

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

describe('oprava vyzvednutí u pultu (undoPickup, výjimka z pravidla 4 jen pro personál)', () => {
  // Zimní čas: Praha = UTC+1. Vyzvednuto v pátek 11. 12. 2026 v 8:15 Praha.
  const pickedUpAt = new Date('2026-12-11T07:15:00Z');

  it('PICKED_UP → NEW týž den v Praze, i těsně před půlnocí', () => {
    expect(undoPickup('PICKED_UP', pickedUpAt, new Date('2026-12-11T07:16:00Z'))).toBe('NEW');
    expect(undoPickup('PICKED_UP', pickedUpAt, new Date('2026-12-11T22:59:59Z'))).toBe('NEW'); // 23:59:59 Praha
  });

  it('druhý den v Praze už ne (00:00 Praha je 23:00 UTC předchozího dne)', () => {
    expect(() => undoPickup('PICKED_UP', pickedUpAt, new Date('2026-12-11T23:00:00Z'))).toThrow(
      expect.objectContaining({
        code: 'INVALID_TRANSITION',
        details: expect.objectContaining({ reason: 'NOT_SAME_DAY' }),
      }),
    );
  });

  it('bez času vyzvednutí nejde ověřit „týž den“ → odmítne', () => {
    expect(() => undoPickup('PICKED_UP', null, pickedUpAt)).toThrow(
      expect.objectContaining({ details: expect.objectContaining({ reason: 'NOT_SAME_DAY' }) }),
    );
  });

  it.each(['NEW', 'NO_SHOW', 'CANCELLED'] as const)('%s → NEW odmítne (NOT_PICKED_UP)', (from) => {
    let error: unknown;
    try {
      undoPickup(from, pickedUpAt, pickedUpAt);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject({ code: 'INVALID_TRANSITION', details: { from, to: 'NEW', reason: 'NOT_PICKED_UP' } });
  });

  it('obecný přechod PICKED_UP → NEW zůstává zakázaný', () => {
    expect(canTransition('PICKED_UP', 'NEW')).toBe(false);
  });
});
