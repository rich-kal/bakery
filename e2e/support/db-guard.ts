/**
 * Pojistka databáze pro e2e: seed v e2e (s `NODE_ENV=test`, tedy bez `--force`) smaže všechny
 * objednávky, sortiment a nastavení. Proto e2e poběží jen proti DB, která je zjevně testovací:
 *
 * - `E2E_DATABASE_URL` je povinná (žádný fallback na `DATABASE_URL`);
 * - název databáze končí `_e2e` nebo `_test`;
 * - nesmí mířit na stejnou databázi jako `DATABASE_URL` (porovnává se host, port a název,
 *   ne řetězec: `localhost` = `127.0.0.1`, chybějící port = 5432, parametry se ignorují).
 *
 * Výjimka pro CI není potřeba: v CI je `E2E_DATABASE_URL` vlastní databáze `ci_e2e`.
 * Bez závislostí, aby šla otestovat přes `node --test` (e2e/support/db-guard.test.ts).
 */
export class E2eDatabaseError extends Error {}

const TEST_DB_NAME = /_(e2e|test)$/;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export interface DatabaseTarget {
  host: string;
  port: string;
  database: string;
}

export function resolveE2eDatabaseUrl(env: Record<string, string | undefined>): string {
  const url = env['E2E_DATABASE_URL']?.trim();
  if (!url) {
    throw new E2eDatabaseError(
      'Chybí E2E_DATABASE_URL (např. postgresql://pekarna:pekarna@localhost:5432/pekarna_e2e). ' +
        'E2E ji smaže a naplní seedem, proto musí být samostatná testovací databáze.',
    );
  }
  const target = databaseTarget(url);
  if (!target) throw new E2eDatabaseError('E2E_DATABASE_URL není platná adresa postgresql://…/<databáze>.');
  if (!TEST_DB_NAME.test(target.database)) {
    throw new E2eDatabaseError(
      `Databáze „${target.database}“ z E2E_DATABASE_URL nekončí _e2e ani _test. E2E ji smaže, ` +
        'proto pustí jen zjevně testovací databázi (např. pekarna_e2e).',
    );
  }
  const dev = env['DATABASE_URL']?.trim() ? databaseTarget(env['DATABASE_URL']) : null;
  if (dev && sameDatabase(dev, target)) {
    throw new E2eDatabaseError(
      'E2E_DATABASE_URL míří na stejnou databázi jako DATABASE_URL: e2e by smazalo vývojová data.',
    );
  }
  return url;
}

/** Host, port a název databáze z URL, normalizované pro porovnání; null = neplatná URL. */
export function databaseTarget(url: string): DatabaseTarget | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') return null;
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!database || database.includes('/')) return null;
  const host = parsed.hostname.toLowerCase();
  return { host: LOOPBACK.has(host) ? 'localhost' : host, port: parsed.port || '5432', database };
}

function sameDatabase(a: DatabaseTarget, b: DatabaseTarget): boolean {
  return a.host === b.host && a.port === b.port && a.database === b.database;
}
