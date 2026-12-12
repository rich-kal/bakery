#!/usr/bin/env bash
# Nasazení pekarna.berich.cz: aktuální `main` → API pod pm2 + statický web v doc rootu.
#
# Spouští vlastník NA SERVERU, v klonu repozitáře, pod uživatelem, pod kterým běží pm2
# (root ani sudo nepotřebuje). Předpoklady a postup: docs/ops/nasazeni.md.
#
# Použití:
#   scripts/deploy.sh             nasadí
#   scripts/deploy.sh --dry-run   jen zkontroluje prostředí a vypíše, co by udělal (nic nemění)
#   scripts/deploy.sh --skip-pull nasadí to, co je v pracovní kopii (bez git pull)
#
# Nastavení (v `.env` vedle aplikace, nebo jako proměnná prostředí, ta má přednost):
#   DEPLOY_WEB_ROOT     doc root vhostu = symlink, který skript přepíná (povinné), např. /var/www/pekarna/current
#   DEPLOY_WEB_RELEASES kam se ukládají verze webu (výchozí: <adresář DEPLOY_WEB_ROOT>/releases)
#   DEPLOY_BACKUP_DIR   kam jde záloha DB před migrací (výchozí: ~/pekarna-zalohy-deploy, posledních 10, max. 30 dní)
#   DEPLOY_NODE_DIR     samostatný Node jen pro pekárnu (varianta B v zadání pro admina), volitelné
#   DEPLOY_BRANCH       nasazovaná větev (výchozí: main)
#   DEPLOY_API_URL      kde ověřit API (výchozí: http://127.0.0.1:3200)
#
# Idempotentní: opakované spuštění se stejným commitem nasadí totéž znovu a nic nerozbije.
# Při chybě skončí s nenulovým kódem; web se přepne až po úspěšné migraci a zdravém API,
# takže selhání kdekoli před tím nechá zákazníkům běžet předchozí verzi.

set -euo pipefail

readonly KEEP_WEB_RELEASES=5
readonly KEEP_DB_BACKUPS=10
readonly PM2_APP=pekarna-api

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

# Hodnota nastavení: proměnná prostředí, jinak poslední řádek KEY=… v .env (bez uvozovek).
env_get() {
  local key=$1 default=${2-}
  if [[ -n ${!key-} ]]; then
    printf '%s' "${!key}"
    return
  fi
  local line value
  line=$(grep -E "^[[:space:]]*${key}=" "$ENV_FILE" | tail -n 1 || true)
  value=${line#*=}
  value=${value%$'\r'}
  value=${value#\"}
  value=${value%\"}
  value=${value#\'}
  value=${value%\'}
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
  mode=$(ls -l "$ENV_FILE")
  if [[ ${mode:4:6} == *r* ]]; then
    warn ".env mohou číst ostatní uživatelé, nastav: chmod 600 $ENV_FILE"
  fi

  local node_env database_url jwt_secret cookie_secure
  node_env=$(env_get NODE_ENV)
  database_url=$(env_get DATABASE_URL)
  jwt_secret=$(env_get JWT_SECRET)
  cookie_secure=$(env_get COOKIE_SECURE)

  # pm2 vynutí NODE_ENV=production i tak (ecosystem.config.cjs), ale `.env` čte i seed a Prisma CLI:
  # jiná hodnota tady znamená, že soubor je zkopírovaný z vývoje a neprošel kontrolou.
  [[ -z $node_env || $node_env == production ]] \
    || die "NODE_ENV=$node_env (v .env nebo v prostředí). Na serveru musí být NODE_ENV=production (jiná hodnota vypne Secure u přihlašovací cookie a povolí seed bez --force)."
  [[ -n $database_url ]] || die "v .env chybí DATABASE_URL."
  [[ $database_url == postgresql://* || $database_url == postgres://* ]] || die "DATABASE_URL musí začínat postgresql://"
  ((${#jwt_secret} >= 32)) || die "JWT_SECRET v .env chybí nebo je kratší než 32 znaků (openssl rand -hex 32)."
  [[ $cookie_secure != false ]] || die "COOKIE_SECURE=false v .env: na serveru by přihlašovací cookie šla i přes http. Smaž ten řádek."
  ok "NODE_ENV=production (vynucuje ecosystem.config.cjs), DATABASE_URL a JWT_SECRET vyplněné"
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
  WEB_ROOT=$(env_get DEPLOY_WEB_ROOT)
  if [[ -z $WEB_ROOT ]]; then
    ((DRY_RUN)) || die "není nastavený DEPLOY_WEB_ROOT (doc root vhostu, např. /var/www/pekarna/current), viz docs/ops/nasazeni.md."
    WEB_ROOT=/var/www/pekarna/current
    warn "DEPLOY_WEB_ROOT není nastavený, nanečisto počítám s $WEB_ROOT"
  fi
  [[ $WEB_ROOT == /* ]] || die "DEPLOY_WEB_ROOT musí být absolutní cesta (je: $WEB_ROOT)."
  WEB_ROOT=${WEB_ROOT%/}
  WEB_RELEASES=$(env_get DEPLOY_WEB_RELEASES "$(dirname "$WEB_ROOT")/releases")
  local parent
  parent=$(dirname "$WEB_ROOT")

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
  local before after nvmrc_before
  before=$(git hash-object "$SELF")
  nvmrc_before=$(cat .nvmrc)
  run git pull --ff-only origin "$BRANCH"
  after=$(git hash-object "$SELF")
  ok "commit $(git rev-parse --short HEAD): $(git log -1 --format=%s)"
  if [[ $before != "$after" ]]; then
    # Skript se změnil: zbytek nasazení musí udělat nová verze, ne ta, která už běží.
    info "Deploy skript se změnil, spouštím jeho novou verzi"
    exec bash "$SELF" --skip-pull
  fi
  # Nová verze může chtít novější Node.
  [[ $(cat .nvmrc) == "$nvmrc_before" ]] || check_node
}

install_and_build() {
  info "Instalace závislostí (npm ci včetně dev závislostí)"
  # Dev závislosti jsou na serveru potřeba: build (TypeScript, Angular) a Prisma CLI pro migrace.
  # --include=dev platí, i kdyby měl shell NODE_ENV=production (npm by je jinak vynechal).
  run npm ci --include=dev --no-audit --no-fund

  info "Build API a webu"
  run npm run build

  local index=apps/web/dist/web/browser/index.html
  if ((DRY_RUN)) && [[ ! -f $index ]]; then
    warn "$index zatím neexistuje (nanečisto se nebuildí), kontrolu inline skriptu přeskakuji"
    return
  fi
  [[ -f apps/api/dist/main.js ]] || die "build nevytvořil apps/api/dist/main.js."
  [[ -f $index ]] || die "build nevytvořil $index."
  # Přísná CSP vhostu (script-src 'self') inline skript zablokuje a web by vypadal rozbitě (#42).
  if grep -Eo '<script[^>]*>' "$index" | grep -vq 'src='; then
    local msg="$index obsahuje inline <script>, CSP vhostu by ho zablokovala (viz #42)."
    if ((DRY_RUN)); then
      warn "$msg"
      return
    fi
    die "$msg"
  fi
  ok "build hotový, index.html bez inline skriptu"
}

backup_db() {
  info "Záloha databáze před migrací"
  local dir file
  dir=$(env_get DEPLOY_BACKUP_DIR "$HOME/pekarna-zalohy-deploy")
  file="$dir/pekarna-predeploy-$(date +%Y%m%d-%H%M%S)-$(git rev-parse --short HEAD).dump"

  if ((DRY_RUN)); then
    printf '    [nanečisto] pg_dump -Fc (údaje z DATABASE_URL) > %s\n' "$file"
    return
  fi
  # Připojení z DATABASE_URL přes PG* proměnné: heslo se neobjeví v seznamu procesů
  # a parametr ?schema=public, který pg_dump odmítá, se zahodí.
  local conn
  conn=$(DEPLOY_DB_URL=$(env_get DATABASE_URL) node -e '
    const u = new URL(process.env.DEPLOY_DB_URL);
    const d = decodeURIComponent;
    console.log([u.hostname || "127.0.0.1", u.port || "5432", d(u.username), d(u.password), d(u.pathname.slice(1))].join("\n"));
  ') || die "DATABASE_URL v .env nejde přečíst."

  (
    umask 077
    mkdir -p "$dir"
    chmod 700 "$dir"
    {
      IFS= read -r PGHOST
      IFS= read -r PGPORT
      IFS= read -r PGUSER
      IFS= read -r PGPASSWORD
      IFS= read -r PGDATABASE
    } <<< "$conn"
    export PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE
    pg_dump -Fc > "$file.tmp"
  ) || {
    rm -f "$file.tmp"
    die "pg_dump selhal, migrace ani restart neproběhly (běží předchozí verze)."
  }
  [[ -s $file.tmp ]] || {
    rm -f "$file.tmp"
    die "záloha je prázdná, migrace ani restart neproběhly."
  }
  if command -v pg_restore > /dev/null 2>&1; then
    pg_restore --list "$file.tmp" > /dev/null || die "záloha $file.tmp je nečitelná, migrace ani restart neproběhly."
  fi
  mv "$file.tmp" "$file"
  ok "záloha $file ($(du -h "$file" | cut -f1))"

  # Staré zálohy z deploye mazat až po úspěšné nové. Obsahují osobní údaje: nejvýš posledních
  # KEEP_DB_BACKUPS a žádná starší než 30 dní (stejná retence jako noční zálohy).
  local old
  while read -r old; do
    [[ -n $old ]] && rm -f -- "$old"
  done < <(ls -1t "$dir"/pekarna-predeploy-*.dump 2> /dev/null | tail -n +$((KEEP_DB_BACKUPS + 1)) || true)
  find "$dir" -name 'pekarna-predeploy-*.dump' -mtime +30 -delete
}

migrate() {
  info "Migrace databáze (prisma migrate deploy)"
  # Při selhání dál běží předchozí verze API; postup v docs/ops/zadani-pro-admina.md, bod 6.
  run npm run db:migrate:deploy \
    || die "migrace selhala. API ani web se nepřepnuly. Postup: docs/ops/zadani-pro-admina.md, bod 6 (záloha je výše)."
}

restart_api() {
  info "Restart API (pm2)"
  # startOrReload: první nasazení proces založí, další ho restartují. --update-env předá
  # aktuální proměnné (PEKARNA_NODE_BIN, změny v ecosystem.config.cjs).
  run pm2 startOrReload ecosystem.config.cjs --update-env
  # Uloží seznam procesů, aby pm2 po restartu serveru API znovu spustilo.
  run pm2 save
}

check_api() {
  info "Kontrola API"
  local url
  url=$(env_get DEPLOY_API_URL http://127.0.0.1:3200)
  if ((DRY_RUN)); then
    printf '    [nanečisto] curl %s/api/health a %s/api/ready\n' "$url" "$url"
    return
  fi
  local i
  for i in $(seq 1 30); do
    if curl -fsS --max-time 5 "$url/api/health" > /dev/null 2>&1; then
      break
    fi
    ((i == 30)) && die "API neodpovídá na $url/api/health ani po 30 s. Web se nepřepnul. Log: pm2 logs $PM2_APP --lines 100 --nostream"
    sleep 1
  done
  ok "$url/api/health"
  curl -fsS --max-time 10 "$url/api/ready" > /dev/null \
    || die "$url/api/ready selhalo (API nevidí databázi). Web se nepřepnul. Log: pm2 logs $PM2_APP --lines 100 --nostream"
  ok "$url/api/ready (databáze odpovídá)"
}

# Kopie buildu do nové složky a atomické přepnutí symlinku doc rootu: Apache nikdy neservíruje
# napůl nakopírovaný web (nový index.html s chunky, které ještě nejsou na disku).
publish_web() {
  info "Publikace webu"
  local release tmp_link
  release="$WEB_RELEASES/$(date +%Y%m%d-%H%M%S)-$(git rev-parse --short HEAD)"

  run mkdir -p "$WEB_RELEASES"
  run rm -rf "$release.tmp"
  run cp -R apps/web/dist/web/browser "$release.tmp"
  run chmod -R a+rX "$release.tmp"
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

  # Úklid starých verzí (aktuální nikdy).
  if ((!DRY_RUN)); then
    local current old
    current=$(cd "$WEB_ROOT" && pwd -P)
    while read -r old; do
      [[ -n $old && $(cd "$old" && pwd -P) != "$current" ]] && rm -rf -- "$old"
    done < <(ls -1dt "$WEB_RELEASES"/*/ 2> /dev/null | tail -n +$((KEEP_WEB_RELEASES + 1)))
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

  SELF=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")
  APP_DIR=${DEPLOY_APP_DIR:-$(cd "$(dirname "$SELF")/.." && pwd)}
  ENV_FILE="$APP_DIR/.env"
  cd "$APP_DIR"

  ((DRY_RUN)) && printf 'Nanečisto: jen kontroly a výpis kroků, nic se nemění.\n'
  printf 'Nasazení pekárny z %s\n' "$APP_DIR"

  # Dva deploye současně by si přepisovaly node_modules a build.
  if command -v flock > /dev/null 2>&1 && ((!DRY_RUN)); then
    exec 9> "${XDG_RUNTIME_DIR:-/tmp}/pekarna-deploy.lock"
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

  if ((DRY_RUN)); then
    info "Nanečisto hotovo, nic se nezměnilo."
  else
    info "Hotovo: nasazený commit $(git rev-parse --short HEAD). Ověř https://pekarna.berich.cz (docs/ops/nasazeni.md, krok 5)."
  fi
}

# Celý skript je načtený do paměti dřív, než main začne: git pull ho může přepsat bez následků.
main "$@"
