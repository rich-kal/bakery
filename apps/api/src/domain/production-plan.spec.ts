import { describe, expect, it } from 'vitest';
import { PROCESS_TIME_ZONES, useProcessTimeZone } from '../../test/process-tz.js';
import {
  HISTORY_DAYS,
  HISTORY_MAX_LOOKBACK_WEEKS,
  HISTORY_ORDERED_STATUSES,
  historyDates,
  historyLookbackRange,
  isOpenDay,
  isPlanLocked,
} from './production-plan.js';
import { type CalendarDate, isoWeekday } from './time.js';

const d = (value: string) => value as CalendarDate;

describe.each(PROCESS_TIME_ZONES)('pravidla 1 + 5: uzamčení plánu výroby (TZ procesu %s)', (tz) => {
  useProcessTimeZone(tz);

  // Plán na čtvrtek 10. 12. 2026, uzávěrka středa 14:00 Praha = 13:00 UTC (zimní čas).
  const date = d('2026-12-10');

  it('před uzávěrkou odemčený, přesně v uzávěrce a po ní uzamčený', () => {
    expect(isPlanLocked(date, new Date('2026-12-09T12:59:59Z'), '14:00')).toBe(false);
    expect(isPlanLocked(date, new Date('2026-12-09T13:00:00Z'), '14:00')).toBe(true);
    expect(isPlanLocked(date, new Date('2026-12-10T05:00:00Z'), '14:00')).toBe(true);
  });

  it('v letním čase je uzávěrka 14:00 Praha = 12:00 UTC', () => {
    const summer = d('2026-07-02');
    expect(isPlanLocked(summer, new Date('2026-07-01T11:59:00Z'), '14:00')).toBe(false);
    expect(isPlanLocked(summer, new Date('2026-07-01T12:00:00Z'), '14:00')).toBe(true);
  });

  it('řídí se nastaveným časem uzávěrky', () => {
    const now = new Date('2026-12-09T10:30:00Z'); // 11:30 Praha
    expect(isPlanLocked(date, now, '12:00')).toBe(false);
    expect(isPlanLocked(date, now, '11:00')).toBe(true);
  });
});

describe('pravidlo 3: otevřený den pro plán výroby', () => {
  const openDays = [1, 2, 3, 4, 5, 6];

  it('otevírací den v týdnu bez zavřeného dne je otevřený', () => {
    expect(isOpenDay(d('2026-12-10'), openDays, [])).toBe(true); // čtvrtek
  });

  it('den v týdnu mimo otevírací dny je zavřený', () => {
    expect(isOpenDay(d('2026-12-13'), openDays, [])).toBe(false); // neděle
  });

  it('zavřený den (svátek) je zavřený', () => {
    expect(isOpenDay(d('2026-12-24'), openDays, [d('2026-12-24')])).toBe(false);
    expect(isOpenDay(d('2026-12-23'), openDays, [d('2026-12-24')])).toBe(true);
  });
});

describe('historie plánu výroby: posledních 4 stejných dnů v týdnu', () => {
  it('bez zavřených dnů: 4 týdny zpět, nejnovější první, stejný den v týdnu', () => {
    const dates = historyDates(d('2026-12-11'), []);
    expect(dates).toEqual(['2026-12-04', '2026-11-27', '2026-11-20', '2026-11-13']);
    expect(dates.every((date) => isoWeekday(date) === isoWeekday(d('2026-12-11')))).toBe(true);
    expect(HISTORY_DAYS).toBe(4);
  });

  it('zavřený den (svátek) přeskočí a vezme další stejný den v týdnu dřív', () => {
    // Čtvrtek 24. 12. 2026 → historie z čtvrtků; 17. 12. je zavřeno.
    expect(historyDates(d('2026-12-24'), [d('2026-12-17')])).toEqual([
      '2026-12-10',
      '2026-12-03',
      '2026-11-26',
      '2026-11-19',
    ]);
  });

  it('zavřené dny mimo hledané dny nic nemění', () => {
    expect(historyDates(d('2026-12-11'), [d('2026-12-10'), d('2026-12-11')])).toEqual(
      historyDates(d('2026-12-11'), []),
    );
  });

  it('přes přelom roku a změnu času', () => {
    expect(historyDates(d('2027-01-08'), [d('2027-01-01')])).toEqual([
      '2026-12-25',
      '2026-12-18',
      '2026-12-11',
      '2026-12-04',
    ]);
    expect(historyDates(d('2026-11-05'), [])).toEqual(['2026-10-29', '2026-10-22', '2026-10-15', '2026-10-08']);
  });

  it('hledá nejvýš HISTORY_MAX_LOOKBACK_WEEKS týdnů zpět, pak vrátí méně dnů', () => {
    const date = d('2026-12-11');
    const allClosed = Array.from(
      { length: HISTORY_MAX_LOOKBACK_WEEKS },
      (_, i) => historyDates(date, [], HISTORY_MAX_LOOKBACK_WEEKS)[i]!,
    );
    expect(historyDates(date, allClosed)).toEqual([]);
    expect(historyDates(date, allClosed.slice(0, -1))).toEqual([allClosed.at(-1)]);
  });

  it('vlastní počet a hloubka; neplatné argumenty odmítne', () => {
    expect(historyDates(d('2026-12-11'), [], 2)).toEqual(['2026-12-04', '2026-11-27']);
    expect(historyDates(d('2026-12-11'), [], 4, 1)).toEqual(['2026-12-04']);
    expect(historyDates(d('2026-12-11'), [], 0)).toEqual([]);
    expect(() => historyDates(d('2026-12-11'), [], -1)).toThrow(/count/);
    expect(() => historyDates(d('2026-12-11'), [], 1.5)).toThrow(/count/);
    expect(() => historyDates(d('2026-12-11'), [], 4, -1)).toThrow(/maxLookbackWeeks/);
  });

  it('rozsah hledání pokrývá všechny kandidáty', () => {
    const range = historyLookbackRange(d('2026-12-11'));
    const candidates = historyDates(d('2026-12-11'), [], HISTORY_MAX_LOOKBACK_WEEKS);
    expect(range).toEqual({ from: candidates.at(-1), to: candidates[0] });
  });

  it('jako objednané počítá všechno kromě zrušených', () => {
    expect([...HISTORY_ORDERED_STATUSES].sort()).toEqual(['NEW', 'NO_SHOW', 'PICKED_UP']);
  });
});
