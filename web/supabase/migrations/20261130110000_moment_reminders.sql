-- Reminders by moment, and the office's.
--
-- A resident now reports three times a day — morning, midday and afternoon —
-- and the database names each report's moment itself. Monday to Saturday, at
-- 8:30 a.m., 12:30 p.m. and 5:00 p.m. (Bogotá), whoever works on a project and
-- has not sent that moment's report gets a notification. On Mondays,
-- Wednesdays and Fridays at 3:00 p.m., the project engineers and regional
-- leaders who have not sent the office report get one too.
--
-- People and projects come from the assignment in force, never from
-- project_members, and a report counts by its moment, never by `kind`.
--
-- Only adds: `reminders_sent` and pending_reminders, claim_reminders and
-- release_reminders stay as they are, so the code deployed before this
-- migration keeps reminding as it did until the new code replaces it. They go
-- in the clean-up migration. See docs/adr/0002-recordatorios-robot.md.

-- ─── What a reminder is about ────────────────────────────────────────────────
-- A moment's report, or the office report: each is reminded at most once a day.
create type public.reminder_slot as enum ('manana', 'mediodia', 'tarde', 'oficina');

-- ─── Reminders already claimed ───────────────────────────────────────────────
-- Who has been reminded of which slot on which day (Bogotá). A row is claimed
-- before the push goes out, so two runs of the job at once never remind anyone
-- twice: the second finds the person taken. Nobody reads or writes it through
-- the API: only the robot's functions below. The primary key serves every
-- lookup they make, and the foreign key's.
create table public.reminder_claims (
  user_id uuid not null references auth.users (id) on delete cascade,
  reminder_date date not null,
  slot public.reminder_slot not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, reminder_date, slot)
);

alter table public.reminder_claims enable row level security;
-- No policy, and no grant to fall back on either.
revoke all on public.reminder_claims from anon, authenticated;

-- ─── Who is pending ──────────────────────────────────────────────────────────

-- Who to remind of the report of `p_moment` on `p_date`: whoever has an
-- assignment in force on an active, real project that is under construction,
-- in a role that reports, and has sent no report of that day and moment — on
-- any project; a report saved and not published yet counts — nor been claimed
-- for it. One row per subscription, with the person's first name and the
-- project's code and name: what the notification says, and nothing more.
--
-- Definer rights because it reads people, assignments and reports of every
-- project, which the robot's own policies do not allow; the first line is what
-- keeps anyone else out. Served by the partial index on assignments in force,
-- reports_author_date_idx, the claims' primary key and the subscriptions'
-- user_id index.
create function public.pending_moment_reminders(p_date date, p_moment public.report_moment)
returns table (
  user_id uuid,
  first_name text,
  project_code text,
  project_name text,
  endpoint text,
  p256dh text,
  auth text
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot de recordatorios puede leer esto.' using errcode = '42501';
  end if;

  return query
  select
    a.user_id,
    -- The first word of the name an admin set; never the email.
    split_part(trim(coalesce(u.raw_app_meta_data ->> 'name', '')), ' ', 1),
    p.code,
    p.name,
    s.endpoint,
    s.p256dh,
    s.auth
  from public.project_assignments a
  join auth.users u on u.id = a.user_id
  join public.projects p on p.id = a.project_id
  join public.push_subscriptions s on s.user_id = a.user_id
  where a.ended_at is null
    -- The roles that write reports: anyone else could not send it anyway.
    and u.raw_app_meta_data ->> 'role' in ('residente', 'lider_regional', 'admin')
    and p.active
    and not p.is_test
    and p.under_construction
    and not exists (
      select 1 from public.reports r
      where r.author_id = a.user_id and r.report_date = p_date and r.moment = p_moment
    )
    and not exists (
      select 1 from public.reminder_claims c
      where c.user_id = a.user_id
        and c.reminder_date = p_date
        and c.slot = p_moment::text::public.reminder_slot
    )
  order by a.user_id, s.created_at;
end;
$$;

revoke execute on function public.pending_moment_reminders(date, public.report_moment) from public, anon;
grant execute on function public.pending_moment_reminders(date, public.report_moment) to authenticated;

-- Who to remind of the office report on `p_date`: the project engineers and
-- the regional leaders who have created no office report that day in Bogotá —
-- an aviso is not one — and were not claimed for it. One row per subscription,
-- with the first name. Which days it is due is the job's call.
--
-- Definer rights because who has which role lives in auth.users, and the
-- notices read are everyone's. Served by notices_created_by_kind_created_at_idx.
create function public.pending_office_reminders(p_date date)
returns table (user_id uuid, first_name text, endpoint text, p256dh text, auth text)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot de recordatorios puede leer esto.' using errcode = '42501';
  end if;

  return query
  select
    u.id,
    split_part(trim(coalesce(u.raw_app_meta_data ->> 'name', '')), ' ', 1),
    s.endpoint,
    s.p256dh,
    s.auth
  from auth.users u
  join public.push_subscriptions s on s.user_id = u.id
  where u.raw_app_meta_data ->> 'role' in ('admin', 'lider_regional')
    and not exists (
      select 1 from public.notices n
      where n.created_by = u.id
        and n.kind = 'reporte_oficina'
        and n.created_at >= p_date::timestamp at time zone 'America/Bogota'
        and n.created_at < (p_date + 1)::timestamp at time zone 'America/Bogota'
    )
    and not exists (
      select 1 from public.reminder_claims c
      where c.user_id = u.id and c.reminder_date = p_date and c.slot = 'oficina'
    )
  order by u.id, s.created_at;
end;
$$;

revoke execute on function public.pending_office_reminders(date) from public, anon;
grant execute on function public.pending_office_reminders(date) to authenticated;

-- ─── Claiming ────────────────────────────────────────────────────────────────

-- Claims the reminder of `p_slot` on `p_date` for these people, before it is
-- sent, and returns those it actually claimed: someone another run already
-- claimed is left out, and that run reminds them. One statement, so two runs
-- at once can never both claim the same person. Ids that are not accounts are
-- ignored rather than failing the others.
create function public.claim_reminder_slots(p_date date, p_slot public.reminder_slot, p_user_ids uuid[])
returns table (user_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot de recordatorios puede reclamar recordatorios.' using errcode = '42501';
  end if;

  return query
  insert into public.reminder_claims (user_id, reminder_date, slot)
  select u.id, p_date, p_slot
  from auth.users u
  where u.id = any (p_user_ids)
  on conflict do nothing
  returning reminder_claims.user_id;
end;
$$;

revoke execute on function public.claim_reminder_slots(date, public.reminder_slot, uuid[]) from public, anon;
grant execute on function public.claim_reminder_slots(date, public.reminder_slot, uuid[]) to authenticated;

-- Gives back the claim of people no push reached, so a later run of the same
-- slot that day tries them again.
create function public.release_reminder_slots(p_date date, p_slot public.reminder_slot, p_user_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot de recordatorios puede liberar recordatorios.' using errcode = '42501';
  end if;

  delete from public.reminder_claims
  where user_id = any (p_user_ids) and reminder_date = p_date and slot = p_slot;
end;
$$;

revoke execute on function public.release_reminder_slots(date, public.reminder_slot, uuid[]) from public, anon;
grant execute on function public.release_reminder_slots(date, public.reminder_slot, uuid[]) to authenticated;

-- ─── A subscription the browser renewed ──────────────────────────────────────
-- A browser may replace a phone's subscription on its own; its service worker
-- then sends the new one with the old one's address. The new one is saved only
-- for whoever owned the old one: the session that sends it may be someone
-- else's who never turned reminders on there. Answers whether the new one is
-- the caller's now. Runs with the caller's rights: the subscriptions' policies
-- hide, and keep from being deleted, every row that is not theirs. The
-- endpoints travel in the request body, never in a URL that ends up in a log.
create function public.replace_push_subscription(
  p_old_endpoint text,
  p_endpoint text,
  p_p256dh text,
  p_auth text
)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  delete from public.push_subscriptions where endpoint = p_old_endpoint;
  if not found then
    return false;
  end if;

  insert into public.push_subscriptions (endpoint, p256dh, auth)
  values (p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do nothing;

  return exists (select 1 from public.push_subscriptions where endpoint = p_endpoint);
end;
$$;

revoke execute on function public.replace_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.replace_push_subscription(text, text, text, text) to authenticated;
