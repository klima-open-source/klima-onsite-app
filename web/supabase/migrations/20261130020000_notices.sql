-- Notices: short messages the office sends to the residents in the field, each
-- one confirmed with «Entendido». Coordinators and admins send them, to every
-- resident or to the residents of chosen projects; each resident sees only
-- those sent to them, and the office sees who has not read one yet.
--
-- Nobody writes these tables through the API: the functions below are the
-- whole of what can be done with a notice, each checking who is asking.

-- ─── The notices ─────────────────────────────────────────────────────────────
create table public.notices (
  id uuid primary key default gen_random_uuid(),
  -- Set by send_notice from the session, never from the request.
  created_by uuid not null default auth.uid() references auth.users (id),
  -- As the sender was named when it went out, so reading it never needs auth.users.
  author_name text not null check (char_length(author_name) <= 120),
  body text not null check (char_length(body) between 1 and 500),
  -- For every resident of an active project, rather than for chosen projects.
  all_projects boolean not null,
  created_at timestamptz not null default now()
);

-- The office lists the newest first; the clean-up after a push looks up the sender.
create index notices_created_at_idx on public.notices (created_at desc);
create index notices_created_by_idx on public.notices (created_by);

-- The projects a notice was addressed to. None when it was for everyone.
create table public.notice_projects (
  notice_id uuid not null references public.notices (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  primary key (notice_id, project_id)
);

create index notice_projects_project_id_idx on public.notice_projects (project_id);

-- Who a notice went to, fixed when it was sent: someone who joins a project
-- later does not receive it, so "12 de 15" never changes under the office's
-- feet. `read_at` is set once, by the recipient's «Entendido».
create table public.notice_recipients (
  notice_id uuid not null references public.notices (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  read_at timestamptz,
  primary key (notice_id, user_id)
);

-- A resident's unread notices: the home screen asks for them on every opening.
create index notice_recipients_user_id_read_at_idx on public.notice_recipients (user_id, read_at);

alter table public.notices enable row level security;
alter table public.notice_projects enable row level security;
alter table public.notice_recipients enable row level security;

create policy notice_recipients_select on public.notice_recipients for select to authenticated
  using (user_id = auth.uid() or public.is_supervisor());
-- The receipt lookup runs under the policy above, so a resident only ever
-- finds their own.
create policy notices_select on public.notices for select to authenticated
  using (
    public.is_supervisor()
    or exists (
      select 1 from public.notice_recipients r
      where r.notice_id = notices.id and r.user_id = auth.uid()
    )
  );
-- Follows its notice: visible exactly when the notice is.
create policy notice_projects_select on public.notice_projects for select to authenticated
  using (exists (select 1 from public.notices n where n.id = notice_projects.notice_id));

-- No insert, update or delete policy, and no grant to fall back on either.
revoke insert, update, delete on public.notices, public.notice_projects, public.notice_recipients
  from anon, authenticated;

-- ─── Who a notice would reach ────────────────────────────────────────────────
-- Each active project with the residents assigned to it, and whether «Todos»
-- includes it (test projects are left out of «Todos», though one can be chosen
-- by name). The one place that decides who receives a notice: send_notice
-- reads it, and the office counts from it before sending.
--
-- Definer rights because who is a resident lives in auth.users.
create function public.notice_audience()
returns table (project_id uuid, name text, in_all boolean, resident_ids uuid[])
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_supervisor() then
    raise exception 'Solo coordinadores y administradores envían avisos.' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.name,
    not p.is_test,
    coalesce(array_agg(u.id order by u.id) filter (where u.id is not null), '{}')
  from public.projects p
  left join public.project_members m on m.project_id = p.id
  left join auth.users u on u.id = m.user_id and u.raw_app_meta_data ->> 'role' = 'residente'
  where p.active
  group by p.id
  order by p.name;
end;
$$;

revoke execute on function public.notice_audience() from public, anon;
grant execute on function public.notice_audience() to authenticated;

-- ─── Sending ─────────────────────────────────────────────────────────────────
-- Saves the notice, signed with the sender's name, and fixes its recipients:
-- the residents of the chosen projects, or of every project «Todos» includes
-- when `p_project_ids` is null. Each person once, however many of those
-- projects they are on. A notice nobody would receive is refused.
create function public.send_notice(p_body text, p_project_ids uuid[])
returns table (notice_id uuid, author_name text, recipients integer)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_notice public.notices;
  v_recipients integer;
begin
  if not public.is_supervisor() then
    raise exception 'Solo coordinadores y administradores envían avisos.' using errcode = '42501';
  end if;
  if cardinality(p_project_ids) = 0 then
    raise exception 'Elige al menos un proyecto.' using errcode = '22023';
  end if;

  insert into public.notices (created_by, author_name, body, all_projects)
  values (auth.uid(), public.author_display_name(), btrim(p_body, E' \t\r\n'), p_project_ids is null)
  returning * into v_notice;

  insert into public.notice_projects (notice_id, project_id)
  select distinct v_notice.id, chosen.id
  from unnest(p_project_ids) as chosen (id);

  insert into public.notice_recipients (notice_id, user_id)
  select distinct v_notice.id, resident.id
  from public.notice_audience() a
  cross join lateral unnest(a.resident_ids) as resident (id)
  where (p_project_ids is null and a.in_all) or a.project_id = any (p_project_ids);

  get diagnostics v_recipients = row_count;
  if v_recipients = 0 then
    raise exception 'Nadie recibiría este aviso: esos proyectos no tienen residentes.' using errcode = '22023';
  end if;

  return query select v_notice.id, v_notice.author_name, v_recipients;
end;
$$;

revoke execute on function public.send_notice(text, uuid[]) from public, anon;
grant execute on function public.send_notice(text, uuid[]) to authenticated;

-- «Entendido»: records when the caller confirmed a notice sent to them. The
-- first time stays: the phone may send it again when an answer got lost.
create function public.acknowledge_notice(p_notice_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.notice_recipients r
    where r.notice_id = p_notice_id and r.user_id = auth.uid()
  ) then
    raise exception 'Este aviso no es para ti.' using errcode = '42501';
  end if;

  update public.notice_recipients
  set read_at = now()
  where notice_id = p_notice_id and user_id = auth.uid() and read_at is null;
end;
$$;

revoke execute on function public.acknowledge_notice(uuid) from public, anon;
grant execute on function public.acknowledge_notice(uuid) to authenticated;

-- The phones to notify of a notice: every subscription of its recipients. Only
-- for whoever sent it, while they still supervise, and only for that notice.
-- Definer rights because subscriptions are otherwise their owner's alone.
create function public.notice_push_targets(p_notice_id uuid)
returns table (endpoint text, p256dh text, auth text)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (
    public.is_supervisor()
    and exists (
      select 1 from public.notices n where n.id = p_notice_id and n.created_by = auth.uid()
    )
  ) then
    raise exception 'Solo quien envió el aviso puede avisar a sus destinatarios.' using errcode = '42501';
  end if;

  return query
  select s.endpoint, s.p256dh, s.auth
  from public.notice_recipients r
  join public.push_subscriptions s on s.user_id = r.user_id
  where r.notice_id = p_notice_id
  order by s.created_at;
end;
$$;

revoke execute on function public.notice_push_targets(uuid) from public, anon;
grant execute on function public.notice_push_targets(uuid) to authenticated;

-- ─── What the office sees ────────────────────────────────────────────────────
-- The newest notices, with how many people received each and how many have
-- confirmed it. Counts only: who is missing is notice_unread.
create function public.notice_status(p_limit integer)
returns table (
  id uuid,
  author_name text,
  body text,
  created_at timestamptz,
  recipients integer,
  read integer
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_supervisor() then
    raise exception 'Solo coordinadores y administradores ven las lecturas.' using errcode = '42501';
  end if;

  return query
  select
    n.id,
    n.author_name,
    n.body,
    n.created_at,
    count(r.user_id)::integer,
    count(r.read_at)::integer
  from public.notices n
  left join public.notice_recipients r on r.notice_id = n.id
  group by n.id
  order by n.created_at desc
  limit least(greatest(p_limit, 1), 200);
end;
$$;

revoke execute on function public.notice_status(integer) from public, anon;
grant execute on function public.notice_status(integer) to authenticated;

-- Who has not confirmed a notice yet, by name: the name an admin set, else the
-- part of the email before the @. Never the whole address.
create function public.notice_unread(p_notice_id uuid)
returns table (name text)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_supervisor() then
    raise exception 'Solo coordinadores y administradores ven las lecturas.' using errcode = '42501';
  end if;

  return query
  select who.name
  from public.notice_recipients r
  join auth.users u on u.id = r.user_id
  cross join lateral (
    select coalesce(
      nullif(u.raw_app_meta_data ->> 'name', ''),
      nullif(split_part(u.email, '@', 1), ''),
      'Residente'
    ) as name
  ) who
  where r.notice_id = p_notice_id and r.read_at is null
  order by who.name;
end;
$$;

revoke execute on function public.notice_unread(uuid) from public, anon;
grant execute on function public.notice_unread(uuid) to authenticated;

-- ─── Cleaning up after a push ────────────────────────────────────────────────
-- The push service answered 404 or 410 for a subscription: it will never work
-- again. The reminders robot may forget any; whoever sent a notice may forget
-- those of the people they sent one to, and no one else's.
create or replace function public.forget_push_subscription(p_endpoint text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Who may clean up after a push.
  if not (
    public.is_reminder_bot()
    or (
      public.is_supervisor()
      and exists (
        select 1
        from public.push_subscriptions s
        join public.notice_recipients r on r.user_id = s.user_id
        join public.notices n on n.id = r.notice_id
        where s.endpoint = p_endpoint and n.created_by = auth.uid()
      )
    )
  ) then
    raise exception 'Solo quien envía notificaciones puede olvidar una suscripción.' using errcode = '42501';
  end if;

  delete from public.push_subscriptions where endpoint = p_endpoint;
end;
$$;
