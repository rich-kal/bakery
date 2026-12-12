# Nasazení na pekarna.berich.cz

Postup pro vlastníka. Server připravuje admin podle [`zadani-pro-admina.md`](zadani-pro-admina.md) (DNS, vhost, databáze, zálohy); tady je, co se děje potom: první nasazení, každý další deploy, demo data a co dělat, když něco selže.

> **Na serveru nic nespouštět bez souhlasu vlastníka.** Vše níže spouští vlastník (nebo agent s jeho výslovným souhlasem pro konkrétní krok). Repozitář obsahuje jen skripty a dokumentaci; vhost, DNS, pm2, databázi ani cron z repozitáře nic nemění.

## Jak to běží

```
scripts/deploy.sh (na serveru, uživatel pm2, bez sudo)
  1. kontroly: .env (NODE_ENV, DATABASE_URL, JWT_SECRET), Node ≥ .nvmrc, nástroje, doc root
  2. git pull --ff-only origin main      (změnil se deploy skript? spustí se znovu jeho nová verze)
  3. npm ci --include=dev                (dev závislosti: build + Prisma CLI, viz níže)
  4. npm run build                       (API → apps/api/dist, web → apps/web/dist/web/browser)
                                         + kontrola, že index.html nemá inline <script> (CSP, #42)
  5. pg_dump -Fc → DEPLOY_BACKUP_DIR     (záloha těsně před migrací)
  6. prisma migrate deploy               (selže → konec, běží dál stará verze API i webu)
  7. pm2 startOrReload ecosystem.config.cjs --update-env && pm2 save
  8. curl /api/health (až 30 s) a /api/ready
  9. web: kopie do releases/<čas>-<commit>, pak atomické přepnutí symlinku DEPLOY_WEB_ROOT
```

Pořadí je záměrné:

- **Web se přepne až nakonec**, po úspěšné migraci a zdravém API. Když cokoli před tím selže, zákazníci dál vidí předchozí verzi webu.
- **Nová složka + symlink**: Apache nikdy neservíruje napůl nakopírovaný web (nový `index.html`, jehož chunky ještě nejsou na disku). Cloudflare by navíc takovou 404 u `.js` mohl pár minut cachovat. Na serveru zůstává posledních 5 verzí webu (rychlý návrat, viz [Návrat na předchozí verzi](#návrat-na-předchozí-verzi)).
- **Záloha před migrací**: noční záloha by znamenala ztrátu objednávek zadaných ten den. Drží se posledních 10 záloh z deploye a žádná starší než 30 dní (osobní údaje, stejná retence jako noční zálohy).
- Skript je **idempotentní**: opakované spuštění se stejným commitem nasadí totéž znovu (nová záloha, nová složka webu se stejným obsahem) a nic nerozbije. Dva deploye současně zastaví zámek (`flock`).
- `set -euo pipefail`, každá chyba končí hláškou `CHYBA: …` s tím, co se (ne)stalo a kde hledat dál.

### pm2 (`ecosystem.config.cjs`)

- Jeden proces `pekarna-api` (fork), `node --env-file=<repo>/.env apps/api/dist/main.js`, `max_memory_restart: 300M`.
- `env` vynucuje `NODE_ENV=production`, `HOST=127.0.0.1`, `PORT=3200`, `TZ=Europe/Prague`. Mají přednost před `.env` (Node proměnné ze souboru nepřepíše), takže omyl v `.env` nevystaví API ven ani nevypne `Secure` u cookie.
- Interpret je přesně ten `node`, jehož verzi zkontroloval deploy skript (`PEKARNA_NODE_BIN`), ne Node démona pm2, které sdílí Journal a berich-td-server.

## Rozhodnutí: Prisma CLI zůstává v devDependencies, na serveru `npm ci --include=dev`

`prisma migrate deploy` potřebuje balíček `prisma` (CLI), který je v `devDependencies` API. Zvolili jsme **instalaci včetně dev závislostí na serveru**, ne přesun `prisma` do `dependencies`:

1. **Build stejně běží na serveru** (CLAUDE.md, sekce 9: `git pull`, `npm ci`, build). TypeScript, Angular CLI a `@angular/build` jsou dev závislosti; bez nich se API ani web nepostaví. Instalace bez dev závislostí by tedy na serveru nefungovala tak jako tak, přesun samotného `prisma` by nic neušetřil.
2. `prisma generate` (součást buildu API) potřebuje CLI také, nejen migrace.
3. Runtime zůstává čistý: proces API načítá jen `@prisma/client` a `@prisma/adapter-pg` (obojí v `dependencies`). Že na disku leží i dev balíčky, provoz nijak neovlivní; `pino-pretty` se v produkci nepoužije (viz níže).
4. Žádná změna `package.json` = žádný konflikt s paralelní prací a stejné verze CLI jako lokálně a v CI.

`--include=dev` je ve skriptu výslovně: kdyby měl shell na serveru `NODE_ENV=production`, `npm ci` by dev závislosti jinak tiše vynechalo a build by spadl.

Kdybychom později stavěli mimo server (CI artefakt), pak dává smysl `npm ci --omit=dev` na serveru a `prisma` přesunout do `dependencies`. Pro MVP to je zbytečná složitost.

### Logger bez `pino-pretty`

`pino-pretty` (čitelné logy lokálně) je jen v devDependencies. Logger ho použije jen mimo produkci **a jen když je nainstalovaný**; jinak loguje JSON. API tedy nespadne ani při instalaci bez dev závislostí, ani když by `NODE_ENV=production` chybělo (to navíc hlídá deploy skript i `ecosystem.config.cjs`).

### Node

`.nvmrc` obsahuje přesnou minimální verzi podle `engines` v `package.json` (`22.22.3`, rozsah `>=22.22.3 <23`). Deploy skript verzi čte z `.nvmrc` a odmítne starší Node i jinou hlavní řadu. Pokud admin zvolí samostatný Node pro pekárnu (varianta B v zadání, bod 4), nastav `DEPLOY_NODE_DIR`.

## První nasazení (jednorázově)

Předpoklad: admin potvrdil body 1–5 zadání (DNS, vhost s doc rootem `<DOCROOT>`, databáze `pekarna` a heslo role, Node, zálohy) a odpověděl na otázky (hlavně verze Node a `pg_dump`).

1. **Klon repozitáře** pod uživatelem pm2 (stejný jako u Journalu), např. `~/apps/bakery`:

   ```bash
   git clone https://github.com/rich-kal/bakery.git ~/apps/bakery
   cd ~/apps/bakery
   ```

2. **`.env`** podle `.env.example` (`chmod 600 .env`):

   | proměnná | hodnota na serveru |
   |---|---|
   | `DATABASE_URL` | `postgresql://pekarna:<heslo od admina>@127.0.0.1:5432/pekarna?schema=public` |
   | `NODE_ENV` | `production` |
   | `HOST`, `PORT` | `127.0.0.1`, `3200` (pm2 je stejně vynutí) |
   | `CORS_ORIGINS` | prázdné (web i API jsou na stejném originu) |
   | `JWT_SECRET` | `openssl rand -hex 32` |
   | `COOKIE_SECURE` | nevyplňovat (výchozí zapnuto) |
   | `SEED_OWNER_PASSWORD`, `SEED_STAFF_PASSWORD` | silná hesla demo účtů (jen pro seed; `change-me` seed v produkci odmítne) |
   | `SMTP_*`, `MAIL_FROM` | volitelné; bez `SMTP_HOST` se potvrzení jen zalogují |
   | `DEPLOY_WEB_ROOT` | `<DOCROOT>` z vhostu, např. `/var/www/pekarna/current` |
   | `DEPLOY_BACKUP_DIR` | volitelné (výchozí `~/pekarna-zalohy-deploy`), ne do doc rootu ani do repozitáře |
   | `DEPLOY_NODE_DIR` | jen při variantě B (samostatný Node) |

3. **Nanečisto** (nic nemění, ověří `.env`, Node, nástroje a doc root a vypíše kroky):

   ```bash
   scripts/deploy.sh --dry-run
   ```

   Všechny řádky `OK`, žádné `POZOR`. Opravit, co hlásí.

4. **Nasazení:**

   ```bash
   scripts/deploy.sh
   ```

   pm2 po restartu serveru: `pm2 save` dělá skript, systemd jednotku pm2 (`pm2 startup`) ověřuje admin (bod 4 zadání).

5. **Ověření** (stejné jako bod 7 zadání pro admina):

   ```bash
   UA='Mozilla/5.0'
   curl -s -A "$UA" https://pekarna.berich.cz/api/health    # {"status":"ok"}
   curl -s -A "$UA" https://pekarna.berich.cz/api/ready     # {"status":"ok"}
   curl -s -A "$UA" https://pekarna.berich.cz/ | grep -c '<script>'   # 0 (žádný inline skript)
   pm2 status pekarna-api                                    # online, 1 proces
   pm2 logs pekarna-api --lines 20 --nostream                # JSON logy, IP klienta (ne Cloudflare)
   ```

   V prohlížeči: `https://pekarna.berich.cz` na mobilu nastylované, konzole bez chyb CSP; `/admin` přihlášení.

6. **Demo data** – viz další oddíl, **jen po výslovném souhlasu vlastníka**.

## Demo data na serveru (jen se souhlasem vlastníka)

Seed **smaže všechny objednávky, sortiment, nastavení a zavřené dny** a vytvoří demo data (sortiment, 4 týdny historie); demo účty `majitel@` a `prodej@pekarna.berich.cz` založí nebo jim přepíše heslo podle `.env` (ostatní uživatelé zůstanou). V produkci proto běží jen s `--force`:

```bash
cd ~/apps/bakery
node apps/api/dist/seed/main.js --force
```

- Spouští se **jen po výslovném souhlasu vlastníka**, typicky jednou před demem. Na ostrých datech nikdy.
- `.env` si seed načte sám (kořen repozitáře); hesla demo účtů musí být vyplněná a jiná než `change-me`.
- Před seedem se vyplatí ruční záloha: `scripts/deploy.sh` ji dělá jen při deployi.

## Další deploye

```bash
cd ~/apps/bakery && scripts/deploy.sh
```

Po merge do `main`. Žádný zásah admina není potřeba (pokud se nemění vhost nebo Node).

## Když něco selže

| hláška | co se stalo | co dělat |
|---|---|---|
| `CHYBA` v kontrolách (`.env`, Node, nástroje, doc root) | nic se nezměnilo | opravit podle hlášky, spustit znovu |
| `git pull` selže (ne fast-forward) | nic se nezměnilo | na serveru se kód neupravuje; zjistit proč se historie rozešla (`git status`, `git log`) |
| `npm ci` / build selže | nic se nezměnilo, běží předchozí verze | opravit v repozitáři přes PR, nasadit znovu |
| `pg_dump selhal` | migrace ani restart neproběhly | ověřit `pg_dump` (verze 17) a `DATABASE_URL` |
| `migrace selhala` | API ani web se nepřepnuly, běží předchozí verze | [zadání pro admina, bod 6](zadani-pro-admina.md#6-postup-při-selhání-migrace-pro-informaci); záloha je ve výpisu skriptu |
| `API neodpovídá` / `/api/ready selhalo` | nové API běží (nebo padá), **web zůstal na předchozí verzi** | `pm2 logs pekarna-api --lines 100 --nostream`; opravit a nasadit znovu, nebo návrat níže |

### Návrat na předchozí verzi

Migrace se automaticky nevracejí; návrat kódu je bezpečný, jen když nová verze nepřidala migraci, se kterou stará verze nepočítá (jinak obnova ze zálohy z deploye, viz bod 6 zadání).

```bash
cd ~/apps/bakery
git log --oneline -5                       # najít předchozí nasazený commit
git reset --hard <commit>                  # lokální main na serveru o krok zpět
scripts/deploy.sh --skip-pull              # nasadí <commit> (záloha, build, pm2, web)
```

Další běžný `scripts/deploy.sh` (po opravě v `main`) se `git pull --ff-only` vrátí na aktuální `main`.

Jen web (API je v pořádku): přepnout symlink na předchozí složku v `releases/`:

```bash
ln -sfn <DOCROOT_PARENT>/releases/<předchozí> <DOCROOT>.new && mv -Tf <DOCROOT>.new <DOCROOT>
```

## Lokální zkouška skriptu (bez serveru)

`scripts/deploy.sh --dry-run` jde spustit lokálně v klonu s `.env` (kontroly proběhnou naostro, chybějící `pm2`, `pg_dump` nebo doc root jsou jen `POZOR`, kroky se vypíšou). Nastavení jde přepsat proměnnými prostředí (mají přednost před `.env`):

```bash
DEPLOY_BRANCH=$(git branch --show-current) scripts/deploy.sh --dry-run
```

Celý běh naostro lze lokálně vyzkoušet s náhradami `pm2` a `pg_dump` na začátku `PATH` (skripty, které místo pm2 spustí API na volném portu a `pg_dump` zavolají v kontejneru `docker compose`), dočasným doc rootem a `DEPLOY_API_URL` na port té instance:

```bash
PATH="<adresář s náhradami>:$PATH" DEPLOY_BRANCH=$(git branch --show-current) \
  DEPLOY_WEB_ROOT=/tmp/pekarna-www/current DEPLOY_BACKUP_DIR=/tmp/pekarna-zalohy \
  DEPLOY_API_URL=http://127.0.0.1:<port> scripts/deploy.sh --skip-pull
```
