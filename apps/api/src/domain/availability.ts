import { type Actor, canModify } from './cutoff.js';
import { addDays, type CalendarDate, isoWeekday, type IsoWeekday, pragueDate } from './time.js';

/** Výřez nastavení, který potřebují pravidla dostupnosti (mapuje se z `Settings`). */
export interface SettingsRules {
  /** Uzávěrka `HH:MM` v den před vyzvednutím. */
  cutoffTime: string;
  /** Nejvýš kolik dní dopředu lze objednat (dnes + daysAhead včetně). */
  daysAhead: number;
  /** Otevírací dny v týdnu, 1 = po … 7 = ne. */
  openDays: readonly number[];
}

/** Výřez výrobku pro doménová pravidla (mapuje se z `Product`). */
export interface ProductRules {
  active: boolean;
  /** Dny v týdnu, kdy se peče, 1 = po … 7 = ne. */
  bakeDays: readonly number[];
  /** Denní limit kusů, `null` = bez limitu. */
  dailyLimit: number | null;
  bufferPcs: number;
  /** Rezerva jako podíl, 0.1 = 10 %. */
  bufferPct: number;
}

/** Proč den nejde objednat; API z toho udělá srozumitelnou hlášku. */
export type DayUnavailableReason = 'NOT_OPEN_WEEKDAY' | 'CLOSED_DAY' | 'TOO_EARLY' | 'TOO_FAR_AHEAD' | 'AFTER_CUTOFF';

export type DayOrderability = { orderable: true } | { orderable: false; reason: DayUnavailableReason };

/**
 * Pravidlo 3 (dostupnost dne) + 1 (uzávěrka): den `date` jde objednat, když je to
 * otevírací den v týdnu, není mezi zavřenými dny, je nejdřív zítra a nejvýš
 * `daysAhead` dní dopředu (počítáno od dnešního dne v Praze) a zákazník stihl uzávěrku.
 * Personál (`actor: 'staff'`, objednávka z pultu nebo po telefonu) uzávěrkou vázaný není
 * a smí zapsat i objednávku na dnešek (minulost ne); ostatní podmínky platí i pro něj.
 */
export function checkDayOrderable(
  date: CalendarDate,
  settings: SettingsRules,
  closedDays: Iterable<CalendarDate>,
  now: Date,
  actor: Actor = 'customer',
): DayOrderability {
  const today = pragueDate(now);
  const earliest = actor === 'staff' ? today : addDays(today, 1);
  if (date < earliest) return { orderable: false, reason: 'TOO_EARLY' };
  if (date > addDays(today, settings.daysAhead)) return { orderable: false, reason: 'TOO_FAR_AHEAD' };
  if (!settings.openDays.includes(isoWeekday(date))) return { orderable: false, reason: 'NOT_OPEN_WEEKDAY' };
  for (const closed of closedDays) {
    if (closed === date) return { orderable: false, reason: 'CLOSED_DAY' };
  }
  if (!canModify(date, now, settings.cutoffTime, actor)) {
    return { orderable: false, reason: 'AFTER_CUTOFF' };
  }
  return { orderable: true };
}

/** Pravidla 1 + 3 jako ano/ne; důvod viz `checkDayOrderable`. */
export function isDayOrderable(
  date: CalendarDate,
  settings: SettingsRules,
  closedDays: Iterable<CalendarDate>,
  now: Date,
  actor: Actor = 'customer',
): boolean {
  return checkDayOrderable(date, settings, closedDays, now, actor).orderable;
}

/** Pravidlo 3 (dostupnost výrobku): aktivní výrobek, který se v ten den v týdnu peče. */
export function isProductAvailable(product: Pick<ProductRules, 'active' | 'bakeDays'>, date: CalendarDate): boolean {
  const weekday: IsoWeekday = isoWeekday(date);
  return product.active && product.bakeDays.includes(weekday);
}
