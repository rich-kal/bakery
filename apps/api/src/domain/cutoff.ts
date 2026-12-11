import { addDays, type CalendarDate, pragueInstant } from './time.js';

/** Kdo akci dělá. Zákazník je vázaný uzávěrkou, personál (výdej, majitel) ne. */
export type Actor = 'customer' | 'staff';

/** Okamžik uzávěrky pro den vyzvednutí `pickupDate`: den předem v `cutoffTime` (Europe/Prague). */
export function cutoffInstant(pickupDate: CalendarDate, cutoffTime: string): Date {
  return pragueInstant(addDays(pickupDate, -1), cutoffTime);
}

/**
 * Pravidlo 1 (uzávěrka): objednávku na den D smí zákazník vytvořit nebo zrušit jen
 * do `D-1 cutoffTime` v Europe/Prague, přesně v čas uzávěrky už ne. Personál smí vždy.
 */
export function canCustomerModify(
  pickupDate: CalendarDate,
  now: Date,
  cutoffTime: string,
  actor: Actor = 'customer',
): boolean {
  if (actor === 'staff') return true;
  return now.getTime() < cutoffInstant(pickupDate, cutoffTime).getTime();
}
