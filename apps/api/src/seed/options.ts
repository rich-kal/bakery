/**
 * Vstupy seedu z prostředí a příkazové řádky. Čistá funkce, aby šla pojistka proti
 * nechtěnému spuštění v produkci a kontrola hesel otestovat bez DB.
 */

export class SeedConfigError extends Error {}

export interface SeedOptions {
  ownerPassword: string;
  staffPassword: string;
  /** „Teď“, ke kterému se data vztahují (výchozí: systémový čas). */
  now: Date;
}

/** Hodnota z `.env.example`; v produkci ji jako heslo nepustíme. */
const PLACEHOLDER = 'change-me';

/**
 * - Při `NODE_ENV=production` seed smaže skutečné objednávky, proto jen s výslovným `--force`.
 * - Hesla demo účtů jsou povinná (`SEED_OWNER_PASSWORD`, `SEED_STAFF_PASSWORD`), výchozí heslo není.
 * - `--now=<ISO okamžik>` posune „dnes“ (ruční ověřování, demo k jinému dni).
 */
export function resolveSeedOptions(
  env: NodeJS.ProcessEnv,
  argv: readonly string[],
  systemNow: () => Date = () => new Date(),
): SeedOptions {
  const production = env['NODE_ENV'] === 'production';
  if (production && !argv.includes('--force')) {
    throw new SeedConfigError(
      'NODE_ENV=production: seed smaže všechny objednávky, sortiment a nastavení. Spusť ho s --force, pokud to opravdu chceš.',
    );
  }

  const password = (name: string): string => {
    const value = env[name]?.trim() ?? '';
    if (!value) throw new SeedConfigError(`Chybí ${name} v .env (heslo demo účtu, výchozí heslo seed nemá).`);
    if (production && value === PLACEHOLDER) {
      throw new SeedConfigError(
        `${name} má v produkci hodnotu z .env.example („${PLACEHOLDER}“), nastav skutečné heslo.`,
      );
    }
    return value;
  };

  let now = systemNow();
  const nowArg = argv.find((arg) => arg.startsWith('--now='));
  if (nowArg) {
    now = new Date(nowArg.slice('--now='.length));
    if (Number.isNaN(now.getTime())) throw new SeedConfigError(`Neplatné ${nowArg}, očekávám ISO okamžik.`);
  }

  return { ownerPassword: password('SEED_OWNER_PASSWORD'), staffPassword: password('SEED_STAFF_PASSWORD'), now };
}
