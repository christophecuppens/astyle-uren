#!/bin/sh
# Release-controle voor de Astyle adres-app (adres/).
# Gebruik: sh controle-adres.sh
cd "$(dirname "$0")" || exit 2
fout=0
ok()  { printf 'OK    %s\n' "$1"; }
mis() { printf 'FOUT  %s\n' "$1"; fout=1; }
let_op() { printf 'LET OP  %s\n' "$1"; }

APP=$(sed -n 's/^const APP_VERSIE = "\([0-9][0-9]*\)";.*/\1/p' adres/index.html | head -n 1)
if [ -n "$APP" ]; then ok "adres/index.html APP_VERSIE: $APP"; else mis "adres/index.html: geen APP_VERSIE gevonden"; fi

SW=$(sed -n 's/^const CACHE = "astyle-adressen-v\([0-9][0-9]*\)";.*/\1/p' adres/sw.js | head -n 1)
if [ "$SW" = "$APP" ]; then ok "adres/sw.js CACHE: astyle-adressen-v$SW"; else mis "adres/sw.js cache is astyle-adressen-v$SW, verwacht v$APP"; fi

VERSIE=$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"v\([0-9][0-9]*\)".*/\1/p' adres/versie.json | head -n 1)
if [ "$VERSIE" = "$APP" ]; then ok "adres/versie.json: v$VERSIE"; else mis "adres/versie.json is v$VERSIE, verwacht v$APP"; fi

if node --check adres/sw.js >/dev/null 2>&1; then ok "adres/sw.js: syntax in orde"; else mis "adres/sw.js: syntaxfout"; fi
if [ -f adres/index.html ]; then ok "adres/index.html: aanwezig"; else mis "adres/index.html ontbreekt"; fi

LIVE_URL="https://christophecuppens.github.io/astyle-uren/adres/"
LIVE=$(curl -fsS -m 15 "$LIVE_URL?t=$(date +%s)" 2>/dev/null | sed -n 's/.*const APP_VERSIE = "\([0-9][0-9]*\)";.*/\1/p' | head -n 1)
if [ -z "$LIVE" ]; then
  let_op "live site niet bereikbaar; siteversie niet gecontroleerd."
elif [ "$LIVE" = "$APP" ]; then
  ok "live site adres-app: v$LIVE"
else
  mis "live site toont v$LIVE, verwacht v$APP"
fi

LIVE_V=$(curl -fsS -m 15 "https://christophecuppens.github.io/astyle-uren/adres/versie.json?t=$(date +%s)" 2>/dev/null | sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"v\([0-9][0-9]*\)".*/\1/p' | head -n 1)
if [ -z "$LIVE_V" ]; then
  let_op "live adres/versie.json niet bereikbaar; niet gecontroleerd."
elif [ "$LIVE_V" = "$APP" ]; then
  ok "live site adres/versie.json: v$LIVE_V"
else
  mis "live adres/versie.json toont v$LIVE_V, verwacht v$APP"
fi

if [ -n "$(git status --porcelain 2>/dev/null | grep -v '^??' | grep '^.. adres/')" ]; then
  let_op "er zijn nog niet gecommitte wijzigingen in adres/."
fi

if [ "$fout" -eq 0 ]; then
  printf '\nAlles in orde: adres-app v%s.\n' "$APP"
else
  printf '\nEr is iets niet in orde (zie FOUT hierboven).\n'
fi
exit "$fout"
