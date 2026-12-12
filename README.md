# Pekárna – rezervace pečiva a plán výroby

> „Lidé nám volají, aby si zarezervovali chleba a pečivo. Spravovat rezervace a počítat, co napéct, nám zabírá spoustu času.“

Webová aplikace pro malou pekárnu: zákazník si z mobilu sám zarezervuje pečivo, pekař ráno vidí jedno číslo na výrobek a prodavačka u pultu rychle najde a odškrtne objednávku. Původní zadání je v [`CLAUDE.md`](CLAUDE.md).

**Stav nasazení:** aplikace poběží na <https://pekarna.berich.cz>. Zatím tam **neběží**: skripty a dokumentace nasazení jsou hotové ([#59](https://github.com/rich-kal/bakery/pull/59)), čeká se na přípravu serveru adminem (DNS, vhost, databáze) podle [`docs/ops/zadani-pro-admina.md`](docs/ops/zadani-pro-admina.md). Do té doby jde demo spustit lokálně (níže).

## Problém a co demo řeší

Řešíme **méně práce s rezervacemi a správné množství upečeného**, ne e-shop. Za větou majitele jsou čtyři potřeby:

| Potřeba                                                        | Co demo dělá                                                                                                                                                                                | Stav                                                                                                              |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1. **Méně telefonů**: zákazník si rezervuje sám                | Mobilní stránka `/`: den (nejdřív zítra, jen otevřené dny před uzávěrkou), výdejní okno, výrobky s +/– a zbývajícími kusy, jméno a telefon. Výsledek je 4znakový kód.                       | hotovo ([#35](https://github.com/rich-kal/bakery/issues/35))                                                      |
| 2. **Vědět, kolik napéct**                                     | `/admin/vyroba`: na výrobek objednáno + rezerva = **napéct**, vedle historie 4 stejných dnů v týdnu (objednáno / vyzvednuto / nevyzvednuto), zvýraznění objednávek po uzávěrce, tisk na A4. | hotovo ([#32](https://github.com/rich-kal/bakery/issues/32), [#36](https://github.com/rich-kal/bakery/issues/36)) |
| 3. **Hladký výdej**                                            | `/admin/vydej`: dnešní objednávky podle výdejního okna, hledání podle kódu, jména i telefonu, velké tlačítko „Vyzvednuto“, Enter vydá při shodě celého kódu.                                | hotovo ([#33](https://github.com/rich-kal/bakery/issues/33), [#37](https://github.com/rich-kal/bakery/issues/37)) |
| 4. **Telefon nezmizí**: zapsat telefonickou objednávku do 10 s | Doménová služba pro objednávku od personálu (zdroj `PHONE`, bez uzávěrky) je hotová a otestovaná, obrazovka `/admin/nova` ne.                                                               | odloženo (viz [Co dál](#co-dál))                                                                                  |

Demo MVP je **zúžený řez** zadání pro pohovor ([milestone Demo MVP](https://github.com/rich-kal/bakery/milestone/9)): jeden celý tok _zákazník objedná → pekař ho vidí ve výrobě → výdej odškrtne_, poctivě dotažený a otestovaný, místo všech obrazovek napůl.

**Vědomě mimo rozsah:** online platby (platí se při vyzvednutí), registrace zákazníků (telefon stačí jako identifikace), mobilní aplikace (web na mobilu stačí), SMS (placená služba), AI telefonní asistent (Fáze 2), více poboček, sklad a receptury.

## Demo účty

| Role                 | E-mail                      | Heslo                     |
| -------------------- | --------------------------- | ------------------------- |
| Majitel (`OWNER`)    | `majitel@pekarna.berich.cz` | `<heslo doplní vlastník>` |
| Prodavačka (`STAFF`) | `prodej@pekarna.berich.cz`  | `<heslo doplní vlastník>` |

Lokálně mají účty heslo z `.env` (`SEED_OWNER_PASSWORD`, `SEED_STAFF_PASSWORD`), seed žádné výchozí heslo nemá. Zákaznická část přihlášení nepotřebuje.

## Spuštění lokálně

Potřeba: **Node 22.22.3+** (přesná verze v [`.nvmrc`](.nvmrc)), npm 10+, Docker (jen pro PostgreSQL 17).

```bash
cp .env.example .env     # doplň JWT_SECRET (openssl rand -hex 32) a hesla demo účtů SEED_*_PASSWORD
npm ci
docker compose up -d     # PostgreSQL 17 na localhost:5432 (jiný port: POSTGRES_PORT + DATABASE_URL v .env)
npm run db:migrate:deploy
npm run db:seed          # sortiment, nastavení, svátky, 4 týdny historie, demo účty
npm run dev              # API 127.0.0.1:3200 + web http://127.0.0.1:4300
```

- Zákazník: <http://127.0.0.1:4300/>, interní část: <http://127.0.0.1:4300/admin> (výroba `/admin/vyroba`, výdej `/admin/vydej`).
- Swagger: <http://127.0.0.1:3200/api/docs>. Healthcheck `/api/health` (bez DB) a `/api/ready` (s DB).
- Seed je deterministický vůči „dnes“: `npm run db:seed -- --now=2026-12-11T09:00:00+01:00`.

### Testy

```bash
npm run lint    # ESLint, Prettier, typy
npm test        # unit testy API a webu + pojistka e2e databáze
npm run build
# Testy proti DB: samostatná DB pekarna_test (port podle .env); migrace ji založí
export DATABASE_URL=postgresql://pekarna:pekarna@localhost:5432/pekarna_test?schema=public
npm run db:migrate:deploy
npm test -w @pekarna/api
unset DATABASE_URL

# E2E (Playwright), port DB podle .env; PORT=4239 kvůli #60
PORT=4239 E2E_DATABASE_URL=postgresql://pekarna:pekarna@localhost:5432/pekarna_e2e?schema=public npm run e2e
```

- **Testy proti DB** (souběh objednávek, výdej, přihlášení, schéma, seed) běží jen s `DATABASE_URL` v prostředí procesu, `.env` je nenačítá. V CI běží vždy. Potřebují jen migrované schéma, seed ne; testy si data zakládají samy, ale do DB zapisují, proto ne vývojová `pekarna`. `prisma migrate deploy` přednostně bere `DATABASE_URL` z prostředí a chybějící databázi vytvoří.
- **E2E** projde hlavní tok na mobilu (375 px) a tabletu s pevným časem. Databázi `*_e2e` při každém běhu smaže, proto jiný název ani vývojovou DB nepustí. Potřebuje Chromium pro Playwright (`npx playwright install chromium`). `PORT=4239` je v příkazu kvůli chybě [#60](https://github.com/rich-kal/bakery/issues/60): bez něj web dev server převezme `PORT=3200` z `.env` a start skončí timeoutem. Podrobně [`docs/e2e.md`](docs/e2e.md).
- Podrobnosti pro vývojáře (všechny skripty, API, demo data, generovaný klient): [`docs/vyvoj.md`](docs/vyvoj.md).

## Architektura

```mermaid
flowchart LR
  subgraph klient[Zařízení]
    M[Mobil zákazníka]
    T[Tablet / PC u pultu a pekaře]
  end
  CF[Cloudflare<br/>DNS + TLS]
  subgraph server[Vlastní server, bez Dockeru]
    A[Apache vhost<br/>pekarna.berich.cz]
    W[Statický Angular build<br/>SPA fallback]
    N[NestJS API pod pm2<br/>127.0.0.1:3200]
    P[(PostgreSQL 17<br/>DB pekarna)]
  end
  M & T -->|HTTPS| CF --> A
  A -->|/ statické soubory| W
  A -->|ProxyPass /api| N
  N -->|Prisma, transakce + advisory zámek| P
```

```mermaid
flowchart LR
  subgraph repo[Monorepo, npm workspaces]
    API[apps/api<br/>NestJS + Prisma]
    SPEC[libs/api-client/openapi.json]
    CL[libs/api-client<br/>generovaný klient]
    WEB[apps/web<br/>Angular, Signals, Tailwind]
  end
  API -->|npm run api:spec| SPEC -->|npm run api:client<br/>ng-openapi-gen| CL -->|typované služby| WEB
```

- **Monorepo**: `apps/api` (NestJS 12, Prisma 7, PostgreSQL), `apps/web` (Angular 22, standalone komponenty, Signals, lazy routy `/` a `/admin`, Tailwind, žádná UI knihovna), `libs/api-client`.
- **API-first**: OpenAPI dokument i klient jsou v gitu, CI je přegeneruje a selže při rozdílu. Změna API, která rozbije web, spadne při buildu, ne u zákazníka.
- **Doména** (`apps/api/src/domain/`): pravidla ze zadání jako čisté funkce bez DB a bez čtení hodin (čas jde parametrem), pokrytí hlídané na 95 % řádků.
- **Zabezpečení**: přihlášení personálu argon2 + JWT v httpOnly cookie (`SameSite=Strict`), role `OWNER`/`STAFF`, rate limit na objednávku a login, honeypot, helmet, CORS jen na vlastní doménu, přísná CSP z Apache (proto produkční `index.html` nesmí mít inline skript, [#42](https://github.com/rich-kal/bakery/issues/42)). Strukturované logy (pino) s korelačním ID požadavku.
- **Nasazení**: `scripts/deploy.sh` na serveru (`git pull --ff-only`, `npm ci`, build, záloha `pg_dump`, `prisma migrate deploy`, `pm2 startOrReload`, healthcheck, atomické přepnutí webu symlinkem). Postup: [`docs/ops/nasazeni.md`](docs/ops/nasazeni.md), zadání pro admina: [`docs/ops/zadani-pro-admina.md`](docs/ops/zadani-pro-admina.md).

## Proč takto

| Rozhodnutí                                                                                                                                                            | Proč                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Bez stavu `CONFIRMED`** ([#15](https://github.com/rich-kal/bakery/issues/15))                                                                                       | Zadání stav zmiňuje, ale schvalování by pekárně práci přidalo, ne ubralo. Objednávka je potvrzená vytvořením, zákazník hned dostane kód. Přeprodání hlídá kapacita v transakci, takže schvalování kvůli němu potřeba není. Jak ho doplnit, je popsané v issue.                                                                                                        |
| **Kapacita přes advisory zámek (den, výrobek)** ([#20](https://github.com/rich-kal/bakery/issues/20), [PR #28](https://github.com/rich-kal/bakery/pull/28))           | `pg_advisory_xact_lock` v transakci, pak součet kusů a zápis. Zamyká jen daný den a výrobek (ne výrobek na všechny dny jako `SELECT … FOR UPDATE`), zámky se berou ve stálém pořadí (bez deadlocku) a uvolní se samy. Test proti skutečné DB pošle dvě souběžné objednávky na poslední kusy: právě jedna projde, druhá dostane 409. Bez zámku test prokazatelně padá. |
| **Telefon jen český, normalizovaný `+420XXXXXXXXX`** ([PR #22](https://github.com/rich-kal/bakery/pull/22))                                                           | Telefon je jediná identifikace zákazníka. Ať ho kdo napíše s mezerami nebo s `00420`, uloží se stejně, takže výdej a budoucí telefonická objednávka najdou zákazníka podle čísla. Přijímají se jen česká čísla.                                                                                                                                                       |
| **Peníze v haléřích (`int`), den jako `CalendarDate`** ([PR #22](https://github.com/rich-kal/bakery/pull/22), [PR #23](https://github.com/rich-kal/bakery/pull/23))   | Žádné zaokrouhlovací chyby floatu. Den vyzvednutí je řetězec `YYYY-MM-DD`, ne `Date`: „den“ pak nezávisí na časové zóně, ve které se čte (Prisma vrací `@db.Date` jako půlnoc UTC). Okamžiky (uzávěrka, teď) počítá doména v `Europe/Prague`, testy běží i pod jinou `TZ` procesu a přes přechody na letní a zimní čas.                                               |
| **Personál smí i dnešek** ([PR #23](https://github.com/rich-kal/bakery/pull/23))                                                                                      | Rozhodnutí vlastníka po review: zákazník objednává nejdřív na zítřek a do uzávěrky, ale u pultu a po telefonu se objednává i na dnes. Personál uzávěrce nepodléhá, otevírací a zavřené dny platí i pro něj.                                                                                                                                                           |
| **Kód rezervace bez zaměnitelných znaků** ([PR #23](https://github.com/rich-kal/bakery/pull/23))                                                                      | Kód se diktuje do telefonu a čte z papírku i staršími lidmi: abeceda `23456789ACDEFHJKMNPRTUVWXY` vypouští `0 O Q 1 I L` a z dvojic jako `5/S` nechává číslici. Unikátnost v rámci dne hlídá DB.                                                                                                                                                                      |
| **Zúžení na Demo MVP** ([milestone](https://github.com/rich-kal/bakery/milestone/9), [PR #41](https://github.com/rich-kal/bakery/pull/41))                            | Hodnotí se uvažování, ne množství kódu. Raději jeden tok, který funguje celý včetně připraveného nasazení a e2e testu, než všechny obrazovky ze zadání bez testů. Zbytek je v issues a milestones Fáze 3–8.                                                                                                                                                           |
| **Nasazení bez Dockeru, jako ostatní aplikace na serveru** ([PR #2](https://github.com/rich-kal/bakery/pull/2), [PR #59](https://github.com/rich-kal/bakery/pull/59)) | Server už provozuje další Node aplikace pod pm2 za Apache a PostgreSQL 17. Jeden způsob provozu pro všechny aplikace je levnější než zavádět nový. Docker jen lokálně a v CI.                                                                                                                                                                                         |

## Jak vznikal

Celý vývoj je vidět na GitHubu: **issue → PR → CI → AI review → UI test → merge vlastníkem**. Pravidla jsou v [`docs/process.md`](docs/process.md), práce na [boardu Pekárna MVP](https://github.com/users/rich-kal/projects/2).

- Zadání je jen v issues s akceptačními kritérii a UI scénáři. Agent (builder) smí začít jen issue, které vlastník schválil labelem `ready`, pracuje na vlastní větvi a otevře PR s `Closes #<issue>`.
- Nad PR běží CI (lint, build, unit testy proti Postgresu, kontrola driftu OpenAPI, e2e Playwright), agent `reviewer` (jen čte, píše verdikt do PR) a u UI agent `ui-tester` (prohlížeč, mobil a tablet, časy z definice hotového). Merguje jen vlastník, `main` je chráněná.
- Nálezy mimo rozsah se neimplementují, ale zapíšou do issue (např. [#25](https://github.com/rich-kal/bakery/issues/25) z review [#22](https://github.com/rich-kal/bakery/pull/22), odložená doporučení v [#51](https://github.com/rich-kal/bakery/issues/51)).

Co review a testy zachytily, než se to dostalo do `main`:

- **[PR #28](https://github.com/rich-kal/bakery/pull/28), NEEDS CHANGES**: validační chyby objednávky odcházely bez `code`, ačkoli OpenAPI a generovaný klient ho slibovaly. Formulář by se spolehl na typ, který lže.
- **[PR #54](https://github.com/rich-kal/bakery/pull/54), výdej**: při pomalé odpovědi API se smazal rozepsaný text v hledání a Enter mohl vydat **cizí objednávku**. Po opravě re-review našlo regresi: starší načtení seznamu přepsalo právě odškrtnutou objednávku zpět na „Čeká“.
- **[PR #58](https://github.com/rich-kal/bakery/pull/58), e2e**: pojistka proti smazání vývojové DB šla obejít (`localhost` vs. `127.0.0.1`, `CI=1`). Teď e2e pustí jen DB s názvem `*_e2e`/`*_test`, která není `DATABASE_URL`, bez výjimky pro CI, s unit testy.
- **[PR #59](https://github.com/rich-kal/bakery/pull/59), deploy**: úklid starých verzí webu mohl při špatně nastavené cestě smazat cizí adresáře (např. jiný web na serveru). Po opravě re-review zjistilo, že cesta s `//` obešla kontroly cest. Obojí má testy v CI.
- Selhali i sami agenti a pravidla se podle toho zpřísnila: reviewer přepnul hlavní pracovní strom ([PR #41](https://github.com/rich-kal/bakery/pull/41)), builder přepsal popis cizího PR a jiný ukončoval procesy podle portu ([PR #52](https://github.com/rich-kal/bakery/pull/52)).

## Co dál

**Odloženo z MVP** (návrh pořadí podle přínosu pro problém majitele):

1. **Telefonická objednávka `/admin/nova`** (potřeba 4): doménová služba je hotová, chybí endpoint a obrazovka s klávesovými zkratkami a doplněním jména podle telefonu.
2. **Storno odkazem** (token v URL, do uzávěrky): [#21](https://github.com/rich-kal/bakery/issues/21). Token se už generuje a vrací při vytvoření objednávky.
3. **Přehled objednávek** `/admin/objednavky`: filtr, detail, úprava, storno (úprava musí brát stejný zámek kapacity).
4. **Sortiment a nastavení** v UI (dnes jen seed): výrobky, limity, rezervy, uzávěrka, okna, zavřené dny.
5. **`NO_SHOW` job** po zavírací době (dnes jen stav v doméně a v historii seedu).
6. **Potvrzení e-mailem** (bez SMTP jen zalogovat) za rozhraním `NotificationChannel`, aby šlo později přidat SMS. V kódu zatím není.
7. **Stav `CONFIRMED`**, pokud by ho pekárna chtěla: [#15](https://github.com/rich-kal/bakery/issues/15).

Další nápady jsou v issues s labelem [`phase-2`](https://github.com/rich-kal/bakery/issues?q=label%3Aphase-2), např. zapamatování kontaktu v zařízení ([#49](https://github.com/rich-kal/bakery/issues/49)).

**Fáze 2** (z [`CLAUDE.md`](CLAUDE.md), nestaví se):

- **AI telefonní asistent**: přijme hovor, nadiktovanou objednávku založí přes stejné API, přečte shrnutí a pošle potvrzení. Při nejistotě předá člověku, logy hovorů, sledování nákladů na hovor.
- **Předpověď rezervy** z historie (den v týdnu, svátky, počasí) místo ruční rezervy. Historie 4 týdnů v plánu výroby je k tomu první krok.
- **SMS připomínka** den předem, **opakované objednávky** („každou sobotu 2× rohlík“), platba předem u velkých objednávek, více poboček.
