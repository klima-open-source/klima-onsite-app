-- The voice report: what Claude extracts from a resident's voice notes, photos
-- and typed text; where each photo and voice note was captured; and where
-- residents are each time they open the app.
--
-- The extraction is saved by the server with the resident's own session, never
-- the service role. Reports still have no update policy (they are a record):
-- the functions below are the whole of what may change in one afterwards, only
-- for its author and only while it is new.

-- ─── Where each site is ──────────────────────────────────────────────────────
-- Taken from Solarverso. What "on site" is measured against.
alter table public.projects
  add column site_latitude double precision check (site_latitude between -90 and 90),
  add column site_longitude double precision check (site_longitude between -180 and 180),
  add constraint projects_site_location_check check ((site_latitude is null) = (site_longitude is null));

-- ─── What a voice report adds to a report ────────────────────────────────────
alter table public.reports
  -- What the resident typed instead of speaking, when they chose to.
  add column resident_text text check (char_length(resident_text) <= 4000),
  -- Read whole and never queried by field, like crew:
  -- [{ company, who, count, reason }]
  add column absences jsonb not null default '[]'::jsonb check (jsonb_typeof(absences) = 'array'),
  -- [{ company, description }]
  add column contractor_issues jsonb not null default '[]'::jsonb
    check (jsonb_typeof(contractor_issues) = 'array'),
  -- [{ company, who, people, hours, reason }]
  add column overtime jsonb not null default '[]'::jsonb check (jsonb_typeof(overtime) = 'array'),
  -- When an extraction was last saved; null while the report has none.
  add column extracted_at timestamptz,
  -- How many reviews it had and how long the last one took: the target is under 10 s.
  add column review_count integer not null default 0,
  add column last_review_ms integer check (last_review_ms >= 0),
  -- The last review could not finish. What an earlier one saved, if any, is kept.
  add column extraction_failed boolean not null default false,
  add constraint reports_absences_size check (jsonb_array_length(absences) <= 40),
  add constraint reports_contractor_issues_size check (jsonb_array_length(contractor_issues) <= 40),
  add constraint reports_overtime_size check (jsonb_array_length(overtime) <= 40);

-- ─── Where each photo and voice note was captured ────────────────────────────
-- The best reading taken while each file was being captured. The report itself
-- keeps a single location (the first voice note's), so this is where the rest live.
alter table public.report_media
  add column latitude double precision check (latitude between -90 and 90),
  add column longitude double precision check (longitude between -180 and 180),
  add column accuracy_m real check (accuracy_m >= 0),
  add constraint report_media_location_check check ((latitude is null) = (longitude is null));

-- ─── Where residents are when they open the app ──────────────────────────────
-- One row each time the app is opened or brought back (at most every 10
-- minutes), so the board can tell when someone was first seen on site.
--
-- The API cannot write here: rows go in only through record_location_pings,
-- which takes who and their name from the session. Nobody can put a row in
-- someone else's name, nor move one afterwards.
create table public.location_pings (
  -- Minted on the phone, so a ping sent twice over a bad connection is saved once.
  id uuid primary key,
  user_id uuid not null references auth.users (id),
  -- As the user was named when it was sent, so the board never reads auth.users.
  user_name text not null,
  captured_at timestamptz not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m real not null check (accuracy_m >= 0),
  created_at timestamptz not null default now()
);

create index location_pings_user_id_captured_at_idx on public.location_pings (user_id, captured_at);
-- The board reads everyone's pings of one day.
create index location_pings_captured_at_idx on public.location_pings (captured_at);

alter table public.location_pings enable row level security;

create policy location_pings_select on public.location_pings for select to authenticated
  using (user_id = auth.uid() or public.is_supervisor());
-- No insert, update or delete policy, and no grant to fall back on either.
revoke insert, update, delete on public.location_pings from authenticated, anon;

-- Saves the pings the phone was holding. A ping with a time the phone could not
-- plausibly hold (from the future, or older than its 14 days of unsent data) is
-- dropped, not refused, so one bad clock reading never blocks the rest.
-- `p_pings` items have the keys `id`, `capturedAt`, `latitude`, `longitude` and
-- `accuracyM`; anything else in them is ignored.
create function public.record_location_pings(p_pings jsonb) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := public.report_clock();
  v_inserted integer;
begin
  if jsonb_array_length(p_pings) > 50 then
    raise exception 'Demasiadas ubicaciones en un solo envío.' using errcode = '22023';
  end if;

  insert into public.location_pings (id, user_id, user_name, captured_at, latitude, longitude, accuracy_m)
  select
    (item ->> 'id')::uuid,
    auth.uid(),
    public.author_display_name(),
    (item ->> 'capturedAt')::timestamptz,
    (item ->> 'latitude')::double precision,
    (item ->> 'longitude')::double precision,
    (item ->> 'accuracyM')::real
  from jsonb_array_elements(p_pings) as t (item)
  where (item ->> 'capturedAt')::timestamptz <= v_now + interval '10 minutes'
    and (item ->> 'capturedAt')::timestamptz >= v_now - interval '15 days'
  -- Already saved by an earlier attempt whose answer never reached the phone.
  on conflict (id) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke execute on function public.record_location_pings(jsonb) from public, anon;
grant execute on function public.record_location_pings(jsonb) to authenticated;

-- ─── Changing a report after it was sent ─────────────────────────────────────
-- What every change below starts with: the caller wrote the report, and it is
-- still new (the same rule that lets photos be attached to it). Locks the
-- report, so two reviews of it run one after the other instead of mixing their
-- activities. Returns the report's project.
create function public.lock_recent_report_of_author(p_report_id uuid) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_project_id uuid;
begin
  if not public.is_recent_report_of_author(p_report_id) then
    raise exception 'Solo quien escribió el reporte puede cambiarlo, y solo el mismo día.'
      using errcode = '42501';
  end if;

  select r.project_id into v_project_id
  from public.reports r
  where r.id = p_report_id
  for update;

  return v_project_id;
end;
$$;

-- Called only from the definer functions below, never from the API.
revoke execute on function public.lock_recent_report_of_author(uuid) from public, anon, authenticated;

-- What the resident typed instead of speaking. Apart from the report itself,
-- because it can be written after the report reached the server.
create function public.save_resident_text(p_report_id uuid, p_text text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_recent_report_of_author(p_report_id);

  update public.reports
  set resident_text = nullif(trim(p_text), '')
  where id = p_report_id;
end;
$$;

revoke execute on function public.save_resident_text(uuid, text) from public, anon;
grant execute on function public.save_resident_text(uuid, text) to authenticated;

-- Saves what Claude extracted from the report, replacing whatever an earlier
-- review of it saved: each review hears everything captured so far, so its
-- answer is the whole report.
--
-- `p_extraction` has the camelCase keys `submit_report` takes for the same
-- data, plus `absences`, `contractorIssues` and `overtime`.
create function public.apply_report_extraction(p_report_id uuid, p_extraction jsonb, p_review_ms integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_id uuid;
begin
  v_project_id := public.lock_recent_report_of_author(p_report_id);

  update public.reports
  set
    weather = (p_extraction ->> 'weather')::public.weather,
    safety_topic = p_extraction ->> 'safetyTopic',
    notes = p_extraction ->> 'notes',
    tomorrow_plan = coalesce(
      (select array_agg(item order by ord)
       from jsonb_array_elements_text(p_extraction -> 'tomorrowPlan') with ordinality as t (item, ord)),
      '{}'
    ),
    crew = coalesce(p_extraction -> 'crew', '[]'::jsonb),
    absences = coalesce(p_extraction -> 'absences', '[]'::jsonb),
    contractor_issues = coalesce(p_extraction -> 'contractorIssues', '[]'::jsonb),
    overtime = coalesce(p_extraction -> 'overtime', '[]'::jsonb),
    extracted_at = now(),
    review_count = review_count + 1,
    last_review_ms = p_review_ms,
    extraction_failed = false
  where id = p_report_id;

  delete from public.report_activities where report_id = p_report_id;

  insert into public.report_activities (
    report_id, position, description, company, status, planned, progress_pct, variance_reason, edt
  )
  select
    p_report_id,
    ord,
    item ->> 'description',
    coalesce(item ->> 'company', ''),
    (item ->> 'status')::public.activity_status,
    (item ->> 'planned')::boolean,
    (item ->> 'progressPct')::smallint,
    (item ->> 'varianceReason')::public.variance_reason,
    nullif(item ->> 'edt', '')
  from jsonb_array_elements(coalesce(p_extraction -> 'activities', '[]'::jsonb))
    with ordinality as t (item, ord);

  -- The blockers an earlier review of this report opened, unless someone has
  -- closed them meanwhile. Only the author's own: a blocker someone else
  -- pinned on this report is not the review's to remove.
  delete from public.blockers
  where opened_report_id = p_report_id
    and opened_by = auth.uid()
    and status = 'abierto';

  insert into public.blockers (
    id, project_id, description, category, owner, due_date, opened_by, opened_report_id
  )
  select
    (item ->> 'id')::uuid,
    v_project_id,
    item ->> 'description',
    (item ->> 'category')::public.variance_reason,
    nullif(item ->> 'owner', ''),
    (item ->> 'dueDate')::date,
    auth.uid(),
    p_report_id
  from jsonb_array_elements(coalesce(p_extraction -> 'newBlockers', '[]'::jsonb)) as t (item)
  on conflict (id) do nothing;

  -- Open blockers of the report's own project only. Nothing here reopens one:
  -- a closing that a later review no longer mentions stays done.
  update public.blockers
  set status = 'cerrado', closed_at = now(), closed_by = auth.uid(), closed_report_id = p_report_id
  where project_id = v_project_id
    and status = 'abierto'
    and id in (
      select value::uuid
      from jsonb_array_elements_text(coalesce(p_extraction -> 'closedBlockerIds', '[]'::jsonb))
    );
end;
$$;

revoke execute on function public.apply_report_extraction(uuid, jsonb, integer) from public, anon;
grant execute on function public.apply_report_extraction(uuid, jsonb, integer) to authenticated;

-- A review that could not finish. Counted and timed like any other; what an
-- earlier review saved is kept.
create function public.record_review_failure(p_report_id uuid, p_review_ms integer) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_recent_report_of_author(p_report_id);

  update public.reports
  set review_count = review_count + 1, last_review_ms = p_review_ms, extraction_failed = true
  where id = p_report_id;
end;
$$;

revoke execute on function public.record_review_failure(uuid, integer) from public, anon;
grant execute on function public.record_review_failure(uuid, integer) to authenticated;
