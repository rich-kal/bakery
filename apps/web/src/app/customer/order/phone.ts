import type { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/**
 * Kontrola telefonu ve formuláři, stejná pravidla jako API (`apps/api/src/common/phone.ts`):
 * české číslo, 9 číslic, volitelně s předvolbou `+420`, `00420` nebo `420`; mezery, pomlčky,
 * tečky, lomítka a závorky se ignorují. Rozhoduje API, tady jde jen o rychlou chybu u pole.
 */
const SEPARATORS = /[\s\-./()]/g;
const NATIONAL = /^[2-9]\d{8}$/;

export function isValidCzechPhone(input: string): boolean {
  const compact = input.replace(SEPARATORS, '');
  let national: string;
  if (compact.startsWith('+420')) national = compact.slice(4);
  else if (compact.startsWith('00420')) national = compact.slice(5);
  else if (compact.length === 12 && compact.startsWith('420')) national = compact.slice(3);
  else national = compact;
  return NATIONAL.test(national);
}

/** Validátor pro Reactive Forms: prázdnou hodnotu nechá na `Validators.required`. */
export const czechPhoneValidator: ValidatorFn = (control: AbstractControl<string | null>): ValidationErrors | null => {
  const value = control.value?.trim();
  if (!value) return null;
  return isValidCzechPhone(value) ? null : { phone: true };
};
