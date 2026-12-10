# Pekárna – rezervace pečiva a plán výroby

Zákazník si rezervuje pečivo na zítřek z mobilu, prodavačka rychle zapíše telefonickou objednávku a odškrtne výdej, pekař ráno vidí jedno číslo na výrobek. Zadání je v [`CLAUDE.md`](CLAUDE.md), proces vývoje v [`docs/process.md`](docs/process.md).

## Vývoj

### Požadavky

- Node.js 22 (verze v [`.nvmrc`](.nvmrc): `nvm use`) a npm 10+
- Docker (jen pro lokální PostgreSQL 17)

### Spuštění

```bash
cp .env.example .env      # lokální proměnné prostředí
npm ci                    # závislosti celého monorepa
docker compose up -d      # PostgreSQL 17 na localhost:5432
npm run dev               # vývojové servery aplikací
```

Databázi zastavíš `docker compose down` (data zůstanou ve volume `pekarna_pekarna-pgdata`), `docker compose down -v` je smaže. Když je port 5432 obsazený jiným Postgresem, nastav v `.env` `POSTGRES_PORT` a stejný port v `DATABASE_URL`.

### Skripty

| Příkaz                      | Co dělá                                                 |
| --------------------------- | ------------------------------------------------------- |
| `npm run dev`               | vývojové servery všech workspace balíčků                |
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
