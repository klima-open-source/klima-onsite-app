-- The server, not the phone, names a report's day, moment and place.
--
-- A resident now sends as many reports as she wants, and each is filed under
-- the moment of the day it was written in (morning, midday, afternoon) — a fact
-- the database can compute from the time of capture, so a phone with a wrong
-- clock or a cached old app cannot misfile it. The same goes for whether the
-- report was written on the site.
--
-- Only adds and replaces: `kind` and its readers stay as they are, and
-- `submit_report` keeps its signature, so the code running before the deploy
-- (which still sends `kind` and `reportDate`) keeps saving its reports — and
-- keeps finding them under the kind it sent, which is what it publishes and
-- reminds by.

create type public.report_moment as enum ('manana', 'mediodia', 'tarde');
create type public.site_status as enum ('en_obra', 'fuera_de_obra', 'sin_ubicacion');

-- ─── The moment of a time ────────────────────────────────────────────────────
-- Hours in Bogotá: before 11 is morning, before 15 midday, then afternoon.
create function public.moment_of(p_at timestamptz) returns public.report_moment
language sql stable
set search_path = ''
as $$
  select case
    when extract(hour from p_at at time zone 'America/Bogota') < 11 then 'manana'
    when extract(hour from p_at at time zone 'America/Bogota') < 15 then 'mediodia'
    else 'tarde'
  end::public.report_moment
$$;

-- ─── Whether a position is on the site ───────────────────────────────────────
-- No point, no site (an empty row or (0, 0), which is how an unfilled one
-- looks), or a fix vaguer than 2,000 m: nothing to say. Otherwise the
-- great-circle distance, and on the site when it is within 500 m — or within
-- the fix's own error, if that is larger: a phone that says "within 900 m" must
-- not be told it is away. The app's `siteCheck` follows the same distances but
-- has no 2,000 m cutoff: the stamp saved here is the one that counts.
create function public.site_status_of(
  p_lat double precision,
  p_lon double precision,
  p_accuracy_m real,
  p_site_lat double precision,
  p_site_lon double precision
) returns table (status public.site_status, distance_m integer)
language sql immutable
set search_path = ''
as $$
  with d as (
    select case
      when p_lat is null or p_lon is null
        or p_site_lat is null or p_site_lon is null
        or (p_site_lat = 0 and p_site_lon = 0)
        or p_accuracy_m > 2000
      then null
      -- `least` keeps a rounding error from pushing the root past 1: a report is never refused for it.
      else 2 * 6371000 * asin(least(1, sqrt(
        sin(radians(p_site_lat - p_lat) / 2) ^ 2
        + cos(radians(p_lat)) * cos(radians(p_site_lat)) * sin(radians(p_site_lon - p_lon) / 2) ^ 2
      )))
    end as meters
  )
  select
    case
      when d.meters is null then 'sin_ubicacion'
      when d.meters <= greatest(500, p_accuracy_m) then 'en_obra'
      else 'fuera_de_obra'
    end::public.site_status,
    round(d.meters)::integer
  from d
$$;

revoke execute on function public.moment_of(timestamptz) from public, anon;
grant execute on function public.moment_of(timestamptz) to authenticated;
revoke execute on function public.site_status_of(double precision, double precision, real, double precision, double precision)
  from public, anon;
grant execute on function public.site_status_of(double precision, double precision, real, double precision, double precision)
  to authenticated;

-- ─── What a report now carries ───────────────────────────────────────────────
alter table public.reports
  add column moment public.report_moment,
  add column site_status public.site_status not null default 'sin_ubicacion',
  add column site_distance_m integer check (site_distance_m >= 0),
  -- What the phone's clock said when the server saved something else.
  add column client_captured_at timestamptz;

update public.reports
set moment = case kind
  when 'inicio' then 'manana'
  when 'mediodia' then 'mediodia'
  else 'tarde'
end::public.report_moment;

alter table public.reports alter column moment set not null;

-- Existing reports are stamped against their project's current site.
update public.reports r
set site_status = stamped.status, site_distance_m = stamped.distance_m
from (
  select x.id, s.status, s.distance_m
  from public.reports x
  join public.projects p on p.id = x.project_id
  cross join lateral public.site_status_of(x.latitude, x.longitude, x.accuracy_m, p.site_latitude, p.site_longitude) s
) stamped
where stamped.id = r.id;

create index reports_project_date_moment_idx on public.reports (project_id, report_date, moment);
create index reports_author_date_idx on public.reports (author_id, report_date);

-- ─── Saving a report ─────────────────────────────────────────────────────────
-- Same signature and the same answer as before. What changes:
--   * the day is the capture time's day in Bogotá; `reportDate` is ignored;
--   * the moment comes from the capture time, whatever `kind` says;
--   * the old `kind` column keeps the phone's `kind` when the payload carries
--     one the database knows: the code deployed before this migration
--     publishes only a `cierre` and reminds by `kind`, so a closing recorded
--     at 14:00 must stay a `cierre` for it. Only a payload without one (the new
--     app's) gets the moment's equivalent;
--   * a capture later than the server's clock (plus 10 minutes) is saved at the
--     server's time instead of being refused, and the original is kept;
--   * the site stamp is computed here, against the project's site now.
-- A report is never refused for the phone's clock or for a missing position.
--
-- Definer rights, so that nobody inserts into `reports` by hand and the day,
-- moment and stamp cannot be written any other way. The check the insert policy
-- made is made here: the caller reports in this project.
create or replace function public.submit_report(payload jsonb) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := (payload ->> 'id')::uuid;
  v_project_id uuid := (payload ->> 'projectId')::uuid;
  v_now timestamptz := public.report_clock();
  v_claimed_at timestamptz := (payload ->> 'capturedAt')::timestamptz;
  v_captured_at timestamptz;
  v_client_captured_at timestamptz := (payload ->> 'clientCapturedAt')::timestamptz;
  v_moment public.report_moment;
  v_site_lat double precision;
  v_site_lon double precision;
  v_stamp record;
  v_author uuid;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para enviar un reporte.' using errcode = '42501';
  end if;

  -- Already saved by an earlier attempt whose answer never reached the phone.
  -- Checked first, so a late retry is never refused by the date checks below —
  -- but only for its author: nobody learns another person's report exists.
  select r.author_id into v_author from public.reports r where r.id = v_id;
  if found then
    if v_author <> auth.uid() then
      raise exception 'No puedes enviar reportes a esta obra.' using errcode = '42501';
    end if;
    return v_id;
  end if;

  if not public.can_report_in(v_project_id) then
    raise exception 'No puedes enviar reportes a esta obra.' using errcode = '42501';
  end if;

  -- A phone whose clock is ahead is not refused: it is saved at the server's time.
  if v_claimed_at > v_now + interval '10 minutes' then
    v_captured_at := v_now;
    v_client_captured_at := coalesce(v_client_captured_at, v_claimed_at);
  else
    v_captured_at := v_claimed_at;
  end if;
  -- Only recorded when it says something the saved time does not.
  if v_client_captured_at = v_captured_at then
    v_client_captured_at := null;
  end if;

  -- As long as the phone keeps unsent reports (15 days).
  if v_captured_at < v_now - interval '15 days' then
    raise exception 'El reporte es demasiado antiguo.' using errcode = '22023';
  end if;

  v_moment := public.moment_of(v_captured_at);

  select p.site_latitude, p.site_longitude into v_site_lat, v_site_lon
  from public.projects p where p.id = v_project_id;

  select s.status, s.distance_m into v_stamp
  from public.site_status_of(
    (payload #>> '{location,latitude}')::double precision,
    (payload #>> '{location,longitude}')::double precision,
    (payload #>> '{location,accuracyM}')::real,
    v_site_lat,
    v_site_lon
  ) s;

  insert into public.reports (
    id, project_id, author_id, author_name, kind, moment, report_date, captured_at, client_captured_at,
    site_status, site_distance_m, weather, safety_topic, on_track, variance_reason, notes,
    tomorrow_plan, latitude, longitude, accuracy_m, crew
  )
  values (
    v_id,
    v_project_id,
    auth.uid(),
    public.author_display_name(),
    case
      when payload ->> 'kind' = any (enum_range(null::public.report_kind)::text[])
        then (payload ->> 'kind')::public.report_kind
      else case v_moment
        when 'manana' then 'inicio'
        when 'mediodia' then 'mediodia'
        else 'cierre'
      end::public.report_kind
    end,
    v_moment,
    (v_captured_at at time zone 'America/Bogota')::date,
    v_captured_at,
    v_client_captured_at,
    v_stamp.status,
    v_stamp.distance_m,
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

revoke execute on function public.submit_report(jsonb) from public, anon;
grant execute on function public.submit_report(jsonb) to authenticated;

-- Nobody writes a report except through `submit_report`: it is what decides the
-- day, the moment and the stamp. There was never an update policy; now there is
-- no direct insert either, and an update or a delete is refused outright.
revoke insert, update, delete, truncate on public.reports from authenticated, anon;

-- The same for what a report brings with it. Activities and blockers are
-- written only by `submit_report` and `apply_report_extraction`, both definer.
-- What was left of the direct writes let a signed-in user reopen a blocker,
-- close one in someone else's name or against another project's report, and
-- add a blocker or an activity with a date and a state of their own choosing.
drop policy blockers_insert on public.blockers;
drop policy blockers_update on public.blockers;
revoke insert, update, delete, truncate on public.blockers from authenticated, anon;

drop policy report_activities_insert on public.report_activities;
revoke insert, update, delete, truncate on public.report_activities from authenticated, anon;
