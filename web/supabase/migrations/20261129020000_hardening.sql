-- Hardening after the security review of 2026-11-29.
--
-- The app is not the only way in: anyone with an account can call the
-- database's API directly with their own session. So every rule the app
-- enforces must also hold here.

-- ─── Who wrote a report is the database's word, not the request's ────────────
-- The name comes from app_metadata, which only an admin can write. Names held
-- in user_metadata — editable by the user themselves — are copied over once.
update auth.users
set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('name', raw_user_meta_data ->> 'name')
where coalesce(raw_user_meta_data ->> 'name', '') <> ''
  and coalesce(raw_app_meta_data ->> 'name', '') = '';

create function public.author_display_name() returns text
language sql stable
set search_path = ''
as $$
  select coalesce(
    nullif(auth.jwt() -> 'app_metadata' ->> 'name', ''),
    -- The part before the @: never the whole address, which would end up in Discord.
    nullif(split_part(auth.jwt() ->> 'email', '@', 1), ''),
    'Residente'
  )
$$;

-- ─── Limits the form already has, now also in the database ───────────────────
alter table public.reports
  add constraint reports_author_name_length check (char_length(author_name) <= 120),
  add constraint reports_safety_topic_length check (char_length(safety_topic) <= 200),
  add constraint reports_notes_length check (char_length(notes) <= 2000),
  add constraint reports_tomorrow_plan_size check (cardinality(tomorrow_plan) <= 30),
  add constraint reports_crew_size check (jsonb_array_length(crew) <= 40);

alter table public.report_activities
  add constraint report_activities_company_length check (char_length(company) <= 80);

alter table public.blockers
  add constraint blockers_owner_length check (char_length(owner) <= 80);

-- ─── The clock reports are checked against ───────────────────────────────────
-- Normally `now()`. The access tests pin it with `set klima.test_now`, so they
-- keep passing on any date; the API offers no way to set it.
create function public.report_clock() returns timestamptz
language sql stable
set search_path = ''
as $$
  select coalesce(nullif(current_setting('klima.test_now', true), '')::timestamptz, now())
$$;

-- ─── Saving a report ─────────────────────────────────────────────────────────
-- Same as before, minus the author name parameter, plus checks on the dates a
-- phone can claim: the ranking rewards punctuality, so the clock it reads must
-- be plausible.
drop function public.submit_report(jsonb, text);

create function public.submit_report(payload jsonb) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid := (payload ->> 'id')::uuid;
  v_project_id uuid := (payload ->> 'projectId')::uuid;
  v_report_date date := (payload ->> 'reportDate')::date;
  v_captured_at timestamptz := (payload ->> 'capturedAt')::timestamptz;
  v_now timestamptz := public.report_clock();
begin
  -- Already saved by an earlier attempt whose answer never reached the phone.
  -- Checked first, so a late retry is never refused by the date checks below.
  if exists (select 1 from public.reports r where r.id = v_id) then
    return v_id;
  end if;

  if v_captured_at > v_now + interval '10 minutes' then
    raise exception 'El reporte trae una hora futura.' using errcode = '22023';
  end if;
  -- As long as the phone keeps unsent reports (14 days).
  if v_captured_at < v_now - interval '15 days' then
    raise exception 'El reporte es demasiado antiguo.' using errcode = '22023';
  end if;
  if v_report_date <> (v_captured_at at time zone 'America/Bogota')::date then
    raise exception 'La fecha del reporte no coincide con la hora en que se escribió.' using errcode = '22023';
  end if;

  insert into public.reports (
    id, project_id, author_name, kind, report_date, captured_at, weather, safety_topic,
    on_track, variance_reason, notes, tomorrow_plan, latitude, longitude, accuracy_m, crew
  )
  values (
    v_id,
    v_project_id,
    public.author_display_name(),
    (payload ->> 'kind')::public.report_kind,
    v_report_date,
    v_captured_at,
    (payload ->> 'weather')::public.weather,
    payload ->> 'safetyTopic',
    (payload ->> 'onTrack')::boolean,
    (payload ->> 'varianceReason')::public.variance_reason,
    payload ->> 'notes',
    coalesce(
      (select array_agg(item order by ord)
       from jsonb_array_elements_text(payload -> 'tomorrowPlan') with ordinality as t (item, ord)),
      '{}'
    ),
    (payload #>> '{location,latitude}')::double precision,
    (payload #>> '{location,longitude}')::double precision,
    (payload #>> '{location,accuracyM}')::real,
    coalesce(payload -> 'crew', '[]'::jsonb)
  )
  -- A concurrent retry that won the race: same report, nothing more to do.
  on conflict (id) do nothing;

  if not found then
    return v_id;
  end if;

  insert into public.report_activities (
    report_id, position, description, company, status, planned, progress_pct, variance_reason, edt
  )
  select
    v_id,
    ord,
    item ->> 'description',
    coalesce(item ->> 'company', ''),
    (item ->> 'status')::public.activity_status,
    (item ->> 'planned')::boolean,
    (item ->> 'progressPct')::smallint,
    (item ->> 'varianceReason')::public.variance_reason,
    nullif(item ->> 'edt', '')
  from jsonb_array_elements(coalesce(payload -> 'activities', '[]'::jsonb))
    with ordinality as t (item, ord);

  insert into public.blockers (id, project_id, description, category, owner, due_date, opened_report_id)
  select
    (item ->> 'id')::uuid,
    v_project_id,
    item ->> 'description',
    (item ->> 'category')::public.variance_reason,
    nullif(item ->> 'owner', ''),
    (item ->> 'dueDate')::date,
    v_id
  from jsonb_array_elements(coalesce(payload -> 'newBlockers', '[]'::jsonb)) as t (item)
  on conflict (id) do nothing;

  update public.blockers
  set status = 'cerrado', closed_at = now(), closed_by = auth.uid(), closed_report_id = v_id
  where project_id = v_project_id
    and status = 'abierto'
    and id in (
      select value::uuid
      from jsonb_array_elements_text(coalesce(payload -> 'closedBlockerIds', '[]'::jsonb))
    );

  return v_id;
end;
$$;

-- ─── Blockers: members may close them, not rewrite them ──────────────────────
revoke update on public.blockers from authenticated;
grant update (status, closed_at, closed_by, closed_report_id) on public.blockers to authenticated;

-- ─── A report's parts are added when it is sent, not afterwards ──────────────
-- Activities go in with the report itself; photos follow within the same sync.
-- A day later the report is a record and gains nothing — which also keeps a
-- photo from being attached to an old day to earn ranking points.
create function public.is_recent_report_of_author(p_report_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1 from public.reports r
    where r.id = p_report_id
      and r.author_id = auth.uid()
      and r.created_at > public.report_clock() - interval '1 day'
  )
$$;

drop policy report_activities_insert on public.report_activities;
create policy report_activities_insert on public.report_activities for insert to authenticated
  with check (public.is_recent_report_of_author(report_id));

drop policy report_media_insert on public.report_media;
create policy report_media_insert on public.report_media for insert to authenticated
  with check (
    public.is_recent_report_of_author(report_id)
    -- The file must sit in this report's own folder.
    and storage_path like (
      select r.project_id::text || '/' || r.id::text || '/%'
      from public.reports r where r.id = report_id
    )
  );

-- ─── Indexes for what the ranking and the board read ─────────────────────────
create index blockers_opened_report_id_idx on public.blockers (opened_report_id);
create index blockers_opened_by_idx on public.blockers (opened_by);
create index reports_report_date_idx on public.reports (report_date);
