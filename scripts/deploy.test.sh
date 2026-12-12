#!/usr/bin/env bash
# Testy funkcí scripts/deploy.sh bez serveru: kontrola cest webu (úklid nesmí mazat cizí data),
# úklid verzí webu, čtení .env, kontrola inline JavaScriptu, připojení pro pg_dump, NODE_ENV.
# Spuštění: bash scripts/deploy.test.sh (běží i v CI). Potřebuje jen bash a node.

set -uo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=deploy.sh
source "$SCRIPT_DIR/deploy.sh"
set +e

PASSED=0
FAILED=0
pass() {
  PASSED=$((PASSED + 1))
  printf '  ok    %s\n' "$1"
}
fail() {
  FAILED=$((FAILED + 1))
  printf '  CHYBA %s\n' "$1"
}

# expect_fail "popis" příkaz…: příkaz (v subshellu, die = exit) musí skončit chybou.
expect_fail() {
  local desc=$1
  shift
  if ("$@") > /dev/null 2>&1; then fail "$desc (prošlo, mělo selhat)"; else pass "$desc"; fi
}
expect_ok() {
  local desc=$1
  shift
  if ("$@") > /dev/null 2>&1; then pass "$desc"; else fail "$desc (selhalo, mělo projít)"; fi
}
expect_eq() {
  if [[ $2 == "$3" ]]; then pass "$1"; else fail "$1: čekáno '$3', je '$2'"; fi
}

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
TMP=$(cd "$TMP" && pwd -P)
mkdir -p "$TMP/app" "$TMP/www" "$TMP/home"
APP_DIR="$TMP/app"
HOME="$TMP/home"

echo "Cesty webu (DEPLOY_WEB_ROOT, DEPLOY_WEB_RELEASES)"
expect_ok "vlastní podadresář projde" resolve_web_paths "$TMP/www/current" "$TMP/www/releases"
expect_ok "běžná serverová cesta projde" resolve_web_paths /var/www/pekarna/current /var/www/pekarna/releases
expect_fail "relativní releases" resolve_web_paths "$TMP/www/current" releases
expect_fail "releases = ." resolve_web_paths "$TMP/www/current" .
expect_fail "releases s .." resolve_web_paths "$TMP/www/current" "$TMP/www/../www/releases"
expect_fail "releases = /" resolve_web_paths "$TMP/www/current" /
expect_fail "releases = /var/www" resolve_web_paths /var/www/pekarna/current /var/www
expect_fail "releases = /var/www/ (lomítko)" resolve_web_paths /var/www/pekarna/current /var/www/
expect_fail "releases = /srv" resolve_web_paths /srv/pekarna/current /srv
expect_fail "releases = /home" resolve_web_paths "$TMP/www/current" /home
expect_fail "releases = domovský adresář" resolve_web_paths "$TMP/www/current" "$HOME"
expect_fail "releases = adresář doc rootu (rodič)" resolve_web_paths "$TMP/www/current" "$TMP/www"
expect_fail "releases = doc root" resolve_web_paths "$TMP/www/current" "$TMP/www/current"
expect_fail "releases uvnitř doc rootu" resolve_web_paths "$TMP/www/current" "$TMP/www/current/releases"
expect_fail "doc root uvnitř releases" resolve_web_paths "$TMP/www/releases/current" "$TMP/www/releases"
expect_fail "releases = repozitář aplikace" resolve_web_paths "$TMP/www/current" "$APP_DIR"
expect_fail "releases uvnitř repozitáře" resolve_web_paths "$TMP/www/current" "$APP_DIR/apps"
expect_fail "releases = předek repozitáře" resolve_web_paths "$TMP/www/current" "$TMP"
expect_fail "doc root = /" resolve_web_paths / "$TMP/www/releases"
expect_fail "doc root = /var/www" resolve_web_paths /var/www "$TMP/www/releases"
ln -s /usr "$TMP/www/usr-link"
expect_fail "releases přes symlink na /usr" resolve_web_paths "$TMP/www/current" "$TMP/www/usr-link"
ln -s "$TMP/www" "$TMP/www-link"
expect_fail "releases přes symlink na rodiče doc rootu" resolve_web_paths "$TMP/www/current" "$TMP/www-link"

expect_fail "releases = //usr" resolve_web_paths "$TMP/www/current" //usr
expect_fail "releases = //domovský adresář" resolve_web_paths "$TMP/www/current" "/$HOME"
expect_fail "releases = //rodič doc rootu" resolve_web_paths "$TMP/www/current" "/$TMP/www"
expect_fail "doc root s //" resolve_web_paths "/$TMP/www/current" "$TMP/www/releases"
expect_eq "canon_path sloučí //" "$(canon_path //usr)" "$(cd /usr && pwd -P)"
mkdir -p "$TMP/sym/releases/20261201-080000-aaaaaaa"
ln -s "$TMP/sym/releases/20261201-080000-aaaaaaa" "$TMP/sym/current"
expect_ok "symlinkovaný doc root, releases vedle projde" resolve_web_paths "$TMP/sym/current" "$TMP/sym/releases"
expect_fail "releases pod symlinkovaným doc rootem" resolve_web_paths "$TMP/sym/current" "$TMP/sym/current/releases"

echo "Úklid verzí webu"
REL="$TMP/www/releases"
mkdir -p "$REL" "$TMP/cizi-cil"
touch "$TMP/cizi-cil/dulezite.txt"
names=(20261201-080000-aaaaaaa 20261202-080000-bbbbbbb 20261203-080000-ccccccc 20261204-080000-ddddddd
  20261205-080000-eeeeeee 20261206-080000-fffffff 20261207-080000-1234567)
for n in "${names[@]}"; do
  mkdir -p "$REL/$n"
  touch "$REL/$n/index.html"
done
mkdir -p "$REL/journal" "$REL/20261212-zaloha" "$REL/20261208-080000-abcdef0.tmp"
touch "$REL/journal/index.html"
ln -s "$TMP/cizi-cil" "$REL/20261130-080000-0000000"
touch "$REL/20261129-080000-9999999"
# Doc root ukazuje na nejstarší verzi (např. ruční návrat), ta se smazat nesmí.
cleanup_web_releases "$REL" "$REL/20261201-080000-aaaaaaa" 5
for n in "${names[@]:2}"; do
  [[ -d $REL/$n ]] && pass "nejnovější verze $n zůstala" || fail "nejnovější verze $n smazána"
done
[[ -d $REL/20261201-080000-aaaaaaa ]] && pass "aktuální cíl doc rootu zůstal" || fail "aktuální cíl doc rootu smazán"
[[ ! -e $REL/20261202-080000-bbbbbbb ]] && pass "stará verze nad limit smazána" || fail "stará verze nad limit zůstala"
[[ -f $REL/journal/index.html ]] && pass "cizí složka v releases přežila" || fail "cizí složka smazána"
[[ -d $REL/20261212-zaloha ]] && pass "složka s podobným jménem přežila" || fail "složka s podobným jménem smazána"
[[ -L $REL/20261130-080000-0000000 && -f $TMP/cizi-cil/dulezite.txt ]] \
  && pass "symlink se jménem verze ani jeho cíl se nesmazaly" || fail "symlink nebo jeho cíl smazán"
[[ -f $REL/20261129-080000-9999999 ]] && pass "soubor se jménem verze přežil" || fail "soubor se jménem verze smazán"
[[ ! -e $REL/20261208-080000-abcdef0.tmp ]] && pass "rozpracovaná .tmp verze smazána" || fail ".tmp verze zůstala"
REL2="$TMP/www/releases2"
for n in "${names[@]}"; do mkdir -p "$REL2/$n"; done
cleanup_web_releases "$REL2" "$REL2/20261207-080000-1234567" 5
left=$(ls "$REL2" | tr '\n' ' ')
expect_eq "aktuální = nejnovější: zůstane 5 nejnovějších" "$left" "20261203-080000-ccccccc 20261204-080000-ddddddd 20261205-080000-eeeeeee 20261206-080000-fffffff 20261207-080000-1234567 "
cleanup_web_releases "$TMP/neexistuje" "" 5 && pass "neexistující adresář nevadí" || fail "neexistující adresář"

echo "Čtení .env"
ENV_FILE="$TMP/app/.env"
cat > "$ENV_FILE" << 'EOF'
# komentář
A=prvni
A=posledni
export B=s-exportem
C="v uvozovkách # není komentář" # komentář
D='jednoduché'
E=bez uvozovek # komentář
F=
  G = mezery
H=postgresql://u:p#x@127.0.0.1/db?schema=public
EOF
printf 'I=crlf\r\n' >> "$ENV_FILE"
expect_eq "poslední výskyt vyhrává" "$(env_file_get A)" posledni
expect_eq "export KEY=" "$(env_file_get B)" s-exportem
expect_eq "dvojité uvozovky a komentář za nimi" "$(env_file_get C)" "v uvozovkách # není komentář"
expect_eq "jednoduché uvozovky" "$(env_file_get D)" jednoduché
expect_eq "komentář za hodnotou" "$(env_file_get E)" "bez uvozovek"
expect_eq "prázdná hodnota" "$(env_file_get F)" ""
expect_eq "mezery kolem =" "$(env_file_get G)" mezery
expect_eq "# bez mezery je součást hodnoty" "$(env_file_get H)" "postgresql://u:p#x@127.0.0.1/db?schema=public"
expect_eq "CRLF" "$(env_file_get I)" crlf
expect_eq "chybějící klíč" "$(env_file_get NENI)" ""
expect_eq "proměnná prostředí má přednost" "$(A=z-prostredi env_get A)" z-prostredi
expect_eq "výchozí hodnota" "$(env_get NENI vychozi)" vychozi

echo "NODE_ENV musí být přesně production"
check_env_with() {
  printf '%s\nDATABASE_URL=postgresql://u:p@127.0.0.1:5432/db\nJWT_SECRET=0123456789abcdef0123456789abcdef\n' "$1" > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  unset NODE_ENV DATABASE_URL JWT_SECRET COOKIE_SECURE
  check_env_file
}
expect_ok "NODE_ENV=production projde" check_env_with NODE_ENV=production
expect_fail "NODE_ENV chybí" check_env_with ""
expect_fail "NODE_ENV prázdné" check_env_with NODE_ENV=
expect_fail "NODE_ENV=development" check_env_with NODE_ENV=development
expect_fail "NODE_ENV=Production" check_env_with NODE_ENV=Production

echo "Inline JavaScript v index.html"
inline_case() {
  printf '%s\n' "$2" > "$TMP/index.html"
  if has_inline_js "$TMP/index.html"; then got=ano; else got=ne; fi
  expect_eq "$1" "$got" "$3"
}
inline_case "jen skripty se src" '<link rel="stylesheet" href="styles-X.css"><script src="main-X.js" type="module"></script>' ne
inline_case "inline <script>" '<script>alert(1)</script>' ano
inline_case "inline <script type=module>" '<script type="module">x()</script><script src="a.js"></script>' ano
inline_case "onload na <link> (beasties)" '<link rel="stylesheet" href="s.css" media="print" onload="this.media='"'all'"'">' ano
inline_case "javascript: odkaz" '<a href="javascript:void(0)">x</a>' ano

echo "Připojení pro pg_dump"
if command -v node > /dev/null 2>&1; then
  conn_case() {
    local url password
    {
      IFS= read -r url
      IFS= read -r password || true
    } <<< "$(pg_conn "$2")"
    expect_eq "$1 (URL)" "$url" "$3"
    expect_eq "$1 (heslo)" "$password" "$4"
  }
  conn_case "heslo pryč, schema pryč" 'postgresql://pekarna:tajne@127.0.0.1:5432/pekarna?schema=public' \
    'postgresql://pekarna@127.0.0.1:5432/pekarna' tajne
  conn_case "sslmode a IPv6 zůstanou" 'postgresql://u:p%40x@[::1]:5433/db?schema=public&sslmode=require' \
    'postgresql://u@[::1]:5433/db?sslmode=require' 'p@x'
  conn_case "socket (host v parametru)" 'postgresql://u@/db?host=/var/run/postgresql&schema=public' \
    'postgresql://u@/db?host=/var/run/postgresql' ''
else
  fail "node není k dispozici"
fi

printf '\n%d prošlo, %d selhalo\n' "$PASSED" "$FAILED"
((FAILED == 0))
