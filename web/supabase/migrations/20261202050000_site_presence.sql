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
-- WHO WRITES. Any account with a role of the app (`has_app_role()`: deny by default, so no role, an unknown
-- one, the robot or anon store nothing), for itself only: the author and her role come from the session,
-- never from the request. An entry may say which account recorded it (`accountId`); that claim is never
-- who it is about, it only refuses an entry recorded under another account (`cuenta_distinta`), e.g. on a
-- phone someone else signed into since.
-- TERMS, FAIL CLOSED. A technician's entries rest on any terms he accepted (his clause covers them, OyM-enm.
-- §A.5; `has_accepted_terms`); anyone else's only on a text that covers the farm entry record of every
-- account (`terms_versions.covers_site_presence`, the clause of §R.6.4; `has_accepted_presence_terms`).
-- Until legal publishes such a text, every non-technician entry is `sin_terminos`. The farm catalog follows
-- the same rule: whoever the record is not for gets no farm point (`presence_farms()`).
-- WHO READS. Each person her own entries (her right of access, for «Mis ingresos») and the auditors all of
-- them (`is_auditor()`); the office without the flag, the leaders, the residents, the robot and anon
-- nothing of anyone else's. Nobody changes or deletes an entry: no grant, no policy, and a trigger for the
-- owner too.
--
-- HOW TO READ A DEPARTURE (for anyone querying the table). A `llegada` is dated when the phone entered the
-- area. A `salida` is of two kinds, and `exit_observed` tells them apart:
--   * `exit_observed = true`: the phone saw the leaving (the system reported the exit under an unbroken watch,
--     or a sharp reading outside came shortly after): `occurred_at` is when the person left.
--   * `exit_observed = false`: «last seen on the farm at `occurred_at`». When the person really left is not
--     known; it is NEVER proof that the person left then.
-- A phone that does not say (an older app) is stored as false: a leaving is never assumed seen. An arrival
-- carries no value (null), and a check keeps that rule for any writer.
--
-- NEVER LOSE A BATCH, NEVER LOSE A FACT. An element that cannot be read gets its own outcome and the rest
-- goes in; only a call that is not a list, or carries more than PRESENCE_MAX_EVENTS_PER_REQUEST, is refused
-- whole. A failure of the database itself (read-only, a missing grant, a lock timeout) is never taken for a
-- bad element: it fails the whole call, so the phone keeps the batch and sends it again. An id that already
-- exists (anyone's) is a retry: it saves nothing and says nothing about whose it is.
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
-- Constants (named here and in the function that uses them; pinned at their edges by `access.sql`, and
-- exported for the phone and the server by `web/app/features/presence/rules.ts`, which a test keeps equal):
--   PRESENCE_MAX_EVENTS_PER_REQUEST 50   entries one call may carry
--   PRESENCE_MAX_EVENTS_PER_DAY 200      entries one person may store per Bogotá day of `occurred_at`
--   PRESENCE_MAX_AGE_DAYS 15             an older entry is dropped (OM_OPEN_DAYS)
--   PRESENCE_CLOCK_AHEAD_MINUTES 10      a later time is the server's now, with the phone's kept
--   PRESENCE_MAX_FARMS 1000              farms in the catalog (Supabase's API serves no more rows than that
--                                        by default; the server logs a catalog that reaches it)
--
-- DEPENDS ON (none of them is in production yet; they go together, see «Desplegar el registro de ingreso»
-- in docs/operacion.md):
--   * `20261202000000_oym_role_terms`: `has_app_role`, `is_auditor`, `is_demo_account`, `is_om_technician`,
--     `has_accepted_terms`, `terms_versions` (with `covers_site_presence`) and `terms_acceptances`.
--   * `20261202010000_oym_farms`: `projects.in_operation`, `om_effective_point`, `om_regions`.
--   * `20261202020000_oym_visits`: `om_forbid_change`, `om_try_timestamptz`.
--   Nothing of 025000–040000 is used or touched.
-- Additive only: no existing table, type or function changes. Locks on existing tables, held UNTIL THE
-- MIGRATION COMMITS, so it runs in its own short transaction (`begin; <this file>; commit;`, or psql with
-- --single-transaction; never `apply_migration`). Its first statement sets `lock_timeout` for that
-- transaction: with something holding `projects`, it gives up after 3 s and nothing is applied. (Run outside
-- a transaction, as the local test does, that statement only warns.)
--   * `projects` and `auth.users`: SHARE ROW EXCLUSIVE while the foreign keys are created (reads go on;
--     writes wait for the moment).
--   * Nothing is rewritten, altered or locked ACCESS EXCLUSIVE.

set local lock_timeout = '3s';

-- ─── Types ───────────────────────────────────────────────────────────────────

create type public.presence_kind as enum ('llegada', 'salida');

-- What became of each entry of a batch. Every one is final for the phone: it takes the entry out of its
-- queue whatever the outcome (`cuenta_distinta`: never again with this session; it stays its owner's).
create type public.presence_event_outcome as enum
  ('guardado', 'repetido', 'invalido', 'antiguo', 'sin_terminos', 'granja_desconocida', 'tope_diario',
   'cuenta_distinta');

-- ─── The entries ─────────────────────────────────────────────────────────────

-- The id is the phone's, so that a retry after a lost answer saves nothing twice.
create table public.site_presence_events (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete restrict,
  -- The role she had when it arrived (from the session).
  user_role text not null check (char_length(user_role) between 1 and 40),
  project_id uuid not null references public.projects (id),
  kind public.presence_kind not null,
  -- A departure: whether the phone saw the leaving (true) or only last saw her on the farm then (false, also
  -- when it did not say). An arrival: null. See HOW TO READ A DEPARTURE above.
  exit_observed boolean,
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
  device_id uuid not null,
  constraint site_presence_events_exit_observed_check check ((kind = 'llegada') = (exit_observed is null))
);

create index site_presence_events_user_occurred_idx on public.site_presence_events (user_id, occurred_at);
create index site_presence_events_project_occurred_idx on public.site_presence_events (project_id, occurred_at);

-- ─── Who reads what ──────────────────────────────────────────────────────────

alter table public.site_presence_events enable row level security;
create policy site_presence_events_select on public.site_presence_events for select to authenticated
  using (user_id = auth.uid() or public.is_auditor());

-- Nobody writes it directly: only the definer function below does. The API's roles hold nothing on the
-- table but reading, which the policy narrows; anon not even that.
revoke all on public.site_presence_events from anon, authenticated;
grant select on public.site_presence_events to authenticated;

-- ─── Nothing is changed or deleted ───────────────────────────────────────────

create trigger site_presence_events_immutable before update or delete on public.site_presence_events
  for each row execute function public.om_forbid_change();
create trigger site_presence_events_no_truncate before truncate on public.site_presence_events
  for each statement execute function public.om_forbid_change();

-- ─── Terms that cover the entries ────────────────────────────────────────────

-- Whether the caller's last decision up to `p_at` was to accept a text that covers the farm entry record of
-- every account. Fails closed: never decided, withdrawn, or a later decision on a text that does not cover
-- it, is no. (A technician is asked `has_accepted_terms` instead: his clause covers his own entries.)
-- Internal: only the writer asks it.
create function public.has_accepted_presence_terms(p_at timestamptz) returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce((
    select a.accepted and v.covers_site_presence
    from public.terms_acceptances a
    join public.terms_versions v on v.version = a.terms_version
    where a.user_id = auth.uid() and a.decided_at <= p_at
    order by a.decided_at desc, a.id desc
    limit 1
  ), false)
$$;

revoke execute on function public.has_accepted_presence_terms(timestamptz) from public, anon, authenticated;

-- ─── Recording ───────────────────────────────────────────────────────────────

-- p_events: an array of at most 50 { id, projectId, kind, occurredAt, deviceId, accountId?, exitObserved?,
-- clientOccurredAt?, radiusM?, mocked?, elapsedMs?, bootCount?, autoTime? }. Answers one row per element, in
-- order: its place in the array (from 1), its id when it had a readable one, and what became of it.
--
-- Only these keys are read. Any other (a coordinate, an accuracy, a distance, an author) is ignored: it is
-- not stored and not logged here. Per element, in this order:
--   * not an object, or no valid `id`                                       -> invalido
--   * an `accountId` that is not a uuid                                     -> invalido
--   * an `accountId` that is not the session's (checked before anything about the id, so another account
--     never learns that an id exists)                                       -> cuenta_distinta
--   * no valid `kind`, `occurredAt`, `projectId` or `deviceId`              -> invalido
--   (a time more than 10 minutes ahead of the server is the server's now, with the claim kept in
--   `client_occurred_at`)
--   * an id already stored, by anyone (a retry; says nothing of whose)      -> repetido
--   * older than 15 days                                                    -> antiguo
--   * a moment without terms that cover it (see TERMS above)                -> sin_terminos
--   * a farm that is not an active one of the account's kind (test farms for demo accounts only; a farm
--     without a point, or out of works since the phone cached it, still counts) -> granja_desconocida
--   * PRESENCE_MAX_EVENTS_PER_DAY (200) of hers already on that Bogotá day        -> tope_diario
--   * otherwise stored                                                      -> guardado
-- Reading an element touches no table, and only a value that cannot be read (SQLSTATE class 22) makes it
-- `invalido`. Everything that reads or writes a table runs outside that guard, as in `record_visit_fixes`: a
-- failure of the database fails the whole call (no outcome stands for a write that never happened), and the
-- phone sends the batch again. Optional claims that cannot be read (a fraction where a whole number goes
-- included) are stored empty, never a reason to lose the entry. `exitObserved` is true only when a departure
-- says exactly `true`; any other departure is stored false, and an arrival null, whatever it says.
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
  v_technician boolean := public.is_om_technician();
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
  v_radius integer;
  v_mocked boolean;
  v_elapsed bigint;
  v_boot integer;
  v_auto boolean;
  v_exit boolean;
  v_day timestamptz;
  v_rows integer;
  v_outcome public.presence_event_outcome;
begin
  if v_uid is null or not public.has_app_role() then
    raise exception 'Esta cuenta no registra ingresos.' using errcode = '42501';
  end if;
  -- PRESENCE_MAX_EVENTS_PER_REQUEST
  if jsonb_typeof(p_events) is distinct from 'array' or jsonb_array_length(p_events) > 50 then
    raise exception 'Se esperaban hasta 50 ingresos.' using errcode = '22023';
  end if;

  -- One batch of a person at a time, before any of her entries is read: the day's cap holds under concurrent calls.
  perform pg_advisory_xact_lock(hashtextextended('site_presence:' || v_uid::text, 0));

  for v_event, v_ordinal in
    select e.value, e.ordinality::integer from jsonb_array_elements(p_events) with ordinality e
  loop
    v_id := null;
    v_outcome := null;

    -- What the element says, and nothing else: no table is read here.
    begin
      if jsonb_typeof(v_event) is distinct from 'object' or coalesce(v_event ->> 'id', '') !~* v_uuid then
        v_outcome := 'invalido';
      else
        v_id := (v_event ->> 'id')::uuid;
        if coalesce(jsonb_typeof(v_event -> 'accountId'), 'null') <> 'null' then
          if jsonb_typeof(v_event -> 'accountId') <> 'string' or v_event ->> 'accountId' !~* v_uuid then
            v_outcome := 'invalido';
          elsif (v_event ->> 'accountId')::uuid <> v_uid then
            v_outcome := 'cuenta_distinta';
          end if;
        end if;
      end if;

      if v_outcome is null then
        select k into v_kind from unnest(enum_range(null::public.presence_kind)) k where k::text = v_event ->> 'kind';
        v_occurred := public.om_try_timestamptz(v_event ->> 'occurredAt');
        v_project := case when coalesce(v_event ->> 'projectId', '') ~* v_uuid then (v_event ->> 'projectId')::uuid end;
        v_device := case when jsonb_typeof(v_event -> 'deviceId') = 'string' and v_event ->> 'deviceId' ~* v_uuid
                         then (v_event ->> 'deviceId')::uuid end;
        v_client := public.om_try_timestamptz(v_event ->> 'clientOccurredAt');
        v_radius := case when jsonb_typeof(v_event -> 'radiusM') = 'number'
                           and (v_event ->> 'radiusM')::numeric % 1 = 0
                           and (v_event ->> 'radiusM')::numeric between 100 and 2000
                         then (v_event ->> 'radiusM')::numeric::integer end;
        v_mocked := case when jsonb_typeof(v_event -> 'mocked') = 'boolean' then (v_event ->> 'mocked')::boolean end;
        v_elapsed := case when jsonb_typeof(v_event -> 'elapsedMs') = 'number'
                            and (v_event ->> 'elapsedMs')::numeric % 1 = 0
                            and (v_event ->> 'elapsedMs')::numeric between 0 and 9000000000000000000
                          then (v_event ->> 'elapsedMs')::numeric::bigint end;
        v_boot := case when jsonb_typeof(v_event -> 'bootCount') = 'number'
                         and (v_event ->> 'bootCount')::numeric % 1 = 0
                         and (v_event ->> 'bootCount')::numeric between -2000000000 and 2000000000
                       then (v_event ->> 'bootCount')::numeric::integer end;
        v_auto := case when jsonb_typeof(v_event -> 'autoTime') = 'boolean' then (v_event ->> 'autoTime')::boolean end;
        -- A leaving is seen only when the phone says so; never for an arrival, and never assumed.
        v_exit := case when v_kind = 'salida' then
                    case when jsonb_typeof(v_event -> 'exitObserved') = 'boolean'
                         then (v_event ->> 'exitObserved')::boolean else false end
                  end;

        -- PRESENCE_CLOCK_AHEAD_MINUTES: ahead of the server is the server's now, and the claim stays visible.
        if v_occurred > v_now + interval '10 minutes' then
          v_client := coalesce(v_client, v_occurred);
          v_occurred := v_now;
        end if;

        if v_kind is null or v_occurred is null or v_project is null or v_device is null then
          v_outcome := 'invalido';
        end if;
      end if;
    exception when data_exception then
      -- A value of this element that cannot be read: this element alone, never the batch.
      v_outcome := 'invalido';
    end;

    -- From here on, a table is read or written: whatever fails, fails the call.
    if v_outcome is null then
      -- Checked before the age, the terms and the farm, so a late retry is never refused for what changed since.
      if exists (select 1 from public.site_presence_events s where s.id = v_id) then
        v_outcome := 'repetido';
      elsif v_occurred < v_now - interval '15 days' then   -- PRESENCE_MAX_AGE_DAYS
        v_outcome := 'antiguo';
      elsif not (case when v_technician then public.has_accepted_terms(v_occurred)
                      else public.has_accepted_presence_terms(v_occurred) end) then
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
            id, user_id, user_role, project_id, kind, exit_observed, occurred_at, client_occurred_at, received_at,
            radius_m, mocked, elapsed_ms, boot_count, auto_time, device_id
          ) values (
            v_id, v_uid, v_role, v_project, v_kind, v_exit, v_occurred, v_client, clock_timestamp(),
            v_radius, v_mocked, v_elapsed, v_boot, v_auto, v_device
          )
          on conflict (id) do nothing;
          get diagnostics v_rows = row_count;
          -- Zero rows: somebody stored this id between the check and the insert.
          v_outcome := case when v_rows = 1 then 'guardado' else 'repetido' end;
        end if;
      end if;
    end if;

    return query select v_ordinal, v_id, v_outcome;
  end loop;
end;
$$;

revoke execute on function public.record_presence_events(jsonb) from public, anon;
grant execute on function public.record_presence_events(jsonb) to authenticated;

-- ─── The farms the phone watches ─────────────────────────────────────────────

-- Only for a person the record is for now, by the writer's own rule (TERMS above): a technician who
-- accepted his terms, anyone else who accepted a text that covers everyone's record. To every other role
-- of the app it answers no farm at all — an empty list, not a refusal: the points of the company's farms
-- (operating ones too, often unattended) are never handed to an account that records nothing.
-- For that person: every active farm in works or in operation that has a point (the last correction;
-- without one, Solarverso's site with the default radius, 300: `om_effective_point`), by code, at most
-- PRESENCE_MAX_FARMS. A normal account never sees a test farm and a demo account sees only those. Only
-- what the phone needs to tell when it enters one: id, code, point and radius; nothing says which farms
-- are in operation or unattended. The name only of the farms the person has a link to: the ones she
-- already reads (`projects_select`: the office every farm; her work, its terrain and a work left under 15
-- days ago; a leader her regions) and, for a technician, those of his zones and those with no region.
-- No role of the app (none, an unknown one, the robot) or anon: refused.
create function public.presence_farms()
returns table (id uuid, code text, name text, latitude double precision, longitude double precision, radius_m integer)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or not public.has_app_role() then
    raise exception 'Esta cuenta no registra ingresos.' using errcode = '42501';
  end if;
  -- The record is not for this person (yet): no farm.
  if not (case when public.is_om_technician() then public.has_accepted_terms(public.report_clock())
               else public.has_accepted_presence_terms(public.report_clock()) end) then
    return;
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
