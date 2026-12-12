#!/usr/bin/env bash
# Nasazení pekarna.berich.cz: aktuální `main` → API pod pm2 + statický web v doc rootu.
#
# Spouští vlastník NA SERVERU, v klonu repozitáře, pod uživatelem, pod kterým běží pm2
# (root ani sudo nepotřebuje). Předpoklady a postup: docs/ops/nasazeni.md.
#
# Použití:
#   scripts/deploy.sh             nasadí
#   scripts/deploy.sh --dry-run   zkontroluje prostředí, stáhne (git fetch) a ukáže, co by se nasadilo;
#                                 aplikaci, databázi, pm2 ani web nemění
#   scripts/deploy.sh --skip-pull nasadí to, co je v pracovní kopii (bez git pull)
#
# Nastavení (v `.env` vedle aplikace, nebo jako proměnná prostředí, ta má přednost):
#   DEPLOY_WEB_ROOT       doc root vhostu = symlink, který skript přepíná (povinné), např. /var/www/pekarna/current
#   DEPLOY_WEB_RELEASES   kam se ukládají verze webu (výchozí: <adresář DEPLOY_WEB_ROOT>/releases)
#   DEPLOY_BACKUP_DIR     kam jde záloha DB před migrací (výchozí: ~/pekarna-zalohy-deploy, posledních 10, max. 30 dní)
#   DEPLOY_NODE_DIR       samostatný Node jen pro pekárnu (varianta B v zadání pro admina), volitelné
#   DEPLOY_BRANCH         nasazovaná větev (výchozí: main)
#   DEPLOY_API_URL        kde ověřit API (výchozí: http://127.0.0.1:3200)
#   DEPLOY_HEALTH_TIMEOUT kolik sekund čekat na /api/health po restartu (výchozí: 60)
#   DEPLOY_SITE_URL       volitelně veřejná adresa webu, na konci se ověří, že vrací index.html
#
# Idempotentní: opakované spuštění se stejným commitem nasadí totéž znovu a nic nerozbije.
# Při chybě skončí s nenulovým kódem. Web se přepne až po úspěšné migraci a zdravém API.
# API ale nemá oddělené verze: `npm ci` a build přepisují node_modules a dist běžícího procesu.
# Běžící proces má starý kód v paměti a dál obsluhuje, jeho restart (pád, max_memory_restart)
# by však spustil kód z disku. Co dělat při selhání: docs/ops/nasazeni.md, „Když něco selže“.

set -euo pipefail

readonly KEEP_WEB_RELEASES=5
readonly KEEP_DB_BACKUPS=10
readonly PM2_APP=pekarna-api
# Jméno verze webu, které skript vytváří a jediné, které smí úklid smazat: <datum>-<čas>-<commit>.
readonly RELEASE_NAME_RE='^[0-9]{8}-[0-9]{6}-[0-9a-f]{7,40}$'
# Kořeny, které nikdy nesmí být doc rootem ani adresářem verzí (úklid by mazal cizí data).
readonly FORBIDDEN_DIRS=(/ /bin /boot /dev /etc /home /lib /lib64 /media /mnt /opt /proc /root /run /sbin
  /srv /sys /tmp /usr /usr/local /var /var/lib /var/log /var/tmp /var/www /var/www/html /private /private/tmp
  /private/var /Users)

DRY_RUN=0
SKIP_PULL=0

info() { printf '\n==> %s\n' "$*"; }
ok() { printf '    OK: %s\n' "$*"; }
warn() { printf '    POZOR: %s\n' "$*" >&2; }
die() {
  printf '\nCHYBA: %s\n' "$*" >&2
  exit 1
}

# Provede příkaz, při --dry-run ho jen vypíše.
run() {
  if ((DRY_RUN)); then
    printf '    [nanečisto] %s\n' "$*"
  else
    "$@"
  fi
}

usage() {
  sed -n '2,/^$/p' "$0" | sed -e 's/^# \{0,1\}//' -e '/^set /d'
}

# Hodnota KEY z .env: poslední řádek `KEY=…` nebo `export KEY=…`. Hodnota v uvozovkách se bere
# do poslední stejné uvozovky (komentář za ní se zahodí), bez uvozovek do ` #` (komentář).
env_file_get() {
  local key=$1 line value result=''
  [[ -f $ENV_FILE ]] || return 0
  while IFS= read -r line || [[ -n $line ]]; do
    line=${line%$'\r'}
    [[ $line =~ ^[[:space:]]*(export[[:space:]]+)?${key}[[:space:]]*=(.*)$ ]] || continue
    value=${BASH_REMATCH[2]}
    value=${value#"${value%%[![:space:]]*}"}
    if [[ $value == \"*\"* ]]; then
      value=${value#\"}
      value=${value%\"*}
    elif [[ $value == \'*\'* ]]; then
      value=${value#\'}
      value=${value%\'*}
    else
      value=${value%%[[:space:]]#*}
      value=${value%"${value##*[![:space:]]}"}
    fi
    result=$value
  done < "$ENV_FILE"
  printf '%s' "$result"
}

# Hodnota nastavení: proměnná prostředí, jinak .env, jinak výchozí.
env_get() {
  local key=$1 default=${2-} value
  if [[ -n ${!key-} ]]; then
    printf '%s' "${!key}"
    return
  fi
  value=$(env_file_get "$key")
  printf '%s' "${value:-$default}"
}

# Chybějící nástroj je chyba; nanečisto (lokálně bez serveru) jen varování.
need() {
  if command -v "$1" > /dev/null 2>&1; then
    ok "$1: $(command -v "$1")"
  elif ((DRY_RUN)); then
    warn "chybí příkaz '$1' (na serveru je potřeba: $2)"
  else
    die "chybí příkaz '$1' ($2)."
  fi
}

# a.b.c >= x.y.z ?
version_ge() {
  local -a a b
  local i
  IFS=. read -ra a <<< "$1"
  IFS=. read -ra b <<< "$2"
  for i in 0 1 2; do
    ((10#${a[i]:-0} > 10#${b[i]:-0})) && return 0
    ((10#${a[i]:-0} < 10#${b[i]:-0})) && return 1
  done
  return 0
}

# Kanonická cesta (symlinky rozřešené) i pro cestu, která ještě neexistuje:
# rozřeší nejbližší existující předek a zbytek připojí.
canon_path() {
  local path=$1 rest='' base
  [[ $path == /* ]] || die "interní chyba: canon_path chce absolutní cestu (je: $path)."
  while [[ ! -d $path ]]; do
    rest="/${path##*/}$rest"
    path=${path%/*}
    [[ -n $path ]] || path=/
  done
  base=$(cd "$path" && pwd -P)
  [[ $base == / ]] && base=''
  base="${base}${rest}"
  # Bash zachovává úvodní `//` (`cd //usr && pwd -P` = `//usr`): sloučit, ať porovnání sedí.
  printf '%s' "${base:-/}" | sed 's|//*|/|g'
}

# Cesta pro doc root nebo verze webu: absolutní, bez `.`/`..`, ne systémový nebo sdílený kořen,
# ne repozitář aplikace ani jeho předek. Kontroluje se zadaný tvar i tvar po rozřešení symlinků.
validate_web_path() {
  local name=$1 path=$2 canon=$3 forbidden
  [[ -n $path ]] || die "$name je prázdné."
  [[ $path == /* ]] || die "$name musí být absolutní cesta (je: $path)."
  [[ /$path/ != */./* && /$path/ != */../* ]] || die "$name nesmí obsahovat '.' ani '..' (je: $path)."
  [[ $path != *//* && $canon != *//* ]] || die "$name nesmí obsahovat '//' (je: $path)."
  local home_canon=$HOME
  [[ $HOME == /* ]] && home_canon=$(canon_path "$HOME")
  for forbidden in "${FORBIDDEN_DIRS[@]}" "$HOME" "$home_canon"; do
    forbidden=${forbidden%/}
    [[ $path != "${forbidden:-/}" && $canon != "${forbidden:-/}" ]] \
      || die "$name=$path je systémový nebo sdílený adresář. Použij vlastní podadresář, např. /var/www/pekarna/…"
  done
  local app
  app=$(canon_path "$APP_DIR")
  [[ $canon != "$app" && $canon != "$app"/* && $app != "$canon"/* ]] \
    || die "$name=$path se překrývá s repozitářem aplikace ($APP_DIR)."
}

# Nastaví a ověří WEB_ROOT a WEB_RELEASES (canonical tvary v WEB_ROOT_CANON, WEB_RELEASES_CANON).
resolve_web_paths() {
  local root=$1 releases=$2 parent_canon
  [[ $root == /* ]] || die "DEPLOY_WEB_ROOT musí být absolutní cesta (je: $root)."
  [[ $releases == /* ]] || die "DEPLOY_WEB_RELEASES musí být absolutní cesta (je: $releases)."
  root=${root%/}
  releases=${releases%/}
  [[ -n $root ]] || die "DEPLOY_WEB_ROOT nesmí být '/'."
  [[ -n $releases ]] || die "DEPLOY_WEB_RELEASES nesmí být '/'."
  # Doc root je symlink: rozřešit rodiče, samotný symlink ne (vedl by do aktuální verze).
  parent_canon=$(canon_path "${root%/*}")
  WEB_ROOT=$root
  WEB_ROOT_CANON="${parent_canon%/}/${root##*/}"
  validate_web_path DEPLOY_WEB_ROOT "$root" "$WEB_ROOT_CANON"

  WEB_RELEASES=$releases
  WEB_RELEASES_CANON=$(canon_path "$releases")
  validate_web_path DEPLOY_WEB_RELEASES "$releases" "$WEB_RELEASES_CANON"
  [[ $WEB_RELEASES_CANON != "$WEB_ROOT_CANON" ]] || die "DEPLOY_WEB_RELEASES nesmí být totéž co DEPLOY_WEB_ROOT."
  [[ $WEB_RELEASES_CANON != "$parent_canon" ]] \
    || die "DEPLOY_WEB_RELEASES nesmí být adresář, ve kterém leží DEPLOY_WEB_ROOT ($parent_canon). Výchozí je $parent_canon/releases."
  [[ $WEB_ROOT_CANON != "$WEB_RELEASES_CANON"/* ]] || die "DEPLOY_WEB_ROOT nesmí ležet uvnitř DEPLOY_WEB_RELEASES."
  [[ $WEB_RELEASES_CANON != "$WEB_ROOT_CANON"/* ]] || die "DEPLOY_WEB_RELEASES nesmí ležet uvnitř DEPLOY_WEB_ROOT."
  # Doc root už je symlink na verzi: releases nesmí ležet v ní (verze by se zanořovaly).
  if [[ -L $root ]]; then
    local target
    target=$(canon_path "$root")
    [[ $WEB_RELEASES_CANON != "$target" && $WEB_RELEASES_CANON != "$target"/* ]] \
      || die "DEPLOY_WEB_RELEASES nesmí ležet uvnitř aktuální verze webu ($target, cíl DEPLOY_WEB_ROOT)."
  fi
}

# Smaže staré verze webu v adresáři $1: jen skutečné podadresáře (ne symlinky) se jménem přesně
# ve formátu RELEASE_NAME_RE (případně s příponou .tmp po přerušeném běhu), nikdy cíl doc rootu $2,
# nejnovějších $3 nechá. Cokoli jiného v adresáři nechá být.
cleanup_web_releases() {
  local dir=$1 current=$2 keep=$3 entry name kept=0
  local -a releases=()
  for entry in "$dir"/*; do
    [[ -d $entry && ! -L $entry ]] || continue
    name=${entry##*/}
    if [[ $name == *.tmp && ${name%.tmp} =~ $RELEASE_NAME_RE ]]; then
      rm -rf -- "${dir:?}/${name:?}"
    elif [[ $name =~ $RELEASE_NAME_RE ]]; then
      releases+=("$name")
    fi
  done
  ((${#releases[@]})) || return 0
  # Jméno začíná časem, takže řazení podle jména = podle stáří (nejnovější první).
  while IFS= read -r name; do
    [[ -n $name ]] || continue
    if [[ $dir/$name == "$current" ]] || ((kept < keep)); then
      kept=$((kept + 1))
      continue
    fi
    rm -rf -- "${dir:?}/${name:?}"
  done < <(printf '%s\n' "${releases[@]}" | sort -r)
}

# Přístupová práva pro ostatní (skupina, ostatní) ze `ls -l`, např. "r--r--" nebo "------".
group_other_mode() {
  local mode
  mode=$(ls -ld "$1")
  printf '%s' "${mode:4:6}"
}

check_node() {
  info "Node"
  local node_dir
  node_dir=$(env_get DEPLOY_NODE_DIR)
  if [[ -n $node_dir ]]; then
    [[ -x $node_dir/bin/node ]] || die "DEPLOY_NODE_DIR=$node_dir neobsahuje bin/node."
    export PATH="$node_dir/bin:$PATH"
    ok "používám samostatný Node z $node_dir"
  fi
  command -v node > /dev/null 2>&1 || die "node není v PATH."

  local required current
  required=$(tr -d '[:space:]v' < .nvmrc)
  current=$(node -v)
  current=${current#v}
  version_ge "$current" "$required" \
    || die "Node $current je starší než $required (.nvmrc, engines v package.json). Viz bod 4 v docs/ops/zadani-pro-admina.md."
  [[ ${current%%.*} == "${required%%.*}" ]] \
    || die "Node $current není řada ${required%%.*}.x (engines povoluje jen <$((${required%%.*} + 1)))."
  # pm2 spustí API přesně tímto Node (ecosystem.config.cjs), ne Node svého démona.
  PEKARNA_NODE_BIN=$(command -v node)
  export PEKARNA_NODE_BIN
  ok "node $current ($PEKARNA_NODE_BIN), požadováno >= $required"
}

check_env_file() {
  info "Konfigurace .env"
  [[ -f $ENV_FILE ]] || die "chybí $ENV_FILE. Vytvoř ho podle .env.example (docs/ops/nasazeni.md, krok 2)."
  local mode
  mode=$(group_other_mode "$ENV_FILE")
  [[ $mode == ------ ]] || warn ".env má práva pro skupinu nebo ostatní ($mode), obsahuje tajemství: chmod 600 $ENV_FILE"

  local node_env database_url jwt_secret cookie_secure
  node_env=$(env_get NODE_ENV)
  database_url=$(env_get DATABASE_URL)
  jwt_secret=$(env_get JWT_SECRET)
  cookie_secure=$(env_get COOKIE_SECURE)

  # pm2 vynutí NODE_ENV=production i tak (ecosystem.config.cjs), ale `.env` čte i seed a Prisma CLI:
  # bez production by seed smazal ostrá data bez --force a cookie by neměla Secure.
  [[ $node_env == production ]] \
    || die "NODE_ENV=${node_env:-(prázdné)} (v .env nebo v prostředí). Na serveru musí být v .env přesně NODE_ENV=production (jinak seed smaže data bez --force a přihlašovací cookie nemá Secure)."
  [[ -n $database_url ]] || die "v .env chybí DATABASE_URL."
  [[ $database_url == postgresql://* || $database_url == postgres://* ]] || die "DATABASE_URL musí začínat postgresql://"
  ((${#jwt_secret} >= 32)) || die "JWT_SECRET v .env chybí nebo je kratší než 32 znaků (openssl rand -hex 32)."
  [[ $cookie_secure != false ]] || die "COOKIE_SECURE=false v .env: na serveru by přihlašovací cookie šla i přes http. Smaž ten řádek."
  ok "NODE_ENV=production, DATABASE_URL a JWT_SECRET vyplněné"
}

check_tools() {
  info "Nástroje"
  need git "stažení nové verze"
  need npm "instalace a build"
  need curl "ověření /api/health a /api/ready"
  need pg_dump "záloha DB před migrací (PostgreSQL klient, stejná nebo novější verze než server)"
  need pm2 "běh API"
}

check_web_root() {
  info "Doc root webu"
  local root releases parent
  root=$(env_get DEPLOY_WEB_ROOT)
  if [[ -z $root ]]; then
    ((DRY_RUN)) || die "není nastavený DEPLOY_WEB_ROOT (doc root vhostu, např. /var/www/pekarna/current), viz docs/ops/nasazeni.md."
    root=/var/www/pekarna/current
    warn "DEPLOY_WEB_ROOT není nastavený, nanečisto počítám s $root"
  fi
  [[ $root == /* ]] || die "DEPLOY_WEB_ROOT musí být absolutní cesta (je: $root)."
  root=${root%/}
  releases=$(env_get DEPLOY_WEB_RELEASES "${root%/*}/releases")
  resolve_web_paths "$root" "$releases"
  parent=${WEB_ROOT%/*}

  if [[ ! -d $parent || ! -w $parent ]]; then
    ((DRY_RUN)) || die "adresář $parent neexistuje nebo do něj nemůžu zapisovat (připraví admin, viz zadání bod 2.1)."
    warn "adresář $parent neexistuje nebo není zapisovatelný (na serveru ho připraví admin)"
  fi
  if [[ -e $WEB_ROOT && ! -L $WEB_ROOT ]]; then
    if [[ -d $WEB_ROOT && -z $(ls -A "$WEB_ROOT") ]]; then
      warn "$WEB_ROOT je prázdný adresář, při prvním nasazení ho nahradím symlinkem na verzi webu"
    else
      die "$WEB_ROOT není symlink ani prázdný adresář. Skript přepíná doc root symlinkem; obsah přesuň jinam (docs/ops/nasazeni.md)."
    fi
  fi
  ok "doc root $WEB_ROOT → verze v $WEB_RELEASES"
}

pull() {
  info "Nová verze z gitu"
  BRANCH=$(env_get DEPLOY_BRANCH main)
  local current
  current=$(git rev-parse --abbrev-ref HEAD)
  [[ $current == "$BRANCH" ]] || die "pracovní kopie je na větvi '$current', nasazuje se '$BRANCH' (git switch $BRANCH)."
  [[ -z $(git status --porcelain --untracked-files=no) ]] \
    || die "pracovní kopie má neuložené změny (git status). Na serveru se kód neupravuje, jen nasazuje."

  if ((SKIP_PULL)); then
    ok "bez git pull (--skip-pull), nasazuji $(git rev-parse --short HEAD)"
    return
  fi
  if ((DRY_RUN)); then
    # Fetch mění jen origin/<větev>, pracovní kopie zůstane; ukáže, co by pull přinesl.
    git fetch --quiet origin "$BRANCH" || die "git fetch origin $BRANCH selhal."
    local incoming
    incoming=$(git log --oneline "HEAD..origin/$BRANCH")
    if [[ -z $incoming ]]; then
      ok "nic nového, nasadil by se znovu $(git rev-parse --short HEAD)"
    else
      ok "git pull by přinesl:"
      printf '      %s\n' "$incoming"
      git merge-base --is-ancestor HEAD "origin/$BRANCH" || warn "origin/$BRANCH není fast-forward, git pull --ff-only by selhal"
      git diff --quiet "HEAD..origin/$BRANCH" -- scripts/deploy.sh || warn "nová verze mění deploy skript, poběží pak ona"
    fi
    return
  fi
  local before after nvmrc_before
  before=$(git hash-object "$SELF")
  nvmrc_before=$(cat .nvmrc)
  git pull --ff-only origin "$BRANCH"
  after=$(git hash-object "$SELF")
  ok "commit $(git rev-parse --short HEAD): $(git log -1 --format=%s)"
  if [[ $before != "$after" ]]; then
    # Skript se změnil: zbytek nasazení musí udělat nová verze. Zámek (fd 9) se předá s exec.
    info "Deploy skript se změnil, spouštím jeho novou verzi"
    export PEKARNA_DEPLOY_LOCK_HELD=1
    exec bash "$SELF" --skip-pull
  fi
  # Nová verze může chtít novější Node.
  [[ $(cat .nvmrc) == "$nvmrc_before" ]] || check_node
}

# Inline JavaScript v index.html (bez src, obsluhy on*=, javascript: odkazy): přísná CSP vhostu
# (script-src 'self') ho zablokuje a web by vypadal rozbitě (#42).
has_inline_js() {
  local index=$1 tags
  # Bez roury do `grep -q`: ta by předčasně zavřela vstup a pipefail by výsledek otočil.
  tags=$(grep -Eo '<script[^>]*>' "$index" || true)
  [[ -n $tags ]] && grep -vq 'src=' <<< "$tags" && return 0
  grep -Eiq '<[a-z][^>]*[[:space:]]on[a-z]+[[:space:]]*=' "$index" && return 0
  grep -iq 'javascript:' "$index" && return 0
  return 1
}

install_and_build() {
  info "Instalace závislostí (npm ci včetně dev závislostí)"
  # Dev závislosti jsou na serveru potřeba: build (TypeScript, Angular) a Prisma CLI pro migrace.
  # --include=dev platí, i kdyby měl shell NODE_ENV=production (npm by je jinak vynechal).
  # Od tohoto kroku jsou node_modules a dist běžícího API přepsané (viz hlavička skriptu).
  run npm ci --include=dev --no-audit --no-fund \
    || die "npm ci selhalo. Běžící API má starý kód v paměti, ale node_modules jsou rozbité: API nerestartovat, opravit a nasadit znovu (docs/ops/nasazeni.md)."

  info "Build API a webu"
  run npm run build \
    || die "build selhal. Web se nepřepnul, běžící API má starý kód v paměti, dist na disku může být neúplný: API nerestartovat, opravit a nasadit znovu (docs/ops/nasazeni.md)."

  local index=apps/web/dist/web/browser/index.html
  if ((DRY_RUN)) && [[ ! -f $index ]]; then
    warn "$index zatím neexistuje (nanečisto se nebuildí), kontrolu inline skriptu přeskakuji"
    return
  fi
  [[ -f apps/api/dist/main.js ]] || die "build nevytvořil apps/api/dist/main.js."
  [[ -f $index ]] || die "build nevytvořil $index."
  if has_inline_js "$index"; then
    local msg="$index obsahuje inline JavaScript (<script> bez src, on*= nebo javascript:), CSP vhostu by ho zablokovala (viz #42)."
    if ((DRY_RUN)); then
      warn "$msg"
      return
    fi
    die "$msg"
  fi
  ok "build hotový, index.html bez inline JavaScriptu"
}

# Připojení pro pg_dump: URL bez parametru `schema` (pg_dump ho odmítá) a bez hesla
# (to jde přes PGPASSWORD, ať není v seznamu procesů). Ostatní (sslmode, IPv6, port) zůstane.
# URL, kterou neumí přečíst Node (socket: postgresql://user@/db?host=/run/postgresql),
# se předá jen bez `schema`; heslo v ní obvykle není.
pg_conn() {
  local url=$1
  DEPLOY_DB_URL=$url node -e '
    let raw = process.env.DEPLOY_DB_URL;
    try {
      const u = new URL(raw);
      const password = decodeURIComponent(u.password);
      u.password = "";
      u.searchParams.delete("schema");
      console.log(u.href + "\n" + password);
    } catch {
      raw = raw.replace(/([?&])schema=[^&]*(&|$)/, (_, a, b) => (b ? a : "")).replace(/[?&]$/, "");
      console.log(raw + "\n");
    }
  '
}

backup_db() {
  info "Záloha databáze před migrací"
  local dir file
  dir=$(env_get DEPLOY_BACKUP_DIR "$HOME/pekarna-zalohy-deploy")
  file="$dir/pekarna-predeploy-$(date +%Y%m%d-%H%M%S)-$(git rev-parse --short HEAD).dump"

  if ((DRY_RUN)); then
    printf '    [nanečisto] pg_dump -Fc "<DATABASE_URL bez hesla a ?schema>" > %s\n' "$file"
    return
  fi
  local conn url password
  conn=$(pg_conn "$(env_get DATABASE_URL)") || die "DATABASE_URL v .env nejde přečíst."
  {
    IFS= read -r url
    IFS= read -r password || true
  } <<< "$conn"

  if [[ -d $dir ]]; then
    [[ $(group_other_mode "$dir") == ------ ]] || warn "adresář záloh $dir je přístupný i jiným uživatelům (zálohy mají osobní údaje): chmod 700 $dir"
  else
    (umask 077 && mkdir -p "$dir")
  fi
  (
    umask 077
    [[ -n $password ]] && export PGPASSWORD=$password
    pg_dump -Fc "$url" > "$file.tmp"
  ) || {
    rm -f "$file.tmp"
    die "pg_dump selhal. Migrace ani restart neproběhly; běžící API má starý kód v paměti, na disku je už nový build (viz docs/ops/nasazeni.md)."
  }
  [[ -s $file.tmp ]] || {
    rm -f "$file.tmp"
    die "záloha je prázdná, migrace ani restart neproběhly."
  }
  if command -v pg_restore > /dev/null 2>&1; then
    pg_restore --list "$file.tmp" > /dev/null || die "záloha $file.tmp je nečitelná, migrace ani restart neproběhly."
  fi
  mv "$file.tmp" "$file"
  ok "záloha $file ($(du -h "$file" | cut -f1 | tr -d ' '))"

  # Staré zálohy z deploye mazat až po úspěšné nové. Obsahují osobní údaje: nejvýš posledních
  # KEEP_DB_BACKUPS a žádná starší než 30 dní (stejná retence jako noční zálohy).
  local old
  while read -r old; do
    [[ -n $old ]] && rm -f -- "$old"
  done < <(ls -1t "$dir"/pekarna-predeploy-*.dump 2> /dev/null | tail -n +$((KEEP_DB_BACKUPS + 1)) || true)
  find "$dir" -maxdepth 1 -type f -name 'pekarna-predeploy-*.dump' -mtime +30 -delete
}

migrate() {
  info "Migrace databáze (prisma migrate deploy)"
  run npm run db:migrate:deploy \
    || die "migrace selhala. API se nerestartovalo, web se nepřepnul. Postup: docs/ops/zadani-pro-admina.md, bod 6 (záloha je výše)."
}

# pm2 nesmí zdědit fd 9 se zámkem deploye (démon by zámek držel napořád), proto 9>&-.
pm2_cmd() {
  pm2 "$@" 9>&-
}

pm2_pid() {
  local pid
  pid=$(pm2_cmd pid "$PM2_APP" 2> /dev/null | tail -n 1 || true)
  [[ $pid =~ ^[1-9][0-9]*$ ]] && printf '%s' "$pid"
  return 0
}

restart_api() {
  info "Restart API (pm2)"
  if ((DRY_RUN)); then
    printf '    [nanečisto] pm2 startOrReload ecosystem.config.cjs --update-env; pm2 save\n'
    return
  fi
  # Reload nezmění interpret existujícího procesu: při změně Node proces smazat a založit znovu.
  local interpreter
  interpreter=$(pm2_cmd jlist 2> /dev/null | node -e '
    let s = "";
    process.stdin.on("data", (d) => (s += d)).on("end", () => {
      try {
        const p = JSON.parse(s.slice(s.indexOf("["))).find((x) => x.name === process.argv[1]);
        console.log(p ? p.pm2_env.exec_interpreter : "");
      } catch {
        console.log("");
      }
    });' "$PM2_APP" || true)
  if [[ -n $interpreter && $interpreter != "$PEKARNA_NODE_BIN" ]]; then
    warn "pm2 spouští API přes $interpreter, nově $PEKARNA_NODE_BIN: proces založím znovu"
    pm2_cmd delete "$PM2_APP"
  fi
  OLD_PID=$(pm2_pid)
  # startOrReload: první nasazení proces založí, další ho restartují. --update-env předá
  # aktuální proměnné (PEKARNA_NODE_BIN, změny v ecosystem.config.cjs).
  pm2_cmd startOrReload ecosystem.config.cjs --update-env \
    || die "pm2 startOrReload selhal. Migrace už proběhla, web se nepřepnul. Log: pm2 logs $PM2_APP --lines 100 --nostream"
  # Uloží seznam procesů (celého pm2 uživatele, tedy i ostatních aplikací v jejich aktuálním
  # stavu), aby pm2 po restartu serveru API znovu spustilo.
  pm2_cmd save
}

check_api() {
  info "Kontrola API"
  local url timeout
  url=$(env_get DEPLOY_API_URL http://127.0.0.1:3200)
  timeout=$(env_get DEPLOY_HEALTH_TIMEOUT 60)
  [[ $timeout =~ ^[1-9][0-9]*$ ]] || die "DEPLOY_HEALTH_TIMEOUT musí být kladné číslo sekund (je: $timeout)."
  if ((DRY_RUN)); then
    printf '    [nanečisto] curl %s/api/health (až %s s) a %s/api/ready\n' "$url" "$timeout" "$url"
    return
  fi
  local logs="pm2 logs $PM2_APP --lines 100 --nostream"
  local new_pid deadline=$((SECONDS + timeout))
  until curl -fsS --max-time 3 "$url/api/health" > /dev/null 2>&1; do
    ((SECONDS < deadline)) || die "API neodpovídá na $url/api/health ani po $timeout s. Web se nepřepnul. Log: $logs"
    sleep 1
  done
  new_pid=$(pm2_pid)
  [[ -n $new_pid ]] || die "pm2 nehlásí běžící $PM2_APP, $url/api/health odpovídá něco jiného. Log: $logs"
  [[ $new_pid != "${OLD_PID-}" ]] || die "pm2 proces $PM2_APP nerestartoval (pid $new_pid). Log: $logs"
  ok "$url/api/health (nový proces, pid $new_pid)"
  curl -fsS --max-time 10 "$url/api/ready" > /dev/null \
    || die "$url/api/ready selhalo (API nevidí databázi). Web se nepřepnul. Log: $logs"
  ok "$url/api/ready (databáze odpovídá)"
  # Proces, který po startu hned spadne, by pm2 restartovalo s jiným pid.
  sleep 3
  [[ $(pm2_pid) == "$new_pid" ]] || die "$PM2_APP se po startu restartoval (pád?). Web se nepřepnul. Log: $logs"
  ok "$PM2_APP stabilní"
}

# Kopie buildu do nové složky a atomické přepnutí symlinku doc rootu: Apache nikdy neservíruje
# napůl nakopírovaný web (nový index.html s chunky, které ještě nejsou na disku).
publish_web() {
  info "Publikace webu"
  local release tmp_link
  release="$WEB_RELEASES/$(date +%Y%m%d-%H%M%S)-$(git rev-parse --short HEAD)"
  [[ ${release##*/} =~ $RELEASE_NAME_RE ]] || die "neočekávané jméno verze webu ${release##*/}."

  # Apache potřebuje číst: adresáře 755, soubory 644 (umask 022 z main + chmod pro jistotu).
  run mkdir -p "$WEB_RELEASES"
  run rm -rf -- "$release.tmp"
  run cp -R apps/web/dist/web/browser "$release.tmp"
  run chmod -R u+rwX,go+rX,go-w "$release.tmp"
  run mv "$release.tmp" "$release"

  # První nasazení: admin mohl připravit doc root jako prázdný adresář.
  if [[ -d $WEB_ROOT && ! -L $WEB_ROOT ]]; then
    run rmdir "$WEB_ROOT"
  fi
  tmp_link="$WEB_ROOT.new"
  run ln -sfn "$release" "$tmp_link"
  # rename() je atomický; GNU mv potřebuje -T, BSD mv (macOS, lokální zkouška) -h.
  if mv --version > /dev/null 2>&1; then
    run mv -Tf "$tmp_link" "$WEB_ROOT"
  else
    run mv -fh "$tmp_link" "$WEB_ROOT"
  fi
  ok "$WEB_ROOT → $release"

  if ((!DRY_RUN)); then
    cleanup_web_releases "$WEB_RELEASES" "$release" "$KEEP_WEB_RELEASES"
  fi
}

check_site() {
  local site
  site=$(env_get DEPLOY_SITE_URL)
  [[ -n $site ]] || return 0
  info "Kontrola webu"
  if ((DRY_RUN)); then
    printf '    [nanečisto] curl %s/\n' "${site%/}"
    return
  fi
  # Web už je přepnutý, chyba tady deploy nevrací; jen upozorní (např. práva pro Apache).
  if curl -fsS --max-time 10 -A 'Mozilla/5.0 (pekarna-deploy)' "${site%/}/" | grep -q '<app-root'; then
    ok "${site%/}/ vrací aplikaci"
  else
    warn "${site%/}/ nevrací index.html aplikace. Zkontroluj ručně (docs/ops/nasazeni.md, krok 5)."
  fi
}

main() {
  while (($#)); do
    case $1 in
      --dry-run | -n) DRY_RUN=1 ;;
      --skip-pull) SKIP_PULL=1 ;;
      -h | --help)
        usage
        exit 0
        ;;
      *) die "neznámý přepínač '$1' (viz --help)" ;;
    esac
    shift
  done

  # Web musí Apache číst; zálohy si přísnější umask nastavují samy.
  umask 022
  SELF=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")
  APP_DIR=${DEPLOY_APP_DIR:-$(cd "$(dirname "$SELF")/.." && pwd)}
  ENV_FILE="$APP_DIR/.env"
  cd "$APP_DIR"

  ((DRY_RUN)) && printf 'Nanečisto: jen kontroly a výpis kroků, aplikace, databáze, pm2 ani web se nemění.\n'
  printf 'Nasazení pekárny z %s\n' "$APP_DIR"

  # Dva deploye současně by si přepisovaly node_modules a build. Zámek v .git (ne ve sdíleném /tmp).
  # Po re-exec nové verze skriptu zámek drží zděděný fd 9.
  if command -v flock > /dev/null 2>&1 && ((!DRY_RUN)) && [[ -z ${PEKARNA_DEPLOY_LOCK_HELD-} ]]; then
    exec 9> "$APP_DIR/.git/pekarna-deploy.lock"
    flock -n 9 || die "jiný deploy právě běží."
  fi

  check_env_file
  check_node
  check_tools
  check_web_root
  pull
  install_and_build
  backup_db
  migrate
  restart_api
  check_api
  publish_web
  check_site

  if ((DRY_RUN)); then
    info "Nanečisto hotovo, aplikace, databáze, pm2 ani web se nezměnily."
  else
    info "Hotovo: nasazený commit $(git rev-parse --short HEAD). Ověř https://pekarna.berich.cz (docs/ops/nasazeni.md, krok 5)."
  fi
}

# Celý skript je načtený do paměti dřív, než main začne: git pull ho může přepsat bez následků.
# Při `source` (testy, scripts/deploy.test.sh) se main nespouští.
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  main "$@"
fi
