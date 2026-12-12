/**
 * Společné hodnoty e2e testů: porty, pevný čas a přihlašovací údaje.
 *
 * Čas: seed i API (`TEST_CLOCK_NOW`) startují v úterý 5. 3. 2030 v 9:00 (před uzávěrkou 14:00),
 * zákazník tedy objednává na středu 6. 3. Prohlížeč dostane stejný čas přes `page.clock`.
 * Rok 2030 je záměrně daleko od skutečného data: test nesmí záviset na dni, kdy běží.
 */
export const API_PORT = Number(process.env['E2E_API_PORT'] ?? 3239);
export const WEB_PORT = Number(process.env['E2E_WEB_PORT'] ?? 4239);
export const API_URL = `http://127.0.0.1:${API_PORT}`;
export const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;

/** „Teď“ při objednávce a plánu výroby: úterý před uzávěrkou. */
export const ORDER_NOW = '2030-03-05T09:00:00+01:00';
/** Den vyzvednutí (zítřek vůči ORDER_NOW). */
export const PICKUP_DATE = '2030-03-06';
/** „Teď“ při výdeji: středa dopoledne, v okně 9:00–12:00. */
export const PICKUP_NOW = '2030-03-06T10:00:00+01:00';

export const OWNER_EMAIL = 'majitel@pekarna.berich.cz';
export const STAFF_EMAIL = 'prodej@pekarna.berich.cz';

/** Hesla demo účtů: stejné proměnné jako seed (`SEED_*_PASSWORD`), playwright.config.ts je doplní. */
export function ownerPassword(): string {
  return requiredEnv('SEED_OWNER_PASSWORD');
}

export function staffPassword(): string {
  return requiredEnv('SEED_STAFF_PASSWORD');
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Chybí ${name} (nastavuje playwright.config.ts).`);
  return value;
}
