import { describe, expect, it } from 'vitest';
import { PROCESS_TIME_ZONES, processOffsets, useProcessTimeZone } from '../../test/process-tz.js';
import { checkDayOrderable, isDayOrderable, isProductAvailable, type SettingsRules } from './availability.js';
import { parseCalendarDate as d } from './time.js';

// Pá 11. 12. 2026, 10:00 Praha (zimní čas). Otevřeno po–so, neděle zavřeno.
const now = new Date('2026-12-11T09:00:00Z');
const settings: SettingsRules = { cutoffTime: '14:00', daysAhead: 7, openDays: [1, 2, 3, 4, 5, 6] };

describe.each(PROCESS_TIME_ZONES)('pravidlo 3: dostupnost dne (+ uzávěrka) (TZ procesu %s)', (tz) => {
  useProcessTimeZone(tz);

  it('zóna procesu je opravdu přepnutá', () => {
    expect(processOffsets()).toEqual(tz === 'UTC' ? { summer: 0, winter: 0 } : { summer: -120, winter: -60 });
  });

  it('zítřek před uzávěrkou jde objednat', () => {
    expect(checkDayOrderable(d('2026-12-12'), settings, [], now)).toEqual({ orderable: true });
    expect(isDayOrderable(d('2026-12-12'), settings, [], now)).toBe(true);
  });

  it('dnes ani minulost nejde (nejdřív zítra)', () => {
    expect(checkDayOrderable(d('2026-12-11'), settings, [], now)).toEqual({ orderable: false, reason: 'TOO_EARLY' });
    expect(checkDayOrderable(d('2026-12-01'), settings, [], now)).toEqual({ orderable: false, reason: 'TOO_EARLY' });
  });

  it('nejvýš daysAhead dní dopředu (dnes + 7 ano, + 8 ne)', () => {
    expect(isDayOrderable(d('2026-12-18'), settings, [], now)).toBe(true);
    expect(checkDayOrderable(d('2026-12-19'), settings, [], now)).toEqual({
      orderable: false,
      reason: 'TOO_FAR_AHEAD',
    });
  });

  it('den v týdnu, kdy je zavřeno (neděle), nejde', () => {
    expect(checkDayOrderable(d('2026-12-13'), settings, [], now)).toEqual({
      orderable: false,
      reason: 'NOT_OPEN_WEEKDAY',
    });
  });

  it('zavřený den (svátek, dovolená) nejde, ostatní ano; přijme pole i Set', () => {
    const closed = [d('2026-12-14')];
    expect(checkDayOrderable(d('2026-12-14'), settings, closed, now)).toEqual({
      orderable: false,
      reason: 'CLOSED_DAY',
    });
    expect(isDayOrderable(d('2026-12-14'), settings, new Set(closed), now)).toBe(false);
    expect(isDayOrderable(d('2026-12-15'), settings, closed, now)).toBe(true);
  });

  it('po uzávěrce zítřek zákazník nevybere, pozítří ano', () => {
    const afterCutoff = new Date('2026-12-11T13:00:00Z'); // 14:00 Praha
    expect(checkDayOrderable(d('2026-12-12'), settings, [], afterCutoff)).toEqual({
      orderable: false,
      reason: 'AFTER_CUTOFF',
    });
    expect(isDayOrderable(d('2026-12-14'), settings, [], afterCutoff)).toBe(true);
  });

  it('personál uzávěrkou vázaný není, ostatní pravidla platí i pro něj', () => {
    const afterCutoff = new Date('2026-12-11T15:00:00Z');
    expect(isDayOrderable(d('2026-12-12'), settings, [], afterCutoff, 'staff')).toBe(true);
    expect(checkDayOrderable(d('2026-12-13'), settings, [], afterCutoff, 'staff')).toEqual({
      orderable: false,
      reason: 'NOT_OPEN_WEEKDAY',
    });
    expect(checkDayOrderable(d('2026-12-14'), settings, [d('2026-12-14')], afterCutoff, 'staff')).toEqual({
      orderable: false,
      reason: 'CLOSED_DAY',
    });
    expect(checkDayOrderable(d('2026-12-19'), settings, [], afterCutoff, 'staff')).toEqual({
      orderable: false,
      reason: 'TOO_FAR_AHEAD',
    });
  });

  it('personál smí zapsat objednávku na dnešek, zákazník ne', () => {
    const afternoon = new Date('2026-12-11T15:00:00Z'); // pá 16:00 Praha, dávno po uzávěrce na dnešek
    expect(checkDayOrderable(d('2026-12-11'), settings, [], afternoon, 'staff')).toEqual({ orderable: true });
    expect(checkDayOrderable(d('2026-12-11'), settings, [], afternoon, 'customer')).toEqual({
      orderable: false,
      reason: 'TOO_EARLY',
    });
  });

  it('personál nesmí do minulosti', () => {
    expect(checkDayOrderable(d('2026-12-10'), settings, [], now, 'staff')).toEqual({
      orderable: false,
      reason: 'TOO_EARLY',
    });
  });

  it('dnešek pro personál platí jen v otevřený a nezavřený den', () => {
    const sundayMorning = new Date('2026-12-13T08:00:00Z'); // ne 9:00 Praha, neděle zavřeno
    expect(checkDayOrderable(d('2026-12-13'), settings, [], sundayMorning, 'staff')).toEqual({
      orderable: false,
      reason: 'NOT_OPEN_WEEKDAY',
    });
    expect(checkDayOrderable(d('2026-12-11'), settings, [d('2026-12-11')], now, 'staff')).toEqual({
      orderable: false,
      reason: 'CLOSED_DAY',
    });
  });

  it('„dnes“ pro personál se počítá v Praze: pátek 23:30 UTC je už sobota', () => {
    const lateFriday = new Date('2026-12-11T23:30:00Z'); // so 00:30 Praha
    expect(isDayOrderable(d('2026-12-12'), settings, [], lateFriday, 'staff')).toBe(true);
    expect(isDayOrderable(d('2026-12-11'), settings, [], lateFriday, 'staff')).toBe(false);
  });

  it('„dnes“ se počítá v Praze: pátek 23:30 UTC je už sobota v Praze', () => {
    const lateFriday = new Date('2026-12-11T23:30:00Z'); // so 00:30 Praha
    expect(checkDayOrderable(d('2026-12-12'), settings, [], lateFriday)).toEqual({
      orderable: false,
      reason: 'TOO_EARLY',
    });
    // okno dopředu se posunulo s pražským dnem: so + 7 = so 19. 12.
    expect(isDayOrderable(d('2026-12-19'), settings, [], lateFriday)).toBe(true);
  });

  it('daysAhead 1 = jen zítřek', () => {
    const oneDay = { ...settings, daysAhead: 1 };
    expect(isDayOrderable(d('2026-12-12'), oneDay, [], now)).toBe(true);
    expect(isDayOrderable(d('2026-12-14'), oneDay, [], now)).toBe(false);
  });
});

describe.each(PROCESS_TIME_ZONES)('pravidlo 3: dostupnost výrobku (TZ procesu %s)', (tz) => {
  useProcessTimeZone(tz);

  const vanocka = { active: true, bakeDays: [5, 6] }; // jen pá a so

  it('peče se ten den v týdnu: ano', () => {
    expect(isProductAvailable(vanocka, d('2026-12-11'))).toBe(true); // pá
    expect(isProductAvailable(vanocka, d('2026-12-12'))).toBe(true); // so
  });

  it('nepeče se ten den: ne', () => {
    expect(isProductAvailable(vanocka, d('2026-12-14'))).toBe(false); // po
    expect(isProductAvailable(vanocka, d('2026-12-13'))).toBe(false); // ne
  });

  it('neaktivní výrobek nejde objednat nikdy', () => {
    expect(isProductAvailable({ ...vanocka, active: false }, d('2026-12-11'))).toBe(false);
  });

  it('neděle je 7, ne 0', () => {
    expect(isProductAvailable({ active: true, bakeDays: [7] }, d('2026-12-13'))).toBe(true);
    expect(isProductAvailable({ active: true, bakeDays: [0] }, d('2026-12-13'))).toBe(false);
  });
});
