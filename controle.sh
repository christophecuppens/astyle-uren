#!/bin/sh
# Release-controle voor Astyle uren.
# Gebruik: sh controle.sh
# Kijkt of het versienummer overal gelijk is (repo, service-worker, telefoon-app,
# Mac-app, zip), of de pc-bron app.py klopt en of de live site dezelfde versie toont.
cd "$(dirname "$0")" || exit 2
fout=0
ok()  { printf 'OK    %s\n' "$1"; }
mis() { printf 'FOUT  %s\n' "$1"; fout=1; }
let_op() { printf 'LET OP  %s\n' "$1"; }

versie_uit() {
  sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1
}

V=$(versie_uit < versie.json)
if [ -n "$V" ]; then ok "versie.json: $V"; else mis "versie.json: geen versie gevonden"; fi

SW=$(sed -n 's/^const CACHE = "werkuren-\(v[0-9][0-9]*\)";.*/\1/p' sw.js | head -n 1)
if [ "$SW" = "$V" ]; then ok "sw.js cache: werkuren-$SW"; else mis "sw.js cache is werkuren-$SW, verwacht werkuren-$V"; fi

APP=$(sed -n 's/^const APP_VER = "\(v[0-9][0-9]*\)";.*/\1/p' index.html | head -n 1)
if [ "$APP" = "$V" ]; then ok "index.html APP_VER: $APP"; else mis "index.html APP_VER is $APP, verwacht $V"; fi

if [ -f app.py ]; then
  if python3 -c 'import ast; ast.parse(open("app.py", encoding="utf-8").read())' 2>/dev/null; then
    ok "app.py: syntax in orde"
  else
    mis "app.py: syntaxfout"
  fi
  if [ -f mac/astyle-main/app.py ]; then
    if cmp -s app.py mac/astyle-main/app.py; then ok "mac/astyle-main/app.py: gelijk aan app.py"; else mis "mac/astyle-main/app.py wijkt af van app.py"; fi
  else
    let_op "mac/astyle-main/app.py niet aanwezig; kopie in de zip niet gecontroleerd."
  fi
else
  mis "app.py ontbreekt"
fi

ONTBREEKT=""
for f in $(sed -n '/^const FILES = \[/,/^\];/p' sw.js | grep -o '"\./[^"]*"' | tr -d '"' | sed 's|^\./||'); do
  [ -f "$f" ] || ONTBREEKT="$ONTBREEKT $f"
done
if [ -z "$ONTBREEKT" ]; then ok "sw.js bestanden: allemaal aanwezig"; else mis "sw.js noemt bestanden die ontbreken:$ONTBREEKT"; fi

if [ -f mac/astyle-main/versie.json ]; then
  M=$(versie_uit < mac/astyle-main/versie.json)
  if [ "$M" = "$V" ]; then ok "mac/astyle-main/versie.json: $M"; else mis "mac/astyle-main/versie.json is $M, verwacht $V"; fi
else
  let_op "mac/astyle-main niet aanwezig; Mac-versie niet gecontroleerd."
fi

if [ -f astyle-main-fixed.zip ]; then
  Z=$(unzip -p astyle-main-fixed.zip astyle-main/versie.json 2>/dev/null | tr -d '\n' | versie_uit)
  if [ "$Z" = "$V" ]; then ok "zip astyle-main-fixed.zip: $Z"; else mis "zip heeft versie '$Z', verwacht $V"; fi
else
  let_op "astyle-main-fixed.zip niet aanwezig; zip niet gecontroleerd."
fi

LIVE_URL="https://christophecuppens.github.io/astyle-uren/versie.json"
LIVE=$(curl -fsS -m 15 "$LIVE_URL?t=$(date +%s)" 2>/dev/null | tr -d '\n' | versie_uit)
if [ -z "$LIVE" ]; then
  let_op "live site niet bereikbaar; siteversie niet gecontroleerd."
elif [ "$LIVE" = "$V" ]; then
  ok "live site: $LIVE"
else
  mis "live site toont $LIVE, verwacht $V (pas na samenvoegen van de PR staat de nieuwe versie op de site)"
fi

if [ -n "$(git status --porcelain 2>/dev/null | grep -v '^??')" ]; then
  let_op "er zijn nog niet gecommitte wijzigingen in bijgehouden bestanden."
fi

if [ "$fout" -eq 0 ]; then
  printf '\nAlles in orde: versie %s.\n' "$V"
else
  printf '\nEr is iets niet in orde (zie FOUT hierboven).\n'
fi
exit "$fout"
