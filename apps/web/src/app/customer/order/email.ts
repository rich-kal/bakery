import { Validators, type AbstractControl, type ValidationErrors, type ValidatorFn } from '@angular/forms';

/**
 * Doména musí mít tečku a koncovku aspoň ze 2 písmen (`jana@example.cz`). `Validators.email`
 * sám pustí i `a@b`, které API (`@IsEmail()`, vyžaduje TLD) odmítne; chyba má být u pole, ne obecná.
 */
const DOMAIN_WITH_TLD = /@[^@\s]+\.[a-z¡-￿]{2,}$/i;

/** Validátor nepovinného e-mailu: prázdná hodnota je v pořádku. */
export const emailValidator: ValidatorFn = (control: AbstractControl<string | null>): ValidationErrors | null => {
  const value = control.value?.trim();
  if (!value) return null;
  if (Validators.email(control) !== null || !DOMAIN_WITH_TLD.test(value)) return { email: true };
  return null;
};
