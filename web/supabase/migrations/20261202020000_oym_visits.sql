-- O&M visits: open, locate, close, and a record nobody rewrites.
--
-- A technician opens a visit at a farm; the phone sends readings of where it is; the
-- visit closes by hand, when another opens, or by the daily sweep. The visit is
-- evidence: every row here is append-only for everyone, and every row is chained
-- by hash into `om_ledger`, so that a change made behind the triggers is found.
--
-- Additive only: nothing that exists changes its signature or its body. Nothing
-- here ever refuses a visit for being far, unlocated or off the farm's point: what
-- the phone says about where it is gets stored, never used to block.
--
-- NO COORDINATE OF A PERSON IS EVER SENT TO OR STORED BY THE SERVER. The phone
-- compares where it is with the points and radii of the farms (`visitable_farms`:
-- farm points are not personal data) and sends only the fact: inside the radius of
-- the visit's own farm, of another farm, of none, or no usable position. The writer
-- reads no coordinate, accuracy or distance key, so a client that sends one leaves
-- no trace of it. HONEST LIMIT: presence is computed on the phone, so a tampered
-- phone can lie about it; `mocked` and the clock signals (`elapsed_ms`, `boot_count`,
-- `auto_time`) are the only integrity hints. This is the owner's choice.
--
-- Locks on existing tables, on tables that hold nothing of O&M's yet or that this
-- migration only reads. Every one is held UNTIL THE MIGRATION COMMITS (locks are not
-- released at the end of the statement), so it must run in its own short transaction:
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
--
-- THE COLUMNS OF A CHAINED TABLE NEVER CHANGE AFTER THE FIRST APPLY. What is hashed
-- is `to_jsonb(row)`: one more column (or a renamed or retyped one) changes it for
-- every old row and the whole chain stops verifying. Tables that need more later get
-- a new table next to them. A test pins the exact column list of each chained table.
--
-- The chain's order of events, for whoever writes the sweep (TOyM.7) or any later
-- function that inserts into the record: take the per-technician lock first
-- (`om_visits:<uid>`), do every read and every computation, and only then insert; the
-- first chained insert takes the global ledger lock, held to the end of the
-- transaction, so no other lock may be taken after it. A visit left open is closed,
-- by the sweep, at least(opened_at + 12 h, the opening of its successor), where the
-- successor is the technician's next visit by (opened_at, id).
-- A hole in `om_ledger.seq` is a rolled-back transaction (the identity is not
-- transactional), never a deletion: deletions show as a broken link.

-- ─── Types ───────────────────────────────────────────────────────────────────

set local lock_timeout = '3s';

create type public.om_close_reason as enum ('tecnico', 'siguiente_visita', 'automatico');
create type public.om_fix_kind as enum ('apertura', 'durante', 'cierre');
create type public.om_fix_status as enum ('ok', 'sin_permiso', 'gps_apagado', 'sin_lectura');
-- What the phone says about where it is: inside the radius (plus the reading's own
-- accuracy) of the visit's farm; `cerca`, within 250 m beyond that of the visit's farm
-- or of another (then it names it), a doubtful band that never raises an alarm by
-- itself; inside another farm's radius; beyond all of
-- it; no usable position; or the visit's farm has no point to judge by. Adding a label
-- is safe; renaming or removing one breaks the chain (a test pins the labels).
create type public.om_place_status as enum
  ('en_granja', 'cerca', 'otra_granja', 'fuera', 'sin_ubicacion', 'granja_sin_punto');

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
  -- Which phone, as the phone says; empty when it said nothing usable (never a reason to refuse).
  device_id uuid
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

-- What the phone said about where it is, as a fact and never as a position. A reading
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
  place public.om_place_status not null,
  other_project_id uuid references public.projects (id),
  radius_m integer check (radius_m between 100 and 2000),   -- the visit's farm's, as the phone had it
  mocked boolean,
  elapsed_ms bigint check (elapsed_ms >= 0),
  boot_count integer,
  auto_time boolean,
  check (status = 'ok' or place = 'sin_ubicacion'),
  check (other_project_id is null or place in ('otra_granja', 'cerca')),
  check (radius_m is null or place not in ('sin_ubicacion', 'granja_sin_punto'))
);

create index om_visit_fixes_visit_captured_idx on public.om_visit_fixes (visit_id, captured_at);
create index om_visit_fixes_technician_captured_idx on public.om_visit_fixes (technician_id, captured_at);
create index om_visit_fixes_other_project_idx on public.om_visit_fixes (other_project_id);

-- The chain of hashes. One link per row written to a table of the record: a row has
-- exactly one link (`table_name, row_id` unique) and a link names one predecessor
-- (`prev_hash` unique: a fork is refused outright rather than kept).
create table public.om_ledger (
  seq bigint generated always as identity primary key,
  table_name text not null,
  row_id text not null,
  row_hash text not null check (row_hash ~ '^[0-9a-f]{64}$'),
  prev_hash text not null unique check (prev_hash ~ '^[0-9a-f]{64}$'),
  hash text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  at timestamptz not null default now(),
  unique (table_name, row_id)
);

-- ─── Who reads what ──────────────────────────────────────────────────────────

-- The office reads visits and closings and never a reading: where a person was is for
-- auditors, and for the technician himself (his right of access: it holds only what
-- his own phone said). The phone's own claims (clock skew, which phone) are not for the
-- office: column privileges keep them out of the table for everyone, and they are read
-- through `visit_claims`, by the author and the auditors (privileges are per role, not
-- per row, hence the function). RLS keeps the rows.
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

revoke select on public.om_visits, public.om_visit_closings from authenticated;
grant select (id, technician_id, technician_name, project_id, opened_at, received_at, in_my_regions, platform, app_version)
  on public.om_visits to authenticated;
grant select (visit_id, closed_at, reason, closed_by, received_at)
  on public.om_visit_closings to authenticated;

-- Nor may the API's roles burn numbers of the chain's own counter.
revoke all on sequence public.om_ledger_seq_seq from anon, authenticated;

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
-- sha256(prev_hash || table_name || row_id || row_hash || at), all text, `at` in UTC
-- with microseconds, so that the link's own time cannot be moved either.

create function public.om_chain_hash(
  p_prev_hash text, p_table_name text, p_row_id text, p_row_hash text, p_at timestamptz
) returns text
language sql immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(
    p_prev_hash || p_table_name || p_row_id || p_row_hash
      || to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
    'UTF8')), 'hex')
$$;

revoke execute on function public.om_chain_hash(text, text, text, text, timestamptz) from public, anon, authenticated;

-- A time from text that a phone sent, or null: an optional claim never refuses anything.
create function public.om_try_timestamptz(p_text text) returns timestamptz
language plpgsql stable
set search_path = ''
as $$
begin
  return p_text::timestamptz;
exception when others then
  return null;
end;
$$;

revoke execute on function public.om_try_timestamptz(text) from public, anon, authenticated;

-- The hash of a row as it is stored now, found by its table's primary key (a single
-- uuid column, so the lookup is by the index); null when it is not there. Only a
-- table that carries the chain trigger is looked at, whatever name the ledger says.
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
    and a.atttypid = 'uuid'::regtype
  where tg.tgfoid = 'public.om_ledger_append()'::regprocedure
    and tg.tgrelid = to_regclass('public.' || quote_ident(p_table_name))
  limit 1;

  if v_key is null then
    return null;
  end if;

  begin
    execute format(
      'select encode(sha256(convert_to(to_jsonb(t)::text, ''UTF8'')), ''hex'') from public.%I t where t.%I = $1::uuid',
      p_table_name, v_key
    ) into v_hash using p_row_id;
  exception when data_exception then
    return null;
  end;
  return v_hash;
end;
$$;

revoke execute on function public.om_row_hash(text, text) from public, anon, authenticated;

-- Adds one link. The lock is held to the end of the transaction (not to the end of
-- the statement), so a second writer waits for the first to commit and then, in its
-- own new statement, reads the head the first left: the chain has one order and
-- cannot fork. `prev_hash` is unique, so a fork under a stricter isolation level
-- fails loudly instead of being kept. `at` never goes back, whatever the clock does.
create function public.om_ledger_link(p_table_name text, p_row_id text, p_row_hash text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev text;
  v_prev_at timestamptz;
  v_at timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended('om_ledger', 0));
  select l.hash, l.at into v_prev, v_prev_at from public.om_ledger l order by l.seq desc limit 1;
  v_prev := coalesce(v_prev, repeat('0', 64));
  v_at := greatest(clock_timestamp(), coalesce(v_prev_at, '-infinity'));
  insert into public.om_ledger (table_name, row_id, row_hash, prev_hash, hash, at)
  values (
    p_table_name, p_row_id, p_row_hash, v_prev,
    public.om_chain_hash(v_prev, p_table_name, p_row_id, p_row_hash, v_at),
    v_at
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

-- p_visit: { id, projectId, openedAt, platform, deviceId, appVersion?, clientOpenedAt? }
--
-- Who is opening comes from the session. A technician who has accepted the terms
-- (at the time of the visit, or now: a phone whose clock is behind is not refused
-- for it) opens a visit on any farm (one deactivated since his phone cached the catalog too); nothing about where he is, whether he
-- gave a permission or whether the farm has a point is asked. The id is the phone's:
-- the same visit again saves nothing, and an id that is somebody else's gets the
-- same answer as any other refusal, so it neither reveals nor changes that row; the
-- same id for another farm is 22023, as `record_terms_decision` does.
-- A time more than 10 minutes ahead of the server is the server's now, with the
-- claim kept; one older than 15 days is refused (it could no longer be reported):
-- the one exception to "a visit is never refused". What is optional (the phone's own
-- time, the version's text) never refuses anything: it is stored empty or as 'desconocida'.
-- Opening closes the visits this technician left open before it, each at the opening
-- of ITS successor (his next visit by (opened_at, id)): a visit that arrives late
-- stays open until its own close arrives, and that close is clamped to its successor.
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
begin
  if v_uid is null or not public.is_om_technician() then
    raise exception 'No eres técnico de O&M.' using errcode = '42501';
  end if;

  begin
    if jsonb_typeof(p_visit) is distinct from 'object' then
      raise exception 'Los datos de la visita no son válidos.' using errcode = '22023';
    end if;
    v_id := (p_visit ->> 'id')::uuid;
    v_project := (p_visit ->> 'projectId')::uuid;
    v_claimed := (p_visit ->> 'openedAt')::timestamptz;
    v_platform := (p_visit ->> 'platform')::public.client_platform;
  exception when data_exception then
    raise exception 'Los datos de la visita no son válidos.' using errcode = '22023';
  end;
  if v_id is null or v_project is null or v_claimed is null or v_platform is null then
    raise exception 'Los datos de la visita no son válidos.' using errcode = '22023';
  end if;
  v_client := public.om_try_timestamptz(p_visit ->> 'clientOpenedAt');
  -- The phone's id is a claim: a uuid or nothing, never a reason to refuse the visit.
  v_device := case
    when jsonb_typeof(p_visit -> 'deviceId') = 'string'
      and p_visit ->> 'deviceId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (p_visit ->> 'deviceId')::uuid
  end;
  -- Free text from the phone is never stored as it comes: the version must be a string of the
  -- shape of a version (1.2, 1.2.3, 1.2.3-beta.2, 1.2.3+45), whatever else is 'desconocida'.
  -- That keeps a position (or anything) from travelling in it. The device id is a uuid, opaque.
  v_app := case
    when jsonb_typeof(p_visit -> 'appVersion') = 'string'
      and p_visit ->> 'appVersion' ~ '^[0-9]+(\.[0-9]+){1,3}(-[A-Za-z][0-9A-Za-z.]*)?(\+[0-9A-Za-z]+)?$'
      and char_length(p_visit ->> 'appVersion') <= 40
    then p_visit ->> 'appVersion'
    else 'desconocida'
  end;

  -- One at a time per technician: two opens (or an open and a close) of his never interleave.
  perform pg_advisory_xact_lock(hashtextextended('om_visits:' || v_uid::text, 0));

  -- Already saved by an earlier attempt: checked before anything else, so a late
  -- retry is never refused for what changed since.
  if exists (select 1 from public.om_visits v where v.id = v_id and v.technician_id = v_uid) then
    if not exists (select 1 from public.om_visits v where v.id = v_id and v.project_id = v_project) then
      raise exception 'Esa visita ya existe con otros datos.' using errcode = '22023';
    end if;
    return;
  end if;
  if exists (select 1 from public.om_visits v where v.id = v_id) then
    raise exception 'No puedes abrir visitas.' using errcode = '42501';
  end if;

  v_opened := case when v_claimed > v_now + interval '10 minutes' then v_now else v_claimed end;

  if not (public.has_accepted_terms(v_opened) or public.has_accepted_terms(clock_timestamp())) then
    raise exception 'Falta aceptar los términos.' using errcode = '42501';
  end if;
  if v_opened < v_now - interval '15 days' then
    raise exception 'Esa visita es demasiado antigua.' using errcode = '22023';
  end if;

  -- A farm deactivated after the phone cached its catalog still takes the visit (a visit is
  -- never lost): only an id that is no farm, or one of the other kind (test or real), is refused.
  select p.region, p.is_test into v_farm from public.projects p where p.id = v_project;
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

  -- What he left open before this one ends when ITS successor began: this one for the
  -- latest of them, an earlier one of his for the visits that arrived late between.
  insert into public.om_visit_closings (visit_id, closed_at, reason, closed_by, received_at)
  select v.id,
    (select min(n.opened_at) from public.om_visits n
     where n.technician_id = v_uid and (n.opened_at, n.id) > (v.opened_at, v.id)),
    'siguiente_visita', null, clock_timestamp()
  from public.om_visits v
  where v.technician_id = v_uid and (v.opened_at, v.id) < (v_opened, v_id)
    and not exists (select 1 from public.om_visit_closings c where c.visit_id = v.id)
  order by v.opened_at, v.id;
end;
$$;

revoke execute on function public.open_visit(jsonb) from public, anon;
grant execute on function public.open_visit(jsonb) to authenticated;

-- ─── Closing ─────────────────────────────────────────────────────────────────

-- The author closes it once; closing again (also one the system already closed)
-- does nothing and never fails. The time is never before the opening, nor ahead of
-- the server, nor after the opening of its successor (his next visit by
-- (opened_at, id): a visit does not outlast the next one), and the phone's claim is
-- kept when it was moved. Closing needs no terms and no reading: it is never refused
-- for either. Anyone else, or a visit that does not exist, gets the same refusal.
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
  v_successor timestamptz;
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

  select min(n.opened_at) into v_successor
  from public.om_visits n
  where n.technician_id = v_uid and (n.opened_at, n.id) > (v_opened, p_visit_id);

  -- Never before the opening, even when the opening itself was believed up to 10 min ahead.
  v_closed := greatest(least(coalesce(p_closed_at, v_now), v_now, coalesce(v_successor, 'infinity')), v_opened);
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

-- p_fixes: an array of at most 50 { id, kind, capturedAt, status?, place?,
-- otherProjectId?, radiusM?, mocked?, elapsedMs?, bootCount?, autoTime?,
-- clientCapturedAt? }. Returns how many were stored, how many were dropped and how
-- many named a farm that is not an active one of the same kind (stored without it).
-- The author, on a visit under 15 days old.
--
-- Only these keys are read. Any other (a coordinate, an accuracy, a distance) is
-- ignored: it is not stored, not hashed and not logged here.
-- Everything optional is stored empty when it cannot be read, never a reason to lose
-- the reading; a status that is not one of ours is `sin_lectura`; a place that is not
-- one of ours, or any place when the status is not `ok`, is `sin_ubicacion`; another
-- farm that is the visit's own is `en_granja`. A time more than 10 minutes ahead of
-- the server is the server's now, with the claim kept in `client_captured_at`. The
-- ONLY elements dropped are those that cannot be stored at all: not an object, no
-- valid `id`, no valid `kind`, no valid `capturedAt`, or one from a moment with no
-- accepted terms (nothing about where he was is kept before he accepted or after he
-- withdrew). An id that already exists (anyone's) is neither: it saves nothing and
-- says nothing about whose it is. Every element is read before the first insert,
-- which takes the chain's lock.
create function public.record_visit_fixes(p_visit_id uuid, p_fixes jsonb)
returns table (stored integer, dropped integer, unknown_farms integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := public.report_clock();
  v_project uuid;
  v_test boolean;
  v_fix jsonb;
  v_kind public.om_fix_kind;
  v_status public.om_fix_status;
  v_place public.om_place_status;
  v_other uuid;
  v_captured timestamptz;
  v_client timestamptz;
  v_ready jsonb := '[]';
  v_stored integer := 0;
  v_dropped integer := 0;
  v_unknown integer := 0;
  v_unknown_ids uuid[] := '{}';
begin
  if v_uid is null or not public.can_write_visit(p_visit_id) then
    raise exception 'No puedes agregar lecturas a esa visita.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_fixes) is distinct from 'array' or jsonb_array_length(p_fixes) > 50 then
    raise exception 'Se esperaban hasta 50 lecturas.' using errcode = '22023';
  end if;

  select v.project_id, p.is_test into v_project, v_test
  from public.om_visits v join public.projects p on p.id = v.project_id where v.id = p_visit_id;

  for v_fix in select value from jsonb_array_elements(p_fixes)
  loop
    begin
      if jsonb_typeof(v_fix) is distinct from 'object'
         or coalesce(v_fix ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        v_dropped := v_dropped + 1;
        continue;
      end if;
      select k into v_kind from unnest(enum_range(null::public.om_fix_kind)) k where k::text = v_fix ->> 'kind';
      v_captured := public.om_try_timestamptz(v_fix ->> 'capturedAt');
      if v_kind is null or v_captured is null then
        v_dropped := v_dropped + 1;
        continue;
      end if;
      v_client := public.om_try_timestamptz(v_fix ->> 'clientCapturedAt');

      -- A time ahead of the server is the server's now, and the claim stays visible.
      if v_captured > v_now + interval '10 minutes' then
        v_client := coalesce(v_client, v_captured);
        v_captured := v_now;
      end if;
      if not public.has_accepted_terms(v_captured) then
        v_dropped := v_dropped + 1;
        continue;
      end if;

      select k into v_status from unnest(enum_range(null::public.om_fix_status)) k where k::text = v_fix ->> 'status';
      v_status := coalesce(v_status, 'sin_lectura');
      select k into v_place from unnest(enum_range(null::public.om_place_status)) k where k::text = v_fix ->> 'place';
      v_place := coalesce(v_place, 'sin_ubicacion');
      v_other := null;
      if v_status <> 'ok' then
        v_place := 'sin_ubicacion';
      elsif v_place in ('otra_granja', 'cerca') then
        if coalesce(v_fix ->> 'otherProjectId', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
          v_other := (v_fix ->> 'otherProjectId')::uuid;
        end if;
        if v_other = v_project then
          -- Another farm that is the visit's own is the visit's own.
          v_other := null;
          if v_place = 'otra_granja' then
            v_place := 'en_granja';
          end if;
        elsif v_other is null or not exists (
          select 1 from public.projects o where o.id = v_other and o.active and o.is_test = v_test
        ) then
          -- "Another farm" without a farm we know is still kept, and counted; "near" names one
          -- only if it can, and counts only when an id was sent that is not one we know.
          if v_place = 'otra_granja' or nullif(v_fix ->> 'otherProjectId', '') is not null then
            v_unknown_ids := v_unknown_ids || (v_fix ->> 'id')::uuid;
          end if;
          v_other := null;
        end if;
      end if;

      v_ready := v_ready || jsonb_build_array(jsonb_build_object(
        'id', v_fix ->> 'id', 'kind', v_kind, 'status', v_status, 'captured_at', v_captured,
        'client_captured_at', v_client, 'place', v_place, 'other_project_id', v_other,
        'radius_m', case when v_place not in ('sin_ubicacion', 'granja_sin_punto') and jsonb_typeof(v_fix -> 'radiusM') = 'number'
                              and (v_fix ->> 'radiusM')::numeric between 100 and 2000
                         then (v_fix ->> 'radiusM')::numeric::integer end,
        'mocked', case when jsonb_typeof(v_fix -> 'mocked') = 'boolean' then (v_fix ->> 'mocked')::boolean end,
        'elapsed_ms', case when jsonb_typeof(v_fix -> 'elapsedMs') = 'number'
                            and (v_fix ->> 'elapsedMs')::numeric between 0 and 9000000000000000000
                           then (v_fix ->> 'elapsedMs')::numeric::bigint end,
        'boot_count', case when jsonb_typeof(v_fix -> 'bootCount') = 'number'
                            and (v_fix ->> 'bootCount')::numeric between -2000000000 and 2000000000
                           then (v_fix ->> 'bootCount')::numeric::integer end,
        'auto_time', case when jsonb_typeof(v_fix -> 'autoTime') = 'boolean' then (v_fix ->> 'autoTime')::boolean end
      ));
    exception when others then
      -- Whatever is left that could not be read: this element alone, never the batch.
      v_dropped := v_dropped + 1;
    end;
  end loop;

  -- `unknown_farms` counts only the readings that were stored, each once.
  with inserted as (
    insert into public.om_visit_fixes (
      id, visit_id, technician_id, kind, status, captured_at, client_captured_at, received_at,
      place, other_project_id, radius_m, mocked, elapsed_ms, boot_count, auto_time
    )
    select r.id, p_visit_id, v_uid, r.kind, r.status, r.captured_at, r.client_captured_at, clock_timestamp(),
      r.place, r.other_project_id, r.radius_m, r.mocked, r.elapsed_ms, r.boot_count, r.auto_time
    from jsonb_populate_recordset(null::public.om_visit_fixes, v_ready) r
    on conflict (id) do nothing
    returning id
  )
  select count(*), count(*) filter (where i.id = any(v_unknown_ids)) into v_stored, v_unknown from inserted i;

  return query select v_stored, v_dropped, v_unknown;
end;
$$;

revoke execute on function public.record_visit_fixes(uuid, jsonb) from public, anon;
grant execute on function public.record_visit_fixes(uuid, jsonb) to authenticated;

-- ─── What only auditors, or the author, read ────────────────────────────────

-- The readings of a visit, in order, for auditors only; paginated. (The technician
-- reads his own through the table.)
create function public.audit_visit_fixes(p_visit_id uuid, p_limit integer, p_offset integer)
returns table (
  id uuid, kind public.om_fix_kind, status public.om_fix_status,
  captured_at timestamptz, client_captured_at timestamptz, received_at timestamptz,
  place public.om_place_status, other_project_id uuid, radius_m integer, mocked boolean,
  elapsed_ms bigint, boot_count integer, auto_time boolean
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_auditor() then
    raise exception 'Solo auditoría lee las lecturas.' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 500 or p_offset is null or p_offset < 0 then
    raise exception 'Página fuera de rango.' using errcode = '22023';
  end if;

  return query
  select f.id, f.kind, f.status, f.captured_at, f.client_captured_at, f.received_at,
    f.place, f.other_project_id, f.radius_m, f.mocked, f.elapsed_ms, f.boot_count, f.auto_time
  from public.om_visit_fixes f
  where f.visit_id = p_visit_id
  order by f.captured_at, f.id
  limit p_limit offset p_offset;
end;
$$;

revoke execute on function public.audit_visit_fixes(uuid, integer, integer) from public, anon;
grant execute on function public.audit_visit_fixes(uuid, integer, integer) to authenticated;

-- What the phone claimed about a visit (its own times, which phone): for the author
-- and for auditors, not for the office.
create function public.visit_claims(p_visit_id uuid)
returns table (client_opened_at timestamptz, client_closed_at timestamptz, device_id uuid)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (
    select 1 from public.om_visits v
    where v.id = p_visit_id and (v.technician_id = auth.uid() or public.is_auditor())
  ) then
    raise exception 'No puedes ver esa visita.' using errcode = '42501';
  end if;

  return query
  select v.client_opened_at, c.client_closed_at, v.device_id
  from public.om_visits v
  left join public.om_visit_closings c on c.visit_id = v.id
  where v.id = p_visit_id;
end;
$$;

revoke execute on function public.visit_claims(uuid) from public, anon;
grant execute on function public.visit_claims(uuid) to authenticated;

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

-- Walks the chain from its first link: each link must name the one before, carry a
-- time that never goes back, hash to what its parts give, and name a row that still
-- hashes to what was written. The first that fails is `broken_at` (its `seq`) and
-- `checked` counts up to and including it. Then the other way: every row of every
-- chained table has its link; the first that has none is `unlinked`
-- ('table:id', and `broken_at` null). A chain rewritten whole is not found from the
-- inside: the head, published elsewhere every day, is what shows it. Auditors and
-- the robot.
create function public.verify_om_ledger()
returns table (ok boolean, checked bigint, broken_at bigint, unlinked text)
language plpgsql stable
security definer
set search_path = ''
set timezone = 'UTC'
set extra_float_digits = '1'
as $$
#variable_conflict use_column
declare
  v_link record;
  v_table record;
  v_prev text := repeat('0', 64);
  v_prev_at timestamptz := '-infinity';
  v_checked bigint := 0;
  v_missing text;
begin
  if not (public.is_auditor() or public.is_reminder_bot()) then
    raise exception 'Solo auditoría verifica el registro.' using errcode = '42501';
  end if;

  for v_link in select l.seq, l.table_name, l.row_id, l.row_hash, l.prev_hash, l.hash, l.at
                from public.om_ledger l order by l.seq
  loop
    v_checked := v_checked + 1;
    if v_link.prev_hash <> v_prev
       or v_link.at < v_prev_at
       or v_link.hash <> public.om_chain_hash(v_link.prev_hash, v_link.table_name, v_link.row_id, v_link.row_hash, v_link.at)
       or v_link.row_hash is distinct from public.om_row_hash(v_link.table_name, v_link.row_id) then
      return query select false, v_checked, v_link.seq, null::text;
      return;
    end if;
    v_prev := v_link.hash;
    v_prev_at := v_link.at;
  end loop;

  for v_table in
    select c.relname::text as name, a.attname::text as key
    from pg_catalog.pg_trigger tg
    join pg_catalog.pg_class c on c.oid = tg.tgrelid
    join pg_catalog.pg_index i on i.indrelid = tg.tgrelid and i.indisprimary and i.indnatts = 1
    join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
    where tg.tgfoid = 'public.om_ledger_append()'::regprocedure and c.relnamespace = 'public'::regnamespace
    order by c.relname
  loop
    execute format(
      'select t.%I::text from public.%I t where not exists (
         select 1 from public.om_ledger l where l.table_name = %L and l.row_id = t.%I::text)
       order by t.%I::text limit 1',
      v_table.key, v_table.name, v_table.name, v_table.key, v_table.key
    ) into v_missing;
    if v_missing is not null then
      return query select false, v_checked, null::bigint, v_table.name || ':' || v_missing;
      return;
    end if;
  end loop;

  return query select true, v_checked, null::bigint, null::text;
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

-- ─── The server's service key ────────────────────────────────────────────────

-- It reads no reading and runs none of the internals: nothing planned needs it to,
-- and it bypasses RLS. (Where the role does not exist, as in a plain Postgres, there
-- is nothing to revoke.)
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke insert, update, delete, truncate on public.om_visits, public.om_visit_closings,
      public.om_visit_fixes, public.om_ledger from service_role;
    revoke select on public.om_visit_fixes from service_role;
    revoke execute on function public.om_forbid_change() from service_role;
    revoke execute on function public.om_chain_hash(text, text, text, text, timestamptz) from service_role;
    revoke execute on function public.om_try_timestamptz(text) from service_role;
    revoke execute on function public.om_row_hash(text, text) from service_role;
    revoke execute on function public.om_ledger_link(text, text, text) from service_role;
    revoke execute on function public.om_ledger_append() from service_role;
  end if;
end $$;
