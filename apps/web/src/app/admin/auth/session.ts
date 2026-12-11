import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService, type Role, type UserDto } from '@pekarna/api-client';
import { Observable, catchError, map, of, tap } from 'rxjs';

/** Adresa přihlašovací stránky a název query parametru s cestou, kam se po přihlášení vrátit. */
export const LOGIN_PATH = '/admin/prihlaseni';
export const RETURN_PARAM = 'navrat';

const ROLE_LABELS: Record<Role, string> = { OWNER: 'majitel', STAFF: 'prodej' };

export function roleLabel(role: Role): string {
  return ROLE_LABELS[role];
}

/**
 * Cesta pro návrat po přihlášení. Jen interní cesta pod `/admin` (ne přihlašovací stránka),
 * aby parametr v URL nešel zneužít k přesměrování jinam (open redirect).
 */
export function safeReturnUrl(value: string | null | undefined): string {
  if (!value || !/^\/admin(\/|\?|$)/.test(value) || value.startsWith(LOGIN_PATH)) {
    return '/admin';
  }
  return value;
}

/**
 * Přihlášený uživatel interní části. Token je v httpOnly cookie (JS ho nevidí), proto
 * o přihlášení rozhoduje `GET /api/me`. Výsledek se drží v signálu, aby guard nevolal API
 * při každé navigaci.
 */
@Injectable({ providedIn: 'root' })
export class Session {
  private readonly auth = inject(AuthService);
  private readonly current = signal<UserDto | null>(null);

  readonly user = this.current.asReadonly();
  readonly roleLabel = computed(() => {
    const user = this.current();
    return user ? roleLabel(user.role) : '';
  });

  /** true = přihlášen. Chyba `GET /api/me` (401, síť) = nepřihlášen. */
  ensure(): Observable<boolean> {
    if (this.current()) {
      return of(true);
    }
    return this.auth.getMe().pipe(
      tap((user) => this.current.set(user)),
      map(() => true),
      catchError(() => of(false)),
    );
  }

  login(email: string, password: string): Observable<UserDto> {
    return this.auth.login({ body: { email, password } }).pipe(tap((user) => this.current.set(user)));
  }

  /** Odhlásí i při chybě API: na klientu se stav zahodí vždy. */
  logout(): Observable<void> {
    return this.auth.logout().pipe(
      catchError(() => of(undefined)),
      tap(() => this.current.set(null)),
      map(() => undefined),
    );
  }

  /** Přihlášení vypršelo (API vrátilo 401): zapomenout uživatele. */
  clear(): void {
    this.current.set(null);
  }
}

/** Je chyba odpovědi API „nepřihlášen“ (prošlá nebo chybějící cookie)? */
export function isUnauthenticated(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 401;
}
