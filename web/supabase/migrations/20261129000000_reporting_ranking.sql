-- The public ranking of who reports best: one row of counts per resident for
-- the week of `p_date`. The points are worked out by the app, from these
-- counts, so the rules live in one tested place (`app/features/ranking`).
--
-- Deliberately counts how completely and punctually people report, never how
-- much of their plan they completed: scoring plan completion would reward
-- planning less and reporting rosier days.

-- Projects used to try the app. Their reports never count towards the ranking.
alter table public.projects add column is_test boolean not null default false;

-- Definer rights because it reads names from `auth.users` and reports of every
-- project, which a resident's own policies do not allow. What leaves is only a
-- name and counts per person — no emails, no report content.
create function public.reporting_ranking(p_date date)
returns table (
  user_id uuid,
  full_name text,
  -- Working days (Monday to Saturday) from Monday up to p_date.
  workdays integer,
  start_days integer,
  end_days integer,
  start_on_time integer,
  end_on_time integer,
  photo_days integer,
  location_days integer,
  crew_days integer,
  tomorrow_plan_days integer,
  blockers_opened integer,
  -- Of those, how many named who must solve it and by when.
  blockers_complete integer,
  -- Working days in a row with both a morning and a closing report.
  streak integer
)
language sql stable
security definer
set search_path = ''
as $$
  with week as (
    select d::date as day
    from generate_series(date_trunc('week', p_date)::date, p_date, interval '1 day') d
    where extract(isodow from d) < 7
  ),
  history as (
    select d::date as day
    from generate_series(p_date - 29, p_date, interval '1 day') d
    where extract(isodow from d) < 7
  ),
  people as (
    select
      u.id,
      coalesce(nullif(u.raw_user_meta_data ->> 'name', ''), split_part(u.email, '@', 1)) as full_name
    from auth.users u
    where u.raw_app_meta_data ->> 'role' = 'residente'
      and exists (
        select 1
        from public.project_members m
        join public.projects p on p.id = m.project_id
        where m.user_id = u.id and p.active and not p.is_test
      )
  ),
  counted as (
    select rp.*, (rp.captured_at at time zone 'America/Bogota') as local_at
    from public.reports rp
    join public.projects p on p.id = rp.project_id
    where not p.is_test and rp.report_date between p_date - 29 and p_date
  ),
  per_day as (
    select
      c.author_id,
      c.report_date,
      bool_or(c.kind = 'inicio') as has_start,
      bool_or(c.kind = 'cierre') as has_end,
      bool_or(c.kind = 'inicio' and c.local_at::date = c.report_date
              and c.local_at::time < time '09:00') as start_on_time,
      bool_or(c.kind = 'cierre' and c.local_at::date = c.report_date
              and c.local_at::time >= time '15:00') as end_on_time,
      bool_or(c.latitude is not null) as has_location,
      bool_or(c.kind = 'inicio' and jsonb_array_length(c.crew) > 0) as has_crew,
      bool_or(c.kind = 'cierre' and cardinality(c.tomorrow_plan) > 0) as has_tomorrow_plan,
      bool_or(exists (
        select 1 from public.report_media m where m.report_id = c.id and m.kind = 'foto'
      )) as has_photo
    from counted c
    group by c.author_id, c.report_date
  ),
  this_week as (
    select pd.* from per_day pd where pd.report_date in (select day from week)
  )
  select
    pe.id,
    pe.full_name,
    (select count(*) from week)::integer,
    count(*) filter (where tw.has_start)::integer,
    count(*) filter (where tw.has_end)::integer,
    count(*) filter (where tw.start_on_time)::integer,
    count(*) filter (where tw.end_on_time)::integer,
    count(*) filter (where tw.has_photo)::integer,
    count(*) filter (where tw.has_location)::integer,
    count(*) filter (where tw.has_crew)::integer,
    count(*) filter (where tw.has_tomorrow_plan)::integer,
    -- By the day of the report that raised it, not the day it reached the
    -- server: a blocker written offline on Friday belongs to Friday.
    (select count(*) from public.blockers b
      join counted c on c.id = b.opened_report_id
      where b.opened_by = pe.id and c.report_date in (select day from week))::integer,
    (select count(*) from public.blockers b
      join counted c on c.id = b.opened_report_id
      where b.opened_by = pe.id and c.report_date in (select day from week)
        and b.owner is not null and b.due_date is not null)::integer,
    -- Complete days since the last working day that was missed. Today does not
    -- break a streak while it is still in progress.
    (select count(*) from per_day pd
      where pd.author_id = pe.id and pd.has_start and pd.has_end
        and pd.report_date > coalesce(
          (select max(h.day) from history h
            where h.day < p_date
              and not exists (
                select 1 from per_day done
                where done.author_id = pe.id and done.report_date = h.day
                  and done.has_start and done.has_end
              )),
          p_date - 30
        ))::integer
  from people pe
  left join this_week tw on tw.author_id = pe.id
  group by pe.id, pe.full_name
$$;

revoke execute on function public.reporting_ranking(date) from public, anon;
grant execute on function public.reporting_ranking(date) to authenticated;
