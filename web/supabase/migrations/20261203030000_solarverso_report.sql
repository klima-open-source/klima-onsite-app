set local lock_timeout = '3s';

-- The activities and supplies of an obra, from Solarverso's project report (`/project/:id/activities/report_project/`),
-- copied once a day by the same job that copies the projects, for «Cómo va la obra».
--
-- WHERE. Two columns on `projects`, apart from `solarverso_snapshot`: the report is a second call per obra, so it can
-- fail on its own and the copy of the projects must neither wait for it nor be overwritten by its absence. A failed
-- report is simply not sent, and the previous one stays. `solarverso_report_at` says when it was read.
--
-- WHO. No new table and no new policy: reading is the `projects_select` policy it already has (the obra's people, the
-- region's leader, the office); writing is only through `apply_solarverso_reports`, for the admin and the robot, like
-- `apply_solarverso_sync`. `solarverso_report_targets` says which obras are worth the call: under construction and with
-- someone assigned, with how many activities each already has, oldest report first.
alter table public.projects
  add column solarverso_report jsonb check (jsonb_typeof(solarverso_report) = 'object'),
  add column solarverso_report_at timestamptz,
  add constraint projects_solarverso_report_dated
    check ((solarverso_report is null) = (solarverso_report_at is null));

create function public.solarverso_report_targets()
returns table (solarverso_id integer, previous_activities integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.is_admin() or public.is_reminder_bot()) then
    raise exception 'Solo un administrador o el robot lee qué obras piden el reporte de Solarverso.' using errcode = '42501';
  end if;
  return query
    select p.solarverso_id,
           case when jsonb_typeof(p.solarverso_report -> 'activities') = 'array'
                then jsonb_array_length(p.solarverso_report -> 'activities') else 0 end
    from public.projects p
    where p.active
      and p.under_construction
      and p.solarverso_id is not null
      and exists (
        select 1 from public.project_assignments a
        where a.project_id = p.id and a.ended_at is null
      )
    -- The oldest report first (never read before all): a day that runs out of time never starves the same obras.
    order by p.solarverso_report_at nulls first, p.solarverso_id;
end;
$$;

revoke execute on function public.solarverso_report_targets() from public, anon;
grant execute on function public.solarverso_report_targets() to authenticated;

-- [{ solarversoId: number, report: object }]: each report goes to the obra with that Solarverso id, stamped with now.
-- Answers how many obras were reached. An id no obra has is skipped.
create function public.apply_solarverso_reports(p_reports jsonb)
returns table (updated integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_rows integer;
  v_updated integer := 0;
  v_now timestamptz := now();
begin
  if not (public.is_admin() or public.is_reminder_bot()) then
    raise exception 'Solo un administrador o el robot trae lo de Solarverso.' using errcode = '42501';
  end if;
  if p_reports is null or jsonb_typeof(p_reports) <> 'array' then
    raise exception 'Se esperaba una lista de reportes.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_reports) > 2000 then
    raise exception 'Demasiados reportes en una sola entrega.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('apply_solarverso_reports', 0));

  for v_item in select value from jsonb_array_elements(p_reports) loop
    if jsonb_typeof(v_item) <> 'object'
       or jsonb_typeof(v_item -> 'solarversoId') is distinct from 'number'
       or jsonb_typeof(v_item -> 'report') is distinct from 'object' then
      raise exception 'Reporte de Solarverso mal formado.' using errcode = '22023';
    end if;
    if pg_column_size(v_item -> 'report') > 262144 then
      raise exception 'Reporte de Solarverso demasiado grande.' using errcode = '22023';
    end if;
    update public.projects p
    set solarverso_report = v_item -> 'report',
        solarverso_report_at = v_now
    where p.solarverso_id = (v_item ->> 'solarversoId')::integer;
    get diagnostics v_rows = row_count;
    v_updated := v_updated + v_rows;
  end loop;

  return query select v_updated;
end;
$$;

revoke execute on function public.apply_solarverso_reports(jsonb) from public, anon;
grant execute on function public.apply_solarverso_reports(jsonb) to authenticated;
