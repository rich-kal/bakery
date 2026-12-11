import { TZDate } from '@date-fns/tz';
import { DomainError } from './errors.js';

/**
 * Čas a kalendář pekárny. Všechna pravidla se vyhodnocují v Europe/Prague
 * bez ohledu na časovou zónu serveru (`TZ` procesu).
 *
 * Kalendářní den (den vyzvednutí, zavřený den) je `CalendarDate`, tedy řetězec
 * `YYYY-MM-DD`. Ne `Date`: ten je okamžik, ne den, a podle zóny, ve které ho čteme,
 * může „půlnoc“ připadnout na jiný den (Prisma vrací `@db.Date` jako půlnoc UTC,
 * což je v Praze 01:00 nebo 02:00 téhož dne, ale `getDate()` v zóně za UTC by
 * vrátilo den předchozí). Okamžik (`now`, uzávěrka) je naopak vždy `Date`.
 */
export const BAKERY_TZ = 'Europe/Prague';

declare const calendarDateBrand: unique symbol;
/** Kalendářní den ve formátu `YYYY-MM-DD` (ověřený přes `parseCalendarDate`). */
export type CalendarDate = string & { readonly [calendarDateBrand]: true };

/** Den v týdnu podle ISO: 1 = pondělí … 7 = neděle (stejně jako `Product.bakeDays`). */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Ověří a vrátí kalendářní den. Odmítne neexistující data (např. `2026-02-30`). */
export function parseCalendarDate(value: string): CalendarDate {
  const match = DATE_RE.exec(value);
  if (match) {
    const [, y, m, d] = match.map(Number) as [number, number, number, number];
    const utc = new Date(Date.UTC(y, m - 1, d));
    if (utc.getUTCFullYear() === y && utc.getUTCMonth() === m - 1 && utc.getUTCDate() === d) {
      return value as CalendarDate;
    }
  }
  throw new DomainError('INVALID_ARGUMENT', `Neplatné datum „${value}“, očekávám YYYY-MM-DD.`, { value });
}

/** Rozloží čas `HH:MM` (00:00–23:59) na hodiny a minuty. */
export function parseTimeOfDay(value: string): { hours: number; minutes: number } {
  const match = TIME_RE.exec(value);
  if (!match) {
    throw new DomainError('INVALID_ARGUMENT', `Neplatný čas „${value}“, očekávám HH:MM.`, { value });
  }
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

function parts(date: CalendarDate): [number, number, number] {
  return date.split('-').map(Number) as [number, number, number];
}

/** Půlnoc UTC daného dne: pomocná reprezentace pro kalendářní aritmetiku (bez zón). */
function utcMidnight(date: CalendarDate): number {
  const [y, m, d] = parts(date);
  return Date.UTC(y, m - 1, d);
}

function fromUtcMidnight(ms: number): CalendarDate {
  return new Date(ms).toISOString().slice(0, 10) as CalendarDate;
}

/** Den posunutý o `days` kalendářních dní (záporné = zpět). Na DST nezáleží. */
export function addDays(date: CalendarDate, days: number): CalendarDate {
  return fromUtcMidnight(utcMidnight(date) + days * DAY_MS);
}

/** Počet kalendářních dní od `from` do `to` (kladný, když `to` je později). */
export function diffDays(to: CalendarDate, from: CalendarDate): number {
  return Math.round((utcMidnight(to) - utcMidnight(from)) / DAY_MS);
}

/** ISO den v týdnu (1 = po … 7 = ne). */
export function isoWeekday(date: CalendarDate): IsoWeekday {
  const day = new Date(utcMidnight(date)).getUTCDay(); // 0 = ne
  return (day === 0 ? 7 : day) as IsoWeekday;
}

/** Kalendářní den, na který okamžik `instant` připadá v Praze. */
export function pragueDate(instant: Date): CalendarDate {
  const local = new TZDate(instant.getTime(), BAKERY_TZ);
  const y = local.getFullYear();
  const m = String(local.getMonth() + 1).padStart(2, '0');
  const d = String(local.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}` as CalendarDate;
}

/**
 * Okamžik, kdy je v Praze den `date` a čas `time` (`HH:MM`).
 * Přechod na letní čas: neexistující čas (02:00–02:59 poslední neděli v březnu) se posune
 * o hodinu dopředu. Přechod na zimní čas: dvojznačný čas (02:00–02:59 v říjnu) se bere
 * jako první výskyt (ještě letní čas). Výchozí uzávěrka 14:00 tím není dotčená.
 */
export function pragueInstant(date: CalendarDate, time: string): Date {
  const [y, m, d] = parts(date);
  const { hours, minutes } = parseTimeOfDay(time);
  return new Date(new TZDate(y, m - 1, d, hours, minutes, BAKERY_TZ).getTime());
}

/**
 * Převod z Prisma `@db.Date` (Postgres `date` přichází jako půlnoc UTC). Čte se v UTC,
 * ne v Praze: v Praze by to fungovalo také, ale v zóně západně od UTC by vyšel den předtím.
 */
export function fromDbDate(value: Date): CalendarDate {
  return value.toISOString().slice(0, 10) as CalendarDate;
}

/** Převod do Prisma `@db.Date` (půlnoc UTC daného dne). */
export function toDbDate(date: CalendarDate): Date {
  return new Date(utcMidnight(date));
}
