import { describe, expect, it } from 'vitest';
import { canCustomerModify, cutoffInstant } from './cutoff.js';
import { parseCalendarDate as d } from './time.js';

const at = (iso: string) => new Date(iso);

describe('pravidlo 1: uzávěrka D-1 14:00 Europe/Prague', () => {
  const pickup = d('2026-12-12'); // sobota, zimní čas (UTC+1)

  it('cutoffInstant je den předem ve 14:00 pražského času', () => {
    expect(cutoffInstant(pickup, '14:00').toISOString()).toBe('2026-12-11T13:00:00.000Z');
  });

  it('13:59 den předem: ano', () => {
    expect(canCustomerModify(pickup, at('2026-12-11T12:59:00Z'), '14:00')).toBe(true);
    expect(canCustomerModify(pickup, at('2026-12-11T12:59:59.999Z'), '14:00')).toBe(true);
  });

  it('přesně 14:00 den předem: ne', () => {
    expect(canCustomerModify(pickup, at('2026-12-11T13:00:00Z'), '14:00')).toBe(false);
  });

  it('v den vyzvednutí ani po něm: ne', () => {
    expect(canCustomerModify(pickup, at('2026-12-12T07:00:00Z'), '14:00')).toBe(false);
    expect(canCustomerModify(pickup, at('2026-12-13T07:00:00Z'), '14:00')).toBe(false);
  });

  it('několik dní předem: ano', () => {
    expect(canCustomerModify(pickup, at('2026-12-07T10:00:00Z'), '14:00')).toBe(true);
  });

  it('letní čas (UTC+2): uzávěrka 14:00 je 12:00 UTC', () => {
    const summer = d('2026-07-02');
    expect(canCustomerModify(summer, at('2026-07-01T11:59:00Z'), '14:00')).toBe(true);
    expect(canCustomerModify(summer, at('2026-07-01T12:00:00Z'), '14:00')).toBe(false);
    // 13:30 UTC by se zimním posunem ještě vešlo, v létě je to 15:30 Praha
    expect(canCustomerModify(summer, at('2026-07-01T13:30:00Z'), '14:00')).toBe(false);
  });

  it('uzávěrka v den přechodu na letní čas (29. 3.) už počítá s UTC+2', () => {
    const pickupMonday = d('2026-03-30');
    expect(cutoffInstant(pickupMonday, '14:00').toISOString()).toBe('2026-03-29T12:00:00.000Z');
    expect(canCustomerModify(pickupMonday, at('2026-03-29T11:59:00Z'), '14:00')).toBe(true);
    expect(canCustomerModify(pickupMonday, at('2026-03-29T12:30:00Z'), '14:00')).toBe(false);
  });

  it('uzávěrka den před přechodem na letní čas (28. 3.) je ještě UTC+1', () => {
    expect(cutoffInstant(d('2026-03-29'), '14:00').toISOString()).toBe('2026-03-28T13:00:00.000Z');
  });

  it('uzávěrka v den přechodu na zimní čas (25. 10.) už počítá s UTC+1', () => {
    const pickupMonday = d('2026-10-26');
    expect(cutoffInstant(pickupMonday, '14:00').toISOString()).toBe('2026-10-25T13:00:00.000Z');
    // 12:30 UTC = 13:30 Praha: ještě se stihne (s letním posunem by to bylo 14:30)
    expect(canCustomerModify(pickupMonday, at('2026-10-25T12:30:00Z'), '14:00')).toBe(true);
    expect(canCustomerModify(pickupMonday, at('2026-10-25T13:00:00Z'), '14:00')).toBe(false);
  });

  it('uzávěrka „00:00“: objednat jde do půlnoci pražského času na začátku dne D-1', () => {
    // D-1 00:00 Praha = 2026-12-10 23:00 UTC; půlnoc UTC by byla o hodinu později
    expect(cutoffInstant(pickup, '00:00').toISOString()).toBe('2026-12-10T23:00:00.000Z');
    expect(canCustomerModify(pickup, at('2026-12-10T22:59:59Z'), '00:00')).toBe(true);
    expect(canCustomerModify(pickup, at('2026-12-10T23:00:00Z'), '00:00')).toBe(false);
    expect(canCustomerModify(pickup, at('2026-12-10T23:30:00Z'), '00:00')).toBe(false);
  });

  it('jiná nastavená uzávěrka (18:30)', () => {
    expect(canCustomerModify(pickup, at('2026-12-11T17:29:00Z'), '18:30')).toBe(true);
    expect(canCustomerModify(pickup, at('2026-12-11T17:30:00Z'), '18:30')).toBe(false);
  });

  it('personál smí vždy, i po uzávěrce a v den vyzvednutí', () => {
    expect(canCustomerModify(pickup, at('2026-12-11T15:00:00Z'), '14:00', 'staff')).toBe(true);
    expect(canCustomerModify(pickup, at('2026-12-12T09:00:00Z'), '14:00', 'staff')).toBe(true);
    expect(canCustomerModify(pickup, at('2026-12-11T15:00:00Z'), '14:00', 'customer')).toBe(false);
  });

  it('neplatný čas uzávěrky je doménová chyba', () => {
    expect(() => canCustomerModify(pickup, at('2026-12-11T10:00:00Z'), '2 odpoledne')).toThrowError(
      expect.objectContaining({ code: 'INVALID_ARGUMENT' }),
    );
  });
});
