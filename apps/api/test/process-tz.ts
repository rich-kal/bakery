import { afterAll, beforeAll } from 'vitest';

/**
 * Doménová pravidla nesmí záviset na časové zóně procesu (`TZ`). Vitest pouští testy
 * s `TZ=Europe/Prague` (vitest.config.ts), produkční server může běžet v UTC.
 * Proto se testy uzávěrky a dostupnosti spouští v obou zónách.
 */
export const PROCESS_TIME_ZONES = ['Europe/Prague', 'UTC'] as const;

/** Vrátí `TZ` do původního stavu; nenastavenou proměnnou smaže (ne řetězec „undefined“). */
export function restoreProcessTimeZone(original: string | undefined): void {
  if (original === undefined) {
    delete process.env['TZ'];
  } else {
    process.env['TZ'] = original;
  }
}

/** Posun zóny procesu v minutách (jako `getTimezoneOffset`) v létě a v zimě. */
export function processOffsets(): { summer: number; winter: number } {
  return {
    summer: new Date('2026-07-01T12:00:00Z').getTimezoneOffset(),
    winter: new Date('2026-12-01T12:00:00Z').getTimezoneOffset(),
  };
}

/** Pro celý `describe` přepne zónu procesu na `tz` a po něm ji vrátí. */
export function useProcessTimeZone(tz: string): void {
  let original: string | undefined;
  beforeAll(() => {
    original = process.env['TZ'];
    process.env['TZ'] = tz;
  });
  afterAll(() => restoreProcessTimeZone(original));
}
