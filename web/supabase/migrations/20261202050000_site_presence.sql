-- Farm entry records for every account: that a person's phone entered or left the area of one of the
-- company's farms, which farm and when, at any hour. Never where the person is.
--
-- NO COORDINATE OF A PERSON IS EVER SENT TO OR STORED BY THE SERVER. The phone compares where it is with
-- the points and radii of the farms (`presence_farms()`: a farm's point is not personal data) inside the
-- phone, and sends only the fact «entered / left farm X at T». Far from every farm it sends nothing. The
-- writer reads a fixed list of keys, so a position, an accuracy or a distance sent by mistake leaves no
-- trace, and the table has no column for any of them (a test pins its columns). HONEST LIMIT: the fact is
-- computed on the phone, so a tampered phone can lie; `mocked` and the clock claims (`elapsed_ms`,
-- `boot_count`, `auto_time`) are the only hints.
--
-- WHO WRITES. Any account with a role of the app (the six: deny by default, so no role, an unknown one,
-- the robot or anon store nothing), for itself only: the author and her role come from the session,
-- never from the request. Only for a moment she had accepted the terms (`has_accepted_terms(occurred_at)`,
-- as the readings of a visit). WHO READS. Each person her own entries (her right of access, for «Mis
-- ingresos») and the auditors all of them (`is_auditor()`); the office without the flag, the leaders,
-- the residents, the robot and anon nothing of anyone else's. Nobody changes or deletes an entry: no
-- grant, no policy, and a trigger for the owner too.
--
-- NEVER LOSE A BATCH. An element that cannot be stored gets its own outcome and the rest goes in; only a
-- call that is not a list, or carries more than PRESENCE_MAX_EVENTS_PER_REQUEST, is refused whole. An id
-- that already exists (anyone's) is a retry: it saves nothing and says nothing about whose it is.
--
-- SCOPE (docs/klima-onsite/2026-12-02-identidad-cuentas-reporte.md §R.6.9, cut down for its first
-- version): the entries, their writer and the farm catalog. Not here: the permission events,
-- `farm_risk_windows`, `in_risk_window` (derivable later from `occurred_at`; a column frozen with the
-- wrong meaning is worse than none), the alerts and the retention.
-- NOT CHAINED into `om_ledger` (deferred): chaining every account's entries would queue every batch
-- behind the ledger's one global lock, and the routine entries are to be purged after 90 days (TP.9),
-- which a chained row cannot be without breaking the chain. Whether and how to chain is decided with the
-- retention; until then the table is append-only.
--
-- Constants (named here and in the function that uses them; pinned at their edges by `access.sql`):
--   PRESENCE_MAX_EVENTS_PER_REQUEST 50   entries one call may carry
--   PRESENCE_MAX_EVENTS_PER_DAY 200      entries one person may store per Bogotá day of `occurred_at`
--   PRESENCE_MAX_AGE_DAYS 15             an older entry is dropped (OM_OPEN_DAYS)
--   PRESENCE_CLOCK_AHEAD_MINUTES 10      a later time is the server's now, with the phone's kept
--   PRESENCE_MAX_FARMS 1000              farms in the catalog (Supabase's API serves no more rows than that
--                                        by default; the server logs a catalog that reaches it)
--
-- Additive only: no existing table, type or function changes. Locks on existing tables, held UNTIL THE
-- MIGRATION COMMITS, so it runs in its own short transaction (`begin; <this file>; commit;`, or psql with
-- --single-transaction). Its first statement sets `lock_timeout` for that transaction: with something
-- holding `projects`, it gives up after 3 s and nothing is applied. (Run outside a transaction, as the
-- local test does, that statement only warns.)
--   * `projects` and `auth.users`: SHARE ROW EXCLUSIVE while the foreign keys are created (reads go on;
--     writes wait for the moment).
--   * Nothing is rewritten, altered or locked ACCESS EXCLUSIVE.
-- Run after `20261202020000_oym_visits` (`om_forbid_change`, `om_try_timestamptz`) and
-- `20261202010000_oym_farms` (`om_effective_point`, `om_regions`, `projects.in_operation`).

set local lock_timeout = '3s';

-- ─── Types ───────────────────────────────────────────────────────────────────

create type public.presence_kind as enum ('llegada', 'salida');

-- What became of each entry of a batch. Every one is final for the phone: it takes the entry out of its
-- queue whatever the outcome.
create type public.presence_event_outcome as enum
  ('guardado', 'repetido', 'invalido', 'antiguo', 'sin_terminos', 'granja_desconocida', 'tope_diario');

-- ─── The entries ─────────────────────────────────────────────────────────────

-- The id is the phone's, so that a retry after a lost answer saves nothing twice.
create table public.site_presence_events (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete restrict,
  -- The role she had when it arrived (from the session).
  user_role text not null check (char_length(user_role) between 1 and 40),
  project_id uuid not null references public.projects (id),
  kind public.presence_kind not null,
  -- The phone's time of the fact, corrected with its clock error; and what the phone said, when it differs.
  occurred_at timestamptz not null,
  client_occurred_at timestamptz,
  -- The server's own time of arrival: never what the phone claims.
  received_at timestamptz not null default now(),
  -- What the phone claims, stored empty when it cannot be read: the radius of the geofence it used, whether
  -- the system marked the position that fired it as simulated, and its clock signals.
  radius_m integer check (radius_m between 100 and 2000),
  mocked boolean,
  elapsed_ms bigint check (elapsed_ms >= 0),
  boot_count integer,
  auto_time boolean,
  -- Which phone, as the phone says (the same random id the visits carry).
  device_id uuid not null
);

create index site_presence_events_user_occurred_idx on public.site_presence_events (user_id, occurred_at);
create index site_presence_events_project_occurred_idx on public.site_presence_events (project_id, occurred_at);

-- ─── Who reads what ──────────────────────────────────────────────────────────

alter table public.site_presence_events enable row level security;
create policy site_presence_events_select on public.site_presence_events for select to authenticated
  using (user_id = auth.uid() or public.is_auditor());

-- Nobody writes it directly: only the definer function below does, and not even the API's roles may try.
revoke all on public.site_presence_events from anon;
revoke insert, update, delete, truncate on public.site_presence_events from authenticated;

-- ─── Nothing is changed or deleted ───────────────────────────────────────────

create trigger site_presence_events_immutable before update or delete on public.site_presence_events
  for each row execute function public.om_forbid_change();
create trigger site_presence_events_no_truncate before truncate on public.site_presence_events
  for each statement execute function public.om_forbid_change();

-- ─── Recording ───────────────────────────────────────────────────────────────

-- p_events: an array of at most 50 { id, projectId, kind, occurredAt, deviceId, clientOccurredAt?,
-- radiusM?, mocked?, elapsedMs?, bootCount?, autoTime? }. Answers one row per element, in order: its
-- place in the array (from 1), its id when it had a readable one, and what became of it.
--
-- Only these keys are read. Any other (a coordinate, an accuracy, a distance, an author) is ignored: it
-- is not stored and not logged here. Per element, in this order:
--   * not an object, or no valid `id`                                   -> invalido
--   * an id already stored, by anyone (a retry; says nothing of whose)  -> repetido
--   * no valid `kind`, `occurredAt`, `projectId` or `deviceId`          -> invalido
--   * a time more than 10 minutes ahead of the server is the server's now, with the claim kept in
--     `client_occurred_at`; one older than 15 days                      -> antiguo
--   * a moment with no accepted terms (before accepting, or withdrawn)  -> sin_terminos
--   * a farm that is not an active one of the account's kind (test farms for demo accounts only; a farm
--     without a point, or out of works since the phone cached it, still counts) -> granja_desconocida
--   * PRESENCE_MAX_EVENTS_PER_DAY (200) of hers already on that Bogotá day     -> tope_diario
--   * otherwise stored                                                  -> guardado
-- Optional claims that cannot be read are stored empty, never a reason to lose the entry. One batch of a
-- person at a time, so that the day's cap holds under concurrent calls.
create function public.record_presence_events(p_events jsonb)
returns table (ordinal integer, id uuid, outcome public.presence_event_outcome)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_role text := public.jwt_role();
  v_now timestamptz := public.report_clock();
  v_demo boolean := public.is_demo_account();
  v_uuid text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_event jsonb;
  v_ordinal integer;
  v_id uuid;
  v_kind public.presence_kind;
  v_occurred timestamptz;
  v_client timestamptz;
  v_project uuid;
  v_device uuid;
  v_day timestamptz;
  v_rows integer;
  v_outcome public.presence_event_outcome;
begin
  if v_uid is null
    or v_role not in ('admin', 'coordinador', 'calidad', 'lider_regional', 'residente', 'tecnico_oym')
  then
    raise exception 'Esta cuenta no registra ingresos.' using errcode = '42501';
  end if;
  -- PRESENCE_MAX_EVENTS_PER_REQUEST
  if jsonb_typeof(p_events) is distinct from 'array' or jsonb_array_length(p_events) > 50 then
    raise exception 'Se esperaban hasta 50 ingresos.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('site_presence:' || v_uid::text, 0));

  for v_event, v_ordinal in
    select e.value, e.ordinality::integer from jsonb_array_elements(p_events) with ordinality e
  loop
    v_id := null;
    begin
      if jsonb_typeof(v_event) is distinct from 'object' or coalesce(v_event ->> 'id', '') !~* v_uuid then
        v_outcome := 'invalido';
      else
        v_id := (v_event ->> 'id')::uuid;
        -- Checked before anything else, so a late retry is never refused for what changed since.
        if exists (select 1 from public.site_presence_events s where s.id = v_id) then
          v_outcome := 'repetido';
        else
          select k into v_kind from unnest(enum_range(null::public.presence_kind)) k where k::text = v_event ->> 'kind';
          v_occurred := public.om_try_timestamptz(v_event ->> 'occurredAt');
          v_project := case when coalesce(v_event ->> 'projectId', '') ~* v_uuid then (v_event ->> 'projectId')::uuid end;
          v_device := case when jsonb_typeof(v_event -> 'deviceId') = 'string' and v_event ->> 'deviceId' ~* v_uuid
                           then (v_event ->> 'deviceId')::uuid end;
          v_client := public.om_try_timestamptz(v_event ->> 'clientOccurredAt');

          -- PRESENCE_CLOCK_AHEAD_MINUTES: ahead of the server is the server's now, and the claim stays visible.
          if v_occurred > v_now + interval '10 minutes' then
            v_client := coalesce(v_client, v_occurred);
            v_occurred := v_now;
          end if;

          if v_kind is null or v_occurred is null or v_project is null or v_device is null then
            v_outcome := 'invalido';
          elsif v_occurred < v_now - interval '15 days' then   -- PRESENCE_MAX_AGE_DAYS
            v_outcome := 'antiguo';
          elsif not public.has_accepted_terms(v_occurred) then
            v_outcome := 'sin_terminos';
          elsif not exists (
            select 1 from public.projects p where p.id = v_project and p.active and p.is_test = v_demo
          ) then
            v_outcome := 'granja_desconocida';
          else
            -- Bogotá keeps no daylight saving time: its day is always 24 hours long.
            v_day := date_trunc('day', v_occurred at time zone 'America/Bogota') at time zone 'America/Bogota';
            if (
              select count(*) from public.site_presence_events s
              where s.user_id = v_uid and s.occurred_at >= v_day and s.occurred_at < v_day + interval '1 day'
            ) >= 200 then   -- PRESENCE_MAX_EVENTS_PER_DAY
              v_outcome := 'tope_diario';
            else
              insert into public.site_presence_events (
                id, user_id, user_role, project_id, kind, occurred_at, client_occurred_at, received_at,
                radius_m, mocked, elapsed_ms, boot_count, auto_time, device_id
              ) values (
                v_id, v_uid, v_role, v_project, v_kind, v_occurred, v_client, clock_timestamp(),
                case when jsonb_typeof(v_event -> 'radiusM') = 'number'
                       and (v_event ->> 'radiusM')::numeric between 100 and 2000
                     then (v_event ->> 'radiusM')::numeric::integer end,
                case when jsonb_typeof(v_event -> 'mocked') = 'boolean' then (v_event ->> 'mocked')::boolean end,
                case when jsonb_typeof(v_event -> 'elapsedMs') = 'number'
                       and (v_event ->> 'elapsedMs')::numeric between 0 and 9000000000000000000
                     then (v_event ->> 'elapsedMs')::numeric::bigint end,
                case when jsonb_typeof(v_event -> 'bootCount') = 'number'
                       and (v_event ->> 'bootCount')::numeric between -2000000000 and 2000000000
                     then (v_event ->> 'bootCount')::numeric::integer end,
                case when jsonb_typeof(v_event -> 'autoTime') = 'boolean' then (v_event ->> 'autoTime')::boolean end,
                v_device
              )
              on conflict (id) do nothing;
              get diagnostics v_rows = row_count;
              -- Zero rows: somebody stored this id between the check and the insert.
              v_outcome := case when v_rows = 1 then 'guardado' else 'repetido' end;
            end if;
          end if;
        end if;
      end if;
    exception when others then
      -- Whatever is left that could not be read: this element alone, never the batch.
      v_outcome := 'invalido';
    end;

    return query select v_ordinal, v_id, v_outcome;
  end loop;
end;
$$;

revoke execute on function public.record_presence_events(jsonb) from public, anon;
grant execute on function public.record_presence_events(jsonb) to authenticated;

-- ─── The farms the phone watches ─────────────────────────────────────────────

-- Every active farm in works or in operation that has a point (the last correction; without one,
-- Solarverso's site with the default radius, 300: `om_effective_point`), by code, at most
-- PRESENCE_MAX_FARMS. A normal account never sees a test farm and a demo account sees only those. Only
-- what the phone needs to tell when it enters one: id, code, point and radius; nothing says which farms
-- are in operation or unattended. The name only of the farms the person has a link to: the ones she
-- already reads (`projects_select`: the office every farm; her work, its terrain and a work left under 15
-- days ago; a leader her regions) and, for a technician, those of his zones and those with no region.
-- For any role of the app; anyone else is refused.
create function public.presence_farms()
returns table (id uuid, code text, name text, latitude double precision, longitude double precision, radius_m integer)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null
    or public.jwt_role() not in ('admin', 'coordinador', 'calidad', 'lider_regional', 'residente', 'tecnico_oym')
  then
    raise exception 'Esta cuenta no registra ingresos.' using errcode = '42501';
  end if;

  return query
  select
    p.id, p.code,
    case
      when public.is_supervisor()
        or public.can_report_in(p.id)
        or public.is_project_member(p.id)
        or public.leads_region(p.region)
        or (public.is_om_technician() and (p.region is null or exists (
          select 1 from public.om_regions r where r.user_id = auth.uid() and r.region = p.region
        )))
      then p.name
    end,
    e.latitude, e.longitude, e.radius_m
  from public.projects p
  cross join lateral public.om_effective_point(p.id) e
  where p.active and (p.under_construction or p.in_operation) and p.is_test = public.is_demo_account()
  order by p.code
  limit 1000;   -- PRESENCE_MAX_FARMS
end;
$$;

revoke execute on function public.presence_farms() from public, anon;
grant execute on function public.presence_farms() to authenticated;

-- ─── The server's service key ────────────────────────────────────────────────

-- It neither reads nor writes the entries: nothing planned needs it to, and it bypasses RLS. (Where the
-- role does not exist, as in a plain Postgres, there is nothing to revoke.)
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.site_presence_events from service_role;
  end if;
end $$;
