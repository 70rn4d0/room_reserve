#!/bin/sh
# Creates .env.production from .env.example with strong generated secrets.
# Usage: scripts/prod/init-env.sh [env-file]     (DOMAIN=room.example.org to set up HTTPS)
set -eu

FILE=${1:-.env.production}
DOMAIN=${DOMAIN:-}

if [ -e "$FILE" ]; then
  echo "$FILE already exists — not touching it. Edit it, or delete it to start over." >&2
  exit 1
fi
if [ -n "$DOMAIN" ] && ! printf '%s' "$DOMAIN" | grep -Eq '^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$'; then
  echo "DOMAIN must be a host name like room.example.org (got: $DOMAIN)." >&2
  exit 1
fi

# Letters and digits only, so the values are safe in URLs and env files.
random() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$1"; }

# Replace KEY=... in $FILE (portable: no sed -i).
set_var() {
  awk -v k="$1" -v v="$2" 'BEGIN { done = 0 } index($0, k "=") == 1 { print k "=" v; done = 1; next } { print } END { if (!done) print k "=" v }' "$FILE" >"$FILE.tmp"
  mv "$FILE.tmp" "$FILE"
}

umask 077 # secrets: readable by the owner only
cp .env.example "$FILE"
chmod 600 "$FILE"

set_var POSTGRES_PASSWORD "$(random 32)"
set_var BOARD_TOKEN "$(random 32)"
set_var DEV_AUTH false
set_var SCHEDULER on
if [ -n "$DOMAIN" ]; then
  set_var DOMAIN "$DOMAIN"
  set_var APP_URL "https://$DOMAIN"
  set_var COMPOSE_PROFILES https
  set_var TRUST_PROXY true
fi

echo "Created $FILE with a generated database password and TV board token."
echo
echo "Now edit $FILE and set:"
echo "  FT_CLIENT_ID / FT_CLIENT_SECRET   your 42 app (redirect URI: <APP_URL>/api/auth/callback)"
echo "  FT_CAMPUS_ID                      21 = 1337 Benguerir"
echo "  ADMIN_LOGINS / STAFF_LOGINS       42 logins, separated by commas"
[ -n "$DOMAIN" ] || echo "  APP_URL (+ DOMAIN for HTTPS)      the address students will open"
echo
echo "Then run: make deploy"
