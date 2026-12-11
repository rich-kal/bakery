import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { tap } from 'rxjs';
import { LOGIN_PATH, RETURN_PARAM, Session, isUnauthenticated } from './session';

/**
 * Adresy, kde 401 neznamená „přihlášení vypršelo“: špatné heslo při loginu a ověření
 * přihlášení v guardu (`GET /api/me`), který si nepřihlášeného přesměruje sám.
 */
const IGNORED = new Set(['/api/auth/login', '/api/me']);

function pathOf(url: string): string {
  return new URL(url, 'http://local').pathname;
}

/**
 * Jedno místo pro vypršelé přihlášení v interní části: když interní API vrátí 401,
 * zapomene uživatele a pošle ho na přihlášení s návratem na stránku, kde byl.
 * Chyba jde dál volajícímu (stránka ji jen nemá ukazovat jako poruchu).
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const path = pathOf(req.url);
  if (!path.startsWith('/api/') || path.startsWith('/api/public/') || IGNORED.has(path)) {
    return next(req);
  }
  const session = inject(Session);
  const router = inject(Router);
  return next(req).pipe(
    tap({
      error: (err: unknown) => {
        if (!isUnauthenticated(err)) {
          return;
        }
        session.clear();
        // Během navigace (stránka načítá data hned po vstupu) ještě router.url ukazuje předchozí stránku.
        const navigation = router.currentNavigation();
        const url = navigation ? router.serializeUrl(navigation.finalUrl ?? navigation.extractedUrl) : router.url;
        if (!url.startsWith(LOGIN_PATH)) {
          void router.navigate([LOGIN_PATH], { queryParams: { [RETURN_PARAM]: url } });
        }
      },
    }),
  );
};
