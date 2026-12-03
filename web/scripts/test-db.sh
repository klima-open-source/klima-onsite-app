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

# The way in under concurrency: an entry against a retirement, an activation against a reset and against itself. One
# session holds the person's lock inside an open transaction for a second and a half; the other arrives meanwhile and
# must wait, and then find the person as the first one left her.
echo "Access checks: entries and changes of a person race."
run -f "$ROOT/supabase/tests/access-concurrency-setup.sql"
cc() { run -At -c "select v from test.cc where k = '$1'"; }
X_CEDULA=2000000001; Y_CEDULA=2000000002; Z_CEDULA=2000000003; W_CEDULA=2000000004; Q_CEDULA=2000000005
# B's attempt: records what it was answered and how long it waited. $1 name, $2 SQL expression giving the jsonb.
timed() {
  run -At -f - <<SQL
select clock_timestamp() as t0 \gset
select $2 ->> 'outcome' as outcome \gset
insert into test.cc_results (k, outcome, waited_ms)
values ('$1', :'outcome', round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000));
SQL
}
# 1. A retires X while B tries to enter as her from a new device.
run -c "begin; select test.sign_in_as('ana'); select public.retire_person(test.cc('x_person')::uuid); reset role; select pg_sleep(1.5); commit;" &
a_pid=$!
sleep 0.5
timed b_retired_entry "test.try_pin('$(cc d1)'::uuid, '$X_CEDULA', '7351')"
wait "$a_pid"
# 2. A enters as Q from a new device and holds; B retires Q meanwhile.
run -c "begin; insert into test.cc_results (k, outcome) select 'a_entry_then_retire', test.try_pin('$(cc d2)'::uuid, '$Q_CEDULA', '7351') ->> 'outcome'; select pg_sleep(1.5); commit;" &
a_pid=$!
sleep 0.5
run -c "begin; select test.sign_in_as('ana'); select public.retire_person(test.person_id('$Q_CEDULA')); reset role; commit;"
wait "$a_pid"
# 3. A resets Y and holds; B activates her with the key A replaced.
run -f - <<SQL &
begin;
select test.sign_in_as('dario');
select test.reset_key(test.cc('y_person')::uuid) as k \gset
reset role;
insert into test.cc values ('k_y2', :'k');
select pg_sleep(1.5);
commit;
SQL
a_pid=$!
sleep 0.5
timed b_old_key "test.try_key('$(cc d3)'::uuid, '$Y_CEDULA', '$(cc k_y)')"
wait "$a_pid"
timed y_new_key "test.try_key('$(cc d4)'::uuid, '$Y_CEDULA', '$(cc k_y2)')"
# 4. Two activations with the same key at once.
timed z_1 "test.try_key('$(cc d5)'::uuid, '$Z_CEDULA', '$(cc k_z)')" &
timed z_2 "test.try_key('$(cc d6)'::uuid, '$Z_CEDULA', '$(cc k_z)')" &
wait
# 5. A activates W and holds; B resets her meanwhile.
run -c "begin; insert into test.cc_results (k, outcome) select 'w_activate', test.try_key('$(cc d9)'::uuid, '$W_CEDULA', '$(cc k_w)') ->> 'outcome'; select pg_sleep(1.5); commit;" &
a_pid=$!
sleep 0.5
run -c "begin; select test.sign_in_as('dario'); select test.reset_key(test.cc('w_person')::uuid); reset role; commit;"
wait "$a_pid"
run -f "$ROOT/supabase/tests/access-concurrency.sql"
echo "Access checks: the races end as the first one left the person."

# The owner's staff loader, against the same throwaway database, with an invented list: the same normalisation and digest
# as the routes, the same role mapping as the web import, idempotent, and nothing of a row in what it prints.
if command -v bun >/dev/null 2>&1; then
  PEPPER='pimienta-de-prueba-de-al-menos-treinta-y-dos-caracteres'
  CSV="$DATA/staff.csv"
  run -c "insert into public.projects (id, code, name) values ('10000000-0000-0000-0000-0000000000aa', 'SOLE', 'Solé')"
  printf 'Nombre;Empresa;Cédula;Cargo;Ubicación;Código de obra;Correo\nPersona Prueba Uno;Empresa Falsa;1.000.000.001;Almacenista;Zona Falsa;sole;\nPersona Prueba Dos;Empresa Falsa;1000000002;Operario;;;\nPersona Prueba Tres;Empresa Falsa;abc;Residente;;;\nPersona Prueba Cuatro;Empresa Falsa;1000000004;Profesional SST;;NOEXISTE;\n' > "$CSV"
  LOADER_URL="postgresql://postgres@/postgres?host=$DATA&port=$PORT"
  load() { (cd "$ROOT" && KLIMA_DB_URL="$LOADER_URL" NUXT_CEDULA_PEPPER="$PEPPER" bun run --silent load-people "$CSV" --yes); }
  first="$(load)"
  echo "$first"
  second="$(load)"
  fail() { echo "STAFF LOADER CHECK FAILED: $1" >&2; exit 1; }
  grep -q 'creada: 2' <<<"$first" || fail 'two people are created'
  grep -q 'Solo asistencia (no se cargan): filas 3' <<<"$first" || fail 'attendance-only is left out and counted'
  grep -q 'Cédula inválida: filas 4' <<<"$first" || fail 'a bad cédula is told by place'
  grep -q 'Obra desconocida (se cargan sin obra): filas 5' <<<"$first" || fail 'an unknown project is told by place'
  grep -q 'ya_registrada: 2' <<<"$second" || fail 'the same file again creates nothing'
  if grep -Eq 'Persona|Empresa|1000000|1\.000|postgresql|pimienta' <<<"$first$second"; then fail 'the output carries a name, a number or a secret'; fi
  [ "$(run -At -c "select count(*) from public.people where status = 'registrada' and created_by is null")" = 2 ] || fail 'two people are registered'
  [ "$(run -At -c "select count(*) from public.person_credentials where (key_hash is not null or pin_hash is not null) and person_id in (select id from public.people where created_by is null)")" = 0 ] || fail 'no key was issued'
  expected="$(printf %s 1000000001 | openssl dgst -sha256 -hmac "$PEPPER" -hex | sed 's/^.* //')"
  [ "$(run -At -c "select count(*) from public.people where cedula_hmac = '$expected' and project_id = '10000000-0000-0000-0000-0000000000aa' and role = 'almacenista'")" = 1 ] \
    || fail 'the digest and the role and the project are the ones the routes and the web import make'
  [ "$(run -At -c "select count(*) from public.people_events where event = 'registrada' and actor is null and actor_name = 'carga de mantenimiento'")" = 2 ] || fail 'the audit says it was a maintenance load'
  [ "$(run -At -c "select string_agg(created || '/' || already_registered || '/' || refused, ',' order by loaded_at) from public.people_maintenance_loads")" = '2/0/0,0/2/0' ] || fail 'one line of counts per run'
  # The first use wrote the canary: another pepper stops the load before anything is written, and nothing is written without a yes.
  [ "$(run -At -c "select count(*) from public.access_pepper_canary")" = 1 ] || fail 'the pepper canary was not written'
  wrong="$( (cd "$ROOT" && KLIMA_DB_URL="$LOADER_URL" NUXT_CEDULA_PEPPER='otra-pimienta-de-prueba-de-al-menos-32-caracteres' bun run --silent load-people "$CSV" --yes) 2>&1 || true)"
  grep -q 'no es la del servidor' <<<"$wrong" || { echo "$wrong" >&2; fail 'another pepper was not stopped'; }
  noyes="$( (cd "$ROOT" && KLIMA_DB_URL="$LOADER_URL" NUXT_CEDULA_PEPPER="$PEPPER" bun run --silent load-people "$CSV" </dev/null) 2>&1 || true)"
  grep -q 'sin confirmación' <<<"$noyes" || fail 'it wrote without a yes'
  grep -q 'Destino:' <<<"$first" || fail 'it did not say where it writes'
  # A Windows «CSV» (Windows-1252, tabs) is read, and a corrected name updates a person who has not activated.
  printf 'Nombre\tEmpresa\tC\xe9dula\tCargo\nPersona Prueba G\xe1mez\tEmpresa Falsa\t1000000001\tAlmacenista\n' > "$CSV"
  fixed="$(load)"
  grep -q 'actualizada: 1' <<<"$fixed" || fail 'a corrected name did not update the person'
  [ "$(run -At -c "select count(*) from public.people where full_name = 'Persona Prueba Gámez' and status = 'registrada'")" = 1 ] || fail 'the Windows-1252 name was not read right'
  printf 'Nombre;Empresa;C\xc3\xa9dula;Cargo\nPersona G\xef\xbf\xbdmez;Empresa Falsa;1000000001;Almacenista\n' > "$CSV"
  if load >/dev/null 2>"$DATA/err2"; then fail 'a damaged character was loaded'; fi
  # Without the migration it says which one is missing.
  printf 'Nombre;Empresa;Cédula;Cargo\nPersona Prueba Uno;Empresa Falsa;1000000001;Almacenista\n' > "$CSV"
  run -c "drop function public.maintenance_register_people(jsonb)"
  if load >/dev/null 2>"$DATA/err"; then fail 'it loaded without its function'; fi
  grep -q '20261203000000_cedula_accounts' "$DATA/err" || fail 'it does not say which migration is missing'
  # A connection that fails says no host, no user and no password, and a database error says only its class.
  bad="$( (cd "$ROOT" && KLIMA_DB_URL='postgresql://dueno:clave-secreta-falsa@127.0.0.1:1/prueba' NUXT_CEDULA_PEPPER="$PEPPER" bun run --silent load-people "$CSV") 2>&1 || true)"
  if grep -Eq 'clave-secreta-falsa|dueno|127\.0\.0\.1|prueba' <<<"$bad"; then fail 'a failed connection printed part of the connection string'; fi
  grep -q 'sin conexión' <<<"$bad" || fail 'a failed connection says it had none'
  echo "Staff loader: created, idempotent, nothing of a row in its output."
else
  echo "Staff loader: not checked (bun is not installed)."
fi

# A dictation read twice at once (a phone that gave up waiting and sent it again): A saves its proposals and holds the
# dictation's lock for a second and a half; B arrives meanwhile, waits, and finds it already read.
echo "Access checks: two reads of one dictation race."
run -f "$ROOT/supabase/tests/inventory-concurrency-setup.sql"
PROPOSAL_A='[{"id":"60000000-0000-0000-0000-00000000c0a1","kind":"entrada","item_name":"de A uno","item_key":"a uno","quantity":1,"unit":"unidad"},{"id":"60000000-0000-0000-0000-00000000c0a2","kind":"entrada","item_name":"de A dos","item_key":"a dos","quantity":2,"unit":"unidad"}]'
PROPOSAL_B='[{"id":"60000000-0000-0000-0000-00000000c0b1","kind":"entrada","item_name":"de B uno","item_key":"b uno","quantity":1,"unit":"unidad"},{"id":"60000000-0000-0000-0000-00000000c0b2","kind":"entrada","item_name":"de B dos","item_key":"b dos","quantity":2,"unit":"unidad"}]'
run -c "begin; select test.sign_in_as('luis'); insert into test.inv_results (k, saved) select 'a', public.save_inventory_proposals('50000000-0000-0000-0000-00000000c001', '$PROPOSAL_A'::jsonb); select pg_sleep(1.5); commit;" &
a_pid=$!
sleep 0.5
run -At -f - <<SQL
select clock_timestamp() as t0 \gset
begin;
select test.sign_in_as('luis');
select public.save_inventory_proposals('50000000-0000-0000-0000-00000000c001', '$PROPOSAL_B'::jsonb) as saved \gset
commit;
insert into test.inv_results (k, saved, waited_ms)
values ('b', :saved, round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000));
SQL
wait "$a_pid"
run -f "$ROOT/supabase/tests/inventory-concurrency.sql"
