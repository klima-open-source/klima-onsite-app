-- O&M visits: open, locate, close, and a record nobody rewrites.
--
-- A technician opens a visit at a farm; the phone sends readings of where it is; the
-- visit closes by hand, when another opens, or by the daily sweep. The visit is
-- evidence: every row here is append-only for everyone, and every row is chained
-- by hash into `om_ledger`, so that a change made behind the triggers is found.
--
-- Additive only: nothing that exists changes its signature or its body. Nothing
-- here ever refuses a visit for being far, unlocated or off the farm's point: a
-- reading is judged and the verdict is kept, never used to block.
--
-- Locks on existing tables, all brief and all on tables that hold nothing of O&M's
-- yet or that this migration only reads:
--   * `projects` and `auth.users`: SHARE ROW EXCLUSIVE while the foreign keys of
--     the new tables are created (reads go on; writes wait for the moment).
--   * `terms_acceptances` and `om_farm_points` (the two earlier O&M tables):
--     SHARE ROW EXCLUSIVE while their chain trigger is created, held until the
--     migration commits, which is what lets their rows already there be chained
--     with no write slipping in between. `om_farm_points` also gets its append-only
--     triggers here (deferred from the migration that created it).
--   * No existing table is rewritten, altered or locked ACCESS EXCLUSIVE.
-- Run together with `20261202010000_oym_farms`: nobody corrects a point before this
-- one exists.

-- ─── Types ───────────────────────────────────────────────────────────────────

create type public.om_close_reason as enum ('tecnico', 'siguiente_visita', 'automatico');
create type public.om_fix_kind as enum ('apertura', 'durante', 'cierre');
create type public.om_fix_status as enum ('ok', 'sin_permiso', 'gps_apagado', 'sin_lectura');
create type public.om_place_status as enum
  ('en_granja', 'cerca', 'lejos', 'otra_granja', 'sin_ubicacion', 'granja_sin_punto');

-- ─── Visits ──────────────────────────────────────────────────────────────────

-- The id is the phone's, so that a retry after a lost answer saves nothing twice.
create table public.om_visits (
  id uuid primary key,
  technician_id uuid not null references auth.users (id) on delete restrict,
  technician_name text not null check (char_length(technician_name) between 1 and 120),
  project_id uuid not null references public.projects (id),
  -- The tap, in the corrected clock; and what the phone said, when it differs.
  opened_at timestamptz not null,
  client_opened_at timestamptz,
  -- The server's own time of the first arrival: never what the phone claims.
  received_at timestamptz not null default now(),
  in_my_regions boolean not null,
  platform public.client_platform not null,
  app_version text not null check (char_length(app_version) between 1 and 40),
  device_id uuid not null
);

create index om_visits_technician_opened_idx on public.om_visits (technician_id, opened_at desc);
create index om_visits_project_opened_idx on public.om_visits (project_id, opened_at desc);
create index om_visits_opened_idx on public.om_visits (opened_at);
create index om_visits_device_idx on public.om_visits (device_id);

-- A visit is open until a row of this table says otherwise. Closing is a new row,
-- never a change to the visit.
create table public.om_visit_closings (
  visit_id uuid primary key references public.om_visits (id),
  closed_at timestamptz not null,
  client_closed_at timestamptz,
  reason public.om_close_reason not null,
  closed_by uuid references auth.users (id),
  received_at timestamptz not null default now(),
  check ((reason = 'tecnico') = (closed_by is not null))
);

create index om_visit_closings_closed_idx on public.om_visit_closings (closed_at);
create index om_visit_closings_closed_by_idx on public.om_visit_closings (closed_by);

-- Where the phone was, and the verdict on it at the time it was saved. A reading
-- that never came (no permission, GPS off, no answer) is a row too: the hole is data.
create table public.om_visit_fixes (
  id uuid primary key,
  visit_id uuid not null references public.om_visits (id),
  technician_id uuid not null references auth.users (id),
  kind public.om_fix_kind not null,
  status public.om_fix_status not null,
  captured_at timestamptz not null,
  client_captured_at timestamptz,
  received_at timestamptz not null default now(),
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  accuracy_m real check (accuracy_m >= 0),
  mocked boolean,
  elapsed_ms bigint check (elapsed_ms >= 0),
  boot_count integer,
  auto_time boolean,
  place public.om_place_status not null,
  distance_m integer check (distance_m >= 0),
  other_project_id uuid references public.projects (id),
  check ((latitude is null) = (longitude is null)),
  check ((status = 'ok') = (latitude is not null)),
  check ((latitude is null) = (accuracy_m is null))
);

create index om_visit_fixes_visit_captured_idx on public.om_visit_fixes (visit_id, captured_at);
create index om_visit_fixes_technician_captured_idx on public.om_visit_fixes (technician_id, captured_at);
create index om_visit_fixes_other_project_idx on public.om_visit_fixes (other_project_id);

-- The chain of hashes. One link per row written to a table of the record.
-- `prev_hash` is unique: two links on the same predecessor would be a fork, and a
-- fork is refused outright rather than kept.
create table public.om_ledger (
  seq bigint generated always as identity primary key,
  table_name text not null,
  row_id text not null,
  row_hash text not null check (row_hash ~ '^[0-9a-f]{64}$'),
  prev_hash text not null unique check (prev_hash ~ '^[0-9a-f]{64}$'),
  hash text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  at timestamptz not null default now()
);

-- ─── Who reads what ──────────────────────────────────────────────────────────

-- The office reads visits and closings and never a reading: where a person was is
-- for auditors, and for the technician himself (his right of access).
alter table public.om_visits enable row level security;
create policy om_visits_select on public.om_visits for select to authenticated
  using (technician_id = auth.uid() or public.is_supervisor());

alter table public.om_visit_closings enable row level security;
create policy om_visit_closings_select on public.om_visit_closings for select to authenticated
  using (exists (
    select 1 from public.om_visits v
    where v.id = visit_id and (v.technician_id = auth.uid() or public.is_supervisor())
  ));

alter table public.om_visit_fixes enable row level security;
create policy om_visit_fixes_select on public.om_visit_fixes for select to authenticated
  using (technician_id = auth.uid() or public.is_auditor());

alter table public.om_ledger enable row level security;
create policy om_ledger_select on public.om_ledger for select to authenticated
  using (public.is_auditor());

-- Nobody writes these tables directly: only the definer functions below do, and
-- not even the API's roles may try.
revoke all on public.om_visits, public.om_visit_closings, public.om_visit_fixes, public.om_ledger from anon;
revoke insert, update, delete, truncate on public.om_visits, public.om_visit_closings,
  public.om_visit_fixes, public.om_ledger from authenticated;

-- Nor may the API's roles burn numbers of the chain's own counter.
revoke all on sequence public.om_ledger_seq_seq from anon, authenticated;

-- The server's service key is never used here either. (Where the role does not
-- exist, as in a plain Postgres, there is nothing to revoke.)
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke insert, update, delete, truncate on public.om_visits, public.om_visit_closings,
      public.om_visit_fixes, public.om_ledger from service_role;
  end if;
end $$;

-- ─── Nothing is changed or deleted ───────────────────────────────────────────

-- Runs for the table's owner too, which no privilege can stop. It does not stop
-- someone who disables the trigger: the chain below is what shows that.
create function public.om_forbid_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Este registro no se cambia ni se borra.' using errcode = '42501';
end;
$$;

revoke execute on function public.om_forbid_change() from public, anon, authenticated;

create trigger om_visits_immutable before update or delete on public.om_visits
  for each row execute function public.om_forbid_change();
create trigger om_visits_no_truncate before truncate on public.om_visits
  for each statement execute function public.om_forbid_change();
create trigger om_visit_closings_immutable before update or delete on public.om_visit_closings
  for each row execute function public.om_forbid_change();
create trigger om_visit_closings_no_truncate before truncate on public.om_visit_closings
  for each statement execute function public.om_forbid_change();
create trigger om_visit_fixes_immutable before update or delete on public.om_visit_fixes
  for each row execute function public.om_forbid_change();
create trigger om_visit_fixes_no_truncate before truncate on public.om_visit_fixes
  for each statement execute function public.om_forbid_change();
create trigger om_farm_points_immutable before update or delete on public.om_farm_points
  for each row execute function public.om_forbid_change();
create trigger om_farm_points_no_truncate before truncate on public.om_farm_points
  for each statement execute function public.om_forbid_change();
create trigger om_ledger_immutable before update or delete on public.om_ledger
  for each row execute function public.om_forbid_change();
create trigger om_ledger_no_truncate before truncate on public.om_ledger
  for each statement execute function public.om_forbid_change();
-- `terms_acceptances` has been append-only since its own migration.

-- ─── The chain ───────────────────────────────────────────────────────────────

-- What is hashed is the row as `to_jsonb` writes it (keys in jsonb's own order,
-- numbers and timestamps in their canonical text), with the session settings that
-- change that text pinned by every function that computes it: the time zone to UTC
-- and the float format to the shortest exact one. The link is
-- sha256(prev_hash || table_name || row_id || row_hash), all text, all hex.

create function public.om_chain_hash(p_prev_hash text, p_table_name text, p_row_id text, p_row_hash text)
returns text
language sql immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_prev_hash || p_table_name || p_row_id || p_row_hash, 'UTF8')), 'hex')
$$;

revoke execute on function public.om_chain_hash(text, text, text, text) from public, anon, authenticated;

-- The hash of a row as it is stored now, found by its table's single-column primary
-- key; null when it is not there. Only a table that carries the chain trigger is
-- looked at, whatever name the ledger says.
create function public.om_row_hash(p_table_name text, p_row_id text) returns text
language plpgsql stable
security definer
set search_path = ''
set timezone = 'UTC'
set extra_float_digits = '1'
as $$
declare
  v_key text;
  v_hash text;
begin
  select a.attname into v_key
  from pg_catalog.pg_trigger tg
  join pg_catalog.pg_index i on i.indrelid = tg.tgrelid and i.indisprimary and i.indnatts = 1
  join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
  where tg.tgfoid = 'public.om_ledger_append()'::regprocedure
    and tg.tgrelid = to_regclass('public.' || quote_ident(p_table_name))
  limit 1;

  if v_key is null then
    return null;
  end if;

  execute format(
    'select encode(sha256(convert_to(to_jsonb(t)::text, ''UTF8'')), ''hex'') from public.%I t where t.%I::text = $1',
    p_table_name, v_key
  ) into v_hash using p_row_id;
  return v_hash;
end;
$$;

revoke execute on function public.om_row_hash(text, text) from public, anon, authenticated;

-- Adds one link. The lock is held to the end of the transaction, so a second writer
-- waits for the first to commit and then reads the head it left: the chain has one
-- order and cannot fork (and `prev_hash` is unique, so a fork under a stricter
-- isolation level fails loudly instead of being kept).
create function public.om_ledger_link(p_table_name text, p_row_id text, p_row_hash text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev text;
begin
  perform pg_advisory_xact_lock(hashtextextended('om_ledger', 0));
  select l.hash into v_prev from public.om_ledger l order by l.seq desc limit 1;
  v_prev := coalesce(v_prev, repeat('0', 64));
  insert into public.om_ledger (table_name, row_id, row_hash, prev_hash, hash, at)
  values (
    p_table_name, p_row_id, p_row_hash, v_prev,
    public.om_chain_hash(v_prev, p_table_name, p_row_id, p_row_hash),
    clock_timestamp()
  );
end;
$$;

revoke execute on function public.om_ledger_link(text, text, text) from public, anon, authenticated;

-- The trigger: after every insert, the row's link. The column that names the row
-- is the trigger's argument (the primary key; `id` when there is none).
create function public.om_ledger_append() returns trigger
language plpgsql
security definer
set search_path = ''
set timezone = 'UTC'
set extra_float_digits = '1'
as $$
declare
  v_row jsonb := to_jsonb(new);
begin
  perform public.om_ledger_link(
    tg_table_name,
    v_row ->> coalesce(tg_argv[0], 'id'),
    encode(sha256(convert_to(v_row::text, 'UTF8')), 'hex')
  );
  return null;
end;
$$;

revoke execute on function public.om_ledger_append() from public, anon, authenticated;

create trigger terms_acceptances_chain after insert on public.terms_acceptances
  for each row execute function public.om_ledger_append();
create trigger om_farm_points_chain after insert on public.om_farm_points
  for each row execute function public.om_ledger_append();

-- What was already written is chained now, in the order it happened, before the
-- first visit is: the corrections of a point and the decisions of the terms.
do $$
declare
  v_row record;
begin
  for v_row in
    select t.table_name, t.row_id
    from (
      select 'terms_acceptances'::text as table_name, a.id::text as row_id, a.decided_at as at
      from public.terms_acceptances a
      union all
      select 'om_farm_points', f.id::text, f.set_at from public.om_farm_points f
    ) t
    order by t.at, t.table_name, t.row_id
  loop
    perform public.om_ledger_link(v_row.table_name, v_row.row_id, public.om_row_hash(v_row.table_name, v_row.row_id));
  end loop;
end $$;

create trigger om_visits_chain after insert on public.om_visits
  for each row execute function public.om_ledger_append();
create trigger om_visit_closings_chain after insert on public.om_visit_closings
  for each row execute function public.om_ledger_append('visit_id');
create trigger om_visit_fixes_chain after insert on public.om_visit_fixes
  for each row execute function public.om_ledger_append();

-- ─── Distance and place ──────────────────────────────────────────────────────

-- Great-circle distance in meters (haversine, Earth radius 6.371.000 m), with the
-- `least` that keeps a rounding error from pushing the root past 1.
create function public.om_distance_m(
  p_lat1 double precision, p_lon1 double precision, p_lat2 double precision, p_lon2 double precision
) returns double precision
language sql immutable strict
set search_path = ''
as $$
  select 2 * 6371000 * asin(least(1, sqrt(
    sin(radians(p_lat2 - p_lat1) / 2) ^ 2
    + cos(radians(p_lat1)) * cos(radians(p_lat2)) * sin(radians(p_lon2 - p_lon1) / 2) ^ 2
  )))
$$;

revoke execute on function public.om_distance_m(double precision, double precision, double precision, double precision)
  from public, anon, authenticated;

-- The verdict on a reading against the farm's effective point and radius `r`, with
-- `d` the distance and `a` the reading's accuracy, in this order:
--   sin_ubicacion     no reading, no accuracy, a (0, 0), or a > OM_MAX_ACCURACY_M (500)
--   granja_sin_punto  the farm has no point
--   en_granja         d <= r + a
--   otra_granja       within r' + a of the point of another active farm of the same
--                     kind (test or real); `other_project_id` is the nearest one
--   cerca             d <= r + a + OM_FAR_MARGIN_M (250): in doubt, never an alarm
--   lejos             everything else
-- `distance_m` is the distance to this visit's own farm. Internal: it is called by
-- the functions that save a reading, and the verdict saved is never recomputed.
create function public.om_place_of(
  p_project_id uuid, p_latitude double precision, p_longitude double precision, p_accuracy_m real
) returns table (place public.om_place_status, distance_m integer, other_project_id uuid)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_point record;
  v_distance double precision;
  v_accuracy double precision := p_accuracy_m;
  v_other uuid;
begin
  if p_latitude is null or p_longitude is null or p_accuracy_m is null
     or p_latitude not between -90 and 90 or p_longitude not between -180 and 180
     or (p_latitude = 0 and p_longitude = 0)
     or p_accuracy_m < 0 or p_accuracy_m > 500 then
    return query select 'sin_ubicacion'::public.om_place_status, null::integer, null::uuid;
    return;
  end if;

  select e.latitude, e.longitude, e.radius_m into v_point from public.om_effective_point(p_project_id) e;
  if not found then
    return query select 'granja_sin_punto'::public.om_place_status, null::integer, null::uuid;
    return;
  end if;

  v_distance := public.om_distance_m(p_latitude, p_longitude, v_point.latitude, v_point.longitude);

  if v_distance <= v_point.radius_m + v_accuracy then
    return query select 'en_granja'::public.om_place_status, round(v_distance)::integer, null::uuid;
    return;
  end if;

  select o.id into v_other
  from public.projects o
  join public.projects me on me.id = p_project_id
  cross join lateral public.om_effective_point(o.id) e
  where o.active and o.id <> p_project_id and o.is_test = me.is_test
    and public.om_distance_m(p_latitude, p_longitude, e.latitude, e.longitude) <= e.radius_m + v_accuracy
  order by public.om_distance_m(p_latitude, p_longitude, e.latitude, e.longitude), o.id
  limit 1;
  if v_other is not null then
    return query select 'otra_granja'::public.om_place_status, round(v_distance)::integer, v_other;
    return;
  end if;

  return query select
    (case when v_distance <= v_point.radius_m + v_accuracy + 250 then 'cerca' else 'lejos' end)::public.om_place_status,
    round(v_distance)::integer, null::uuid;
end;
$$;

revoke execute on function public.om_place_of(uuid, double precision, double precision, real)
  from public, anon, authenticated;

-- ─── Who may write to a visit ────────────────────────────────────────────────

-- The author, while the visit is under OM_OPEN_DAYS (15) old: the time a phone
-- without signal has to deliver what it recorded. The files of a visit use it too.
create function public.can_write_visit(p_visit_id uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.om_visits v
    where v.id = p_visit_id
      and v.technician_id = auth.uid()
      and v.opened_at >= public.report_clock() - interval '15 days'
  )
$$;

revoke execute on function public.can_write_visit(uuid) from public, anon;
grant execute on function public.can_write_visit(uuid) to authenticated;

-- ─── Opening ─────────────────────────────────────────────────────────────────

-- p_visit: { id, projectId, openedAt, clientOpenedAt?, platform, appVersion, deviceId }
--
-- Who is opening comes from the session. A technician who has accepted the terms
-- (at the time of the visit, or now: a phone whose clock is behind is not refused
-- for it) opens a visit on any active farm; nothing about where he is, whether he
-- gave a permission or whether the farm has a point is asked. The id is the phone's:
-- the same visit again saves nothing, and an id that is somebody else's gets the
-- same answer as any other refusal, so it neither reveals nor changes that row.
-- A time more than 10 minutes ahead of the server is the server's now, with the
-- claim kept; one older than 15 days is refused (it could no longer be reported).
-- Opening closes the visits this technician left open before it, by the opening's
-- own time; a visit that arrives late, older than one he already has, is the one
-- that is closed, at the opening of the next one, and closes nothing else.
create function public.open_visit(p_visit jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := public.report_clock();
  v_id uuid;
  v_project uuid;
  v_claimed timestamptz;
  v_client timestamptz;
  v_opened timestamptz;
  v_platform public.client_platform;
  v_app text;
  v_device uuid;
  v_farm record;
  v_rows integer;
  v_next timestamptz;
begin
  if v_uid is null or not public.is_om_technician() then
    raise exception 'No puedes abrir visitas.' using errcode = '42501';
  end if;

  begin
    if jsonb_typeof(p_visit) is distinct from 'object' then
      raise exception 'Los datos de la visita no son válidos.' using errcode = '22023';
    end if;
    v_id := (p_visit ->> 'id')::uuid;
    v_project := (p_visit ->> 'projectId')::uuid;
    v_claimed := (p_visit ->> 'openedAt')::timestamptz;
    v_client := (p_visit ->> 'clientOpenedAt')::timestamptz;
    v_platform := (p_visit ->> 'platform')::public.client_platform;
    v_app := p_visit ->> 'appVersion';
    v_device := (p_visit ->> 'deviceId')::uuid;
  exception when data_exception then
    raise exception 'Los datos de la visita no son válidos.' using errcode = '22023';
  end;
  if v_id is null or v_project is null or v_claimed is null or v_platform is null or v_device is null
     or v_app is null or char_length(v_app) not between 1 and 40 then
    raise exception 'Los datos de la visita no son válidos.' using errcode = '22023';
  end if;

  -- One at a time per technician: two opens (or an open and a close) of his never interleave.
  perform pg_advisory_xact_lock(hashtextextended('om_visits:' || v_uid::text, 0));

  -- Already saved by an earlier attempt: checked before anything else, so a late
  -- retry is never refused for what changed since.
  if exists (select 1 from public.om_visits v where v.id = v_id and v.technician_id = v_uid) then
    return;
  end if;
  if exists (select 1 from public.om_visits v where v.id = v_id) then
    raise exception 'No puedes abrir visitas.' using errcode = '42501';
  end if;

  v_opened := case when v_claimed > v_now + interval '10 minutes' then v_now else v_claimed end;

  if not (public.has_accepted_terms(v_opened) or public.has_accepted_terms(clock_timestamp())) then
    raise exception 'No puedes abrir visitas.' using errcode = '42501';
  end if;
  if v_opened < v_now - interval '15 days' then
    raise exception 'Esa visita es demasiado antigua.' using errcode = '22023';
  end if;

  select p.region, p.is_test into v_farm from public.projects p where p.id = v_project and p.active;
  if not found or v_farm.is_test is distinct from public.is_demo_account() then
    raise exception 'Esa granja no existe o no se puede visitar.' using errcode = '22023';
  end if;

  insert into public.om_visits (
    id, technician_id, technician_name, project_id, opened_at, client_opened_at, received_at,
    in_my_regions, platform, app_version, device_id
  ) values (
    v_id, v_uid, left(public.author_display_name(), 120), v_project, v_opened,
    coalesce(v_client, case when v_opened <> v_claimed then v_claimed end),
    clock_timestamp(),
    v_farm.region is null or exists (
      select 1 from public.om_regions r where r.user_id = v_uid and r.region = v_farm.region
    ),
    v_platform, v_app, v_device
  )
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    -- Somebody saved this id between the check and the insert: the same answer as above.
    if not exists (select 1 from public.om_visits v where v.id = v_id and v.technician_id = v_uid) then
      raise exception 'No puedes abrir visitas.' using errcode = '42501';
    end if;
    return;
  end if;

  -- What he left open before this one ends when this one begins.
  insert into public.om_visit_closings (visit_id, closed_at, reason, closed_by, received_at)
  select v.id, v_opened, 'siguiente_visita', null, clock_timestamp()
  from public.om_visits v
  where v.technician_id = v_uid and v.id <> v_id and v.opened_at < v_opened
    and not exists (select 1 from public.om_visit_closings c where c.visit_id = v.id)
  order by v.opened_at, v.id;

  -- A visit that arrives late ended when the next one he has began.
  select min(v.opened_at) into v_next
  from public.om_visits v where v.technician_id = v_uid and v.opened_at > v_opened;
  if v_next is not null then
    insert into public.om_visit_closings (visit_id, closed_at, reason, closed_by, received_at)
    values (v_id, v_next, 'siguiente_visita', null, clock_timestamp())
    on conflict (visit_id) do nothing;
  end if;
end;
$$;

revoke execute on function public.open_visit(jsonb) from public, anon;
grant execute on function public.open_visit(jsonb) to authenticated;

-- ─── Closing ─────────────────────────────────────────────────────────────────

-- The author closes it once; closing again (also one the system already closed)
-- does nothing and never fails. The time is never before the opening nor ahead of
-- the server, and the phone's claim is kept when it was moved. Closing needs no
-- terms and no reading: it is never refused for either. Anyone else, or a visit
-- that does not exist, gets the same refusal.
create function public.close_visit(p_visit_id uuid, p_closed_at timestamptz, p_client_closed_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := public.report_clock();
  v_opened timestamptz;
  v_technician uuid;
  v_closed timestamptz;
begin
  if v_uid is null or p_visit_id is null then
    raise exception 'No puedes cerrar esa visita.' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('om_visits:' || v_uid::text, 0));

  select v.technician_id, v.opened_at into v_technician, v_opened from public.om_visits v where v.id = p_visit_id;
  if v_technician is distinct from v_uid then
    raise exception 'No puedes cerrar esa visita.' using errcode = '42501';
  end if;
  if exists (select 1 from public.om_visit_closings c where c.visit_id = p_visit_id) then
    return;
  end if;
  if v_opened < v_now - interval '15 days' then
    raise exception 'Esa visita ya no admite cierre.' using errcode = '22023';
  end if;

  v_closed := least(greatest(coalesce(p_closed_at, v_now), v_opened), v_now);
  insert into public.om_visit_closings (visit_id, closed_at, client_closed_at, reason, closed_by, received_at)
  values (
    p_visit_id, v_closed,
    coalesce(p_client_closed_at, case when p_closed_at is distinct from v_closed then p_closed_at end),
    'tecnico', v_uid, clock_timestamp()
  )
  on conflict (visit_id) do nothing;
end;
$$;

revoke execute on function public.close_visit(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.close_visit(uuid, timestamptz, timestamptz) to authenticated;

-- ─── Readings ────────────────────────────────────────────────────────────────

-- p_fixes: an array of at most 50 { id, kind, status, capturedAt, clientCapturedAt?,
-- latitude?, longitude?, accuracyM?, mocked?, elapsedMs?, bootCount?, autoTime? }.
-- Returns how many were saved. The author, on a visit under 15 days old.
--
-- A reading that cannot be kept is left out and the rest go in; it is never a
-- refusal of the batch: a time more than 10 minutes ahead of the server, one older
-- than 15 days, one from a moment with no accepted terms (nothing about where he
-- was is kept before he accepted or after he withdrew), or one that cannot be
-- read at all. A time a little ahead is the server's now, with the claim kept.
-- A reading that says it is good but has no position or accuracy is saved as
-- `sin_lectura`: the hole is the fact. The verdict of the place is computed here,
-- against the point effective now, and saved. The id is the phone's: one that
-- already exists (anyone's) saves nothing and says nothing about whose it is.
create function public.record_visit_fixes(p_visit_id uuid, p_fixes jsonb) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := public.report_clock();
  v_project uuid;
  v_fix jsonb;
  v_id uuid;
  v_kind public.om_fix_kind;
  v_status public.om_fix_status;
  v_captured timestamptz;
  v_client timestamptz;
  v_latitude double precision;
  v_longitude double precision;
  v_accuracy real;
  v_elapsed bigint;
  v_boot integer;
  v_place record;
  v_rows integer;
  v_saved integer := 0;
begin
  if v_uid is null or not public.can_write_visit(p_visit_id) then
    raise exception 'No puedes agregar lecturas a esa visita.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_fixes) is distinct from 'array' or jsonb_array_length(p_fixes) > 50 then
    raise exception 'Se esperaban hasta 50 lecturas.' using errcode = '22023';
  end if;

  select v.project_id into v_project from public.om_visits v where v.id = p_visit_id;

  for v_fix in select value from jsonb_array_elements(p_fixes)
  loop
    begin
      if jsonb_typeof(v_fix) is distinct from 'object' then
        continue;
      end if;
      v_id := (v_fix ->> 'id')::uuid;
      v_kind := (v_fix ->> 'kind')::public.om_fix_kind;
      v_status := (v_fix ->> 'status')::public.om_fix_status;
      v_captured := (v_fix ->> 'capturedAt')::timestamptz;
      v_client := (v_fix ->> 'clientCapturedAt')::timestamptz;
      v_latitude := (v_fix ->> 'latitude')::double precision;
      v_longitude := (v_fix ->> 'longitude')::double precision;
      v_accuracy := (v_fix ->> 'accuracyM')::real;
      v_elapsed := (v_fix ->> 'elapsedMs')::bigint;
      v_boot := (v_fix ->> 'bootCount')::integer;
      if v_id is null or v_kind is null or v_status is null or v_captured is null then
        continue;
      end if;

      -- A time that cannot be: ahead of the server, or too old to be part of this visit.
      if v_captured > v_now + interval '10 minutes' or v_captured < v_now - interval '15 days' then
        continue;
      end if;
      if not public.has_accepted_terms(v_captured) then
        continue;
      end if;
      if v_captured > v_now then
        v_client := coalesce(v_client, v_captured);
        v_captured := v_now;
      end if;

      -- A position is whole or it is not there: the table's checks, made gentle.
      if v_status <> 'ok'
         or v_latitude is null or v_longitude is null or v_accuracy is null
         or v_latitude not between -90 and 90 or v_longitude not between -180 and 180 or v_accuracy < 0 then
        if v_status = 'ok' then
          v_status := 'sin_lectura';
        end if;
        v_latitude := null;
        v_longitude := null;
        v_accuracy := null;
      end if;
      if v_elapsed < 0 then
        v_elapsed := null;
      end if;

      select p.place, p.distance_m, p.other_project_id into v_place
      from public.om_place_of(v_project, v_latitude, v_longitude, v_accuracy) p;

      insert into public.om_visit_fixes (
        id, visit_id, technician_id, kind, status, captured_at, client_captured_at, received_at,
        latitude, longitude, accuracy_m, mocked, elapsed_ms, boot_count, auto_time,
        place, distance_m, other_project_id
      ) values (
        v_id, p_visit_id, v_uid, v_kind, v_status, v_captured, v_client, clock_timestamp(),
        v_latitude, v_longitude, v_accuracy,
        (v_fix ->> 'mocked')::boolean, v_elapsed, v_boot, (v_fix ->> 'autoTime')::boolean,
        v_place.place, v_place.distance_m, v_place.other_project_id
      )
      on conflict (id) do nothing;
      get diagnostics v_rows = row_count;
      v_saved := v_saved + v_rows;
    exception when data_exception or check_violation or not_null_violation then
      -- One reading that cannot be read does not cost the others.
      null;
    end;
  end loop;

  return v_saved;
end;
$$;

revoke execute on function public.record_visit_fixes(uuid, jsonb) from public, anon;
grant execute on function public.record_visit_fixes(uuid, jsonb) to authenticated;

-- ─── The admin's list of technicians ─────────────────────────────────────────

-- Accounts with the role `tecnico_oym`, the ones with no zone first: whom to assign,
-- what each decided about the terms and when he last visited. Admin only.
create function public.om_technicians(p_limit integer, p_offset integer)
returns table (
  user_id uuid, name text, regions public.region[],
  terms_version text, terms_accepted boolean, terms_decided_at timestamptz,
  last_visit_at timestamptz
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador ve a los técnicos.' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 200 or p_offset is null or p_offset < 0 then
    raise exception 'Página fuera de rango.' using errcode = '22023';
  end if;

  return query
  select
    u.id,
    coalesce(nullif(u.raw_app_meta_data ->> 'name', ''), nullif(split_part(u.email, '@', 1), ''), 'Técnico'),
    coalesce(array(select r.region from public.om_regions r where r.user_id = u.id order by r.region), '{}'::public.region[]),
    d.terms_version, d.accepted, d.decided_at,
    (select max(v.opened_at) from public.om_visits v where v.technician_id = u.id)
  from auth.users u
  left join lateral (
    select a.terms_version, a.accepted, a.decided_at
    from public.terms_acceptances a
    where a.user_id = u.id
    order by a.decided_at desc, a.id desc
    limit 1
  ) d on true
  where u.raw_app_meta_data ->> 'role' = 'tecnico_oym'
  order by
    not exists (select 1 from public.om_regions r where r.user_id = u.id) desc,
    coalesce(nullif(u.raw_app_meta_data ->> 'name', ''), nullif(split_part(u.email, '@', 1), ''), 'Técnico'),
    u.id
  limit p_limit offset p_offset;
end;
$$;

revoke execute on function public.om_technicians(integer, integer) from public, anon;
grant execute on function public.om_technicians(integer, integer) to authenticated;

-- ─── Checking the chain ──────────────────────────────────────────────────────

-- Walks the chain from its first link: each link must name the one before, its hash
-- must be the one its parts give, and the row it names must still hash to what was
-- written. The first that fails is `broken_at` (its `seq`) and `checked` counts up to
-- and including it. A chain rewritten whole is not found from the inside: the head,
-- published elsewhere every day, is what shows it. Auditors and the robot.
create function public.verify_om_ledger() returns table (ok boolean, checked bigint, broken_at bigint)
language plpgsql stable
security definer
set search_path = ''
set timezone = 'UTC'
set extra_float_digits = '1'
as $$
#variable_conflict use_column
declare
  v_link record;
  v_prev text := repeat('0', 64);
  v_checked bigint := 0;
begin
  if not (public.is_auditor() or public.is_reminder_bot()) then
    raise exception 'Solo auditoría verifica el registro.' using errcode = '42501';
  end if;

  for v_link in select l.seq, l.table_name, l.row_id, l.row_hash, l.prev_hash, l.hash
                from public.om_ledger l order by l.seq
  loop
    v_checked := v_checked + 1;
    if v_link.prev_hash <> v_prev
       or v_link.hash <> public.om_chain_hash(v_link.prev_hash, v_link.table_name, v_link.row_id, v_link.row_hash)
       or v_link.row_hash is distinct from public.om_row_hash(v_link.table_name, v_link.row_id) then
      return query select false, v_checked, v_link.seq;
      return;
    end if;
    v_prev := v_link.hash;
  end loop;

  return query select true, v_checked, null::bigint;
end;
$$;

revoke execute on function public.verify_om_ledger() from public, anon;
grant execute on function public.verify_om_ledger() to authenticated;

-- The last link: what the robot publishes every day.
create function public.om_ledger_head() returns table (seq bigint, hash text)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (public.is_auditor() or public.is_reminder_bot()) then
    raise exception 'Solo auditoría lee el registro.' using errcode = '42501';
  end if;

  return query select l.seq, l.hash from public.om_ledger l order by l.seq desc limit 1;
end;
$$;

revoke execute on function public.om_ledger_head() from public, anon;
grant execute on function public.om_ledger_head() to authenticated;
