#!/usr/bin/env bash
# Aplica las 14 migraciones del «Despliegue de diciembre de 2026» (docs/operacion.md), una por una,
# cada una sola en su transacción, con las comprobaciones del instructivo entre una y otra.
#
# Uso (en TU terminal; la dirección de la base nunca se imprime ni se guarda):
#
#   export KLIMA_DB_URL='postgresql://…'      # Supabase → Project Settings → Database → Connection string
#   ./scripts/apply-december.sh --dry-run     # muestra el plan y corre solo las lecturas
#   ./scripts/apply-december.sh               # aplica; se detiene ante cualquier cosa rara
#
# No despliega código, no aplica `drop_legacy` ni las migraciones `20261203…` y no llama a ninguna ruta.
set -euo pipefail

cd "$(dirname "$0")/.."
MIGRATIONS=supabase/migrations
DRY=0
[ "${1:-}" = "--dry-run" ] && DRY=1

PSQL=$(command -v psql || true)
[ -z "$PSQL" ] && [ -x /opt/homebrew/opt/postgresql@17/bin/psql ] && PSQL=/opt/homebrew/opt/postgresql@17/bin/psql
[ -z "$PSQL" ] && { echo "Falta psql." >&2; exit 1; }
[ -z "${KLIMA_DB_URL:-}" ] && { echo "Falta KLIMA_DB_URL (no la escribas en el chat: expórtala en tu terminal)." >&2; exit 1; }

q() { "$PSQL" "$KLIMA_DB_URL" -X -At -v ON_ERROR_STOP=1 -c "$1"; }
stop() { echo "ALTO: $1" >&2; echo "No sigas ni despliegues. Avisa con este mensaje." >&2; exit 1; }

# Orden y, para cada una, la expresión que pasa a «t» cuando su archivo entró.
FILES=(
  20261202000000_oym_role_terms
  20261202010000_oym_farms
  20261202020000_oym_visits
  20261202025000_oym_catalog_fetches
  20261202029000_oym_visit_storage
  20261202030000_oym_visit_report
  20261202034000_oym_visitor_storage
  20261202035000_oym_visitors
  20261202040000_oym_alerts
  20261202050000_site_presence
  20261202060000_reporting_roles
  20261202070000_safety_work_reason
  20261202080000_safety_store_reports
  20261202090000_validate_talk_attendees
)
CHECKS=(
  "to_regclass('public.terms_versions') is not null"
  "exists (select 1 from information_schema.columns where table_schema='public' and table_name='projects' and column_name='in_operation')"
  "to_regclass('public.om_visits') is not null"
  "to_regclass('public.om_catalog_fetches') is not null"
  "to_regprocedure('public.om_try_uuid(text)') is not null"
  "to_regclass('public.om_visit_media') is not null"
  "to_regprocedure('public.can_read_visitor_report(uuid)') is not null"
  "to_regclass('public.om_visitor_reports') is not null"
  "to_regclass('public.om_alerts') is not null"
  "to_regclass('public.site_presence_events') is not null"
  "position('almacenista' in coalesce(pg_get_functiondef(to_regprocedure('public.has_app_role()')), '')) > 0"
  "exists (select 1 from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='variance_reason' and e.enumlabel='seguridad_trabajo')"
  "to_regclass('public.report_safety_observations') is not null"
  "coalesce((select convalidated from pg_constraint where conname='reports_talk_attendees_range'), false)"
)

applied() { [ "$(q "select ($1)")" = "t" ]; }

# --- Ventana (hora de Bogotá) ---
HOUR=$(TZ=America/Bogota date +%H)
case "$HOUR" in 04|08|12|17) stop "son las $HOUR:xx en Bogotá: esta hora está fuera de la ventana." ;; esac

# --- Paso 1 del instructivo: estado de producción (solo lectura) ---
[ "$(q "select to_regprocedure('public.site_projects(uuid)') is not null")" = "t" ] ||
  stop "producción no tiene 20261201000000_site_groups."
echo "Proyectos: $(q 'select count(*) from public.projects') (debe quedar por debajo de 450 con las granjas nuevas)"
echo "drop_legacy aplicada: $(q "select to_regtype('public.report_kind') is null") (no se toca en esta ventana)"

# Las cinco funciones que reemplaza 080000: su cuerpo en producción debe ser el del repositorio.
if ! applied "${CHECKS[12]}"; then
  EXPECTED="apply_report_extraction 64e50802375d7c581d7c1b801a31c633
pending_moment_reminders 0471fe2320418d7dbaa510f0a89a19f1
project_day_board 7a47a62d6de1b966eec4c1ec7650ad34
project_day_reports 209484f1f2db5ec8ae4cc940480af0cb
weekly_compliance 36800baf69e9856ef244c3f982bcaac6"
  ACTUAL=$(q "select p.proname || ' ' || md5(p.prosrc) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('apply_report_extraction','project_day_reports','project_day_board','weekly_compliance','pending_moment_reminders') order by 1")
  [ "$ACTUAL" = "$EXPECTED" ] || stop "alguna de las cinco funciones que reemplaza 080000 difiere del repositorio (paso 1.4)."
  echo "Las cinco funciones que reemplaza 080000 coinciden con el repositorio."
fi

storage_idle() {
  local busy
  busy=$(q "select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where l.relation='storage.objects'::regclass and l.pid<>pg_backend_pid() and l.granted and now()-a.xact_start > interval '5 seconds'")
  [ "$busy" = "0" ]
}

ask() {
  [ "$DRY" = 1 ] && { echo "(simulacro) preguntaría: $1"; return 0; }
  local a; read -r -p "$1 (s/n) " a
  [ "$a" = "s" ] || stop "respuesta distinta de «s»."
}

for i in "${!FILES[@]}"; do
  name=${FILES[$i]}; file="$MIGRATIONS/$name.sql"; check=${CHECKS[$i]}
  [ -f "$file" ] || stop "no existe $file."
  first=$(awk '!/^[[:space:]]*(--.*)?$/ { print; exit }' "$file")
  [ "$first" = "set local lock_timeout = '3s';" ] || stop "la primera sentencia de $name no es su lock_timeout de 3 s."
  if applied "$check"; then echo "✓ $name ya estaba aplicada."; continue; fi

  # Las de antes deben estar dentro: nunca se salta una.
  if [ "$i" -gt 0 ] && ! applied "${CHECKS[$((i-1))]}"; then
    [ "$DRY" = 1 ] && { echo "→ (simulacro) aplicaría $name"; continue; }
    stop "falta la migración anterior a $name."
  fi

  case "$name" in
    *029000*|*034000*)
      storage_idle || stop "alguien tiene un candado largo sobre storage.objects: espera y vuelve a correr el guion."
      ;;
  esac
  case "$name" in
    *034000*)
      [ "$(q "select count(*) from storage.objects where bucket_id='visitor-media'")" = "0" ] ||
        stop "el bucket visitor-media ya tiene archivos."
      ;;
  esac

  if [ "$DRY" = 1 ]; then echo "→ (simulacro) aplicaría $name"; continue; fi

  echo "→ aplicando $name …"
  ok=0
  for attempt in 1 2 3 4; do
    if out=$("$PSQL" "$KLIMA_DB_URL" -X -q --single-transaction -v ON_ERROR_STOP=1 -f "$file" 2>&1); then ok=1; break; fi
    if echo "$out" | grep -q "lock timeout"; then
      echo "   no entró por el tiempo de espera (intento $attempt): no se aplicó nada. Espero 10 s."
      sleep 10
    else
      echo "$out" | tail -5 >&2
      stop "$name falló por otra cosa; no quedó nada aplicado de ese archivo."
    fi
  done
  [ "$ok" = 1 ] || stop "$name no entró tras cuatro intentos por el tiempo de espera."
  applied "$check" || stop "$name terminó sin error pero su comprobación no pasó a verdadero."
  echo "✓ $name aplicada."

  case "$name" in
    *030000*|*035000*)
      ask "Prueba de foto: con una cuenta de residente envía un reporte con una foto y ábrelo en la oficina o en Discord. ¿Salió bien?"
      ;;
  esac
done

echo
echo "Estado final (una letra por migración, en orden):"
for c in "${CHECKS[@]}"; do printf '%s ' "$(q "select ($c)")"; done; echo
echo "Sigue el paso 3 del instructivo («Comprobar, antes de desplegar»). Este guion no despliega nada."
