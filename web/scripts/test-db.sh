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
# After the access checks it also checks the chain of the O&M record apart: over rows
# that existed before its migration, and under concurrent writers.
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
  # The visit storage migration creates the visit files' bucket: meet one made by hand, public.
  case "$migration" in *_oym_visit_storage.sql) run -f "$ROOT/supabase/tests/legacy-visit-bucket.sql" ;; esac
  # The visitor storage migration creates the visitors' bucket: meet one made by hand, public.
  case "$migration" in *_oym_visitor_storage.sql) run -f "$ROOT/supabase/tests/legacy-visitor-bucket.sql" ;; esac
  # The site groups migration groups projects on shared land: give it some to group.
  case "$migration" in *_site_groups.sql) run -f "$ROOT/supabase/tests/legacy-sites.sql" ;; esac
  # The visits migration chains the O&M rows that already exist: keep a copy of the database
  # as it was just before it, to give it some (see the end of this script).
  case "$migration" in
    *_oym_visits.sql)
      "$PG_BIN/createdb" -h "$DATA" -p "$PORT" -U postgres -T postgres backfill
      BACKFILL_MIGRATION="$migration"
      ;;
  esac
  run -f "$migration"
done
run -f "$ROOT/supabase/tests/access.sql"

# The record's chain, under concurrency and over what was there before it.
if [[ -n "${BACKFILL_MIGRATION:-}" ]]; then
  echo "Chain checks: rows that existed before the visits migration are chained by it."
  run_backfill() { "$PG_BIN/psql" -h "$DATA" -p "$PORT" -U postgres -d backfill -v ON_ERROR_STOP=1 -q "$@"; }
  run_backfill -f "$ROOT/supabase/tests/legacy-om-evidence.sql"
  run_backfill -f "$BACKFILL_MIGRATION"
  run_backfill -f "$ROOT/supabase/tests/ledger-backfill.sql"

  echo "Chain checks: concurrent writers do not fork the chain."
  insert_point() {
    run -c "insert into public.om_farm_points (project_id, latitude, longitude, radius_m, reason, set_by, set_by_name)
            values ('10000000-0000-0000-0000-000000000001', 9.5, -74.5, 300, '$1', '00000000-0000-0000-0000-00000000000d', 'Darío')"
  }
  # A holds the chain's lock for a second and a half inside its transaction; B arrives meanwhile.
  run -c "begin;
          insert into public.om_farm_points (project_id, latitude, longitude, radius_m, reason, set_by, set_by_name)
          values ('10000000-0000-0000-0000-000000000001', 9.5, -74.5, 300, 'carrera A', '00000000-0000-0000-0000-00000000000d', 'Darío');
          select pg_sleep(1.5);
          commit;" &
  a_pid=$!
  sleep 0.5
  waited_ms=$(run -At -f - <<'SQL'
select clock_timestamp() as t0 \gset
insert into public.om_farm_points (project_id, latitude, longitude, radius_m, reason, set_by, set_by_name)
values ('10000000-0000-0000-0000-000000000001', 9.5, -74.5, 300, 'carrera B', '00000000-0000-0000-0000-00000000000d', 'Darío');
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000);
SQL
  )
  wait "$a_pid"
  if (( waited_ms < 700 )); then
    echo "B did not wait for A's transaction ($waited_ms ms): the chain's lock is not held to the commit" >&2
    exit 1
  fi
  echo "B waited ${waited_ms} ms for A to commit."
  # And two writers at once, many times.
  for writer in 1 2; do
    (for i in $(seq 1 25); do insert_point "carrera $writer-$i"; done) &
  done
  wait
  run -f "$ROOT/supabase/tests/ledger-concurrency.sql"
fi
