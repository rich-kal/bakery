import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import type { Role, UserDto } from '@pekarna/api-client';
import { AuthService } from '@pekarna/api-client/services/auth.service';
import { Observable, catchError, finalize, map, of, shareReplay, tap } from 'rxjs';

/** Adresa přihlašovací stránky a název query parametru s cestou, kam se po přihlášení vrátit. */
export const LOGIN_PATH = '/admin/prihlaseni';
export const RETURN_PARAM = 'navrat';

const ROLE_LABELS: Record<Role, string> = { OWNER: 'majitel', STAFF: 'prodej' };

export function roleLabel(role: Role): string {
  return ROLE_LABELS[role];
}

/**
 * Popisek přihlášeného v hlavičce: „Jméno · role“, nebo jen jméno, když říká totéž co role
 * (demo účet „Majitel“ by jinak byl „Majitel · majitel“).
 */
export function userLabel(user: Pick<UserDto, 'name' | 'role'>): string {
  const role = roleLabel(user.role);
  const name = user.name.trim();
  return name.toLocaleLowerCase('cs') === role ? name : `${name} · ${role}`;
}

/**
 * Cesta pro návrat po přihlášení. Jen interní cesta pod `/admin` (ne přihlašovací stránka),
 * aby parametr v URL nešel zneužít k přesměrování jinam (open redirect). Zpětná lomítka
 * a `//` kdekoli se odmítají: prohlížeče je umí vyložit jako adresu jiného serveru.
 */
export function safeReturnUrl(value: string | null | undefined): string {
  if (
    !value ||
    !/^\/admin(\/|\?|$)/.test(value) ||
    value.includes('\\') ||
    value.includes('//') ||
    value.startsWith(LOGIN_PATH)
  ) {
    return '/admin';
  }
  return value;
}

/**
 * Přihlášený uživatel interní části. Token je v httpOnly cookie (JS ho nevidí), proto
 * o přihlášení rozhoduje `GET /api/me`. Výsledek se drží v signálu, aby guard nevolal API
 * při každé navigaci; souběžná volání `ensure()` sdílejí jeden požadavek.
 */
@Injectable({ providedIn: 'root' })
export class Session {
  private readonly auth = inject(AuthService);
  private readonly current = signal<UserDto | null>(null);
  private pending: Observable<boolean> | null = null;

  readonly user = this.current.asReadonly();
  readonly label = computed(() => {
    const user = this.current();
    return user ? userLabel(user) : '';
  });

  /** true = přihlášen. Chyba `GET /api/me` (401, síť) = nepřihlášen. */
  ensure(): Observable<boolean> {
    if (this.current()) {
      return of(true);
    }
    this.pending ??= this.auth.getMe().pipe(
      tap((user) => this.current.set(user)),
      map(() => true),
      catchError(() => of(false)),
      finalize(() => (this.pending = null)),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.pending;
  }

  login(email: string, password: string): Observable<UserDto> {
    return this.auth.login({ body: { email, password } }).pipe(tap((user) => this.current.set(user)));
  }

  /**
   * Odhlášení. Cookie smaže jen úspěšná odpověď API, proto se uživatel zapomene až po ní.
   * Při chybě (síť, 5xx) zůstává přihlášený a chyba jde volajícímu: na sdíleném tabletu
   * by jinak další člověk prošel guardem jako předchozí uživatel.
   */
  logout(): Observable<void> {
    return this.auth.logout().pipe(
      tap(() => this.current.set(null)),
      map(() => undefined),
    );
  }

  /** Přihlášení vypršelo (API vrátilo 401): zapomenout uživatele. */
  clear(): void {
    this.current.set(null);
  }
}

/**
 * Je chyba odpovědi API „nepřihlášen“ (prošlá nebo chybějící cookie)? Projde i `cause`:
 * `resource`/`rxResource` chybu, která není `Error` (např. `HttpErrorResponse`), obalí.
 */
export function isUnauthenticated(error: unknown): boolean {
  if (error instanceof HttpErrorResponse) {
    return error.status === 401;
  }
  return error instanceof Error && error.cause !== undefined && isUnauthenticated(error.cause);
}
