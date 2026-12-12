# Nasazení na pekarna.berich.cz

Postup pro vlastníka. Server připravuje admin podle [`zadani-pro-admina.md`](zadani-pro-admina.md) (DNS, vhost, databáze, zálohy); tady je, co se děje potom: první nasazení, každý další deploy, demo data a co dělat, když něco selže.

> **Na serveru nic nespouštět bez souhlasu vlastníka.** Vše níže spouští vlastník (nebo agent s jeho výslovným souhlasem pro konkrétní krok). Repozitář obsahuje jen skripty a dokumentaci; vhost, DNS, pm2, databázi ani cron z repozitáře nic nemění.

## Jak to běží

```
scripts/deploy.sh (na serveru, uživatel pm2, bez sudo)
  1. kontroly: .env (NODE_ENV=production, DATABASE_URL, JWT_SECRET), Node ≥ .nvmrc, nástroje,
     doc root a adresář verzí webu (bezpečné cesty, viz níže)
  2. git pull --ff-only origin main      (změnil se deploy skript? spustí se znovu jeho nová verze)
  3. npm ci --include=dev                (dev závislosti: build + Prisma CLI, viz níže)
  4. npm run build                       (API → apps/api/dist, web → apps/web/dist/web/browser)
                                         + kontrola, že index.html nemá inline JavaScript (CSP, #42)
     ── od kroku 3 jsou node_modules a apps/api/dist běžícího API na disku přepsané ──
  5. pg_dump -Fc → DEPLOY_BACKUP_DIR     (záloha těsně před migrací)
  6. prisma migrate deploy
  7. pm2 startOrReload ecosystem.config.cjs --update-env && pm2 save
     (změnil se Node? proces se smaže a založí znovu, reload interpret nezmění)
  8. curl /api/health (až DEPLOY_HEALTH_TIMEOUT, výchozí 60 s), nový pid v pm2, /api/ready,
     a proces se do 3 s nerestartoval
  9. web: kopie do releases/<čas>-<commit>, pak atomické přepnutí symlinku DEPLOY_WEB_ROOT,
     úklid starých verzí; volitelně curl na DEPLOY_SITE_URL
```

Pořadí je záměrné:

- **Web se přepne až nakonec**, po úspěšné migraci a zdravém API. Když cokoli před tím selže, zákazníci dál vidí předchozí verzi webu.
- **API verze odděleně nemá.** `npm ci` a build přepisují `node_modules` a `apps/api/dist` přímo v repozitáři, ze kterého pm2 API spouští. Běžící proces má starý kód v paměti a obsluhuje dál, ale jakýkoli jeho restart (pád, `max_memory_restart`, ruční `pm2 restart`, restart serveru) spustí to, co je zrovna na disku. Proto: **když deploy selže mezi `npm ci` a koncem, API ručně nerestartovat** a postupovat podle [Když něco selže](#když-něco-selže). Oddělené verze API (build do vlastní složky a přepnutí jako u webu) jsou pro MVP zbytečná složitost; riziko je jen v krátkém okně deploye a postup obnovy je níž.
- **Migrace musí být zpětně kompatibilní** se starou verzí API (přidávat sloupce a tabulky, nové sloupce nullable nebo s výchozí hodnotou; mazat a přejmenovávat až v dalším vydání, kdy je stará verze pryč). Mezi krokem 6 a 7 běží stará verze API nad novým schématem a návrat kódu (níže) je bez obnovy DB bezpečný jen tehdy.
- **Nová složka + symlink**: Apache nikdy neservíruje napůl nakopírovaný web (nový `index.html`, jehož chunky ještě nejsou na disku). Cloudflare by navíc takovou 404 u `.js` mohl pár minut cachovat. Na serveru zůstává posledních 5 verzí webu (rychlý návrat, viz [Návrat na předchozí verzi](#návrat-na-předchozí-verzi)).
- **Záloha před migrací**: noční záloha by znamenala ztrátu objednávek zadaných ten den. Drží se posledních 10 záloh z deploye a žádná starší než 30 dní (osobní údaje, stejná retence jako noční zálohy).
- Skript je **idempotentní**: opakované spuštění se stejným commitem nasadí totéž znovu (nová záloha, nová složka webu se stejným obsahem) a nic nerozbije. Dva deploye současně zastaví zámek (`flock` na `.git/pekarna-deploy.lock`; drží ho i nová verze skriptu po re-exec, pm2 ho nedědí).
- **Bezpečné cesty webu.** `DEPLOY_WEB_ROOT` i `DEPLOY_WEB_RELEASES` musí být absolutní, bez `.`/`..` a `//`, nesmí to být systémový nebo sdílený kořen (`/`, `/var/www`, `/srv`, `/home`, domovský adresář…, i přes symlink), adresář verzí nesmí být doc root, jeho rodič ani ležet v aktuální verzi webu (cíl symlinku) a nic z toho se nesmí překrývat s repozitářem. Úklid maže **jen** skutečné podadresáře se jménem přesně ve formátu `RRRRMMDD-HHMMSS-<commit>` (tak je skript sám pojmenovává), nikdy cíl doc rootu; cizí soubory, složky a symlinky v adresáři verzí nechá být. Testuje `scripts/deploy.test.sh` (běží v CI).
- **Práva**: verze webu `755`/`644` (Apache čte), zálohy `600` v adresáři `700` (osobní údaje; nový adresář skript založí s `700`, u existujícího jen upozorní na volnější práva), `.env` by mělo mít `600` (jinak upozornění).
- `set -euo pipefail`, každá chyba končí hláškou `CHYBA: …` s tím, co se (ne)stalo a kde hledat dál.

### pm2 (`ecosystem.config.cjs`)

- Jeden proces `pekarna-api` (fork), `node --env-file=<repo>/.env apps/api/dist/main.js`, `max_memory_restart: 300M`.
- `env` vynucuje `NODE_ENV=production`, `HOST=127.0.0.1`, `PORT=3200`, `TZ=Europe/Prague`. Mají přednost před `.env` (Node proměnné ze souboru nepřepíše), takže omyl v `.env` nevystaví API ven ani nevypne `Secure` u cookie.
- Interpret je přesně ten `node`, jehož verzi zkontroloval deploy skript (`PEKARNA_NODE_BIN`), ne Node démona pm2, které sdílí Journal a berich-td-server. Bez `PEKARNA_NODE_BIN` konfigurace záměrně selže (žádný tichý návrat k `node` démona), API se proto spouští jen přes `scripts/deploy.sh`.
- `pm2 save` ukládá seznam **všech** procesů uživatele v jejich aktuálním stavu, tedy i Journalu a berich-td-serveru. To je v pořádku (pm2 je sdílené a uložený stav odpovídá tomu, co běží); jen pokud je některá sousední aplikace zrovna záměrně zastavená, zůstane zastavená i po restartu serveru.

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
   | `DEPLOY_SITE_URL` | volitelně `https://pekarna.berich.cz`: na konci deploye se ověří, že web vrací aplikaci |

3. **Nanečisto** (ověří `.env`, Node, nástroje a cesty, udělá `git fetch` a ukáže commity, které by `git pull` přinesl, a vypíše kroky; aplikaci, databázi, pm2 ani web nemění):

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
   curl -s -A "$UA" https://pekarna.berich.cz/ | grep -Eo '<script[^>]*>'   # jen <script src="main-…">, nic inline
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
| `npm ci` / build selže | web beze změny; **API běží se starým kódem v paměti, ale `node_modules`/`dist` na disku jsou nové nebo rozbité** | API nerestartovat. Návrat kódu na předchozí commit (níže), nebo oprava přes PR a nový deploy |
| `pg_dump selhal` | migrace ani restart neproběhly; na disku je už nový build | ověřit `pg_dump` (verze 17) a `DATABASE_URL`, spustit znovu; do té doby API nerestartovat (restart by spustil nový kód proti staré DB) |
| `migrace selhala` | API se nerestartovalo, web beze změny; na disku nový build | [zadání pro admina, bod 6](zadani-pro-admina.md#6-postup-při-selhání-migrace-pro-informaci) (záloha je ve výpisu skriptu); API nerestartovat, dokud není vyřešeno |
| `pm2 startOrReload selhal` / `API neodpovídá` / `/api/ready selhalo` / `se po startu restartoval` | migrace proběhla, **nové API neběží nebo padá** (výpadek API pro zákazníky), web zůstal na předchozí verzi | `pm2 logs pekarna-api --lines 100 --nostream`; rychlá oprava a nový deploy, nebo návrat kódu níže (pokud byla migrace zpětně kompatibilní, stará verze s novým schématem poběží) |

### Návrat na předchozí verzi

Migrace se automaticky nevracejí. Návrat kódu je bez obnovy databáze bezpečný, když nová migrace byla zpětně kompatibilní (pravidlo výše) nebo když žádná nebyla. Jinak nejdřív obnovit databázi ze zálohy z deploye (cestu vypsal skript v kroku „Záloha databáze“), jako role `pekarna`:

```bash
pg_restore --clean --if-exists --no-owner -d "postgresql://pekarna@127.0.0.1:5432/pekarna" ~/pekarna-zalohy-deploy/pekarna-predeploy-<…>.dump
# heslo: PGPASSWORD z DATABASE_URL v .env (nebo ~/.pgpass); objednávky zadané po záloze se ztratí
```

Návrat kódu (API i web) na předchozí nasazený commit:

```bash
cd ~/apps/bakery
git log --oneline -5                       # najít předchozí nasazený commit
git reset --hard <commit>                  # lokální main na serveru o krok zpět
scripts/deploy.sh --skip-pull              # nasadí <commit>: npm ci, build, záloha, migrate (nic nového), pm2, web
```

Další běžný `scripts/deploy.sh` (po opravě v `main`) se `git pull --ff-only` vrátí na aktuální `main`.

Jen web (API je v pořádku): přepnout symlink na předchozí složku v `releases/`:

```bash
ln -sfn <DOCROOT_PARENT>/releases/<předchozí> <DOCROOT>.new && mv -Tf <DOCROOT>.new <DOCROOT>
```

## Lokální zkouška skriptu (bez serveru)

Funkce skriptu (cesty webu a úklid verzí, čtení `.env`, kontrola inline JavaScriptu, připojení pro `pg_dump`, `NODE_ENV`) testuje `bash scripts/deploy.test.sh`; v CI běží spolu se `shellcheck`.

`scripts/deploy.sh --dry-run` jde spustit lokálně v klonu s `.env` (kontroly proběhnou naostro, chybějící `pm2`, `pg_dump` nebo doc root jsou jen `POZOR`, kroky se vypíšou). Nastavení jde přepsat proměnnými prostředí (mají přednost před `.env`):

```bash
DEPLOY_BRANCH=$(git branch --show-current) scripts/deploy.sh --dry-run
```

Celý běh naostro lze lokálně vyzkoušet s náhradami `pm2` a `pg_dump` na začátku `PATH` (skripty, které místo pm2 spustí API na volném portu a obslouží `pid`/`jlist`, a `pg_dump` zavolají v kontejneru `docker compose`), dočasným doc rootem a `DEPLOY_API_URL` na port té instance:

```bash
PATH="<adresář s náhradami>:$PATH" DEPLOY_BRANCH=$(git branch --show-current) \
  DEPLOY_WEB_ROOT=/tmp/pekarna-www/current DEPLOY_BACKUP_DIR=/tmp/pekarna-zalohy \
  DEPLOY_API_URL=http://127.0.0.1:<port> scripts/deploy.sh --skip-pull
```
