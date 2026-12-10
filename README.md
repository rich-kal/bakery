# Pekárna – rezervace pečiva a plán výroby

Zákazník si rezervuje pečivo na zítřek z mobilu, prodavačka rychle zapíše telefonickou objednávku a odškrtne výdej, pekař ráno vidí jedno číslo na výrobek. Zadání je v [`CLAUDE.md`](CLAUDE.md), proces vývoje v [`docs/process.md`](docs/process.md).

## Vývoj

### Požadavky

- Node.js 22.22.3+ (verze v [`.nvmrc`](.nvmrc): `nvm install && nvm use`; Angular 22 starší 22.x odmítne) a npm 10+
- Docker (jen pro lokální PostgreSQL 17)

### Spuštění

```bash
cp .env.example .env      # lokální proměnné prostředí
npm ci                    # závislosti celého monorepa
docker compose up -d      # PostgreSQL 17 na localhost:5432
npm run dev               # API i web paralelně (concurrently)
```

Web běží na <http://127.0.0.1:4300>, požadavky na `/api` přeposílá dev server na API na `127.0.0.1:3200` ([`apps/web/proxy.conf.json`](apps/web/proxy.conf.json)).

Databázi zastavíš `docker compose down` (data zůstanou ve volume `pekarna_pekarna-pgdata`), `docker compose down -v` je smaže. Když je port 5432 obsazený jiným Postgresem, nastav v `.env` `POSTGRES_PORT` a stejný port v `DATABASE_URL`.

### Skripty

| Příkaz                      | Co dělá                                                 |
| --------------------------- | ------------------------------------------------------- |
| `npm run dev`               | vývojové servery API a webu paralelně                   |
| `npm run lint`              | ESLint + kontrola formátování Prettierem + lint balíčků |
| `npm test`                  | unit testy všech balíčků                                |
| `npm run build`             | build všech balíčků                                     |
| `npm run db:migrate:deploy` | aplikuje databázové migrace                             |
| `npm run format`            | přeformátuje repo Prettierem                            |

Stejné kroky (`npm ci`, `lint`, `build`, `db:migrate:deploy`, `test`) běží v CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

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

- **Validace**: globální `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`); neznámé pole v těle požadavku vrátí 400.
- **Bezpečnost**: `helmet`; CORS jen pro originy z `CORS_ORIGINS` (čárkami oddělený seznam).
- **Logování**: pino (`nestjs-pino`), JSON při `NODE_ENV=production`, jinak čitelný výstup. Korelační ID se přebírá z hlavičky `x-request-id` (jinak se vygeneruje UUID), vrací se v odpovědi a je v `req.id` každého logu požadavku. Hlavičky `authorization` a `cookie` se v logu skrývají.
- **Prisma Client** se generuje do `apps/api/src/generated` (necommituje se) automaticky v `lint`, `test`, `build` i `dev`.
- **Testy** (Vitest + Supertest): test `/api/ready` proti skutečné DB běží jen s nastaveným `DATABASE_URL` (v CI vždy).

### Web (`apps/web`)

- Angular 22: standalone komponenty, Signals, zoneless, bez NgModules a UI knihoven. Lazy routy `/` (zákazník) a `/admin` (interní část), neznámá adresa → česká 404.
- Tailwind CSS 4. Design tokeny (barvy, písmo, dotykový cíl 44 px) jsou na jednom místě v [`apps/web/src/styles.css`](apps/web/src/styles.css) (`@theme`).
- Přístupnost: `lang="cs"`, základní písmo 16 px (zákaznická část 18 px), kontrast textu ≥ 4.5:1, viditelný focus.
- Testy: Vitest přes `ng test` (jsdom, bez prohlížeče). ESLint s `angular-eslint` včetně pravidel přístupnosti šablon ([`apps/web/eslint.config.mjs`](apps/web/eslint.config.mjs)).
