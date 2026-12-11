import type { CookieOptions } from 'express';
import { SESSION_TTL_SECONDS } from './auth-config.js';

/** Cookie s JWT. Bez prefixu `__Host-`, ten vyžaduje `Path=/` a cookie posíláme jen na `/api`. */
export const AUTH_COOKIE = 'pekarna_session';

/**
 * `httpOnly` (JS na stránce token nepřečte), `SameSite=Strict` (prohlížeč cookie nepošle
 * z cizího webu, viz CSRF v PR #45), `Path=/api` (statický web ji nedostává),
 * `Secure` vždy, kromě výslovného vypnutí pro lokální vývoj a testy (`secureCookieFromEnv`).
 */
export function authCookieOptions(secure: boolean): CookieOptions {
  return { httpOnly: true, secure, sameSite: 'strict', path: '/api', maxAge: SESSION_TTL_SECONDS * 1000 };
}

/** Pro smazání cookie musí sedět atributy (hlavně `path`); `maxAge` Express při mazání ignoruje. */
export function clearAuthCookieOptions(secure: boolean): CookieOptions {
  const { maxAge: _maxAge, ...rest } = authCookieOptions(secure);
  return rest;
}
