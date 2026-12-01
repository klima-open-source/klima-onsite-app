-- The weekly table and the streak, in place of the old ranking.
--
-- A week has 18 reports to send: Monday to Saturday, morning, midday and
-- afternoon. What counts is each of those moments with at least one report —
-- whatever its location stamp, and however many — and the full days in a row:
-- the three moments of a working day. Nothing about holidays or stoppages yet.
--
-- Only adds: `reporting_ranking`, which the code deployed before this
-- migration reads, stays until the clean-up (20261130130000_drop_legacy).

-- One row per person with a project in force — an active one, not a test one —
-- in a role that reports, for the week of `p_date` up to that day:
--   covered        moments, Monday to `p_date` without Sundays, with a report of
--                  theirs on a real project (any of them: a report sent for the
--                  project they left counts too);
--   possible       the week's 18, less the moments before they had a project:
--                  someone who started on Tuesday has 15. A moment they reported
--                  in was theirs, so it never falls below `covered`;
--   streak         working days in a row, back from `p_date`, with the three
--                  moments; `p_date` counts once it is full and, while it is
--                  not, does not break it. Sundays neither count nor break;
--   today_moments  the moments `p_date` has so far.
-- The name an admin set, else the part of the email before the @ — never the
-- address — the project's code and counts: nothing a report says.
--
-- Definer rights because it reads people and reports of every project, which a
-- resident's own policies do not allow; the first line keeps out whoever has
-- no role in the app (and the reminders robot). The streak looks back a year at
-- most. Served by reports_author_date_idx and the partial index on assignments
-- in force.
create function public.weekly_compliance(p_date date)
returns table (
  user_id uuid,
  full_name text,
  project_code text,
  covered integer,
  possible integer,
  streak integer,
  today_moments public.report_moment[]
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_monday date := date_trunc('week', p_date)::date;
  v_since date := p_date - 366;
begin
  if public.jwt_role() not in ('admin', 'coordinador', 'calidad', 'lider_regional', 'residente') then
    raise exception 'Solo quien usa la app ve la tabla de la semana.' using errcode = '42501';
  end if;

  return query
  with people as (
    select a.user_id as person, public.account_name(u.raw_app_meta_data, u.email) as name, p.code
    from public.project_assignments a
    join auth.users u on u.id = a.user_id
    join public.projects p on p.id = a.project_id
    where a.ended_at is null
      and p.active
      and not p.is_test
      and u.raw_app_meta_data ->> 'role' in ('residente', 'lider_regional', 'admin')
  ),
  -- Each day and moment someone reported in, on a real project, once.
  sent as (
    select distinct r.author_id as person, r.report_date as day, r.moment
    from public.reports r
    join public.projects p on p.id = r.project_id
    where r.author_id in (select pe.person from people pe)
      and not p.is_test
      and r.report_date between v_since and p_date
  ),
  full_days as (
    select s.person, s.day
    from sent s
    where extract(isodow from s.day) < 7
    group by s.person, s.day
    having count(*) = 3
  ),
  -- The last working day before p_date that was not full.
  last_gap as (
    select pe.person, max(h.day) as day
    from people pe
    cross join (
      select v_since + i as day
      from generate_series(0, p_date - 1 - v_since) as t (i)
      where extract(isodow from v_since + i) < 7
    ) h
    where not exists (select 1 from full_days f where f.person = pe.person and f.day = h.day)
    group by pe.person
  ),
  -- The week's 18 moments, Monday to Saturday.
  week as (
    select v_monday + i as day, m.moment
    from generate_series(0, 5) as t (i)
    cross join unnest(enum_range(null::public.report_moment)) as m (moment)
  ),
  -- A moment was someone's when a project of theirs (a real one) was in force
  -- during it, or when they reported in it.
  theirs as (
    select pe.person, count(*) as moments
    from people pe
    join week w on exists (
        select 1
        from public.project_assignments a
        join public.projects p on p.id = a.project_id
        where a.user_id = pe.person
          and not p.is_test
          and (w.day, w.moment)
            >= ((a.assigned_at at time zone 'America/Bogota')::date, public.moment_of(a.assigned_at))
          and (
            a.ended_at is null
            or (w.day, w.moment)
              <= ((a.ended_at at time zone 'America/Bogota')::date, public.moment_of(a.ended_at))
          )
      )
      or exists (select 1 from sent s where s.person = pe.person and s.day = w.day and s.moment = w.moment)
    group by pe.person
  )
  select
    pe.person,
    pe.name,
    pe.code,
    (select count(*) from sent s
      where s.person = pe.person and s.day >= v_monday and extract(isodow from s.day) < 7)::integer,
    coalesce((select t.moments from theirs t where t.person = pe.person), 0)::integer,
    (select count(*) from full_days f
      where f.person = pe.person
        and f.day > coalesce((select g.day from last_gap g where g.person = pe.person), v_since - 1))::integer,
    coalesce(
      (select array_agg(s.moment order by s.moment) from sent s where s.person = pe.person and s.day = p_date),
      '{}'
    )
  from people pe
  order by pe.name, pe.person;
end;
$$;

revoke execute on function public.weekly_compliance(date) from public, anon;
grant execute on function public.weekly_compliance(date) to authenticated;
