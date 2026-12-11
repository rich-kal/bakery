# Pekárna – rezervace pečiva a plán výroby

Zákazník si rezervuje pečivo na zítřek z mobilu, prodavačka rychle zapíše telefonickou objednávku a odškrtne výdej, pekař ráno vidí jedno číslo na výrobek. Zadání je v [`CLAUDE.md`](CLAUDE.md), proces vývoje v [`docs/process.md`](docs/process.md).

## Vývoj

### Požadavky

- Node.js 22.22.3+ (verze v [`.nvmrc`](.nvmrc): `nvm install && nvm use`; Angular 22 starší 22.x odmítne) a npm 10+
- Docker (jen pro lokální PostgreSQL 17)

### Spuštění

```bash
cp .env.example .env      # lokální proměnné prostředí; doplň JWT_SECRET (openssl rand -hex 32)
npm ci                    # závislosti celého monorepa
docker compose up -d      # PostgreSQL 17 na localhost:5432
npm run dev               # API i web paralelně (concurrently)
```

Web běží na <http://127.0.0.1:4300>, požadavky na `/api` přeposílá dev server na API na `127.0.0.1:3200` ([`apps/web/proxy.conf.json`](apps/web/proxy.conf.json)).

Databázi zastavíš `docker compose down` (data zůstanou ve volume `pekarna_pekarna-pgdata`), `docker compose down -v` je smaže. Když je port 5432 obsazený jiným Postgresem, nastav v `.env` `POSTGRES_PORT` a stejný port v `DATABASE_URL`.

### Skripty

| Příkaz                      | Co dělá                                                       |
| --------------------------- | ------------------------------------------------------------- |
| `npm run dev`               | vývojové servery API a webu paralelně                         |
| `npm run lint`              | ESLint + kontrola formátování Prettierem + lint balíčků       |
| `npm test`                  | unit testy všech balíčků                                      |
| `npm run build`             | build všech balíčků                                           |
| `npm run db:migrate:deploy` | aplikuje databázové migrace                                   |
| `npm run api:spec`          | zapíše OpenAPI dokument do `libs/api-client/openapi.json`     |
| `npm run api:client`        | vygeneruje Angular klienta do `libs/api-client/src/generated` |
| `npm run format`            | přeformátuje repo Prettierem                                  |

Stejné kroky (`npm ci`, `lint`, `build`, `db:migrate:deploy`, `test`) běží v CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)), navíc kontrola, že commitnutý OpenAPI dokument a klient odpovídají API (viz níže).

### Struktura

```
apps/api           NestJS API (Prisma, PostgreSQL)
apps/web           Angular aplikace (zákaznická i interní část)
libs/api-client    typovaný klient generovaný z OpenAPI
```

Společná konfigurace: `tsconfig.base.json` (strict), `eslint.config.mjs` (flat config), `.prettierrc.json`.

### API (`apps/api`)

NestJS 12 (ESM) + Prisma 7 (driver adapter `pg`) nad PostgreSQL. Naslouchá na `HOST`:`PORT` z `.env` (výchozí `127.0.0.1:3200`), všechny cesty mají prefix `/api`.

```bash
npm run db:migrate:deploy              # aplikuje migrace (DATABASE_URL z .env)
npm run dev -w @pekarna/api            # API s automatickým restartem
npm run db:migrate:dev -w @pekarna/api # nová migrace po změně prisma/schema.prisma
```

| Endpoint             | Co vrací                                                            |
| -------------------- | ------------------------------------------------------------------- |
| `GET /api/health`    | `200 {"status":"ok"}`, když proces běží (bez dotazu do DB)          |
| `GET /api/ready`     | `200 {"status":"ok"}`, když DB odpoví na `SELECT 1`, jinak `503`    |
| `GET /api/docs`      | Swagger UI                                                          |
| `GET /api/docs-json` | OpenAPI dokument (zdroj pro generovaného klienta `libs/api-client`) |

- **Validace**: globální `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`); neznámé pole v těle požadavku vrátí 400. Těla jen JSON: parser `urlencoded` je vypnutý a zápis (POST/PUT/PATCH/DELETE) s jiným `Content-Type` vrátí 415 `UNSUPPORTED_MEDIA_TYPE` (ochrana proti odeslání formuláře z cizí stránky).
- **Bezpečnost**: `helmet`; CORS jen pro originy z `CORS_ORIGINS` (čárkami oddělený seznam).
- **Přihlášení personálu**: `POST /api/auth/login` (e-mail + heslo, argon2) nastaví httpOnly cookie `pekarna_session` s JWT (12 h, `SameSite=Strict`, `Path=/api`, `Secure` vždy, vypnutý jen výslovně `COOKIE_SECURE=false` nebo při `NODE_ENV=development|test`); `POST /api/auth/logout` ji smaže, `GET /api/me` vrátí přihlášeného. Všechny endpointy vyžadují přihlášení (globální `AuthGuard`), kromě označených `@Public()` (`/api/public/**`, health, readiness, login, logout); role omezuje `@Roles('OWNER')`. Chyby `{ statusCode, code, message }` s kódy `INVALID_CREDENTIALS`, `UNAUTHENTICATED`, `FORBIDDEN`. `JWT_SECRET` je povinný (min. 32 znaků), jinak API nenastartuje. Login má limit 5 pokusů za minutu z IP.
- **Logování**: pino (`nestjs-pino`), JSON při `NODE_ENV=production`, jinak čitelný výstup. Korelační ID se přebírá z hlavičky `x-request-id` (jinak se vygeneruje UUID), vrací se v odpovědi a je v `req.id` každého logu požadavku. Hlavičky `authorization` a `cookie` se v logu skrývají.
- **Datový model** (`prisma/schema.prisma`, CLAUDE.md sekce 6): peníze v haléřích (`Int`, pomocné funkce `src/common/money.ts`), telefon normalizovaný `+420XXXXXXXXX` (`src/common/phone.ts`), den vyzvednutí jako `DATE`. `CHECK` omezení (kusy > 0, ceny >= 0, limity, rezerva 0–1, dny 1–7, jediný řádek `Settings`) jsou ručně v SQL migraci, protože je Prisma ve schématu neumí; `prisma migrate diff` je ignoruje. Při další migraci je ověř testem `test/schema.spec.ts`.
- **Prisma Client** se generuje do `apps/api/src/generated` (necommituje se) automaticky v `lint`, `test`, `build` i `dev`.
- **Testy** (Vitest + Supertest): test `/api/ready` a test schématu (`CHECK`, unikátní klíče) proti skutečné DB běží jen s nastaveným `DATABASE_URL` (v CI vždy).

### Typovaný klient API (`libs/api-client`)

Web volá API jen přes klienta generovaného z OpenAPI (API-first), žádné ruční `HttpClient` volání `/api`. Změna API, která rozbije frontend, tak spadne při buildu webu nebo v CI.

Postup při změně API (nový endpoint, DTO, `@ApiOperation`, `@ApiOkResponse` …):

```bash
npm run api:spec     # NestJS → libs/api-client/openapi.json (bez serveru a bez DB)
npm run api:client   # openapi.json → libs/api-client/src/generated (ng-openapi-gen)
git add libs/api-client && git commit
```

- `openapi.json` i vygenerovaný klient se **commitují**, aby byl diff API vidět v PR. Soubory v `src/generated/` se ručně neupravují.
- `api:spec` sestaví Nest aplikaci v režimu `preview` (moduly a metadata bez instancí providerů), takže nepotřebuje databázi ani síť. Výstup je deterministický.
- CI krok _OpenAPI spec a klient bez driftu_ oba skripty spustí znovu a selže, když se výsledek liší od commitu. Stejnou kontrolu specu dělá i unit test API (`apps/api/test/openapi.spec.ts`).
- Každá operace má mít `operationId` (`@ApiOperation({ operationId: 'getHealth' })`) a typovanou odpověď (DTO s `@ApiProperty` + `@ApiOkResponse({ type })`), jinak klient dostane nečitelné názvy metod nebo `any`.
- Použití ve webu: `import { HealthService } from '@pekarna/api-client'` (balíček z workspace, Angular ho kompiluje ze zdrojů přes `paths` v [`apps/web/tsconfig.json`](apps/web/tsconfig.json)); `provideHttpClient` a `provideApiConfiguration('')` jsou v `app.config.ts`.

### Web (`apps/web`)

- Angular 22: standalone komponenty, Signals, zoneless, bez NgModules a UI knihoven. Lazy routy `/` (zákazník) a `/admin` (interní část), neznámá adresa → česká 404.
- Tailwind CSS 4. Design tokeny (barvy, písmo, dotykový cíl 44 px) jsou na jednom místě v [`apps/web/src/styles.css`](apps/web/src/styles.css) (`@theme`).
- Přístupnost: `lang="cs"`, základní písmo 16 px (zákaznická část 18 px), kontrast textu ≥ 4.5:1, viditelný focus.
- Testy: Vitest přes `ng test` (jsdom, bez prohlížeče). ESLint s `angular-eslint` včetně pravidel přístupnosti šablon ([`apps/web/eslint.config.mjs`](apps/web/eslint.config.mjs)).
