-- The clean-up: what the redesign replaced, and nobody reads any more.
--
-- NOT part of the release that deploys the redesign. Applied days later, once
-- no phone runs the old app it keeps in its cache (docs/operacion.md says how
-- to tell), and in one transaction: the editor's `begin; … commit;`, or
-- `psql --single-transaction`. Until then the database keeps all of it, and
-- the code deployed works with and without it.
--
-- What goes, and what replaced it:
--   reports.kind and the type report_kind      reports.moment (20261130070000)
--   project_members, its trigger and function  project_assignments (050000)
--   project_board                              project_day_board (090000)
--   reporting_ranking                          weekly_compliance (120000)
--   pending_reminders, claim_reminders,        pending_moment_reminders,
--   release_reminders and reminders_sent       claim_reminder_slots, … (110000)
--   send_notice                                post_notice (100000)
--   is_recent_report_of_author                 is_open_report_of_author (040000)
--   reports_project_date_idx                   reports_project_date_moment_idx (070000)
--
-- Nothing else reads them: the policies that used is_recent_report_of_author
-- were moved to is_open_report_of_author (report_media_insert, 040000) or
-- dropped (report_activities_insert, 070000), notice_audience reads the
-- assignments since 100000, and is_project_member since 050000. In order:
-- first what writes `kind`, then the functions that read what goes, then the
-- tables, then the column and its type — so that, even applied statement by
-- statement and stopped half-way, every step leaves reports going in.

-- ─── Saving a report, one last time ──────────────────────────────────────────
-- The old column stops being required first: from here on nothing has to fill it.
alter table public.reports alter column kind drop not null;

-- As before, minus the old column: same signature, same answer, and a payload
-- from the old app — with `kind` and `reportDate` — is saved like any other.
-- Neither is read, so no value of theirs can refuse a report. Replaced before
-- the column goes, so no instant is left in which it writes a column that is gone.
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
    id, project_id, author_id, author_name, moment, report_date, captured_at, client_captured_at,
    site_status, site_distance_m, weather, safety_topic, on_track, variance_reason, notes,
    tomorrow_plan, latitude, longitude, accuracy_m, crew
  )
  values (
    v_id,
    v_project_id,
    auth.uid(),
    public.author_display_name(),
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

-- ─── What read what goes ─────────────────────────────────────────────────────
drop function public.reporting_ranking(date);
drop function public.project_board(date);
drop function public.pending_reminders(date, public.report_kind);
drop function public.claim_reminders(date, public.report_kind, uuid[]);
drop function public.release_reminders(date, public.report_kind, uuid[]);
drop function public.send_notice(text, uuid[]);
drop function public.is_recent_report_of_author(uuid);

-- ─── The reminders already sent, by kind ─────────────────────────────────────
drop table public.reminders_sent;

-- ─── project_members ─────────────────────────────────────────────────────────
-- The trigger first: left behind, it would fail every assignment once its table is gone.
drop trigger project_assignments_sync_membership on public.project_assignments;
drop function public.sync_project_membership();
drop table public.project_members;

-- ─── kind ────────────────────────────────────────────────────────────────────
drop index public.reports_project_date_idx;
alter table public.reports drop column kind;
drop type public.report_kind;
