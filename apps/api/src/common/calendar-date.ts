import { ValidateBy, type ValidationOptions } from 'class-validator';
import { parseCalendarDate } from '../domain/time.js';

/** Je hodnota existující kalendářní den `YYYY-MM-DD`? (Doménové `parseCalendarDate`.) */
export function isCalendarDate(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    parseCalendarDate(value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Validace DTO: kalendářní den `YYYY-MM-DD` (den v Europe/Prague, bez času a zóny).
 * Odmítne i neexistující data jako `2026-02-30`.
 */
export function IsCalendarDate(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isCalendarDate',
      validator: {
        validate: (value) => isCalendarDate(value),
        defaultMessage: (args) => `${args?.property ?? 'datum'} musí být existující den ve tvaru YYYY-MM-DD`,
      },
    },
    options,
  );
}
