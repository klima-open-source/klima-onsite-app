-- Projects that share a piece of land report together.
--
-- Many projects sit side by side on one terrain — three minigranjas, each a
-- project with its own Discord thread — and one resident covers them all. She
-- records one report per moment for the terrain, filed as before under the
-- project she is assigned to, and it goes out in the thread of each project of
-- the terrain. The board shows the terrain as one row.
--
-- The smallest model that does it: `projects.site_group`, the same value on the
-- projects of one terrain; a project alone is a terrain of one. Assignments do
-- not change. Whoever is assigned to a project covers its terrain — reads all
-- of it and publishes to all of it — and writes, as before, only in the project
-- she is given (and in the one she left, for 15 days).
--
-- Only adds, or replaces keeping the signature: the code deployed before it
-- keeps working. `project_day_board` and `choosable_projects` gain a column at
-- the end, and `project_day_reports` a key, which that code reads past; the
-- day's reports, a notice's people and what a resident reads widen to the
-- terrain. Apply it in one transaction.

-- ─── Stored files, read by terrain ───────────────────────────────────────────
-- First, before anything locks projects: altering a policy on storage.objects
-- waits for whatever is reading files, and nothing else may wait behind it.
-- Whoever covers a project reads its terrain's files (is_project_member, which
-- learns about terrains below, in this same transaction). Altered in place: no
-- instant without a policy.
alter policy report_media_objects_select on storage.objects
  using (
    bucket_id = 'report-media'
    and (
      public.is_supervisor()
      or public.can_report_in(((storage.foldername(name))[1])::uuid)
      or public.is_project_member(((storage.foldername(name))[1])::uuid)
      or public.leads_project(((storage.foldername(name))[1])::uuid)
    )
  );

-- ─── Which terrain a project is on ───────────────────────────────────────────

-- A fresh value per row: every project starts as a terrain of its own.
alter table public.projects add column site_group uuid not null default gen_random_uuid();
create index projects_site_group_idx on public.projects (site_group);

-- ─── What there was: projects on shared land ─────────────────────────────────
-- Running projects, not test ones, whose sites coincide to two decimals (about
-- a kilometre) are on one piece of land. They are one terrain only where the
-- evidence says the same people cover them: two minigranjas side by side may
-- belong to different investors and have different residents, and a report of
-- one must never reach the other's thread. Who covers a project is whoever the
-- assignments name for it: in force, or carried over by the assignments
-- migration (no `assigned_by`, no `ended_by`) — the people who had it.
--
-- Within each piece of land:
--   * projects covered by the same people are one terrain;
--   * a project nobody covers joins them when the land has one set of people
--     and no other; with two or more sets it stays alone, as it cannot be told
--     whose it is;
--   * where nobody covers any of them, they are one terrain.
-- A site left empty, or at (0, 0) — which is how an unfilled one looks — is no
-- site. An admin corrects any of it with set_site_group, below.
with placed as (
  select
    p.id,
    round(p.site_latitude::numeric, 2) as latitude,
    round(p.site_longitude::numeric, 2) as longitude,
    coalesce((
      select array_agg(distinct a.user_id order by a.user_id)
      from public.project_assignments a
      where a.project_id = p.id
        and (a.ended_at is null or (a.assigned_by is null and a.ended_by is null))
    ), '{}') as people
  from public.projects p
  where p.active
    and not p.is_test
    and p.site_latitude is not null
    and not (p.site_latitude = 0 and p.site_longitude = 0)
),
land as (
  select latitude, longitude, count(distinct people) filter (where cardinality(people) > 0) as sets
  from placed
  group by latitude, longitude
),
-- What makes a terrain within its land: the people, all of the land when it
-- has at most one set, the project itself when it stays alone.
keyed as (
  select
    pl.id,
    pl.latitude,
    pl.longitude,
    case
      when l.sets <= 1 then '{}'::uuid[]
      when cardinality(pl.people) > 0 then pl.people
      else array[pl.id]
    end as key
  from placed pl
  join land l using (latitude, longitude)
),
terrains as (
  select latitude, longitude, key, gen_random_uuid() as site_group
  from keyed
  group by latitude, longitude, key
  having count(*) > 1
)
update public.projects p
set site_group = t.site_group
from keyed k
join terrains t using (latitude, longitude, key)
where p.id = k.id;

-- ─── The terrain of a project ────────────────────────────────────────────────

-- The projects of `p_project_id`'s terrain, itself included: the running ones,
-- not tests, that share its site_group. A test project, or one no longer
-- running, is a terrain of its own: a test report never reaches a real thread.
-- The one definition of a terrain: everything below asks this.
--
-- Answers whoever may know: who reads every project, the leader of its region,
-- and whoever has ever had a project of that terrain — which is how a person's
-- reading, a late report and «¿Cuál es tu obra?» find it. Anyone else is told
-- nothing. Ids only: what they open is the policies' call. Definer rights
-- because it reads projects the caller's policies do not show — and because
-- those policies ask it.
create function public.site_projects(p_project_id uuid) returns setof uuid
language sql stable
security definer
set search_path = ''
as $$
  with site as (
    select q.id
    from public.projects p
    join public.projects q
      on q.id = p.id
      or (q.site_group = p.site_group and p.active and not p.is_test and q.active and not q.is_test)
    where p.id = p_project_id
  )
  select s.id
  from site s
  where public.is_supervisor()
    or public.leads_project(p_project_id)
    or exists (
      select 1 from public.project_assignments a
      where a.user_id = auth.uid() and a.project_id in (select x.id from site x)
    )
$$;

revoke execute on function public.site_projects(uuid) from public, anon;
grant execute on function public.site_projects(uuid) to authenticated;

-- ─── Reading by terrain ──────────────────────────────────────────────────────
-- Whoever covers a project: assigned today to it, or to another project of its
-- terrain. It decides what is read — reports, blockers, files, the day's
-- messages, the board — and nothing else: writing stays with can_report_in, so
-- a report is still filed only in the project assigned.
--
-- The rule is site_projects' — the project itself, or one that shares its
-- site_group when both are running and neither is a test — written here as one
-- query: the policies ask this for every row they read, and a function called
-- per row from inside it made a resident's reads ten times slower. For the
-- caller's own assignment site_projects' caller check always passes, so this
-- answers exactly what asking it would. Definer rights so it reads projects
-- without going through their policy, which asks this again.
create or replace function public.is_project_member(p_project_id uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.project_assignments a
    join public.projects mine on mine.id = a.project_id
    join public.projects asked on asked.id = p_project_id
    where a.user_id = auth.uid()
      and a.ended_at is null
      and (
        mine.id = asked.id
        or (
          mine.site_group = asked.site_group
          and mine.active and not mine.is_test
          and asked.active and not asked.is_test
        )
      )
  )
$$;

revoke execute on function public.is_project_member(uuid) from public, anon;
grant execute on function public.is_project_member(uuid) to authenticated;

-- The projects of the terrain are read the same way (their files, above).
-- Altered in place: no instant without a policy.
alter policy projects_select on public.projects
  using (
    public.is_supervisor()
    or public.can_report_in(id)
    or public.is_project_member(id)
    or public.leads_region(region)
  );


-- The codes of every project of a project's terrain that the caller reads, in
-- order: «0054, 0055, 0056», or its own alone. A computed column — the API
-- reads it as `site_codes` beside the project's own — with the caller's rights.
create function public.site_codes(p public.projects) returns text[]
language sql stable
set search_path = ''
as $$
  select coalesce(array_agg(q.code order by q.code), array[p.code])
  from public.projects q
  where q.id in (select public.site_projects(p.id))
$$;

revoke execute on function public.site_codes(public.projects) from public, anon;
grant execute on function public.site_codes(public.projects) to authenticated;

-- The same, only the projects that have a Discord thread: where a report of the
-- terrain is posted. A project without one is covered, and gets no post.
create function public.site_thread_codes(p public.projects) returns text[]
language sql stable
set search_path = ''
as $$
  select coalesce(array_agg(q.code order by q.code), '{}')
  from public.projects q
  where q.id in (select public.site_projects(p.id))
    and q.discord_thread_id is not null
$$;

revoke execute on function public.site_thread_codes(public.projects) from public, anon;
grant execute on function public.site_thread_codes(public.projects) to authenticated;

-- ─── The day of a terrain ────────────────────────────────────────────────────
-- Same signature, and the same keys, of the project asked for. What changes:
--   * `reports` are the day's reports of every project of its terrain;
--   * `site` is new: each project of the terrain, by code — the one asked for
--     included — with its thread and its message of the day, so one report is
--     published in every thread of its terrain.
-- Whoever covers the terrain, reads every project, or reported that day in a
-- project of the terrain she may still send to reads all of it — the last so
-- that what she sends late does not wipe out everyone else's. The leader of a
-- region reads the projects of the terrain in her region, as before. Definer
-- rights for the late author: her policies no longer show her the others.
create or replace function public.project_day_reports(p_project_id uuid, p_date date) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_whole boolean;
begin
  v_whole := public.is_supervisor()
    or public.is_project_member(p_project_id)
    or exists (
      select 1 from public.reports r
      where r.project_id in (select public.site_projects(p_project_id))
        and r.report_date = p_date
        and r.author_id = auth.uid()
        and public.can_report_in(r.project_id)
    );

  if not (v_whole or public.leads_project(p_project_id)) then
    raise exception 'No puedes leer el día de esta obra.' using errcode = '42501';
  end if;

  return (
    with site as (
      select q.id, q.code, q.name, q.discord_thread_id
      from public.projects q
      where q.id in (select public.site_projects(p_project_id))
        and (v_whole or public.leads_project(q.id))
    )
    select jsonb_build_object(
      'code', p.code,
      'name', p.name,
      'message_id', (
        select m.discord_message_id from public.project_day_messages m
        where m.project_id = p.id and m.report_date = p_date
      ),
      'site', (
        select jsonb_agg(
          jsonb_build_object(
            'project_id', s.id,
            'code', s.code,
            'name', s.name,
            'discord_thread_id', s.discord_thread_id,
            'message_id', (
              select m.discord_message_id from public.project_day_messages m
              where m.project_id = s.id and m.report_date = p_date
            )
          ) order by s.code)
        from site s
      ),
      'reports', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'id', r.id,
            'author_name', r.author_name,
            'moment', r.moment,
            'captured_at', r.captured_at,
            'site_status', r.site_status,
            'site_distance_m', r.site_distance_m,
            'extracted_at', r.extracted_at,
            'resident_text', r.resident_text,
            'notes', r.notes,
            'crew', r.crew,
            'absences', r.absences,
            'overtime', r.overtime,
            'achievements', to_jsonb(r.achievements),
            'activities', coalesce((
              select jsonb_agg(
                jsonb_build_object(
                  'description', a.description,
                  'status', a.status,
                  'progress_pct', a.progress_pct,
                  'variance_reason', a.variance_reason
                ) order by a.position)
              from public.report_activities a
              where a.report_id = r.id
            ), '[]'::jsonb),
            -- What the report raised, whether or not it was solved since.
            'problems', coalesce((
              select jsonb_agg(
                jsonb_build_object('description', b.description, 'category', b.category)
                order by b.created_at, b.id)
              from public.blockers b
              where b.opened_report_id = r.id
            ), '[]'::jsonb),
            -- What its voice notes say, for a report no review has read.
            'transcripts', coalesce((
              select jsonb_agg(m.transcript order by m.created_at, m.id)
              from public.report_media m
              where m.report_id = r.id and m.kind = 'audio' and m.transcript <> ''
            ), '[]'::jsonb),
            'voice_notes', (
              select count(*) from public.report_media m where m.report_id = r.id and m.kind = 'audio'
            )
          ) order by r.captured_at, r.id)
        from public.reports r
        where r.project_id in (select s.id from site s) and r.report_date = p_date
      ), '[]'::jsonb)
    )
    from public.projects p
    where p.id = p_project_id
  );
end;
$$;

-- ─── The day's message in every thread of the terrain ────────────────────────
-- Like record_day_message, for another project of the report's terrain: the
-- message of the day in that project's thread. Only the report's author, while
-- it is open (15 days), and only for a project of its terrain.
create function public.record_site_day_message(
  p_report_id uuid,
  p_project_id uuid,
  p_message_id text,
  p_replace boolean
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_date date;
  v_stored text;
begin
  if not public.is_open_report_of_author(p_report_id) then
    raise exception 'Solo quien escribió el reporte publica su día, y solo durante 15 días.'
      using errcode = '42501';
  end if;
  if p_project_id is null or not exists (
    select 1
    from public.reports r
    cross join lateral public.site_projects(r.project_id) as s (id)
    where r.id = p_report_id and s.id = p_project_id
  ) then
    raise exception 'Esa obra no es del terreno del reporte.' using errcode = '42501';
  end if;
  if p_message_id is null or p_message_id !~ '^[0-9]+$' then
    raise exception 'Ese no es un mensaje de Discord.' using errcode = '22023';
  end if;

  select r.report_date into v_date from public.reports r where r.id = p_report_id;

  if p_replace then
    insert into public.project_day_messages (project_id, report_date, discord_message_id)
    values (p_project_id, v_date, p_message_id)
    on conflict (project_id, report_date)
      do update set discord_message_id = excluded.discord_message_id, updated_at = now();
    return p_message_id;
  end if;

  insert into public.project_day_messages (project_id, report_date, discord_message_id)
  values (p_project_id, v_date, p_message_id)
  on conflict (project_id, report_date) do nothing
  returning discord_message_id into v_stored;

  if v_stored is null then
    -- Someone else's came first (the insert waited for it): theirs stays.
    select m.discord_message_id into v_stored
    from public.project_day_messages m
    where m.project_id = p_project_id and m.report_date = v_date;
  end if;

  return v_stored;
end;
$$;

revoke execute on function public.record_site_day_message(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.record_site_day_message(uuid, uuid, text, boolean) to authenticated;

-- ─── A report's files in every thread of the terrain ─────────────────────────
-- Where each photo or voice note went out, thread by thread. A file is marked
-- published (`report_media.discord_message_id`) once it is in every thread of
-- its terrain; until then this says which threads already have it, so a
-- publish that failed in one thread and is retried hours later — long after
-- Discord stops matching its nonce — posts it only where it is missing.
create table public.report_media_posts (
  media_id uuid not null references public.report_media (id) on delete cascade,
  project_id uuid not null references public.projects (id),
  discord_message_id text not null check (discord_message_id ~ '^[0-9]+$'),
  posted_at timestamptz not null default now(),
  primary key (media_id, project_id)
);

create index report_media_posts_project_id_idx on public.report_media_posts (project_id);

alter table public.report_media_posts enable row level security;

-- Read like the file. No write policy and no write grant: record_media_posts is the only way in.
create policy report_media_posts_select on public.report_media_posts for select to authenticated
  using (exists (select 1 from public.report_media m where m.id = media_id));

revoke all on public.report_media_posts from anon;
revoke insert, update, delete, truncate on public.report_media_posts from authenticated;

-- Records that these files went out in one message in `p_project_id`'s thread.
-- The first record stays: a retry that gets the same message back changes
-- nothing. Only the author of the files' report, and only for a project of its
-- terrain. At any age, like mark_media_published: a report saved long ago and
-- published late must not post its files and then be refused for recording them.
create function public.record_media_posts(p_media_ids uuid[], p_project_id uuid, p_message_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_media_ids is null or cardinality(p_media_ids) = 0 or p_project_id is null or exists (
    select 1
    from unnest(p_media_ids) as f (id)
    left join public.report_media m on m.id = f.id
    left join public.reports r on r.id = m.report_id
    where r.id is null
      or r.author_id is distinct from auth.uid()
      or not exists (
        select 1 from public.site_projects(r.project_id) as s (id) where s.id = p_project_id
      )
  ) then
    raise exception 'Solo quien escribió el reporte registra dónde salieron sus archivos, y solo en su terreno.'
      using errcode = '42501';
  end if;
  if p_message_id is null or p_message_id !~ '^[0-9]+$' then
    raise exception 'Ese no es un mensaje de Discord.' using errcode = '22023';
  end if;

  insert into public.report_media_posts (media_id, project_id, discord_message_id)
  select distinct f.id, p_project_id, p_message_id
  from unnest(p_media_ids) as f (id)
  on conflict (media_id, project_id) do nothing;
end;
$$;

revoke execute on function public.record_media_posts(uuid[], uuid, text) from public, anon;
grant execute on function public.record_media_posts(uuid[], uuid, text) to authenticated;

-- ─── The board, by terrain ───────────────────────────────────────────────────
-- Same signature; the rows gain `site_group` and `site_codes` at the end. One
-- row per terrain and moment that has reports on p_date, and one without a
-- moment for a terrain with none. The terrain is named by its project of lowest
-- code — its id, code, name and region — and `site_codes` has every code;
-- who works there, the counts, the last report and the open blockers are the
-- whole terrain's. With the caller's rights, as before: each person sees the
-- projects she saw, now put together by terrain.
drop function public.project_day_board(date);
create function public.project_day_board(p_date date)
returns table (
  project_id uuid,
  code text,
  name text,
  region public.region,
  assignees text[],
  moment public.report_moment,
  reports integer,
  last_at timestamptz,
  last_by text,
  last_site_status public.site_status,
  open_blockers text[],
  site_group uuid,
  site_codes text[]
)
language sql
stable
set search_path = ''
as $$
  with shown as (
    select
      p.id,
      p.code,
      p.name,
      p.region,
      p.site_group,
      -- The terrain, as one value: every member gives the same one.
      coalesce((select array_agg(s order by s) from public.site_projects(p.id) s), array[p.id]) as site
    from public.projects p
    where p.active
      and (
        public.is_supervisor()
        or public.is_project_member(p.id)
        or public.leads_region(p.region)
      )
  ),
  terrains as (
    select
      (array_agg(x.id order by x.code))[1] as lead,
      array_agg(x.id) as ids,
      array_agg(x.code order by x.code) as codes
    from shown x
    group by x.site
  )
  select
    l.id,
    l.code,
    l.name,
    l.region,
    coalesce((
      select array_agg(a.user_name order by a.user_name)
      from public.project_assignments a
      where a.project_id = any (t.ids) and a.ended_at is null
    ), '{}'),
    m.moment,
    coalesce(m.reports, 0),
    m.last_at,
    m.last_by,
    m.last_site_status,
    coalesce((
      select array_agg(b.description order by b.created_at, b.id)
      from (
        select x.description, x.created_at, x.id
        from public.blockers x
        where x.project_id = any (t.ids) and x.status = 'abierto'
        order by x.created_at, x.id
        limit 3
      ) b
    ), '{}'),
    l.site_group,
    t.codes
  from terrains t
  join shown l on l.id = t.lead
  left join lateral (
    select
      r.moment,
      count(*)::integer as reports,
      (array_agg(r.captured_at order by r.captured_at desc, r.id desc))[1] as last_at,
      (array_agg(r.author_name order by r.captured_at desc, r.id desc))[1] as last_by,
      (array_agg(r.site_status order by r.captured_at desc, r.id desc))[1] as last_site_status
    from public.reports r
    where r.project_id = any (t.ids) and r.report_date = p_date
    group by r.moment
  ) m on true
  order by l.code, m.moment
$$;

revoke execute on function public.project_day_board(date) from public, anon;
grant execute on function public.project_day_board(date) to authenticated;

-- ─── Who a notice reaches ────────────────────────────────────────────────────
-- Same signature and shape. A project's people are whoever is assigned today
-- to any project of its terrain — they all cover it — except the caller. Where
-- a notice goes out on Discord stays the projects chosen.
create or replace function public.notice_audience()
returns table (project_id uuid, name text, in_all boolean, resident_ids uuid[])
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.can_send_notices() then
    raise exception 'Solo la oficina envía avisos.' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.name,
    not p.is_test,
    coalesce((
      select array_agg(a.user_id order by a.user_id)
      from public.project_assignments a
      where a.ended_at is null
        and a.user_id is distinct from auth.uid()
        and a.project_id in (select public.site_projects(p.id))
    ), '{}')
  from public.projects p
  where p.active and (public.is_supervisor() or public.leads_region(p.region))
  order by p.name;
end;
$$;

-- ─── «¿Cuál es tu obra?», by terrain ─────────────────────────────────────────
-- Same signature and rule; the rows gain `site_codes` at the end. Of the
-- projects the caller may pick, one per terrain — its lowest code — with every
-- code of the terrain: choosing it covers them all. Every row offered is a
-- running project and not a test one, so its site_group is its terrain.
-- choose_my_project picks from this list, unchanged.
drop function public.choosable_projects();
create function public.choosable_projects()
returns table (id uuid, code text, name text, site_codes text[])
language sql stable
security definer
set search_path = ''
as $$
  select c.id, c.code, c.name, c.site_codes
  from (
    select distinct on (p.site_group)
      p.id,
      p.code,
      p.name,
      (
        select array_agg(q.code order by q.code)
        from public.projects q
        where q.id in (select public.site_projects(p.id))
      ) as site_codes
    from public.projects p
    where p.active
      and not p.is_test
      and p.under_construction
      and p.discord_thread_id is not null
      and public.may_choose_project()
      and exists (
        select 1 from public.project_assignments a
        where a.user_id = auth.uid()
          and a.project_id = p.id
          and a.assigned_by is null
          and a.ended_by is null
      )
    order by p.site_group, p.code
  ) c
  order by c.code
$$;

revoke execute on function public.choosable_projects() from public, anon;
grant execute on function public.choosable_projects() to authenticated;

-- ─── Joining and separating ──────────────────────────────────────────────────
-- Puts these projects on one terrain of their own — a new site_group — and
-- returns it; with one project, separates it from its terrain. Only running
-- projects that are not tests are joined: a test report must never reach a
-- real thread. One project alone may be anything, a stopped or a test one
-- included, on purpose: site_projects already counts such a project as a
-- terrain of its own, so giving it a group of its own changes nothing anybody
-- reads or posts — it only tidies a group it shared — and refusing it would
-- leave an admin no way to do that. Nothing regroups by itself after the data
-- step above — an assignment does not — so this is how an admin corrects it.
-- Definer rights because only an admin writes projects; the first line keeps
-- everyone else out.
create function public.set_site_group(p_project_ids uuid[]) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_site_group uuid := gen_random_uuid();
  v_count integer;
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador junta o separa obras.' using errcode = '42501';
  end if;
  if p_project_ids is null or cardinality(p_project_ids) = 0 or array_position(p_project_ids, null) is not null then
    raise exception 'Elige al menos una obra.' using errcode = '22023';
  end if;

  select count(*) into v_count from public.projects p where p.id = any (p_project_ids);
  if v_count <> (select count(distinct x) from unnest(p_project_ids) as t (x)) then
    raise exception 'Esa obra no existe.' using errcode = '22023';
  end if;
  if v_count > 1 and exists (
    select 1 from public.projects p where p.id = any (p_project_ids) and (not p.active or p.is_test)
  ) then
    raise exception 'Solo se juntan obras activas que no son de prueba.' using errcode = '22023';
  end if;

  update public.projects set site_group = v_site_group where id = any (p_project_ids);
  return v_site_group;
end;
$$;

revoke execute on function public.set_site_group(uuid[]) from public, anon;
grant execute on function public.set_site_group(uuid[]) to authenticated;

-- ─── «Sigue en obra» ─────────────────────────────────────────────────────────
-- A farm that already operates is no longer site work: Solarverso's state
-- «Operación y Mantenimiento», or its phase «Operación» whatever the state, and
-- the daily copy takes it out of construction — it is no longer offered for
-- choosing, and its people get no reminders. Some are only just entering
-- operation and still have work on site; an admin keeps those in works, and
-- the copy respects it.
alter table public.projects add column keeps_site_work boolean not null default false;

-- Same signature and answer as in 20261130060000_solarverso_sync, the body
-- copied as it stands there with one line changed: a matched project an admin
-- keeps in works stays under construction whatever the copy says. Every guard
-- — who may call, the size cap, the lock, the matching, what the robot may not
-- do — is the same.
create or replace function public.apply_solarverso_sync(p_projects jsonb)
returns table (updated integer, added integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_id integer;
  v_code text;
  v_name text;
  v_thread text;
  v_site boolean;
  v_latitude double precision;
  v_longitude double precision;
  v_construction boolean;
  v_project uuid;
  v_rows integer;
  v_updated integer := 0;
  v_added integer := 0;
  v_now timestamptz := now();
  v_admin boolean := public.is_admin();
begin
  if not (v_admin or public.is_reminder_bot()) then
    raise exception 'Solo un administrador o el robot trae lo de Solarverso.' using errcode = '42501';
  end if;
  if p_projects is null or jsonb_typeof(p_projects) <> 'array' then
    raise exception 'Se esperaba una lista de proyectos.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_projects) > 2000 then
    raise exception 'Demasiados proyectos en una sola entrega.' using errcode = '22023';
  end if;

  -- One run at a time: two overlapping runs would insert the same new project twice.
  perform pg_advisory_xact_lock(hashtextextended('apply_solarverso_sync', 0));

  for v_item in select value from jsonb_array_elements(p_projects)
  loop
    if jsonb_typeof(v_item) is distinct from 'object'
       or jsonb_typeof(v_item -> 'solarversoId') is distinct from 'number'
       or jsonb_typeof(v_item -> 'code') is distinct from 'string'
       or jsonb_typeof(v_item -> 'name') is distinct from 'string'
       or jsonb_typeof(v_item -> 'underConstruction') is distinct from 'boolean'
       or jsonb_typeof(v_item -> 'snapshot') is distinct from 'object'
       or coalesce(jsonb_typeof(v_item -> 'discordThreadId'), 'null') not in ('string', 'null')
       or coalesce(jsonb_typeof(v_item -> 'site'), 'null') not in ('object', 'null') then
      raise exception 'Un proyecto de Solarverso no tiene la forma esperada.' using errcode = '22023';
    end if;

    v_id := (v_item ->> 'solarversoId')::integer;
    v_code := v_item ->> 'code';
    v_name := v_item ->> 'name';
    v_thread := v_item ->> 'discordThreadId';
    v_construction := (v_item ->> 'underConstruction')::boolean;
    v_site := jsonb_typeof(v_item -> 'site') = 'object';
    v_latitude := (v_item #>> '{site,latitude}')::double precision;
    v_longitude := (v_item #>> '{site,longitude}')::double precision;

    select p.id into v_project from public.projects p where p.solarverso_id = v_id;
    if v_project is null then
      -- Its thread or its code is already another Solarverso project's: skipped.
      continue when exists (
        select 1 from public.projects p
        where p.solarverso_id is not null
          and (p.discord_thread_id = v_thread or p.code = v_code)
      );
      select p.id into v_project from public.projects p where p.discord_thread_id = v_thread;
      if v_project is null then
        select p.id into v_project from public.projects p where p.code = v_code;
      end if;
    end if;

    if v_project is not null then
      update public.projects p
      set
        solarverso_id = v_id,
        -- Solarverso without coordinates must not erase ones a person placed,
        -- and only an admin's copy moves a site that is already there.
        site_latitude = case
          when v_site and (v_admin or p.site_latitude is null or (p.site_latitude = 0 and p.site_longitude = 0))
          then v_latitude else p.site_latitude
        end,
        site_longitude = case
          when v_site and (v_admin or p.site_latitude is null or (p.site_latitude = 0 and p.site_longitude = 0))
          then v_longitude else p.site_longitude
        end,
        -- The one change: a project an admin keeps in works stays under construction.
        under_construction = v_construction or p.keeps_site_work,
        solarverso_snapshot = v_item -> 'snapshot',
        solarverso_synced_at = v_now
      where p.id = v_project;
      v_updated := v_updated + 1;
      v_project := null;
    elsif v_construction then
      insert into public.projects (
        code, name, solarverso_id, discord_thread_id, site_latitude, site_longitude,
        under_construction, solarverso_snapshot, solarverso_synced_at
      )
      values (
        v_code, v_name, v_id, case when v_admin then v_thread end,
        case when v_site then v_latitude end,
        case when v_site then v_longitude end,
        true, v_item -> 'snapshot', v_now
      )
      -- Its code or its thread taken meanwhile by someone else's hand: not added.
      on conflict do nothing;
      get diagnostics v_rows = row_count;
      v_added := v_added + v_rows;
    end if;
  end loop;

  return query select v_updated, v_added;
end;
$$;

revoke execute on function public.apply_solarverso_sync(jsonb) from public, anon;
grant execute on function public.apply_solarverso_sync(jsonb) to authenticated;

-- Keeps a project in works, or lets it go. Kept, it is under construction at
-- once, without waiting for the next copy; let go, it stays as it is until the
-- next copy decides. Definer rights because only an admin writes projects; the
-- first line keeps everyone else out.
create function public.set_keeps_site_work(p_project_id uuid, p_keeps boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador decide si una obra sigue en obra.' using errcode = '42501';
  end if;
  if p_keeps is null then
    raise exception 'Falta si sigue en obra.' using errcode = '22023';
  end if;

  update public.projects p
  set keeps_site_work = p_keeps,
      under_construction = p.under_construction or p_keeps
  where p.id = p_project_id;

  if not found then
    raise exception 'Esa obra no existe.' using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.set_keeps_site_work(uuid, boolean) from public, anon;
grant execute on function public.set_keeps_site_work(uuid, boolean) to authenticated;
