/** Minimální délka `JWT_SECRET` (HS256: klíč aspoň 256 bitů; `openssl rand -hex 32` dá 64 znaků). */
export const JWT_SECRET_MIN_LENGTH = 32;

/** Platnost přihlášení (JWT i cookie): jedna směna s rezervou. */
export const SESSION_TTL_SECONDS = 12 * 60 * 60;

/** DI token pro `AuthConfig`. */
export const AUTH_CONFIG = Symbol('AUTH_CONFIG');

export interface AuthConfig {
  jwtSecret: string;
  /** Cookie s příznakem `Secure`: vždy, kromě výslovného vypnutí (viz `secureCookieFromEnv`). */
  secureCookie: boolean;
}

/**
 * Konfigurace přihlášení. Bez dostatečně dlouhého `JWT_SECRET` API nenastartuje
 * (volá se v `bootstrap` před vytvořením aplikace a v továrně JwtModule).
 * Hodnota tajemství se do chybové zprávy nikdy nedává.
 */
export function loadAuthConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  const jwtSecret = env['JWT_SECRET'] ?? '';
  if (jwtSecret.length < JWT_SECRET_MIN_LENGTH) {
    throw new Error(
      `JWT_SECRET chybí nebo je kratší než ${JWT_SECRET_MIN_LENGTH} znaků (vygeneruj např. \`openssl rand -hex 32\`).`,
    );
  }
  return { jwtSecret, secureCookie: secureCookieFromEnv(env) };
}

/** `NODE_ENV`, ve kterých se cookie posílá i přes http (lokální vývoj, testy). */
const INSECURE_COOKIE_ENVS = new Set(['development', 'test']);

/**
 * `Secure` je výchozí. Vypne se jen výslovně: `COOKIE_SECURE=false`, nebo bez `COOKIE_SECURE`
 * při `NODE_ENV` development/test. Chybějící nebo překlepnutý `NODE_ENV` na serveru tedy
 * `Secure` nevypne. `COOKIE_SECURE` jiné než true/false = chyba startu.
 */
export function secureCookieFromEnv(env: NodeJS.ProcessEnv): boolean {
  const explicit = env['COOKIE_SECURE'];
  if (explicit !== undefined && explicit !== '') {
    if (explicit === 'true') return true;
    if (explicit === 'false') return false;
    throw new Error(`Neplatný COOKIE_SECURE: ${explicit} (povoleno true nebo false).`);
  }
  return !INSECURE_COOKIE_ENVS.has(env['NODE_ENV'] ?? '');
}
