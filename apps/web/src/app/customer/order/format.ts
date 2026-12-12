/**
 * Formátování pro zákaznickou část. Peníze přicházejí z API v haléřích (`int`),
 * data jako kalendářní den `YYYY-MM-DD` (Europe/Prague), bez času.
 */

const czk = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 0 });
const czkWithHalere = new Intl.NumberFormat('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 5900 → „59 Kč“, 450 → „4,50 Kč“. Mezi číslem a „Kč“ je nezlomitelná mezera. */
export function formatCzk(halere: number): string {
  const crowns = halere / 100;
  const text = Number.isInteger(crowns) ? czk.format(crowns) : czkWithHalere.format(crowns);
  return `${text}\u00a0Kč`;
}

/**
 * Kalendářní den jako `Date` v UTC poledne: formátuje se s `timeZone: 'UTC'`, takže
 * výsledek nezávisí na časové zóně zařízení (den z API už je v Europe/Prague).
 */
function calendarDate(date: string): Date {
  const [y = NaN, m = NaN, d = NaN] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

const weekday = new Intl.DateTimeFormat('cs-CZ', { weekday: 'long', timeZone: 'UTC' });
const dayMonth = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', timeZone: 'UTC' });

/** „2026-12-14“ → „Pondělí“ */
export function formatWeekday(date: string): string {
  const name = weekday.format(calendarDate(date));
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** „2026-12-14“ → „14. 12.“ */
export function formatDayMonth(date: string): string {
  return dayMonth.format(calendarDate(date));
}

/** „2026-12-14“ → „pondělí 14. 12.“ (do věty) */
export function formatDayLong(date: string): string {
  return `${formatWeekday(date).toLowerCase()} ${formatDayMonth(date)}`;
}

/** Předchozí kalendářní den (`YYYY-MM-DD`), např. pro uzávěrku D-1. */
export function previousDay(date: string): string {
  const d = calendarDate(date);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** „14:00“ → „14:00“, „06:30“ → „6:30“ (tak, jak se čas píše v češtině). */
export function formatTime(time: string): string {
  return time.replace(/^0(\d)/, '$1');
}

/** „+420541000123“ → „541 000 123“ (pro zobrazení), jiný tvar vrátí beze změny. */
export function formatPhone(phone: string): string {
  const match = /^\+420(\d{3})(\d{3})(\d{3})$/.exec(phone);
  return match ? `${match[1]} ${match[2]} ${match[3]}` : phone;
}
