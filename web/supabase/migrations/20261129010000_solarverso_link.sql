-- Links the app to Solarverso (Sun Factory), the platform that holds each
-- project's schedule, supplies and procedures.

-- The project's id in Solarverso. Matched by the Discord thread both systems
-- store, so the link is exact; projects without a thread are linked by hand.
alter table public.projects add column solarverso_id integer unique;

-- The schedule item (EDT, e.g. '7.1.3' for "Cerramiento perimetral") an activity
-- belongs to, when the resident picked one. It is what lets a day's work be
-- compared with the schedule instead of read as free text.
alter table public.report_activities
  add column edt text check (edt ~ '^[0-9]+(\.[0-9]+)*$' and length(edt) <= 20);

create or replace function public.submit_report(payload jsonb, p_author_name text) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid := (payload ->> 'id')::uuid;
  v_project_id uuid := (payload ->> 'projectId')::uuid;
  v_inserted integer;
begin
  insert into public.reports (
    id, project_id, author_name, kind, report_date, captured_at, weather, safety_topic,
    on_track, variance_reason, notes, tomorrow_plan, latitude, longitude, accuracy_m, crew
  )
  values (
    v_id,
    v_project_id,
    p_author_name,
    (payload ->> 'kind')::public.report_kind,
    (payload ->> 'reportDate')::date,
    (payload ->> 'capturedAt')::timestamptz,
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
  on conflict (id) do nothing;

  get diagnostics v_inserted = row_count;
  -- Already saved by an earlier attempt whose answer never reached the phone.
  if v_inserted = 0 then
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

-- The board gains the last day anyone reported and the Solarverso link. Its
-- return type changes, which Postgres only allows by recreating it.
drop function public.project_board(date);

create function public.project_board(p_date date)
returns table (
  project_id uuid,
  code text,
  name text,
  inicio_by text,
  mediodia_by text,
  cierre_by text,
  on_track boolean,
  week_planned bigint,
  week_done bigint,
  open_blockers bigint,
  -- How many residents are assigned. A project with none is not expected to report.
  residents bigint,
  -- The last day with any report up to p_date, or null when there has been none.
  last_report_date date,
  solarverso_id integer
)
language sql stable
set search_path = ''
as $$
  select
    p.id,
    p.code,
    p.name,
    (select r.author_name from public.reports r
      where r.project_id = p.id and r.report_date = p_date and r.kind = 'inicio'
      order by r.captured_at desc limit 1),
    (select r.author_name from public.reports r
      where r.project_id = p.id and r.report_date = p_date and r.kind = 'mediodia'
      order by r.captured_at desc limit 1),
    (select r.author_name from public.reports r
      where r.project_id = p.id and r.report_date = p_date and r.kind = 'cierre'
      order by r.captured_at desc limit 1),
    (select r.on_track from public.reports r
      where r.project_id = p.id and r.report_date = p_date and r.kind = 'mediodia'
      order by r.captured_at desc limit 1),
    coalesce(w.planned, 0),
    coalesce(w.done, 0),
    (select count(*) from public.blockers b
      where b.project_id = p.id and b.status = 'abierto'),
    (select count(*) from public.project_members m where m.project_id = p.id),
    (select max(r.report_date) from public.reports r
      where r.project_id = p.id and r.report_date <= p_date),
    p.solarverso_id
  from public.projects p
  left join lateral (
    select
      count(*) as planned,
      count(*) filter (where a.status = 'hecha') as done
    from public.reports r
    join public.report_activities a on a.report_id = r.id
    where r.project_id = p.id
      and r.kind = 'cierre'
      and a.planned
      and r.report_date between date_trunc('week', p_date)::date and p_date
  ) w on true
  where p.active
  order by p.code
$$;
