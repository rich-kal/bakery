import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';
import { API_PORT, API_URL, ORDER_NOW, WEB_PORT, WEB_URL } from './e2e/support/e2e-env';

/**
 * E2E hlavního toku (`npm run e2e`, popis v docs/e2e.md): Playwright spustí API a web proti
 * testovací databázi, kterou před startem API smaže a naplní seedem k pevnému času.
 *
 * - `E2E_DATABASE_URL` je povinná a výslovná: seed v ní smaže všechny objednávky a sortiment.
 * - Hesla demo účtů z `SEED_OWNER_PASSWORD` / `SEED_STAFF_PASSWORD` (jako seed); když chybí,
 *   vygenerují se náhodná pro tento běh. Do repozitáře nic tajného nepatří.
 * - API běží s `NODE_ENV=test` a `TEST_CLOCK_NOW` (posunutelný čas, jinde API nenastartuje).
 */
if (existsSync('.env')) process.loadEnvFile('.env');

const databaseUrl = process.env['E2E_DATABASE_URL'];
if (!databaseUrl) {
  throw new Error(
    'Chybí E2E_DATABASE_URL (např. postgresql://pekarna:pekarna@localhost:5432/pekarna_e2e). ' +
      'E2E ji smaže a naplní seedem, proto nesmí být vývojová databáze.',
  );
}
if (!process.env['CI'] && databaseUrl === process.env['DATABASE_URL']) {
  throw new Error('E2E_DATABASE_URL je stejná jako DATABASE_URL: e2e by smazalo vývojová data. Použij jinou databázi.');
}

// Nastavené v process.env, aby je viděly i workery Playwrightu (testy se jimi přihlašují).
process.env['SEED_OWNER_PASSWORD'] ||= randomBytes(12).toString('base64url');
process.env['SEED_STAFF_PASSWORD'] ||= randomBytes(12).toString('base64url');

const apiEnv = {
  DATABASE_URL: databaseUrl,
  NODE_ENV: 'test',
  TEST_CLOCK_NOW: ORDER_NOW,
  HOST: '127.0.0.1',
  PORT: String(API_PORT),
  CORS_ORIGINS: WEB_URL,
  TZ: 'Europe/Prague',
  LOG_LEVEL: 'warn',
  JWT_SECRET: process.env['JWT_SECRET'] || randomBytes(32).toString('hex'),
  SEED_OWNER_PASSWORD: process.env['SEED_OWNER_PASSWORD'],
  SEED_STAFF_PASSWORD: process.env['SEED_STAFF_PASSWORD'],
};

export default defineConfig({
  testDir: './e2e',
  // Jeden tok nad jednou databází a jedněmi hodinami API: testy běží po sobě (viz main-flow.spec.ts).
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env['CI'],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: WEB_URL,
    locale: 'cs-CZ',
    timezoneId: 'Europe/Prague',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: [
    {
      // Migrace + seed k pevnému „teď“, pak API bez watch režimu (SWC, nepotřebuje build).
      command:
        `npm run db:migrate:deploy -w @pekarna/api && npm run db:seed -w @pekarna/api -- --now=${ORDER_NOW} && ` +
        'cd apps/api && node --import @swc-node/register/esm-register src/main.ts',
      url: `${API_URL}/api/ready`,
      env: apiEnv,
      timeout: 120_000,
      reuseExistingServer: false,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: `npm run dev -w @pekarna/web -- --port ${WEB_PORT} --proxy-config ../../e2e/proxy.conf.mjs`,
      url: WEB_URL,
      env: { E2E_API_PORT: String(API_PORT), NG_CLI_ANALYTICS: 'false' },
      timeout: 180_000,
      reuseExistingServer: false,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
