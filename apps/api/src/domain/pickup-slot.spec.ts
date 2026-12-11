import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.js';
import { findPickupSlot, parsePickupSlot, parsePickupSlots } from './pickup-slot.js';

describe('parsePickupSlot', () => {
  it('rozloží okno a udělá český popisek bez úvodní nuly s pomlčkou en dash', () => {
    expect(parsePickupSlot('06:30-09:00')).toEqual({
      id: '06:30-09:00',
      from: '06:30',
      to: '09:00',
      label: '6:30–9:00',
    });
    expect(parsePickupSlot('14:00-17:05').label).toBe('14:00–17:05');
    expect(parsePickupSlot('00:00-23:59').label).toBe('0:00–23:59');
  });

  it.each([
    '6:30-9:00',
    '06:30–09:00',
    '06:30 - 09:00',
    '06:30-09:00 ',
    '24:00-25:00',
    '06:60-09:00',
    '09:00-09:00',
    '12:00-09:00',
    '',
    '06:30',
  ])('odmítne „%s“ doménovou chybou', (value) => {
    expect(() => parsePickupSlot(value)).toThrowError(DomainError);
    expect(() => parsePickupSlot(value)).toThrowError(expect.objectContaining({ code: 'INVALID_ARGUMENT' }));
  });
});

describe('parsePickupSlots', () => {
  it('seřadí podle začátku (pak konce), vynechá duplicity a neplatná okna vrátí zvlášť', () => {
    const { slots, invalid } = parsePickupSlots([
      '14:00-17:00',
      '06:30-09:00',
      'nesmysl',
      '09:00-12:00',
      '06:30-08:00',
      '06:30-09:00',
      '10:00-09:00',
    ]);
    expect(slots.map((s) => s.id)).toEqual(['06:30-08:00', '06:30-09:00', '09:00-12:00', '14:00-17:00']);
    expect(invalid).toEqual(['nesmysl', '10:00-09:00']);
  });

  it('prázdné nastavení = žádná okna', () => {
    expect(parsePickupSlots([])).toEqual({ slots: [], invalid: [] });
  });
});

describe('findPickupSlot', () => {
  const configured = ['06:30-09:00', '09:00-12:00', 'rozbité'];

  it('najde okno z nastavení podle id', () => {
    expect(findPickupSlot(configured, '09:00-12:00')).toMatchObject({ from: '09:00', to: '12:00' });
  });

  it.each(['14:00-17:00', 'rozbité', '6:30-9:00', ''])('okno „%s“ pekárna nenabízí → null', (id) => {
    expect(findPickupSlot(configured, id)).toBeNull();
  });
});
