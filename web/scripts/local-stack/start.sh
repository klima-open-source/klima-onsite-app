#!/usr/bin/env bash
# Runs everything the app talks to, on this machine, for development and
# end-to-end checks without a Supabase project or the real Discord:
#
#   a throwaway Postgres with the real migrations  +  PostgREST in front of it
#   + gateway.mjs faking auth, file storage and Discord
#
# Needs Postgres and PostgREST installed (`brew install postgresql postgrest`).
# Sign in with residente@demo.test, otro@demo.test, nuevo@demo.test (no project
# yet), coordinador@demo.test, calidad@demo.test, lider@demo.test or
# admin@demo.test, password demo1234. Stop with Ctrl-C; nothing is kept.
#
# Point the app at it with:
#   NUXT_SUPABASE_URL=http://127.0.0.1:54321
#   NUXT_SUPABASE_KEY=local
#   NUXT_DISCORD_API_URL=http://127.0.0.1:54321/discord/api
#   NUXT_DISCORD_BOT_TOKEN=local-bot-token
#   NUXT_AUTH_COOKIE_SECURE=false
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PG_BIN="${PG_BIN:-$(dirname "$(command -v psql)")}"
DATA="$(mktemp -d)"
PG_PORT=54323
export JWT_SECRET="local-stack-secret-that-is-at-least-32-chars"

cleanup() {
  kill "${POSTGREST_PID:-}" "${GATEWAY_PID:-}" 2>/dev/null || true
  "$PG_BIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$DATA"
}
trap cleanup EXIT

"$PG_BIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
"$PG_BIN/pg_ctl" -D "$DATA" -o "-p $PG_PORT -c listen_addresses=127.0.0.1 -k $DATA" -w start >/dev/null

run() { "$PG_BIN/psql" -h 127.0.0.1 -p "$PG_PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"; }
run -f "$ROOT/supabase/tests/stubs.sql"
for migration in "$ROOT"/supabase/migrations/*.sql; do run -f "$migration"; done
run -f "$ROOT/scripts/local-stack/seed.sql"

PGRST_DB_URI="postgres://postgres@127.0.0.1:$PG_PORT/postgres" \
PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$JWT_SECRET" \
PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT=54322 postgrest &
POSTGREST_PID=$!

node "$ROOT/scripts/local-stack/gateway.mjs" &
GATEWAY_PID=$!

wait
