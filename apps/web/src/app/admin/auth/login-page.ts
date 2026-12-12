import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { finalize } from 'rxjs';
import { Session, safeReturnUrl } from './session';

/**
 * Česká hláška k chybě přihlášení. Záměrně bez detailu: špatný e-mail i heslo jsou jedna hláška
 * (API je také nerozlišuje), technické údaje (status, text výjimky) se nezobrazují.
 */
export function loginErrorMessage(error: unknown): string {
  const status = error instanceof HttpErrorResponse ? error.status : 0;
  switch (status) {
    case 400:
    case 401:
      return 'Nesprávný e-mail nebo heslo.';
    case 429:
      return 'Příliš mnoho pokusů o přihlášení. Zkuste to za pár minut.';
    default:
      return 'Přihlášení se nepodařilo. Zkontrolujte připojení a zkuste to znovu.';
  }
}

/** Přihlášení personálu (`/admin/prihlaseni`). Po přihlášení zpět na stránku z `?navrat=`. */
@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule],
  template: `
    <main class="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10 text-customer">
      <p class="font-semibold text-ink-muted">Pekárna – interní část</p>
      <h1 class="mt-2 text-3xl font-bold">Přihlášení</h1>

      <form class="mt-6 flex flex-col gap-5" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <div class="flex flex-col gap-1">
          <label for="login-email" class="font-semibold">E-mail</label>
          <input
            id="login-email"
            type="email"
            formControlName="email"
            autocomplete="username"
            inputmode="email"
            class="field"
            [attr.aria-invalid]="showInvalid('email')"
            [attr.aria-describedby]="showInvalid('email') ? 'login-email-error' : null"
          />
          @if (showInvalid('email')) {
            <p id="login-email-error" class="text-danger">Vyplňte e-mail.</p>
          }
        </div>

        <div class="flex flex-col gap-1">
          <label for="login-password" class="font-semibold">Heslo</label>
          <input
            id="login-password"
            type="password"
            formControlName="password"
            autocomplete="current-password"
            class="field"
            [attr.aria-invalid]="showInvalid('password')"
            [attr.aria-describedby]="showInvalid('password') ? 'login-password-error' : null"
          />
          @if (showInvalid('password')) {
            <p id="login-password-error" class="text-danger">Vyplňte heslo.</p>
          }
        </div>

        <div role="alert" class="empty:hidden">
          @if (error(); as message) {
            <p class="rounded-lg border-2 border-danger bg-surface-raised px-4 py-3 font-semibold text-danger">
              {{ message }}
            </p>
          }
        </div>

        <button type="submit" class="btn-primary text-lg" [disabled]="pending()">
          {{ pending() ? 'Přihlašuji…' : 'Přihlásit' }}
        </button>
      </form>
    </main>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginPage {
  private readonly session = inject(Session);
  private readonly router = inject(Router);

  /** Query parametr `?navrat=` (binding routy). */
  readonly navrat = input<string>();

  readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.maxLength(254)]],
    password: ['', [Validators.required, Validators.maxLength(200)]],
  });
  readonly pending = signal(false);
  readonly error = signal<string | null>(null);
  private readonly submitted = signal(false);

  showInvalid(name: 'email' | 'password'): boolean {
    return this.submitted() && this.form.controls[name].invalid;
  }

  submit(): void {
    this.submitted.set(true);
    this.error.set(null);
    if (this.form.invalid || this.pending()) {
      return;
    }
    const { email, password } = this.form.getRawValue();
    this.pending.set(true);
    this.session
      .login(email.trim(), password)
      .pipe(finalize(() => this.pending.set(false)))
      .subscribe({
        next: () => void this.router.navigateByUrl(safeReturnUrl(this.navrat())),
        error: (err: unknown) => {
          // Heslo se smaže kvůli dalšímu pokusu; hláška „Vyplňte heslo“ by vedle chyby přihlášení mátla.
          this.form.controls.password.reset();
          this.submitted.set(false);
          this.error.set(loginErrorMessage(err));
        },
      });
  }
}
