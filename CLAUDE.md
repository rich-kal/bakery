# Pekárna – rezervace pečiva a plán výroby

Zadání pro Claude Code. Projekt je úkol do výběrového řízení (Cod8). Hodnotí se **uvažování o problému**, ne množství kódu.
Výsledek poběží na `https://pekarna.berich.cz` (vlastní server, pm2 + Apache + PostgreSQL, bez Dockeru).

## 1. Problém (slovy majitele)

> „Lidé nám volají, aby si zarezervovali chleba a pečivo. Spravovat rezervace a počítat, co napéct, nám zabírá spoustu času.“

Skutečné potřeby za tím:
1. **Méně telefonů**: zákazník si většinu rezervací udělá sám, bez volání.
2. **Vědět, kolik napéct**: ráno mít jedno číslo na výrobek, ne sčítat papírky.
3. **Hladký výdej**: u pultu rychle najít objednávku a odškrtnout ji.
4. **Telefon nezmizí**: starší zákazníci budou volat dál. Zadat telefonickou objednávku musí jít do 10 sekund.

Neřešíme e-shop ani věrnostní program. Řešíme **méně práce s rezervacemi a správné množství upečeného**.

## 2. Uživatelé

| Role | Zařízení | Co potřebuje |
|---|---|---|
| Zákazník | mobil | Rychle si zarezervovat na zítřek, bez registrace. Potvrzení a možnost zrušit. |
| Prodavačka / výdej | tablet nebo PC u pultu | Dnešní výdeje podle času, odškrtnout vyzvednuté, rychle zapsat telefonickou objednávku. |
| Pekař / majitel | tablet, tisk | Plán výroby na zítřek, nastavení sortimentu, limitů a uzávěrky. |

## 3. Rozsah MVP

### Zákaznická část (veřejná, mobile-first, česky)
- Výběr dne vyzvednutí (jen otevřené dny, nejdřív zítra, max. 7 dní dopředu).
- Výběr výdejního okna (např. 6:30–9:00, 9:00–12:00, 14:00–17:00; konfigurovatelné).
- Seznam pečiva s cenou a počtem kusů (+/–). U každého výrobku je vidět, kolik kusů ještě zbývá, pokud má denní limit.
- Kontakt: jméno + telefon (e-mail nepovinný). Souhlas se zpracováním údajů.
- **Uzávěrka**: na den D se objednává do D-1 14:00 (konfigurovatelné). Po uzávěrce den nejde vybrat.
- Po odeslání: **kód rezervace** (např. `K7P2`), shrnutí a odkaz na zrušení (tajný token v URL), pokud ještě neproběhla uzávěrka.
- Potvrzení e-mailem, pokud je e-mail vyplněný. Bez SMTP serveru se zpráva jen zaloguje.

### Interní část (přihlášení)
- **Výdej (`/admin/vydej`)**: dnešní objednávky seřazené podle výdejního okna, vyhledávání podle kódu, jména a telefonu. Tlačítko „Vyzvednuto“, stav „Nevyzvednuto“ po konci dne. Velká tlačítka, ovladatelné na tabletu.
- **Rychlá objednávka po telefonu (`/admin/nova`)**: jedna obrazovka s klávesovými zkratkami, předvyplněný zítřek. Telefon je hledací pole a doplní jméno ze stejného čísla z dřívějška.
- **Plán výroby (`/admin/vyroba?datum=`)**: hlavní obrazovka pekaře.
  - Pro každý výrobek: objednáno + rezerva na pult = **napéct**.
  - Rezerva je nastavená ručně u výrobku (kusy nebo %).
  - Vedle je **historie posledních 4 stejných dnů v týdnu**: objednáno, vyzvednuto, nevyzvednuto. Pekař vidí, jestli rezervu zvednout nebo snížit.
  - Tisková verze na A4, velká čísla.
  - Plán se „uzamkne“ uzávěrkou. Telefonické objednávky po uzávěrce se do plánu přičtou a jsou zvýrazněné.
- **Objednávky (`/admin/objednavky`)**: přehled podle dne, filtr podle stavu, detail, úprava, storno.
- **Sortiment (`/admin/sortiment`)**: výrobek (název, popis, cena v Kč, jednotka, ve které dny se peče, denní limit, rezerva, aktivní ano/ne).
- **Nastavení (`/admin/nastaveni`)**: uzávěrka, výdejní okna, otevírací dny, zavřené dny (svátky, dovolená), kontakt na pekárnu.

### Vědomě MIMO rozsah (a proč)
- Online platby: pekárna platí při vyzvednutí, platby by přidaly složitost i poplatky bez přínosu k problému.
- Registrace zákazníků: zvyšuje bariéru; telefon stačí jako identifikace.
- Mobilní aplikace ke stažení: web na mobilu je dostačující.
- SMS: placená služba, příprava jen jako rozhraní (`NotificationChannel`).
- AI telefonní asistent: viz Fáze 2. Pro MVP zbytečné riziko a náklad.
- Více poboček, sklad surovin, receptury.

## 4. Doménová pravidla (pokrýt unit testy)

1. **Uzávěrka**: objednávku na den D lze vytvořit nebo zrušit zákazníkem jen do `D-1 cutoffTime` (Europe/Prague). Personál může i po uzávěrce.
2. **Kapacita**: součet kusů výrobku na den (ve stavech NEW a PICKED_UP) nepřekročí denní limit. Stav `CONFIRMED` nemáme, objednávka je potvrzená vytvořením (ruční potvrzování je nápad [#15](https://github.com/rich-kal/bakery/issues/15)). Kontrola probíhá **v DB transakci se zámkem**, aby dvě souběžné objednávky nepřeprodaly poslední kusy.
3. **Dostupnost**: výrobek lze objednat jen na dny, kdy se peče, a jen v otevřený den, který není zavřený.
4. **Stavy objednávky**: `NEW → PICKED_UP | NO_SHOW | CANCELLED`. `NO_SHOW` se nastaví automaticky po zavírací době (job), nebo ručně.
5. **Plán výroby**: `napéct = objednáno (NEW + PICKED_UP) + rezerva`, rezerva = `max(rezervaKs, ceil(objednáno * rezervaPct))`.
6. **Kód rezervace**: 4 znaky bez zaměnitelných znaků (0/O, 1/I), unikátní v rámci dne.
7. Časy a data vždy v `Europe/Prague`, peníze v haléřích (`int`).

## 5. Technologie

- **Monorepo** (npm workspaces): `apps/web` (Angular), `apps/api` (NestJS), `libs/api-client` (generovaný z OpenAPI).
- **Frontend**: Angular (aktuální verze), standalone komponenty, Signals, Reactive Forms, lazy routy `/` a `/admin`. Bez těžkých UI knihoven, stačí vlastní jednoduché komponenty + Tailwind. Mobile-first, kontrast a velikosti vhodné pro starší lidi.
- **Backend**: NestJS + Prisma + PostgreSQL. `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`), Swagger/OpenAPI na `/api/docs`.
- **API-first**: z OpenAPI generovat typovaného klienta pro Angular (`openapi-generator` nebo `ng-openapi-gen`).
- **Auth (admin)**: e-mail + heslo (argon2), JWT v httpOnly cookie, role `OWNER` a `STAFF`.
- **Zabezpečení veřejné části**: rate limiting na vytvoření objednávky (`@nestjs/throttler`), honeypot pole proti botům, helmet, CORS jen na vlastní doménu.
- **Testy**: Jest/Vitest pro doménová pravidla (sekce 4), 1–2 e2e testy (Playwright): zákazník objedná → objeví se ve výrobě → výdej odškrtne.
- **Logování**: strukturované (pino), korelační ID požadavku.

## 6. Datový model (Prisma – výchozí návrh)

```prisma
model Product {
  id           String   @id @default(cuid())
  name         String
  description  String?
  priceHalere  Int
  unit         String   @default("ks")
  bakeDays     Int[]    // 1=po … 7=ne
  dailyLimit   Int?     // null = bez limitu
  bufferPcs    Int      @default(0)
  bufferPct    Float    @default(0)
  active       Boolean  @default(true)
  sortOrder    Int      @default(0)
  items        OrderItem[]
}

model Order {
  id           String      @id @default(cuid())
  code         String      // K7P2
  pickupDate   DateTime    @db.Date
  pickupSlot   String      // "06:30-09:00"
  customerName String
  phone        String
  email        String?
  note         String?
  status       OrderStatus @default(NEW)
  source       OrderSource @default(WEB) // WEB | PHONE | COUNTER
  cancelToken  String      @unique
  createdAt    DateTime    @default(now())
  pickedUpAt   DateTime?
  items        OrderItem[]
  @@unique([pickupDate, code])
  @@index([pickupDate, status])
}

model OrderItem {
  id         String  @id @default(cuid())
  orderId    String
  productId  String
  quantity   Int
  priceHalere Int    // cena v okamžiku objednávky
  order      Order   @relation(fields: [orderId], references: [id], onDelete: Cascade)
  product    Product @relation(fields: [productId], references: [id])
}

model Settings   { id Int @id @default(1) cutoffTime String @default("14:00") daysAhead Int @default(7) pickupSlots String[] openDays Int[] closingTime String @default("17:00") bakeryName String phone String address String }
model ClosedDay  { date DateTime @id @db.Date reason String? }
model User       { id String @id @default(cuid()) email String @unique passwordHash String name String role Role }

enum OrderStatus { NEW PICKED_UP NO_SHOW CANCELLED }
enum OrderSource { WEB PHONE COUNTER }
enum Role { OWNER STAFF }
```

## 7. API (orientačně)

Veřejné: `GET /api/public/catalog?date=`, `GET /api/public/availability?from=&to=`, `POST /api/public/orders`, `GET /api/public/orders/:token`, `POST /api/public/orders/:token/cancel`.
Interní: `POST /api/auth/login|logout`, `GET /api/me`, `GET/POST/PATCH /api/orders`, `POST /api/orders/:id/pickup`, `GET /api/production?date=`, `GET /api/production/history?date=`, CRUD `/api/products`, `GET/PUT /api/settings`, CRUD `/api/closed-days`.

## 8. Seed a demo data

- Realistický sortiment: chléb kmínový 1 kg, chléb žitný, kváskový chléb, rohlík, kaiserka, houska, vánočka (jen pá/so), koláče tvarohové/makové, buchta…
- **4 týdny historie** objednávek s realistickými čísly (víc v pátek a sobotu, 5–10 % nevyzvednutých), aby plán výroby a historie dávaly smysl hned na demu.
- Účty: `majitel@pekarna.berich.cz` (OWNER) a `prodej@pekarna.berich.cz` (STAFF), hesla z `.env`. Demo účty pro Cod8 vypsat v README.

## 9. Nasazení na vlastní server

**Na serveru neběží Docker.** Nasazení stejně jako beRich Journal a berich-td-server (stejný server):
- **API**: NestJS pod **pm2** (`ecosystem.config.cjs`, jeden proces, `node --env-file=.env`), poslouchá jen na `127.0.0.1:<PORT>`.
- **Web**: Angular build jako statické soubory v doc rootu vhostu `pekarna.berich.cz`, SPA fallback na `index.html`.
- **Apache** vhost: doc root pro web + `ProxyPass /api → http://127.0.0.1:<PORT>/api`, TLS. Před ním Cloudflare (DNS). Vhost spravuje admin serveru: zadání pro něj připravit jako dokument (`docs/ops/`), stejně jako u Journalu.
- **Databáze**: stávající PostgreSQL 17 na serveru, vlastní databáze `pekarna` a vlastní role (ne superuživatel).
- **Deploy skript** `scripts/deploy.sh` spuštěný na serveru: `git pull --ff-only`, `npm ci`, build, `prisma migrate deploy`, `pm2 startOrReload`, `pm2 save`, kopie web buildu do doc rootu, `curl` na `/api/health`.
- Healthcheck `/api/health` (bez dotazu do DB) a `/api/ready` (s DB).
- Noční `pg_dump` záloha cronem na hostu.
- Proměnné prostředí v `.env.example`, žádná tajemství v repozitáři.
- **Docker jen lokálně** (`docker-compose.yml` s Postgresem 17 pro vývoj) a v CI (service container). Produkční image se nestaví.
- **Před jakoukoli úpravou serveru (vhost, DNS, pm2, databáze, cron) se zeptej.**

## 10. Postup práce (pro Claude Code)

Pracuj po fázích. **Na začátku každé fáze napiš krátký plán a počkej na schválení.** Malé commity s jasnou zprávou. Po každé fázi spusť testy a lint.

**Proces (agenti, PR, review, UI testy) je v [`docs/process.md`](docs/process.md). Dodržuj ho.** Zkráceně: zadání práce jsou GitHub Issues (milestone = fáze, board Pekárna MVP), agent začne jen issue s labelem `ready`. Každá změna jde přes větev a PR s `Closes #<issue>`, nad PR běží CI, `/review` (agent `reviewer`) a u UI `/ui-test` (agent `ui-tester`). Merguje jen vlastník. Do `main` nikdy nepushuj přímo.

1. **Kostra**: monorepo, NestJS + Prisma + Postgres (lokálně v Dockeru), Angular app, OpenAPI → klient, CI skripty (`lint`, `test`, `build`).
2. **Doména a API**: model, migrace, seed, doménová pravidla + unit testy (uzávěrka, kapacita v transakci, plán výroby).
3. **Zákaznická objednávka**: mobilní flow, potvrzení, storno odkazem.
4. **Interní část**: přihlášení, výdej, rychlá telefonická objednávka.
5. **Plán výroby**: agregace, historie 4 týdnů, tisková verze.
6. **Sortiment a nastavení**.
7. **E2E test, produkční build a nasazení** (pm2 + Apache, deploy skript, zadání pro admina serveru, zálohy) na `pekarna.berich.cz`.
8. **README**: jak spustit, demo účty, architektura (diagram), **„Proč takto“** (rozhodnutí a co je mimo rozsah) a nápady na další rozvoj.

Definice hotového: běží na `https://pekarna.berich.cz`, zákazník udělá objednávku z mobilu za < 1 minutu, pekař ráno vidí jedno číslo na výrobek, výdej najde objednávku do 5 s, testy zelené.

## 11. Fáze 2 (nestavět, jen popsat v README)

- **AI telefonní asistent**: přijme hovor, nadiktovanou objednávku převede na rezervaci přes stejné API, přečte shrnutí a pošle potvrzení. Lidské převzetí při nejistotě, logy hovorů, náklady na hovor.
- Předpověď rezervy z historie (počasí, svátky, den v týdnu) místo ruční rezervy.
- SMS připomínka den předem, opakované objednávky („každou sobotu 2× rohlík“), platba předem pro velké objednávky, více poboček.
