import { describe, expect, it } from 'vitest';
import { PROCESS_TIME_ZONES, useProcessTimeZone } from '../../test/process-tz.js';
import { parseCalendarDate as d } from '../domain/index.js';
import { OrderError } from './order-error.js';
import { assertDayOrderable, assertProductsAvailable, type NewOrder, prepareOrder } from './order-input.js';
import type { OrderingSettingsSnapshot } from './ordering-settings.js';

const input = (overrides: Partial<NewOrder> = {}): NewOrder => ({
  pickupDate: '2026-12-12',
  pickupSlot: '06:30-09:00',
  items: [{ productId: 'b', quantity: 2 }],
  customerName: '  Jana Nováková ',
  phone: '777 123 456',
  ...overrides,
});

function errorOf(fn: () => unknown): OrderError {
  try {
    fn();
  } catch (error) {
    if (error instanceof OrderError) return error;
    throw error;
  }
  throw new Error('čekal jsem OrderError');
}

describe('prepareOrder: normalizace a kontroly bez DB', () => {
  it('normalizuje telefon na +420…, ořízne jméno, prázdný e-mail a poznámku převede na null', () => {
    const order = prepareOrder(input({ email: '  ', note: '' }));
    expect(order).toMatchObject({
      pickupDate: '2026-12-12',
      phone: '+420777123456',
      customerName: 'Jana Nováková',
      email: null,
      note: null,
    });
  });

  it('e-mail malými písmeny, poznámka oříznutá', () => {
    expect(prepareOrder(input({ email: ' Jana@Example.CZ ', note: ' bez sezamu ' }))).toMatchObject({
      email: 'jana@example.cz',
      note: 'bez sezamu',
    });
  });

  it('položky seřadí podle productId (stejné pořadí jako zámky)', () => {
    const order = prepareOrder(
      input({
        items: [
          { productId: 'c', quantity: 1 },
          { productId: 'a', quantity: 2 },
          { productId: 'b', quantity: 3 },
        ],
      }),
    );
    expect(order.items.map((i) => i.productId)).toEqual(['a', 'b', 'c']);
  });

  it.each(['12345', '+421777123456', '077123456', 'abc'])('neplatný telefon %s → INVALID_PHONE (400)', (phone) => {
    const error = errorOf(() => prepareOrder(input({ phone })));
    expect(error.code).toBe('INVALID_PHONE');
    expect(error.status).toBe(400);
  });

  it.each(['2026-02-30', '12.12.2026', ''])('neplatné datum %s → INVALID_DATE', (pickupDate) => {
    expect(errorOf(() => prepareOrder(input({ pickupDate }))).code).toBe('INVALID_DATE');
  });

  it('bez položek → NO_ITEMS', () => {
    expect(errorOf(() => prepareOrder(input({ items: [] }))).code).toBe('NO_ITEMS');
  });

  it('stejný výrobek dvakrát → DUPLICATE_PRODUCT', () => {
    const error = errorOf(() =>
      prepareOrder(
        input({
          items: [
            { productId: 'a', quantity: 1 },
            { productId: 'a', quantity: 1 },
          ],
        }),
      ),
    );
    expect(error).toMatchObject({ code: 'DUPLICATE_PRODUCT', details: { productId: 'a' } });
  });

  it.each([0, 51, 1.5, -1])('počet kusů %s mimo 1–50 → INVALID_QUANTITY', (quantity) => {
    expect(errorOf(() => prepareOrder(input({ items: [{ productId: 'a', quantity }] }))).code).toBe('INVALID_QUANTITY');
  });

  it('hranice 1 a 50 kusů projdou', () => {
    expect(() =>
      prepareOrder(
        input({
          items: [
            { productId: 'a', quantity: 1 },
            { productId: 'b', quantity: 50 },
          ],
        }),
      ),
    ).not.toThrow();
  });
});

const settings: OrderingSettingsSnapshot = {
  rules: { cutoffTime: '14:00', daysAhead: 7, openDays: [1, 2, 3, 4, 5, 6] },
  pickupSlots: ['06:30-09:00', '09:00-12:00'],
  closedDays: [],
};

describe.each(PROCESS_TIME_ZONES)('assertDayOrderable: pravidla 1 a 3 pro den (TZ procesu %s)', (tz) => {
  useProcessTimeZone(tz);

  // Pá 11. 12. 2026 10:00 Praha; zítra je sobota (otevřeno).
  const beforeCutoff = new Date('2026-12-11T09:00:00Z');
  const afterCutoff = new Date('2026-12-11T13:00:00Z'); // přesně 14:00 Praha

  it('zítřek před uzávěrkou projde', () => {
    expect(() =>
      assertDayOrderable(
        { pickupDate: d('2026-12-12'), pickupSlot: '06:30-09:00' },
        settings,
        beforeCutoff,
        'customer',
      ),
    ).not.toThrow();
  });

  it('neznámé výdejní okno → UNKNOWN_SLOT (400)', () => {
    const error = errorOf(() =>
      assertDayOrderable(
        { pickupDate: d('2026-12-12'), pickupSlot: '12:00-13:00' },
        settings,
        beforeCutoff,
        'customer',
      ),
    );
    expect(error).toMatchObject({ code: 'UNKNOWN_SLOT', status: 400 });
  });

  it('zákazník po uzávěrce → DAY_NOT_ORDERABLE (409) s důvodem AFTER_CUTOFF', () => {
    const error = errorOf(() =>
      assertDayOrderable({ pickupDate: d('2026-12-12'), pickupSlot: '06:30-09:00' }, settings, afterCutoff, 'customer'),
    );
    expect(error).toMatchObject({ code: 'DAY_NOT_ORDERABLE', status: 409, details: { reason: 'AFTER_CUTOFF' } });
  });

  it('personál po uzávěrce i na dnešek projde', () => {
    const slot = { pickupSlot: '06:30-09:00' };
    expect(() =>
      assertDayOrderable({ pickupDate: d('2026-12-12'), ...slot }, settings, afterCutoff, 'staff'),
    ).not.toThrow();
    expect(() =>
      assertDayOrderable({ pickupDate: d('2026-12-11'), ...slot }, settings, afterCutoff, 'staff'),
    ).not.toThrow();
  });

  it('zavřený den a neděle → DAY_NOT_ORDERABLE', () => {
    const closed = { ...settings, closedDays: [d('2026-12-14')] };
    expect(
      errorOf(() =>
        assertDayOrderable(
          { pickupDate: d('2026-12-14'), pickupSlot: '06:30-09:00' },
          closed,
          beforeCutoff,
          'customer',
        ),
      ).details,
    ).toEqual({ reason: 'CLOSED_DAY' });
    expect(
      errorOf(() =>
        assertDayOrderable({ pickupDate: d('2026-12-13'), pickupSlot: '06:30-09:00' }, settings, beforeCutoff, 'staff'),
      ).details,
    ).toEqual({ reason: 'NOT_OPEN_WEEKDAY' });
  });
});

describe('assertProductsAvailable: pravidlo 3 pro výrobky', () => {
  const vanocka = { id: 'vanocka', active: true, bakeDays: [5, 6] };
  const rohlik = { id: 'rohlik', active: true, bakeDays: [1, 2, 3, 4, 5, 6] };
  const stary = { id: 'stary', active: false, bakeDays: [1, 2, 3, 4, 5, 6, 7] };

  it('dostupné výrobky vrátí podle id', () => {
    const byId = assertProductsAvailable(['rohlik', 'vanocka'], [rohlik, vanocka], d('2026-12-12'));
    expect(byId.get('vanocka')).toBe(vanocka);
  });

  it('nepeče se ten den → PRODUCT_NOT_AVAILABLE s productId', () => {
    const error = errorOf(() => assertProductsAvailable(['rohlik', 'vanocka'], [rohlik, vanocka], d('2026-12-14')));
    expect(error).toMatchObject({ code: 'PRODUCT_NOT_AVAILABLE', status: 409, details: { productId: 'vanocka' } });
  });

  it('neaktivní nebo neexistující výrobek → PRODUCT_NOT_AVAILABLE', () => {
    expect(errorOf(() => assertProductsAvailable(['stary'], [stary], d('2026-12-12'))).code).toBe(
      'PRODUCT_NOT_AVAILABLE',
    );
    expect(errorOf(() => assertProductsAvailable(['nic'], [], d('2026-12-12'))).details).toEqual({ productId: 'nic' });
  });
});
