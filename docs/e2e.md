# E2E test hlavního toku (Playwright)

Jeden automatický test toho, co ukazujeme na demu: **zákazník objedná → objeví se ve výrobě → výdej odškrtne.**
Konfigurace je v [`playwright.config.ts`](../playwright.config.ts), testy v [`e2e/`](../e2e).

## Spuštění

```bash
docker compose up -d                       # lokální PostgreSQL
export E2E_DATABASE_URL=postgresql://pekarna:pekarna@localhost:5432/pekarna_e2e?schema=public
npm run e2e                                # report: npx playwright show-report
```

- `E2E_DATABASE_URL` je povinná (může být i v `.env`). **Databázi e2e při každém běhu smaže a naplní seedem**, proto musí být samostatná; shodu s `DATABASE_URL` mimo CI config odmítne. Databázi vytvoří `prisma migrate deploy` sám.
- Prohlížeč: Chromium pro `@playwright/test` (verze v `package.json`). Když chybí, `npx playwright install chromium`.
- Hesla demo účtů bere z `SEED_OWNER_PASSWORD` / `SEED_STAFF_PASSWORD` (jako seed). Když nejsou nastavená, vygeneruje pro běh náhodná. V repozitáři nic tajného není.
- Porty 3239 (API) a 4239 (web), změna přes `E2E_API_PORT` / `E2E_WEB_PORT`. Nekolidují s `npm run dev` (3200/4300).

## Co se spustí

Playwright (`webServer`) sám spustí a na konci ukončí:

1. **API**: `prisma migrate deploy`, seed k pevnému času (`--now`), pak API s `NODE_ENV=test` a `TEST_CLOCK_NOW`.
2. **Web**: Angular dev server s proxy `/api` na testovací API ([`e2e/proxy.conf.mjs`](../e2e/proxy.conf.mjs)).

## Pevný čas

Test nesmí záviset na dni, kdy běží. API i prohlížeč proto mají stejné „teď“:

- **API**: `TEST_CLOCK_NOW` nahradí systémový `Clock` posunutelnými hodinami (`SettableClock`) a přidá `PUT /api/test/clock` (`{ "now": "<ISO okamžik se zónou>" }`). Funguje **jen při `NODE_ENV=test`**; při jiném `NODE_ENV` (hlavně `production`) API s touto proměnnou nenastartuje. Endpoint není v OpenAPI ani v klientovi.
- **Prohlížeč**: `page.clock.setFixedTime(...)`, takže i „dnes“ ve webu (výdej) sedí s API.

Čas: úterý 5. 3. 2030 9:00 (před uzávěrkou), vyzvednutí ve středu 6. 3. v 10:00.

## Testy

| Test | Viewport | Co ověří |
|---|---|---|
| 1 Zákazník | mobil 375×812 | Předvybraný zítřek, objednávka → kód (4 znaky bez 0/O/1/I); zbývající kusy výrobku s limitem klesly (pravidlo 2). |
| 2 Majitel | tablet 768×1024 | Přihlášení, plán výroby na zítřek: „objednáno“ vzrostlo přesně o objednávku, „napéct“ s ním (pravidlo 5). Plán ještě není uzamčený. |
| 3 Prodavačka | tablet 768×1024 | Čas posunutý na den vyzvednutí, přihlášení, výdej „dnes“, hledání podle kódu, Vyzvednuto; stav vydrží reload (pravidlo 4). |

Testy běží **sériově** nad jednou objednávkou: je to jeden obchodní tok a hodiny API jsou stav celého procesu, paralelní běh by si čas přepisoval. `beforeAll` vrací hodiny na výchozí čas a měří výchozí plán přes API, takže výsledek nezávisí na předchozím běhu.

## CI

Job `ci` ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) po unit testech nainstaluje Chromium a spustí `npm run e2e` proti Postgresu ze service containeru (`E2E_DATABASE_URL` = stejná jednorázová DB). Při selhání nahraje `playwright-report/` (včetně trace a screenshotu) jako artefakt `playwright-report`.
