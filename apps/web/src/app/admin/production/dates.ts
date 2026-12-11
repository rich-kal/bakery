/**
 * Kalendářní data plánu výroby. Den je řetězec `YYYY-MM-DD` (den v Europe/Prague, jak ho vrací API);
 * počítáme s ním jako s datem v UTC, takže posun o den nezávisí na časové zóně prohlížeče ani na letním čase.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ZONE = 'Europe/Prague';

/** Je řetězec skutečné kalendářní datum `YYYY-MM-DD` (ne 2026-02-30)? */
export function isCalendarDate(value: string): boolean {
  const m = ISO_DATE.exec(value);
  if (!m) {
    return false;
  }
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** „pátek 12. 12. 2026“ */
export function formatDayLong(date: string): string {
  return new Intl.DateTimeFormat('cs-CZ', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  }).format(new Date(`${date}T00:00:00Z`));
}

/** „5. 12.“ pro hlavičku sloupce historie. */
export function formatDayShort(date: string): string {
  return new Intl.DateTimeFormat('cs-CZ', { timeZone: 'UTC', day: 'numeric', month: 'numeric' }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

/** Okamžik (ISO, UTC) jako „čt 11. 12. 14:00“ v Europe/Prague. */
export function formatInstant(iso: string | Date): string {
  return new Intl.DateTimeFormat('cs-CZ', {
    timeZone: ZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(typeof iso === 'string' ? new Date(iso) : iso);
}

/** Okamžik jako „11. 12. 2026 15:42“ v Europe/Prague (čas tisku). */
export function formatTimestamp(at: Date): string {
  return new Intl.DateTimeFormat('cs-CZ', {
    timeZone: ZONE,
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(at);
}
