-- Reminders on the phone: at 8:30 a.m. and 5:00 p.m. (Colombia), a
-- notification to each resident who has not sent that moment's report.
--
-- A scheduled job sends them. It has no resident's session, and the service
-- role is not an option, so it signs in as a robot account of its own: an
-- ordinary user whose role, `robot_recordatorios`, is in no project and
-- supervises nothing. The four functions below are the whole of what that role
-- opens. See docs/adr/0002-recordatorios-robot.md.

-- ─── Where each phone receives notifications ─────────────────────────────────
-- One row per browser that said yes. The endpoint is the push service's address
-- for that browser, and with the two keys it is all that is needed to reach it:
-- each person sees, saves and deletes only their own.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) between 1 and 200),
  auth text not null check (char_length(auth) between 1 and 100),
  created_at timestamptz not null default now()
);

create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

-- No update policy: a subscription is replaced, never edited.
create policy push_subscriptions_select on public.push_subscriptions for select to authenticated
  using (user_id = auth.uid());
create policy push_subscriptions_insert on public.push_subscriptions for insert to authenticated
  with check (user_id = auth.uid());
create policy push_subscriptions_delete on public.push_subscriptions for delete to authenticated
  using (user_id = auth.uid());

-- Deletes one of the caller's own subscriptions. A function, not a filtered
-- DELETE on the table, only so the endpoint travels in the request body and
-- never in a URL that ends up in a log. Runs with the caller's rights: the
-- policy above still decides.
create function public.delete_push_subscription(p_endpoint text) returns void
language sql
set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint
$$;

revoke execute on function public.delete_push_subscription(text) from public, anon;
grant execute on function public.delete_push_subscription(text) to authenticated;

-- ─── Reminders already sent ──────────────────────────────────────────────────
-- Who has been reminded of which report. A row is claimed before the push goes
-- out, so two runs of the job at once never remind anyone twice: the second
-- finds the person taken. Nobody reads or writes it through the API: only the
-- robot's functions.
create table public.reminders_sent (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The Colombian day the reminder was about.
  report_date date not null,
  kind public.report_kind not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, report_date, kind)
);

alter table public.reminders_sent enable row level security;
-- No policy, and no grant to fall back on either.
revoke all on public.reminders_sent from anon, authenticated;

-- ─── The robot ───────────────────────────────────────────────────────────────

create function public.is_reminder_bot() returns boolean
language sql stable
set search_path = ''
as $$
  select public.jwt_role() = 'robot_recordatorios'
$$;

-- Who to remind of `p_kind` on `p_date`: residents of active, non-test projects
-- who have not sent that report on one of them and were not reminded of it yet.
-- One row per subscription, with the person's first name and the projects still
-- missing the report — what the notification says, and nothing more.
--
-- Definer rights because it reads residents and reports of every project, which
-- the robot's own policies do not allow; the first line is what keeps anyone
-- else out.
create function public.pending_reminders(p_date date, p_kind public.report_kind)
returns table (
  user_id uuid,
  first_name text,
  -- In the same order as project_names, by name.
  project_ids uuid[],
  project_names text[],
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
  with pending as (
    select
      u.id as user_id,
      -- The first word of the name an admin set; never the email.
      split_part(trim(coalesce(u.raw_app_meta_data ->> 'name', '')), ' ', 1) as first_name,
      array_agg(p.id order by p.name) as project_ids,
      array_agg(p.name order by p.name) as project_names
    from auth.users u
    join public.project_members m on m.user_id = u.id
    join public.projects p on p.id = m.project_id
    where u.raw_app_meta_data ->> 'role' = 'residente'
      and p.active
      and not p.is_test
      and not exists (
        select 1 from public.reports r
        where r.project_id = p.id
          and r.author_id = u.id
          and r.report_date = p_date
          and r.kind = p_kind
      )
      and not exists (
        select 1 from public.reminders_sent s
        where s.user_id = u.id and s.report_date = p_date and s.kind = p_kind
      )
    group by u.id
  )
  select pe.user_id, pe.first_name, pe.project_ids, pe.project_names, s.endpoint, s.p256dh, s.auth
  from pending pe
  join public.push_subscriptions s on s.user_id = pe.user_id
  order by pe.user_id, s.created_at;
end;
$$;

revoke execute on function public.pending_reminders(date, public.report_kind) from public, anon;
grant execute on function public.pending_reminders(date, public.report_kind) to authenticated;

-- Claims the reminder of `p_kind` on `p_date` for these people, before it is
-- sent, and returns those it actually claimed: someone another run already
-- claimed is left out, and that run reminds them. One statement, so two runs
-- at once can never both claim the same person. Ids that are not accounts are
-- ignored rather than failing the others.
create function public.claim_reminders(p_date date, p_kind public.report_kind, p_user_ids uuid[])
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
  insert into public.reminders_sent (user_id, report_date, kind)
  select u.id, p_date, p_kind
  from auth.users u
  where u.id = any (p_user_ids)
  on conflict do nothing
  returning reminders_sent.user_id;
end;
$$;

revoke execute on function public.claim_reminders(date, public.report_kind, uuid[]) from public, anon;
grant execute on function public.claim_reminders(date, public.report_kind, uuid[]) to authenticated;

-- Gives back the claim of people no push reached, so a later run of the same
-- moment tries them again.
create function public.release_reminders(p_date date, p_kind public.report_kind, p_user_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot de recordatorios puede liberar recordatorios.' using errcode = '42501';
  end if;

  delete from public.reminders_sent
  where user_id = any (p_user_ids) and report_date = p_date and kind = p_kind;
end;
$$;

revoke execute on function public.release_reminders(date, public.report_kind, uuid[]) from public, anon;
grant execute on function public.release_reminders(date, public.report_kind, uuid[]) to authenticated;

-- Removes a subscription the push service answered 404 or 410 for: the browser
-- revoked it or it expired, and it will never work again.
create function public.forget_push_subscription(p_endpoint text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Who may clean up after a push: the reminders robot.
  if not public.is_reminder_bot() then
    raise exception 'Solo quien envía notificaciones puede olvidar una suscripción.' using errcode = '42501';
  end if;

  delete from public.push_subscriptions where endpoint = p_endpoint;
end;
$$;

revoke execute on function public.forget_push_subscription(text) from public, anon;
grant execute on function public.forget_push_subscription(text) to authenticated;
