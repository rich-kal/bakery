# Požadavek na správce serveru — nasazení pekarna.berich.cz

**Priorita:** běžná. Blokuje první nasazení (issue C.1), nic jiného na serveru neovlivní.
**Kontakt při nejasnostech:** doplní vlastník při odeslání (v repozitáři záměrně není).
**Co chceme zpátky:** potvrzení jednotlivých bodů (stačí odškrtnout přehled níž), cesty a názvy, které zvolíš (doc root, umístění záloh, název vhostu), a odpovědi na otázky na konci.

> Dokument je v repozitáři jako `docs/ops/zadani-pro-admina.md`. Hesla, IP adresy, cesty v domovských adresářích ani e-maily v něm nejsou: kde je potřeba hodnota, je tam `<…>` a poznámka, kdo ji dodá.

---

## Kontext

`pekarna.berich.cz` je malá webová aplikace pro pekárnu: zákazníci si z mobilu rezervují pečivo na další den, prodavačka u pultu odškrtává výdeje a zapisuje telefonické objednávky, pekař ráno vidí plán výroby. Provoz je malý (desítky až nízké stovky objednávek denně), data jsou jméno, telefon a případně e-mail zákazníka plus objednávky.

Nasazení je **stejné jako u beRich Journalu a berich-td-serveru** na tomtéž serveru, žádný Docker:

```
prohlížeč ──HTTPS──> Cloudflare (proxy) ──HTTPS──> Apache vhost pekarna.berich.cz
                                                     ├─ /api/*  → ProxyPass → 127.0.0.1:3200 (NestJS pod pm2)
                                                     └─ ostatní → statické soubory (Angular build) + SPA fallback
NestJS ──> PostgreSQL 17 (lokální, databáze `pekarna`, vlastní role)
```

- **API**: NestJS, jeden proces pod pm2 (stejné pm2 a stejný uživatel jako Journal), poslouchá jen na `127.0.0.1:3200`, všechny cesty pod prefixem `/api`. Healthchecky: `/api/health` (bez DB), `/api/ready` (s dotazem do DB). Dokumentace API (Swagger UI) na `/api/docs`.
- **Web**: statický Angular build (`index.html`, `favicon.svg` a soubory `main-<hash>.js`, `chunk-<hash>.js`, `styles-<hash>.css`). Klientské routy (`/admin`, `/admin/vydej`, …) obsluhuje aplikace v prohlížeči, server pro ně musí vrátit `index.html`.
- **Deploy** dělá vlastník skriptem `scripts/deploy.sh` pod svým uživatelem: `git pull --ff-only`, `npm ci`, build, záloha DB (`pg_dump`), `prisma migrate deploy`, `pm2 startOrReload`, `pm2 save`, `curl` na `/api/health` a `/api/ready`, nakonec kopie web buildu do nové složky a přepnutí symlinku doc rootu. Root ani sudo skript nepotřebuje. Podrobně v `docs/ops/nasazeni.md`.

Co od tebe potřebujeme, je jednorázová příprava: DNS, vhost, databáze, zálohy. Další deploye už zásah správce nepotřebují.

---

## Přehled

| # | Změna | Kdo |
|---|---|---|
| 1 | DNS záznam v Cloudflare (proxy), TLS | admin |
| 2 | Apache vhost: doc root, SPA fallback, proxy `/api`, `mod_remoteip`, hlavičky, cache | admin |
| 3 | PostgreSQL 17: databáze `pekarna`, role bez superuživatele, jen lokálně | admin |
| 4 | Node ≥ 22.22.3 (zatím jen nahlásit verzi), pm2 po restartu serveru | admin nahlásí, varianta po domluvě |
| 5 | Noční `pg_dump` cronem, retence, test obnovy | admin |
| 6 | Postup při selhání migrace | vlastník (pro informaci) |
| 7 | Ověření | admin + vlastník |

---

## 1. DNS a Cloudflare

- Záznam `pekarna` v zóně `berich.cz` (A/AAAA na server, stejně jako ostatní subdomény), **proxy zapnutá** (oranžový mráček).
- SSL/TLS režim zóny **Full (strict)**, jak už je pro ostatní subdomény. Certifikát na originu stejným způsobem jako u ostatních vhostů (Cloudflare Origin CA nebo Let's Encrypt, podle toho, co používáš).
- Pro tuto subdoménu prosím **nezapínat** funkce, které přepisují HTML a rozbily by CSP (viz bod 2.4):
  - Rocket Loader,
  - Email Address Obfuscation,
  - „Cache Everything“ (cachovat se smí jen statické soubory podle `Cache-Control` z originu, nikdy `/api/*` ani `index.html`).
- Pokud by v Cloudflare pro zónu existovalo pravidlo přidávající CSP hlavičku (u Journalu bylo), pro `pekarna.berich.cz` ho prosím nepoužívat. CSP nastavuje vhost a dvě různé CSP se sčítají (prohlížeč vynutí průnik).

---

## 2. Apache vhost

Potřebné moduly: `ssl`, `rewrite`, `headers`, `proxy`, `proxy_http`, `remoteip` (u Journalu jsou kromě `remoteip` pravděpodobně všechny zapnuté).

### 2.1 Ukázková konfigurace

Název souboru, cesty k certifikátům a umístění doc rootu podle tvých zvyklostí. Apache potřebuje jen čtení.

**Doc root je symlink, který přepíná deploy** (nová verze webu se nakopíruje vedle a symlink se atomicky přehodí, takže Apache nikdy neservíruje napůl nakopírovaný web). Prosím tedy:

- `<DOCROOT>` = cesta k symlinku, např. `/var/www/pekarna/current`; symlink vytvoří první deploy. Klidně ho připrav jako prázdný adresář, deploy ho při prvním běhu nahradí.
- **Nadřazený adresář** (`/var/www/pekarna`) vlastní uživatel, pod kterým běží deploy (stejný jako u Journalu), práva `0755`. Deploy do něj zapisuje symlink a složku `releases/` s posledními verzemi webu.
- `+FollowSymLinks` (v ukázce je) a žádné `SymLinksIfOwnerMatch`, ať Apache symlink následuje.

```apache
<VirtualHost *:80>
    ServerName pekarna.berich.cz
    Redirect permanent / https://pekarna.berich.cz/
</VirtualHost>

<VirtualHost *:443>
    ServerName pekarna.berich.cz

    SSLEngine on
    # SSLCertificateFile / SSLCertificateKeyFile – stejně jako u ostatních vhostů

    # --- Skutečná IP klienta za Cloudflare (2.2) ---
    RemoteIPHeader CF-Connecting-IP
    RemoteIPTrustedProxyList /etc/apache2/cloudflare-ips.txt

    # %a = IP klienta po mod_remoteip (ne adresa edge serveru Cloudflare)
    LogFormat "%a %l %u %t \"%r\" %>s %b \"%{Referer}i\" \"%{User-Agent}i\" %D" pekarna
    CustomLog <LOG_DIR>/pekarna-access.log pekarna
    ErrorLog  <LOG_DIR>/pekarna-error.log

    # --- API (NestJS pod pm2) ---
    ProxyRequests Off
    ProxyPreserveHost On
    RequestHeader set X-Forwarded-Proto "https"
    # /api bez lomítka by jinak spadl do SPA fallbacku a vrátil index.html
    RedirectMatch 301 ^/api$ /api/
    ProxyPass        /api/ http://127.0.0.1:3200/api/ retry=0 timeout=30
    ProxyPassReverse /api/ http://127.0.0.1:3200/api/

    # --- Statický web ---
    DocumentRoot <DOCROOT>
    <Directory <DOCROOT>>
        Options -Indexes -MultiViews +FollowSymLinks
        AllowOverride None
        Require all granted
        DirectoryIndex index.html

        # SPA fallback (2.3)
        RewriteEngine On
        # existující soubor nebo adresář → napřímo
        RewriteCond %{REQUEST_FILENAME} -f [OR]
        RewriteCond %{REQUEST_FILENAME} -d
        RewriteRule ^ - [L]
        # neexistující soubor s příponou (např. starý chunk po deployi) → 404, ne index.html
        RewriteRule \.[A-Za-z0-9]{1,8}$ - [R=404,L]
        # vše ostatní jsou klientské routy aplikace → index.html
        RewriteRule ^ /index.html [L]

        # Bezpečnostní hlavičky jen pro web (2.4). Odpovědi /api/* mají vlastní hlavičky
        # z aplikace (helmet), proto jsou tady v <Directory>, které se na proxy nevztahuje.
        Header always set Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests"
        Header always set Strict-Transport-Security "max-age=31536000"
        Header always set X-Content-Type-Options "nosniff"
        Header always set X-Frame-Options "DENY"
        Header always set Referrer-Policy "strict-origin-when-cross-origin"
        Header always set Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()"

        # Cache (2.5). Záměrně `Header set` BEZ `always`: hlavička jde jen na úspěšné (2xx)
        # odpovědi, ne na 404 chybějícího chunku během deploye (viz 2.5).
        <FilesMatch "-[A-Za-z0-9_-]{8}\.(js|css)$">
            Header set Cache-Control "public, max-age=31536000, immutable"
        </FilesMatch>
        <Files "index.html">
            Header set Cache-Control "no-cache"
        </Files>
    </Directory>

    # Tečkové soubory a adresáře (.git, .env …) na veřejnost nepatří (pro jistotu, build je nemá).
    # Výjimka: /.well-known/ (ACME výzvy Let's Encrypt, security.txt), jinak by neprošla obnova certifikátu.
    <LocationMatch "^/(?!\.well-known/)(.*/)?\.">
        Require all denied
    </LocationMatch>
</VirtualHost>
```

Poté:

```bash
apachectl configtest && systemctl reload apache2
```

Dokud vlastník nenasadí první build, doc root je prázdný a web vrací 404/403. To je v pořádku, ověření webu (bod 7) až po prvním deployi.

### 2.2 `mod_remoteip` a rozsahy Cloudflare (důležité)

API omezuje počet vytvořených objednávek z jedné IP adresy (ochrana proti botům). Bez `mod_remoteip` by aplikace viděla jako klienta **adresu edge serveru Cloudflare** a limit by omezil všechny zákazníky dohromady.

- `RemoteIPHeader CF-Connecting-IP` + `RemoteIPTrustedProxyList` se **seznamem rozsahů Cloudflare** v souboru (výše `/etc/apache2/cloudflare-ips.txt`, jeden rozsah na řádek). Hlavičce se věří jen u požadavků, které opravdu přišly z Cloudflare; od kohokoli jiného se ignoruje.
- Rozsahy prosím **nepřepisovat ručně do konfigurace**, ale vzít z oficiálního seznamu a ideálně ho občas obnovit (Cloudflare ho mění zřídka, ale mění):
  - <https://www.cloudflare.com/ips/> (textově <https://www.cloudflare.com/ips-v4> a <https://www.cloudflare.com/ips-v6>).
- Pokud už tenhle soubor/konfiguraci máš pro jiný vhost, použij stejný.

Jak to funguje dál: `mod_proxy` při předání na `127.0.0.1:3200` připíše do `X-Forwarded-For` už skutečnou IP klienta (tu z `mod_remoteip`). Aplikace věří `X-Forwarded-For` jen od proxy na loopbacku (`trust proxy = loopback`) a bere poslední adresu, kterou připsal Apache. Podvržená `X-Forwarded-For` od klienta tedy nic nezmění.

### 2.3 SPA fallback a HTTP 404

Rozhodnutí (z issue #13):

- Existující soubor → servíruje se napřímo.
- **Neexistující cesta s příponou** (`/chunk-ABCD1234.js`, `/neco.png`) → **HTTP 404**. Hlavně kvůli tomu, aby prohlížeč se starou verzí stránky po deployi nedostal místo JavaScriptu HTML s kódem 200 (to končí nesrozumitelnou chybou místo čistého znovunačtení).
- Ostatní cesty (`/admin`, `/admin/vyroba`, i neexistující `/cokoli`) → `index.html` s **HTTP 200**. Neexistující klientské routy řeší aplikace sama (zobrazí „stránka nenalezena“). Že tu je 200 místo 404, je u SPA běžný kompromis a pro tuto aplikaci (bez SEO) nevadí.
- `/api/*` do fallbacku nikdy nespadne, `ProxyPass` má přednost. Neznámé `/api/...` vrací 404 z aplikace (JSON).

### 2.4 Bezpečnostní hlavičky a CSP

- Hlavičky ve vhostu platí **jen pro statický web**. Odpovědi API (včetně Swagger UI na `/api/docs`) si hlavičky nastavují samy v aplikaci (knihovna helmet: vlastní CSP, HSTS, `nosniff`, `X-Frame-Options` …). Proto jsou `Header` direktivy uvnitř `<Directory>`, ne na úrovni vhostu: nedojde ke zdvojení ani k CSP, která by Swagger UI rozbila.
- CSP pro web je přísná (`script-src 'self'`, žádné inline skripty, žádné externí zdroje). Dvě výjimky a proč:
  - `style-src 'unsafe-inline'`: Angular vkládá styly komponent jako `<style>` za běhu. Bez toho by aplikace byla nenastylovaná. Riziko je malé (styly nespouští kód).
  - `img-src data:`: drobné ikony vložené přímo v CSS.
- **Předpoklad na naší straně (splněno, #42):** produkční `index.html` neobsahuje žádný inline skript (Angular má vypnuté vkládání kritického CSS, hlavní stylesheet se načítá běžným `<link>`), takže `script-src 'self'` projde bez výjimky a bez hashe.
- HSTS bez `includeSubDomains` a bez `preload`: hlavička poslaná z `pekarna.berich.cz` platí pro tento host (s `includeSubDomains` i pro jeho případné subdomény `*.pekarna.berich.cz`, ne pro ostatní služby pod `berich.cz`). Subdomény pekárna nemá, takže `includeSubDomains` nic nepřináší, a `preload` je závazek na dlouho dopředu, o který tu nejde. Pokud HSTS pro tento host už nastavuje Cloudflare, řádek klidně vynech, ať není dvakrát.

### 2.5 Cache

- Soubory s hashem v názvu (`main-<hash>.js`, `chunk-<hash>.js`, `styles-<hash>.css`) se při změně přejmenují → **cache na rok, `immutable`**.
- `index.html` → **`no-cache`** (prohlížeč i Cloudflare si vždy ověří aktuální verzi), jinak by po deployi zákazníci dostávali starou aplikaci odkazující na smazané chunky.
- Ostatní (`favicon.svg`) bez zvláštního nastavení, výchozí chování stačí.
- **Cache hlavičky jen na úspěšné odpovědi** (`Header set` bez `always`). Proč: `<FilesMatch>` se vyhodnocuje podle jména v URL, i když soubor neexistuje. Během deploye (chvíli před nakopírováním nových souborů, nebo když prohlížeč se starou verzí žádá smazaný chunk) vrací server 404. S `always` by ta 404 dostala `max-age=31536000, immutable` a prohlížeč i Cloudflare by si chybu zapamatovaly na rok, i když soubor o vteřinu později existuje. Bez `always` se 404 necachuje a další požadavek už soubor dostane.
- Komprese: stačí ta od Cloudflare. Pokud máš `mod_deflate` zapnutý globálně, nevadí.

---

## 3. PostgreSQL 17

Stávající lokální PostgreSQL 17, nová databáze a vlastní role, **ne superuživatel**. Jako superuživatel (`sudo -u postgres psql`):

```sql
CREATE ROLE pekarna LOGIN PASSWORD '<heslo – vygeneruj, viz níž>'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE DATABASE pekarna OWNER pekarna ENCODING 'UTF8' TEMPLATE template0;
REVOKE CONNECT ON DATABASE pekarna FROM PUBLIC;
GRANT CONNECT ON DATABASE pekarna TO pekarna;
```

- Heslo prosím bez znaků, které je nutné escapovat v URL (např. `openssl rand -hex 24`), jde přímo do `DATABASE_URL`. **Pošli ho vlastníkovi bezpečným kanálem**, do `.env` na serveru si ho zapíše sám (`chmod 600`). Do repozitáře nikdy.
- Role vlastní databázi, takže si migrace (`prisma migrate deploy`) tabulky vytvoří samy ve schématu `public`. Žádná další práva ani rozšíření nejsou potřeba. Stínová databáze (Prisma `migrate dev`) se na serveru nepoužívá, proto `CREATEDB` není potřeba.
- **Jen lokální přístup**: `listen_addresses` beze změny (localhost), v `pg_hba.conf` jen spojení přes loopback/socket, např.:

  ```
  host  pekarna  pekarna  127.0.0.1/32  scram-sha-256
  host  pekarna  pekarna  ::1/128       scram-sha-256
  ```

  (Pokud už máš obecné pravidlo pro lokální spojení se `scram-sha-256`, nic přidávat netřeba.)
- Řetězec pro aplikaci (vlastník doplní heslo): `postgresql://pekarna:<heslo>@127.0.0.1:5432/pekarna?schema=public`.
- Časová zóna databáze nevadí, aplikace počítá v `Europe/Prague` sama.

---

## 4. Node a pm2

- **Node ≥ 22.22.3 a < 23.** Repozitář má `engine-strict`, na jiné verzi selže už `npm ci` (Angular 22 vyžaduje 22.22.3+). **Teď prosím nic neměň, jen nahlas** výstup `node -v` a `which node` u uživatele, pod kterým běží deploy a pm2, a jak je Node nainstalovaný (otázka 5). O variantě rozhodneme až podle odpovědi, protože Node sdílí Journal a berich-td-server:
  - **Verze 22.22.3 až 22.x:** nic se nedělá.
  - **Starší 22.x, varianta A – globální aktualizace v rámci řady 22.x** stejným způsobem, jakým je Node nainstalovaný. Jen po souhlasu vlastníka sousedních aplikací (Journal, berich-td-server), protože se restartují s novým Node. V rámci jedné hlavní verze je to běžná bezpečnostní aktualizace.
  - **Varianta B – samostatný Node jen pro pekárnu**, globální Node se nemění: Node 22.22.x rozbalený do vlastního adresáře (`<NODE_DIR>`, např. oficiální tarball, ne systémový balíček). Vlastník ho nastaví v `.env` jako `DEPLOY_NODE_DIR=<NODE_DIR>`: deploy skript si `<NODE_DIR>/bin` dá na začátek `PATH` (kvůli `npm ci`, buildu a Prisma CLI) a pm2 spustí proces pekárny přesně tímto `node` (`interpreter` v `ecosystem.config.cjs` dosadí deploy skript). pm2 samotné běží dál na globálním Node, procesy Journalu se nedotknou.
  - **Novější než 22 (23+):** `engines` povoluje jen `<23`, takže `npm ci` selže. Globální Node kvůli tomu nesnižovat; pro pekárnu se použije varianta B s 22.22.x.
- **Rollback Node:** varianta A – vrátit předchozí verzi stejným správcem balíčků a `pm2 restart all --update-env`, B – smazat `<NODE_DIR>` (globálně se nic neměnilo; pekárna pak neběží, dokud se nenastaví A).
- **pm2**: sdílené s Journalem, stejný uživatel. Nový proces `pekarna-api` (jeden, `instances: 1`) si přidá vlastník deployem, od tebe nic.
- **Start po restartu serveru**: `pm2 startup` už pro Journal nejspíš nastavené je. Prosím jen ověř, že systemd jednotka pm2 existuje a je povolená. Proces se do ní dostane přes `pm2 save` v deploy skriptu. Pozor: `pm2 save` ukládá seznam **všech** procesů uživatele v jejich aktuálním stavu (i Journalu); pokud by byl Journal zrovna záměrně zastavený, po restartu serveru zůstane zastavený. Je to běžné chování pm2, jen ať o něm víš.
- **Rotace logů**: API loguje JSON na stdout, pm2 ho ukládá do `~/.pm2/logs`. Pokud pro Journal už rotace běží (`pm2-logrotate` nebo logrotate), platí i pro pekárnu. Pokud ne, viz otázky na konci.

Pro informaci, co řešíme na naší straně (nic pro tebe): `NODE_ENV=production` vynucuje `ecosystem.config.cjs` a deploy skript odmítne `.env` s jinou hodnotou (bez něj by cookie neměla `Secure` a seed by mazal data bez `--force`), `npm ci` včetně devDependencies (Prisma CLI a Angular build je potřebují), proces naslouchá jen na `127.0.0.1`.

---

## 5. Zálohy databáze

### Co a jak často

| co | jak často | retence | proč |
|---|---|---|---|
| celá databáze `pekarna`, `pg_dump -Fc` | 1× denně v noci (např. 02:30) | **30 dní** | Objednávky na zítřek se uzavírají ve 14:00 předchozího dne, přes noc se data skoro nemění. Historie pro plán výroby sahá 4 týdny zpátky. |

Objem je zanedbatelný: jednotky MB i po roce provozu. Častější zálohy nemají smysl, pekárna při výpadku přijde nanejvýš o objednávky ze dne, které se dají dohledat (telefon, e-mail zákazníkovi).

Retence 30 dní je zároveň **horní hranice kvůli osobním údajům** (jméno, telefon zákazníků): delší dobu bychom museli uvádět v informacích o zpracování. Pokud nastavíš jinou, dej prosím vědět přesné číslo.

Umístění: na zálohovací disk vedle záloh Journalu, cestu zvol ty (`<BACKUP_DIR>`). Prosím jen ne do doc rootu ani do adresáře s kódem.

Zálohy obsahují osobní údaje zákazníků, proto:

- `<BACKUP_DIR>` vlastní `postgres`, práva `0700` (`install -d -o postgres -g postgres -m 0700 <BACKUP_DIR>`);
- skript nastaví `umask 077`, takže dumpy vzniknou jako `0600`;
- pokud se zálohy kopírují mimo server (offsite), prosím šifrovaně (např. `gpg`/`age` nebo šifrované úložiště), stejně jako u Journalu.

### Příkaz (cron jako `postgres`, bez hesla přes socket)

```bash
#!/usr/bin/env bash
# /usr/local/bin/pekarna-backup.sh (název a umístění dle tebe)
set -euo pipefail
umask 077
DIR=<BACKUP_DIR>
FILE="$DIR/pekarna-$(date +%Y%m%d-%H%M).dump"

pg_dump -Fc -d pekarna -f "$FILE.tmp"
# Prázdný nebo poškozený dump nesmí vytlačit poslední dobrý.
test -s "$FILE.tmp"
# Přečte obsah archivu (hlavička a seznam objektů): odhalí useknutý nebo nečitelný soubor.
# Neověří, že data jdou obnovit, na to je pravidelný test obnovy níž.
pg_restore --list "$FILE.tmp" > /dev/null
mv "$FILE.tmp" "$FILE"

# Mazat staré až po úspěšné záloze.
find "$DIR" -name 'pekarna-*.dump' -mtime +30 -delete
```

Spouštění jako samostatný soubor v `/etc/cron.d/` (formát se sloupcem uživatele), ne v crontabu uživatele, např. `/etc/cron.d/pekarna-backup`:

```cron
# /etc/cron.d/pekarna-backup
30 2 * * *  postgres  /usr/local/bin/pekarna-backup.sh
```

Dvě prosby z Journalu, kde jsme na to naletěli:

1. **Kontrola návratového kódu a nenulovosti souboru dřív, než se maže starý** (skript výš to dělá).
2. **Dát vědět, když záloha selže** (e-mail z cronu nebo co používáš pro Journal). Tiše nefungující záloha je horší než žádná.

Pokud bys spouštěl `pg_dump` s `DATABASE_URL` z `.env` aplikace místo přes socket jako `postgres`: `pg_dump` **odmítá parametr `?schema=public`** na konci URL, je potřeba ho useknout (`${DATABASE_URL%%\?*}`).

### Test obnovy

Prosím poprvé po prvním deployi (až jsou v DB demo data) a pak **pravidelně, jednou měsíčně** (ručně nebo cronem) vyzkoušet obnovu posledního dumpu na pomocnou databázi a dát vědět, že prošla (první výsledek a pak jen při selhání):

```bash
sudo -u postgres createdb pekarna_restore_test
sudo -u postgres pg_restore --no-owner -d pekarna_restore_test <BACKUP_DIR>/pekarna-<datum>.dump
sudo -u postgres psql -d pekarna_restore_test -c 'SELECT count(*) FROM "Order";' -c 'SELECT count(*) FROM "Product";'
sudo -u postgres dropdb pekarna_restore_test
```

Počty musí být nenulové a odpovídat produkční databázi.

---

## 6. Postup při selhání migrace (pro informaci)

Řeší vlastník, od tebe je potřeba jen v kroku „obnova ze zálohy“. Popisujeme to tady, aby bylo jasné, co se na serveru může dít.

Deploy skript spouští `prisma migrate deploy` **před** restartem API, takže při selhání migrace se API nerestartuje a běžící proces dál obsluhuje se starým kódem v paměti. Na disku už je ale nový build (`npm ci` a build proběhly před migrací): API do vyřešení **nerestartovat** (`pm2 restart`), restart by spustil nový kód proti nezmigrované databázi. Prisma ale selhanou migraci zapíše do tabulky `_prisma_migrations` a **další `migrate deploy` odmítne pokračovat** (chyba P3009), dokud se stav nevyřeší.

1. Zjistit stav a chybu (v `apps/api`, `.env` se načte z kořene repozitáře):

   ```bash
   npx prisma migrate status
   ```

2. Zkontrolovat, co z migrace stihlo proběhnout. PostgreSQL migraci nemusí vrátit celou; částečné změny vrátit ručně, nebo (v krajním případě) obnovit databázi ze zálohy. Zálohu těsně před `migrate deploy` dělá deploy skript (`pg_dump -Fc` do `DEPLOY_BACKUP_DIR`, cestu vypíše); obnova jako role `pekarna` (vlastník databáze, není potřeba superuživatel): `pg_restore --clean --if-exists --no-owner -d "<DATABASE_URL bez ?schema=public>" <soubor>`. Jinak zbývá noční záloha z bodu 5.
3. Označit migraci jako vrácenou, například:

   ```bash
   npx prisma migrate resolve --rolled-back 20261211140000_schema_tightening
   ```

4. Opravit příčinu. U migrace `20261211140000_schema_tightening` by to byla nenormalizovaná telefonní čísla (migrace přidává kontrolu formátu `+420XXXXXXXXX`): data opravit, ne kontrolu obejít.
5. Znovu `npm run db:migrate:deploy` (nebo celý `scripts/deploy.sh`).

Na čisté produkční databázi při prvním nasazení tohle nastat nemůže (není co porušit), týká se to pozdějších migrací nad ostrými daty.

---

## 7. Jak ověřit

User-Agent je v příkazech schválně, Cloudflare požadavky bez něj může blokovat.

**Po kroku 1–3 (bez deploye aplikace):**

```bash
apachectl -M | grep -E 'remoteip|proxy_http|headers|rewrite'
sudo -u postgres psql -c '\du pekarna'        # bez atributu Superuser
sudo -u postgres psql -c '\l pekarna'          # vlastník pekarna, UTF8
psql "postgresql://pekarna:<heslo>@127.0.0.1:5432/pekarna" -c 'select 1'   # lokálně projde
node -v; which node                            # jen nahlásit (bod 4), nic neměnit
```

**Po prvním deployi (vlastník dá vědět):**

```bash
UA='Mozilla/5.0'

# API přes Apache i Cloudflare
curl -s -A "$UA" https://pekarna.berich.cz/api/health        # {"status":"ok"}
curl -s -A "$UA" https://pekarna.berich.cz/api/ready         # {"status":"ok"}, při nedostupné DB HTTP 503

# Web a SPA fallback
curl -s -o /dev/null -w '%{http_code}\n' -A "$UA" https://pekarna.berich.cz/admin/vydej          # 200
curl -s -A "$UA" https://pekarna.berich.cz/admin/vydej | grep -o '<title>[^<]*</title>'          # titulek aplikace
curl -s -o /dev/null -w '%{http_code}\n' -A "$UA" https://pekarna.berich.cz/chunk-NEEXISTUJE.js  # 404
curl -sI -A "$UA" https://pekarna.berich.cz/chunk-NEEXIST1.js | grep -ic immutable                 # 0 (404 se necachuje)
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' -A "$UA" https://pekarna.berich.cz/api   # 301 …/api/
curl -s -o /dev/null -w '%{http_code}\n' -A "$UA" https://pekarna.berich.cz/.env                 # 403
curl -s -o /dev/null -w '%{http_code}\n' -A "$UA" https://pekarna.berich.cz/api/neexistuje       # 404 (JSON z API)

# Hlavičky: web má CSP z vhostu a index.html no-cache
curl -sI -A "$UA" https://pekarna.berich.cz/ | grep -iE 'content-security-policy|cache-control|strict-transport|x-frame'
# hashovaný soubor (název vezmi z <script src="main-…"> v index.html): max-age=31536000, immutable
curl -sI -A "$UA" https://pekarna.berich.cz/main-<hash>.js | grep -i cache-control
# API má hlavičky z aplikace, ne z vhostu (CSP je jiná, jen jedna)
curl -sI -A "$UA" https://pekarna.berich.cz/api/health | grep -ic content-security-policy          # 1

# Swagger UI se načte bez chyb CSP (v prohlížeči: https://pekarna.berich.cz/api/docs, konzole bez chyb)

# Skutečná IP klienta v logu: zavolej web ze svého počítače a v logu musí být tvoje veřejná IP,
# ne adresa z rozsahů Cloudflare
tail -n 5 <LOG_DIR>/pekarna-access.log
```

Vlastník navíc ověří v logu API (`pm2 logs pekarna-api`), že u požadavků je IP klienta, ne Cloudflare ani `127.0.0.1`.

**Zálohy:** druhý den ráno je v `<BACKUP_DIR>` nenulový `pekarna-*.dump` a test obnovy (bod 5) prošel.

---

## Rollback

Vše je nové a izolované, nic stávajícího se nemění:

- vhost: `a2dissite <název>` + `systemctl reload apache2`;
- DNS: smazat záznam `pekarna` v Cloudflare;
- databáze: `DROP DATABASE pekarna; DROP ROLE pekarna;` (jen po domluvě s vlastníkem);
- zálohy: odebrat řádek z cronu.

Jediná sdílená změna je případná globální aktualizace Node (bod 4, varianta A), ta se týká i Journalu; její rollback je popsaný tam.

---

## Co dodá vlastník (při odeslání nebo po domluvě)

- kontakt pro nejasnosti (jméno, e-mail/telefon) – do odeslané verze, ne do repozitáře;
- uživatel, pod kterým běží deploy a pm2 (stejný jako u Journalu), a umístění klonu repozitáře;
- obsah `.env` na serveru (`DATABASE_URL` s heslem od tebe, `JWT_SECRET`, hesla demo účtů, případně SMTP) – zapíše si sám;
- termín prvního deploye, po kterém proběhne ověření v bodě 7.

## Co prosím vrať ty

- zvolený `<DOCROOT>` a název vhostu;
- `<LOG_DIR>` (kam jdou logy vhostu), `<BACKUP_DIR>` a nastavenou retenci záloh;
- heslo role `pekarna` (bezpečným kanálem, ne e-mailem v čitelné podobě);
- verzi a způsob instalace Node (bod 4, nic neměnit);
- výsledek testu obnovy.

## Otázky na tebe

1. **Přístup jen z Cloudflare:** chceš na úrovni firewallu nebo vhostu (`Require ip` s rozsahy Cloudflare) povolit HTTPS na origin jen z Cloudflare, jak to řešíš u ostatních subdomén? Jinak jde Cloudflare obejít přímým požadavkem na IP serveru (`mod_remoteip` je i tak bezpečný, hlavičce od cizích adres nevěří).
2. **Obnova seznamu rozsahů Cloudflare:** máš už mechanismus (cron) pro jiný vhost, nebo ho stačí aktualizovat ručně?
3. **Rotace logů pm2:** běží už pro Journal (`pm2-logrotate`/logrotate)? Pokud ne, nastavíme ji společně, nebo ji necháš na nás?
4. **Upozornění při selhání zálohy:** jaký kanál používáš u Journalu (e-mail z cronu, monitoring)? Stejný prosím i tady.
5. **Node:** jaká je verze (`node -v`, `which node`) a jak je nainstalovaný (systémový balíček, NodeSource, nvm)? Podle toho zvolíme variantu A nebo B z bodu 4; do té doby prosím nic neměň.
6. **Cloudflare CSP pravidlo:** existuje v zóně pravidlo, které přidává CSP všem subdoménám? Pokud ano, prosíme o výjimku pro `pekarna.berich.cz`.
7. **`pg_dump` pro deploy:** deploy skript před migrací zálohuje databázi pod uživatelem deploye (přes `DATABASE_URL`, role `pekarna`). Je `pg_dump` a `pg_restore` ve verzi 17 v jeho `PATH` (balíček klienta PostgreSQL 17)? Stačí nahlásit, případně doinstalovat stejným způsobem jako server.
