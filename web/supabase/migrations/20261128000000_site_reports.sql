-- Site reports: what residents send three times a day, and the blockers they raise.
--
-- Roles are not a table. A user's role lives in `app_metadata.role` of their
-- Supabase Auth record, which only the service role can write — so it arrives
-- inside the signed JWT and a user cannot grant themselves one.
--
-- Reports are a record of what happened on site: once saved they cannot be
-- edited or deleted by anyone through the API. There are deliberately no update
-- or delete policies on them; without a policy, nobody gets through.

create type public.report_kind as enum ('inicio', 'mediodia', 'cierre');
create type public.weather as enum ('soleado', 'nublado', 'lluvia', 'tormenta');
create type public.activity_status as enum ('planeada', 'hecha', 'parcial', 'no_hecha');
create type public.variance_reason as enum (
  'clima', 'materiales', 'personal', 'maquinaria', 'pagos',
  'diseno', 'tramites', 'seguridad', 'predio', 'otro'
);
create type public.media_kind as enum ('foto', 'audio');
create type public.blocker_status as enum ('abierto', 'cerrado');

-- ─── Who is asking ───────────────────────────────────────────────────────────

create function public.jwt_role() returns text
language sql stable
set search_path = ''
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '')
$$;

-- Coordinators and admins see every project; residents only their own.
create function public.is_supervisor() returns boolean
language sql stable
set search_path = ''
as $$
  select public.jwt_role() in ('admin', 'coordinador')
$$;

create function public.is_admin() returns boolean
language sql stable
set search_path = ''
as $$
  select public.jwt_role() = 'admin'
$$;

-- ─── Projects and who works on them ──────────────────────────────────────────

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  -- The project's thread in the Discord forum. Text: a snowflake does not fit a JS number.
  discord_thread_id text check (discord_thread_id ~ '^[0-9]+$'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

create index project_members_user_id_idx on public.project_members (user_id);

create function public.is_project_member(p_project_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1 from public.project_members m
    where m.project_id = p_project_id and m.user_id = auth.uid()
  )
$$;

alter table public.projects enable row level security;
alter table public.project_members enable row level security;

create policy projects_select on public.projects for select to authenticated
  using (public.is_supervisor() or public.is_project_member(id));
create policy projects_insert on public.projects for insert to authenticated
  with check (public.is_admin());
create policy projects_update on public.projects for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy projects_delete on public.projects for delete to authenticated
  using (public.is_admin());

create policy project_members_select on public.project_members for select to authenticated
  using (user_id = auth.uid() or public.is_supervisor());
create policy project_members_insert on public.project_members for insert to authenticated
  with check (public.is_admin());
create policy project_members_delete on public.project_members for delete to authenticated
  using (public.is_admin());

-- ─── Reports ─────────────────────────────────────────────────────────────────

create table public.reports (
  -- Minted on the phone, so a report sent twice over a bad connection is saved once.
  id uuid primary key,
  project_id uuid not null references public.projects (id),
  author_id uuid not null default auth.uid() references auth.users (id),
  author_name text not null,
  kind public.report_kind not null,
  -- The resident's calendar day, not the server's.
  report_date date not null,
  captured_at timestamptz not null,
  weather public.weather,
  safety_topic text,
  on_track boolean,
  variance_reason public.variance_reason,
  notes text,
  tomorrow_plan text[] not null default '{}',
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  accuracy_m real check (accuracy_m >= 0),
  -- [{ company, role, count }]. Headcount is read whole and never queried by field.
  crew jsonb not null default '[]'::jsonb check (jsonb_typeof(crew) = 'array'),
  discord_message_id text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  check ((latitude is null) = (longitude is null))
);

create index reports_project_date_idx on public.reports (project_id, report_date, kind);
create index reports_author_id_idx on public.reports (author_id);

create table public.report_activities (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports (id) on delete cascade,
  position integer not null,
  description text not null check (length(description) between 1 and 200),
  company text not null default '',
  status public.activity_status not null,
  -- Committed to in the morning. Only these count towards plan completion.
  planned boolean not null,
  progress_pct smallint check (progress_pct between 0 and 100),
  variance_reason public.variance_reason,
  unique (report_id, position)
);

create table public.report_media (
  id uuid primary key,
  report_id uuid not null references public.reports (id) on delete cascade,
  kind public.media_kind not null,
  storage_path text not null unique,
  mime text not null,
  -- Set once the file has been posted to Discord, so a retry skips it.
  discord_message_id text,
  created_at timestamptz not null default now()
);

create index report_media_report_id_idx on public.report_media (report_id);

alter table public.reports enable row level security;
alter table public.report_activities enable row level security;
alter table public.report_media enable row level security;

create policy reports_select on public.reports for select to authenticated
  using (public.is_supervisor() or public.is_project_member(project_id));
create policy reports_insert on public.reports for insert to authenticated
  with check (author_id = auth.uid() and public.is_project_member(project_id));

create function public.is_report_author(p_report_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1 from public.reports r
    where r.id = p_report_id and r.author_id = auth.uid()
  )
$$;

-- Visibility of the parts follows the report: the subquery runs under the
-- caller's own policies, so it only finds reports they may already read.
create policy report_activities_select on public.report_activities for select to authenticated
  using (exists (select 1 from public.reports r where r.id = report_id));
create policy report_activities_insert on public.report_activities for insert to authenticated
  with check (public.is_report_author(report_id));

create policy report_media_select on public.report_media for select to authenticated
  using (exists (select 1 from public.reports r where r.id = report_id));
create policy report_media_insert on public.report_media for insert to authenticated
  with check (public.is_report_author(report_id));

-- ─── Blockers ────────────────────────────────────────────────────────────────
-- What is stopping the work. Each one stays open, and keeps showing up in every
-- report, until someone closes it.

create table public.blockers (
  id uuid primary key,
  project_id uuid not null references public.projects (id),
  description text not null check (length(description) between 1 and 300),
  category public.variance_reason not null,
  owner text,
  due_date date,
  status public.blocker_status not null default 'abierto',
  opened_by uuid not null default auth.uid() references auth.users (id),
  opened_report_id uuid references public.reports (id),
  closed_by uuid references auth.users (id),
  closed_report_id uuid references public.reports (id),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'cerrado') = (closed_at is not null))
);

create index blockers_project_status_idx on public.blockers (project_id, status);
create index blockers_closed_report_id_idx on public.blockers (closed_report_id);

alter table public.blockers enable row level security;

create policy blockers_select on public.blockers for select to authenticated
  using (public.is_supervisor() or public.is_project_member(project_id));
create policy blockers_insert on public.blockers for insert to authenticated
  with check (opened_by = auth.uid() and public.is_project_member(project_id));
create policy blockers_update on public.blockers for update to authenticated
  using (public.is_supervisor() or public.is_project_member(project_id))
  with check (public.is_supervisor() or public.is_project_member(project_id));

-- ─── Saving a report ─────────────────────────────────────────────────────────
-- One call, one transaction: a report never exists without its activities, and
-- the blockers it opens or closes change with it or not at all. Runs with the
-- caller's rights, so every row still passes the policies above.
--
-- `payload` is the report as the app validated it (camelCase keys).

create function public.submit_report(payload jsonb, p_author_name text) returns uuid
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
    report_id, position, description, company, status, planned, progress_pct, variance_reason
  )
  select
    v_id,
    ord,
    item ->> 'description',
    coalesce(item ->> 'company', ''),
    (item ->> 'status')::public.activity_status,
    (item ->> 'planned')::boolean,
    (item ->> 'progressPct')::smallint,
    (item ->> 'varianceReason')::public.variance_reason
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

-- The one change a saved report accepts: recording that its text reached Discord.
-- Definer rights because reports have no update policy on purpose; the function
-- is the whole of what may change, and only for the report's own author.
create function public.mark_report_published(p_report_id uuid, p_message_id text) returns void
language sql
security definer
set search_path = ''
as $$
  update public.reports
  set discord_message_id = p_message_id, published_at = now()
  where id = p_report_id
    and author_id = auth.uid()
    and discord_message_id is null
$$;

revoke execute on function public.mark_report_published(uuid, text) from public, anon;
grant execute on function public.mark_report_published(uuid, text) to authenticated;

-- The same, for one photo or voice note of the caller's own report.
create function public.mark_media_published(p_media_id uuid, p_message_id text) returns void
language sql
security definer
set search_path = ''
as $$
  update public.report_media m
  set discord_message_id = p_message_id
  where m.id = p_media_id
    and m.discord_message_id is null
    and exists (
      select 1 from public.reports r
      where r.id = m.report_id and r.author_id = auth.uid()
    )
$$;

revoke execute on function public.mark_media_published(uuid, text) from public, anon;
grant execute on function public.mark_media_published(uuid, text) to authenticated;

-- ─── The supervisors' board ──────────────────────────────────────────────────
-- One row per active project the caller can see: which of the day's three
-- reports arrived, and how much of the week's plan was kept. Aggregated here so
-- the app never pulls a week of reports to count them.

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
  residents bigint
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
    (select count(*) from public.project_members m where m.project_id = p.id)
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

-- ─── Photos and voice notes ──────────────────────────────────────────────────
-- Private bucket. Files live at <project_id>/<report_id>/<media_id>.<ext>, so
-- the first folder is what the policies check membership against.

insert into storage.buckets (id, name, public)
values ('report-media', 'report-media', false)
on conflict (id) do nothing;

create policy report_media_objects_select on storage.objects for select to authenticated
  using (
    bucket_id = 'report-media'
    and (
      public.is_supervisor()
      or public.is_project_member(((storage.foldername(name))[1])::uuid)
    )
  );

create policy report_media_objects_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'report-media'
    and public.is_project_member(((storage.foldername(name))[1])::uuid)
  );
