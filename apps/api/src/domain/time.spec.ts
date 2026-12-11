import { afterEach, describe, expect, it } from 'vitest';
import { processOffsets, restoreProcessTimeZone } from '../../test/process-tz.js';
import { DomainError } from './errors.js';
import {
  addDays,
  diffDays,
  fromDbDate,
  isoWeekday,
  parseCalendarDate,
  parseTimeOfDay,
  pragueDate,
  pragueInstant,
  toDbDate,
} from './time.js';

const d = parseCalendarDate;

describe('parseCalendarDate', () => {
  it('přijme platné datum včetně přestupného dne', () => {
    expect(d('2026-12-11')).toBe('2026-12-11');
    expect(d('2028-02-29')).toBe('2028-02-29');
  });

  it.each(['2026-02-30', '2027-02-29', '2026-13-01', '2026-00-10', '2026-2-3', '2026-12-11T00:00', '', 'zítra'])(
    'odmítne „%s“ doménovou chybou',
    (value) => {
      expect(() => d(value)).toThrowError(DomainError);
      expect(() => d(value)).toThrowError(expect.objectContaining({ code: 'INVALID_ARGUMENT' }));
    },
  );
});

describe('parseTimeOfDay', () => {
  it('rozloží HH:MM', () => {
    expect(parseTimeOfDay('00:00')).toEqual({ hours: 0, minutes: 0 });
    expect(parseTimeOfDay('14:00')).toEqual({ hours: 14, minutes: 0 });
    expect(parseTimeOfDay('23:59')).toEqual({ hours: 23, minutes: 59 });
  });

  it.each(['24:00', '7:00', '14:60', '14.00', '1400', ''])('odmítne „%s“', (value) => {
    expect(() => parseTimeOfDay(value)).toThrowError(expect.objectContaining({ code: 'INVALID_ARGUMENT' }));
  });
});

describe('kalendářní aritmetika', () => {
  it('addDays přes konec měsíce, roku a přes přechody času', () => {
    expect(addDays(d('2026-12-31'), 1)).toBe('2027-01-01');
    expect(addDays(d('2026-03-01'), -1)).toBe('2026-02-28');
    expect(addDays(d('2026-03-28'), 1)).toBe('2026-03-29'); // noc na letní čas
    expect(addDays(d('2026-03-29'), 1)).toBe('2026-03-30');
    expect(addDays(d('2026-10-25'), -1)).toBe('2026-10-24'); // noc na zimní čas
    expect(addDays(d('2026-12-11'), 7)).toBe('2026-12-18');
    expect(addDays(d('2026-12-11'), 0)).toBe('2026-12-11');
  });

  it('diffDays počítá kalendářní dny i přes přechod času', () => {
    expect(diffDays(d('2026-03-30'), d('2026-03-28'))).toBe(2);
    expect(diffDays(d('2026-10-24'), d('2026-10-26'))).toBe(-2);
    expect(diffDays(d('2027-01-01'), d('2026-12-25'))).toBe(7);
  });

  it('isoWeekday: 1 = pondělí … 7 = neděle', () => {
    expect(isoWeekday(d('2026-12-07'))).toBe(1);
    expect(isoWeekday(d('2026-12-11'))).toBe(5);
    expect(isoWeekday(d('2026-12-12'))).toBe(6);
    expect(isoWeekday(d('2026-12-13'))).toBe(7);
  });
});

describe('pragueDate: půlnoc v UTC není půlnoc v Praze', () => {
  it('v zimě (UTC+1) je 23:30 UTC už další den', () => {
    expect(pragueDate(new Date('2026-12-11T22:59:59Z'))).toBe('2026-12-11');
    expect(pragueDate(new Date('2026-12-11T23:00:00Z'))).toBe('2026-12-12');
    expect(pragueDate(new Date('2026-12-11T23:30:00Z'))).toBe('2026-12-12');
  });

  it('v létě (UTC+2) začíná pražský den ve 22:00 UTC', () => {
    expect(pragueDate(new Date('2026-07-01T21:59:59Z'))).toBe('2026-07-01');
    expect(pragueDate(new Date('2026-07-01T22:00:00Z'))).toBe('2026-07-02');
  });

  it('silvestr: v UTC je ještě starý rok, v Praze už nový', () => {
    expect(pragueDate(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
  });
});

describe('pragueInstant', () => {
  it('zimní čas: 14:00 v Praze = 13:00 UTC', () => {
    expect(pragueInstant(d('2026-12-11'), '14:00').toISOString()).toBe('2026-12-11T13:00:00.000Z');
  });

  it('letní čas: 14:00 v Praze = 12:00 UTC', () => {
    expect(pragueInstant(d('2026-07-01'), '14:00').toISOString()).toBe('2026-07-01T12:00:00.000Z');
  });

  it('den přechodu na letní čas (29. 3. 2026): před 2:00 ještě UTC+1, odpoledne už UTC+2', () => {
    expect(pragueInstant(d('2026-03-29'), '01:30').toISOString()).toBe('2026-03-29T00:30:00.000Z');
    expect(pragueInstant(d('2026-03-29'), '14:00').toISOString()).toBe('2026-03-29T12:00:00.000Z');
  });

  it('neexistující čas 02:30 při přechodu na letní čas se posune na 03:30 letního času', () => {
    expect(pragueInstant(d('2026-03-29'), '02:30').toISOString()).toBe('2026-03-29T01:30:00.000Z');
  });

  it('den přechodu na zimní čas (25. 10. 2026): odpoledne už UTC+1', () => {
    expect(pragueInstant(d('2026-10-25'), '01:30').toISOString()).toBe('2026-10-24T23:30:00.000Z');
    expect(pragueInstant(d('2026-10-25'), '14:00').toISOString()).toBe('2026-10-25T13:00:00.000Z');
  });

  it('dvojznačný čas 02:30 při přechodu na zimní čas je první výskyt (letní čas)', () => {
    expect(pragueInstant(d('2026-10-25'), '02:30').toISOString()).toBe('2026-10-25T00:30:00.000Z');
  });

  it('půlnoc v Praze je v zimě 23:00 UTC předchozího dne', () => {
    expect(pragueInstant(d('2026-12-11'), '00:00').toISOString()).toBe('2026-12-10T23:00:00.000Z');
  });

  it('odmítne neplatný čas', () => {
    expect(() => pragueInstant(d('2026-12-11'), '25:00')).toThrowError(DomainError);
  });
});

describe('převod z/do Prisma @db.Date (půlnoc UTC)', () => {
  it('fromDbDate čte den v UTC, toDbDate vrací půlnoc UTC', () => {
    expect(fromDbDate(new Date('2026-12-12T00:00:00Z'))).toBe('2026-12-12');
    expect(toDbDate(d('2026-12-12')).toISOString()).toBe('2026-12-12T00:00:00.000Z');
    expect(fromDbDate(toDbDate(d('2026-03-29')))).toBe('2026-03-29');
  });
});

describe('nezávislost na časové zóně procesu (TZ)', () => {
  const original = process.env['TZ'];
  afterEach(() => {
    restoreProcessTimeZone(original);
  });

  it.each([
    ['UTC', 0],
    ['America/New_York', 240],
    ['Pacific/Kiritimati', -840],
  ])('TZ=%s dává stejné výsledky', (tz, summerOffset) => {
    process.env['TZ'] = tz;
    // zóna procesu se opravdu přepnula a liší se od Prahy (v létě -120)
    expect(processOffsets().summer).toBe(summerOffset);
    expect(pragueDate(new Date('2026-12-11T23:30:00Z'))).toBe('2026-12-12');
    expect(pragueInstant(d('2026-07-01'), '14:00').toISOString()).toBe('2026-07-01T12:00:00.000Z');
    expect(fromDbDate(new Date('2026-12-12T00:00:00Z'))).toBe('2026-12-12');
    expect(isoWeekday(d('2026-12-13'))).toBe(7);
  });
});

describe('restoreProcessTimeZone', () => {
  const original = process.env['TZ'];
  afterEach(() => {
    restoreProcessTimeZone(original);
  });

  it('nenastavenou TZ smaže, místo aby nastavil řetězec „undefined“', () => {
    process.env['TZ'] = 'UTC';
    restoreProcessTimeZone(undefined);
    expect('TZ' in process.env).toBe(false);
  });

  it('nastavenou TZ vrátí', () => {
    restoreProcessTimeZone('Europe/Prague');
    expect(process.env['TZ']).toBe('Europe/Prague');
    expect(processOffsets()).toEqual({ summer: -120, winter: -60 });
  });
});
