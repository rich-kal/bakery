import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';

// Prisma CLI (migrate, generate) čte DATABASE_URL z prostředí, lokálně z kořenového .env.
const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    // `npx prisma db seed` = `npm run db:seed` (bez `prisma generate`).
    seed: 'node --import @swc-node/register/esm-register src/seed/main.ts',
  },
  // `generate` DB nepotřebuje, proto bez DATABASE_URL nepadá; `migrate` bez ní selže.
  datasource: { url: process.env['DATABASE_URL'] ?? '' },
});
