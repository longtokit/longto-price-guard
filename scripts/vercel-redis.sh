#!/usr/bin/env bash
# Copies the Redis settings from .env.local to the Vercel project and deploys.
# Tests them first, with a write, so a wrong or read-only token never reaches production.
# Usage: npm run vercel:redis     Values are never printed.
set -euo pipefail
cd "$(dirname "$0")/.."

value() { sed -n "s/^$1=//p" .env.local | tail -1 | tr -d '\r' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e "s/^[\"']//" -e "s/[\"']\$//"; }
URL=$(value KV_REST_API_URL)
TOKEN=$(value KV_REST_API_TOKEN)
[ -n "$URL" ] && [ -n "$TOKEN" ] || { echo "Add KV_REST_API_URL and KV_REST_API_TOKEN to .env.local first."; exit 1; }
case "$URL" in https://*) ;; *) echo "KV_REST_API_URL must start with https:// (Upstash: REST API section)."; exit 1 ;; esac

# The header goes through stdin, so the token does not show up in the process list.
ANSWER=$(printf 'header = "Authorization: Bearer %s"\n' "$TOKEN" |
  curl -sS -m 15 -K - "$URL" -H "content-type: application/json" -d '["SET","lpg:stellar:setup-test","1","EX","10"]' || true)
case "$ANSWER" in
  *'"OK"'*) echo "1. Redis accepts the token and can be written." ;;
  *NOPERM*) echo "This is a read-only token. Copy the standard token from Upstash. Nothing was changed."; exit 1 ;;
  *WRONGPASS*|*nauthorized*) echo "Redis does not accept this token. Copy URL and token again, from the same database. Nothing was changed."; exit 1 ;;
  *) echo "Redis did not answer as expected. Check the URL. Nothing was changed."; exit 1 ;;
esac

printf %s "$URL" | npx vercel env update KV_REST_API_URL --environment production --yes
printf %s "$TOKEN" | npx vercel env update KV_REST_API_TOKEN --environment production --sensitive --yes
echo "2. Vercel has the new values."
npx vercel deploy --prod
echo "3. Deployed."
