import { canModify } from './cutoff.js';
import { DomainError } from './errors.js';
import type { OrderStatus } from './order-status.js';
import { addDays, type CalendarDate, isoWeekday } from './time.js';

/**
 * Pravidla 1 + 5 (uzamčení plánu výroby): plán na den D je uzamčený od uzávěrky `D-1 cutoffTime`
 * (Europe/Prague), tedy ve stejný okamžik, kdy zákazník přestane moct objednávat a rušit.
 * Od té chvíle se plán mění už jen objednávkami personálu (telefon, pult), které se do něj
 * přičtou a plán výroby je zvýrazní.
 */
export function isPlanLocked(pickupDate: CalendarDate, now: Date, cutoffTime: string): boolean {
  return !canModify(pickupDate, now, cutoffTime, 'customer');
}

/**
 * Má pekárna v den `date` otevřeno? Den v týdnu je mezi otevíracími (`openDays`, 1 = po … 7 = ne)
 * a den není mezi zavřenými (svátek, dovolená). Bez ohledu na uzávěrku a „nejdřív zítra“.
 */
export function isOpenDay(
  date: CalendarDate,
  openDays: readonly number[],
  closedDays: Iterable<CalendarDate>,
): boolean {
  if (!openDays.includes(isoWeekday(date))) return false;
  for (const closed of closedDays) {
    if (closed === date) return false;
  }
  return true;
}

/** Kolik stejných dnů v týdnu ukazuje historie vedle plánu výroby. */
export const HISTORY_DAYS = 4;

/**
 * Jak daleko zpět (v týdnech) historie hledá, když jsou některé stejné dny zavřené.
 * Pojistka proti nekonečnému hledání (např. den v týdnu, který je v zavřených dnech stále).
 */
export const HISTORY_MAX_LOOKBACK_WEEKS = 12;

/**
 * Stavy, které historie počítá jako „objednáno“: všechno kromě zrušených. U minulého dne je
 * nevyzvednutá objednávka `NO_SHOW` (nebo ještě `NEW`, než ji job přepne), a i ta byla
 * poptávka, kterou pekař napekl. Plán výroby (pravidlo 5) naopak `NO_SHOW` nepočítá.
 */
export const HISTORY_ORDERED_STATUSES: readonly OrderStatus[] = ['NEW', 'PICKED_UP', 'NO_SHOW'];

/**
 * Dny pro historii plánu výroby na den `date`: posledních `count` stejných dnů v týdnu před `date`
 * (nejnovější první). Zavřený den (svátek, dovolená) se přeskočí a vezme se další stejný den
 * v týdnu dřív, nejvýš `maxLookbackWeeks` týdnů zpět. Může jich proto vrátit méně než `count`.
 */
export function historyDates(
  date: CalendarDate,
  closedDays: Iterable<CalendarDate>,
  count: number = HISTORY_DAYS,
  maxLookbackWeeks: number = HISTORY_MAX_LOOKBACK_WEEKS,
): CalendarDate[] {
  if (!Number.isInteger(count) || count < 0 || !Number.isInteger(maxLookbackWeeks) || maxLookbackWeeks < 0) {
    throw new DomainError('INVALID_ARGUMENT', 'count a maxLookbackWeeks musí být nezáporná celá čísla.', {
      count,
      maxLookbackWeeks,
    });
  }
  const closed = new Set(closedDays);
  const result: CalendarDate[] = [];
  for (let week = 1; week <= maxLookbackWeeks && result.length < count; week += 1) {
    const day = addDays(date, -7 * week);
    if (!closed.has(day)) result.push(day);
  }
  return result;
}

/** Rozsah dnů, ve kterém `historyDates` hledá (pro jeden dotaz na zavřené dny). */
export function historyLookbackRange(
  date: CalendarDate,
  maxLookbackWeeks: number = HISTORY_MAX_LOOKBACK_WEEKS,
): { from: CalendarDate; to: CalendarDate } {
  return { from: addDays(date, -7 * maxLookbackWeeks), to: addDays(date, -7) };
}
