#!/usr/bin/env bash
# Applies the migrations to a throwaway local Postgres and runs the access
# checks in supabase/tests/access.sql against the real policies.
#
# STOP_BEFORE=<timestamp> leaves out that migration and every later one, to
# check the database as it was before them.
#
# SKIP=<timestamp> leaves out that one migration and applies everything else, to
# check the database as production has it while one migration waits — e.g.
# `SKIP=20261130130000 ./scripts/test-db.sh`, everything but the clean-up.
#
# Needs only a local Postgres install (initdb, pg_ctl, psql on PATH or under
# PG_BIN) — no Docker and no Supabase project. Nothing outside a temp folder is
# touched, and the cluster is removed when the script exits.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PG_BIN="${PG_BIN:-$(dirname "$(command -v psql)")}"
DATA="$(mktemp -d)"
PORT="${PGPORT_TEST:-54329}"
STOP_BEFORE="${STOP_BEFORE:-}"
SKIP="${SKIP:-}"

cleanup() {
  "$PG_BIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$DATA"
}
trap cleanup EXIT

"$PG_BIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
"$PG_BIN/pg_ctl" -D "$DATA" -o "-p $PORT -c listen_addresses='' -k $DATA" -w start >/dev/null

run() { "$PG_BIN/psql" -h "$DATA" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"; }

run -f "$ROOT/supabase/tests/stubs.sql"
for migration in "$ROOT"/supabase/migrations/*.sql; do
  name="$(basename "$migration")"
  if [[ -n "$STOP_BEFORE" && ! "$name" < "$STOP_BEFORE" ]]; then
    echo "Not applied: $name"
    continue
  fi
  if [[ -n "$SKIP" && "$name" == "$SKIP"* ]]; then
    echo "Not applied: $name"
    continue
  fi
  # The assignments migration carries memberships over: give it some to carry.
  case "$migration" in *_roles_assignments.sql) run -f "$ROOT/supabase/tests/legacy-memberships.sql" ;; esac
  # The office reports migration creates the audio bucket: meet one made by hand, public.
  case "$migration" in *_office_reports.sql) run -f "$ROOT/supabase/tests/legacy-notice-bucket.sql" ;; esac
  # The site groups migration groups projects on shared land: give it some to group.
  case "$migration" in *_site_groups.sql) run -f "$ROOT/supabase/tests/legacy-sites.sql" ;; esac
  run -f "$migration"
done
run -f "$ROOT/supabase/tests/access.sql"
