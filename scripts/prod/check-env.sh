#!/bin/sh
# Checks .env.production before a deploy. Errors stop the deploy; warnings don't.
# Usage: scripts/prod/check-env.sh [env-file]
set -eu

FILE=${1:-.env.production}
errors=0
warnings=0

error() { echo "  ERROR  $1"; errors=$((errors + 1)); }
warn() { echo "  WARN   $1"; warnings=$((warnings + 1)); }

if [ ! -f "$FILE" ]; then
  echo "$FILE not found. Create it with: make init" >&2
  exit 1
fi

# Last KEY=value line wins, as in Docker Compose; optional quotes are removed.
get() { grep -E "^$1=" "$FILE" | tail -n 1 | cut -d= -f2- | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/" | tr -d '\r'; }

echo "Checking $FILE"

[ -n "$(get FT_CLIENT_ID)" ] || error "FT_CLIENT_ID is empty: nobody could sign in with 42."
[ -n "$(get FT_CLIENT_SECRET)" ] || error "FT_CLIENT_SECRET is empty."
[ -n "$(get FT_CAMPUS_ID)" ] || warn "FT_CAMPUS_ID is empty: the campus is matched by name (FT_CAMPUS_NAME). 1337 Benguerir is 21."

password=$(get POSTGRES_PASSWORD)
case "$password" in
  "") error "POSTGRES_PASSWORD is empty." ;;
  room_reserve | postgres | password) error "POSTGRES_PASSWORD is an example value. Use a long random one." ;;
  *) [ "${#password}" -ge 16 ] || error "POSTGRES_PASSWORD is too short (at least 16 characters)." ;;
esac
case "$password" in
  *[!A-Za-z0-9._~-]*) error "POSTGRES_PASSWORD may only use letters, digits and . _ ~ - (it goes inside a URL)." ;;
esac

app_url=$(get APP_URL)
domain=$(get DOMAIN)
profiles=$(get COMPOSE_PROFILES)
case "$app_url" in
  https://*) ;;
  http://localhost* | http://127.0.0.1*) warn "APP_URL is $app_url: fine to try it on this machine, but students need HTTPS." ;;
  http://*) error "APP_URL uses plain http on a network address: sign-in cookies would travel unencrypted. Use https://." ;;
  *) error "APP_URL must start with https:// (got: '$app_url')." ;;
esac
case ",$profiles," in
  *,https,*)
    [ -n "$domain" ] || error "COMPOSE_PROFILES has https but DOMAIN is empty."
    [ "$app_url" = "https://$domain" ] || error "With Caddy, APP_URL must be https://$domain (got: $app_url)."
    [ "$(get TRUST_PROXY)" = "true" ] || error "With Caddy in front, set TRUST_PROXY=true (rate limits need the real client IP)."
    ;;
esac

case "$app_url,$(get TRUST_PROXY)" in
  https://*,true) ;;
  https://*) warn "TRUST_PROXY is not true: all visitors share one sign-in limit. Set it to true if your proxy replaces X-Forwarded-For." ;;
esac

[ -n "$(get ADMIN_LOGINS)" ] || warn "ADMIN_LOGINS is empty: nobody can change the rules until someone is made admin."
[ "$(get DEV_AUTH)" != "true" ] || warn "DEV_AUTH=true is ignored in production. Set it to false to avoid confusion."
board=$(get BOARD_TOKEN)
[ -z "$board" ] || [ "${#board}" -ge 24 ] || error "BOARD_TOKEN must be at least 24 characters (or empty to turn the TV board off)."

if [ "$errors" -gt 0 ]; then
  echo "$errors error(s), $warnings warning(s). Fix $FILE, then try again."
  exit 1
fi
echo "  OK     $warnings warning(s)."
