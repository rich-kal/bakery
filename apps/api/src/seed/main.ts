import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * `npm run db:seed`: smaže a znovu vytvoří demo data (sortiment, nastavení, svátky,
 * 4 týdny historie, objednávky na dnešek a dva další otevřené dny) a demo účty.
 * V produkci jen s `--force`. Volitelně `--now=2026-12-11T09:00:00+01:00`.
 */
const rootEnv = fileURLToPath(new URL('../../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
process.env['TZ'] ||= 'Europe/Prague';

const { hash } = await import('argon2');
const { PrismaPg } = await import('@prisma/adapter-pg');
const { PrismaClient } = await import('../generated/prisma/client.js');
const { buildDemoData } = await import('./demo-data.js');
const { resolveSeedOptions, SeedConfigError } = await import('./options.js');
const { DEMO_OWNER_EMAIL, DEMO_STAFF_EMAIL, writeDemoData } = await import('./seed.js');

try {
  const options = resolveSeedOptions(process.env, process.argv.slice(2));
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl) throw new SeedConfigError('Chybí DATABASE_URL.');

  const data = buildDemoData(options.now);
  const accounts = [
    {
      email: DEMO_OWNER_EMAIL,
      name: 'Majitel',
      role: 'OWNER' as const,
      passwordHash: await hash(options.ownerPassword),
    },
    {
      email: DEMO_STAFF_EMAIL,
      name: 'Prodej',
      role: 'STAFF' as const,
      passwordHash: await hash(options.staffPassword),
    },
  ];

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  try {
    const summary = await prisma.$transaction((tx) => writeDemoData(tx, data, accounts), { timeout: 120_000 });
    console.log(
      `Seed hotový (dnes ${data.today}): ${summary.products} výrobků, ${summary.closedDays} zavřených dnů, ` +
        `${summary.orders} objednávek, ${summary.items} položek, účty ${DEMO_OWNER_EMAIL} a ${DEMO_STAFF_EMAIL}.`,
    );
  } finally {
    await prisma.$disconnect();
  }
} catch (error) {
  if (error instanceof SeedConfigError) {
    console.error(`Seed neproběhl: ${error.message}`);
  } else {
    console.error('Seed selhal:', error);
  }
  process.exitCode = 1;
}
