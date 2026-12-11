import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { LOGIN_PATH, RETURN_PARAM, Session } from './session';

/**
 * Guard pro `/admin/**` kromě přihlášení. Nepřihlášeného pošle na přihlášení a do URL přidá,
 * kam se má po přihlášení vrátit. Skutečnou kontrolu dělá API (každý interní endpoint vrací 401),
 * guard jen šetří zbytečné načítání stránky bez dat.
 */
export const authGuard: CanActivateFn = (_route, state) => {
  const router = inject(Router);
  return inject(Session)
    .ensure()
    .pipe(
      map((ok) => (ok ? true : router.createUrlTree([LOGIN_PATH], { queryParams: { [RETURN_PARAM]: state.url } }))),
    );
};
