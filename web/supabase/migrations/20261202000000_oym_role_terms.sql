-- O&M technicians, the auditor flag and versioned terms and conditions.
--
-- Additive only: nothing that exists changes its signature or its body. The new
-- role needs no schema change: roles are text in `app_metadata`, not an enum
-- type, so `tecnico_oym` can be written and used in the same transaction.
-- Accepting the terms is a precondition for O&M features alone; nothing here is
-- asked of a resident sending a report.

-- ─── Types ───────────────────────────────────────────────────────────────────

set local lock_timeout = '3s';

create type public.client_platform as enum ('android', 'ios', 'web');

-- ─── Who is asking ───────────────────────────────────────────────────────────

create function public.is_om_technician() returns boolean
language sql stable
set search_path = ''
as $$
  select public.jwt_role() = 'tecnico_oym'
$$;

-- The flag is written only by the operator (`app_metadata`, like the role, never
-- `user_metadata`, which the user edits), must be the JSON literal `true` (not the
-- string "true"), and needs a role that reads everything.
create function public.is_auditor() returns boolean
language sql stable
set search_path = ''
as $$
  select public.is_supervisor()
    and coalesce((auth.jwt() -> 'app_metadata' -> 'auditor') = 'true'::jsonb, false)
$$;

-- Whether the session carries one of the app's roles. The one list: any other role, or none, is not one
-- (deny by default), and a role added to the app is added here.
create function public.has_app_role() returns boolean
language sql stable
set search_path = ''
as $$
  select public.jwt_role() in ('admin', 'coordinador', 'calidad', 'lider_regional', 'residente', 'tecnico_oym')
$$;

-- A demo account (store review, tests on phones) sees test farms only.
create function public.is_demo_account() returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' -> 'demo') = 'true'::jsonb, false)
$$;

-- ─── Published texts ─────────────────────────────────────────────────────────

create table public.terms_versions (
  version text primary key check (version ~ '^\d{4}-\d{2}-\d{2}$'),
  text_sha256 text not null check (text_sha256 ~ '^[0-9a-f]{64}$'),
  published_at timestamptz not null default now(),
  -- Whether the text authorizes the farm entry record for EVERY account (the clause of identidad-cuentas-reporte
  -- §R.6.4). A technician's entries rest on any text he accepted (his clause covers them); anyone else's only on
  -- one that says so here. Set when legal approves the text, in the migration that publishes it.
  covers_site_presence boolean not null default false
);

alter table public.terms_versions enable row level security;
create policy terms_versions_select on public.terms_versions for select to authenticated using (true);
revoke all on public.terms_versions from anon;
revoke insert, update, delete, truncate on public.terms_versions from authenticated;

-- A version's row enters in its own migration, when legal approves the text. With
-- no row, the server answers that the terms are not published yet.

-- ─── Decisions ───────────────────────────────────────────────────────────────

create table public.terms_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  user_name text not null check (char_length(user_name) between 1 and 120),
  role text not null check (char_length(role) between 1 and 40),
  terms_version text not null references public.terms_versions (version),
  accepted boolean not null,
  platform public.client_platform not null,
  app_version text not null check (char_length(app_version) between 1 and 40),
  client_decided_at timestamptz,
  decided_at timestamptz not null default now()
);

create index terms_acceptances_user_decided_idx on public.terms_acceptances (user_id, decided_at desc);
create index terms_acceptances_version_idx on public.terms_acceptances (terms_version);

alter table public.terms_acceptances enable row level security;
create policy terms_acceptances_select on public.terms_acceptances for select to authenticated
  using (user_id = auth.uid() or public.is_supervisor());
revoke all on public.terms_acceptances from anon;
revoke insert, update, delete, truncate on public.terms_acceptances from authenticated;

-- The server's service key is never used here, and a text is published only by a
-- migration run by the owner: nothing planned needs it to write these two tables.
-- (Where the role does not exist, as in a plain Postgres, there is nothing to revoke.)
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke insert, update, delete, truncate on public.terms_acceptances, public.terms_versions
      from service_role;
  end if;
end $$;

-- What was decided is never rewritten, not even by the table's owner or a role
-- that bypasses RLS: the privileges above stop the app's roles, this stops the rest.
create function public.terms_append_only() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Los términos y sus decisiones solo se agregan: no se cambian ni se borran.';
end;
$$;

revoke execute on function public.terms_append_only() from public, anon, authenticated;

create trigger terms_acceptances_append_only
  before update or delete on public.terms_acceptances
  for each row execute function public.terms_append_only();
create trigger terms_acceptances_no_truncate
  before truncate on public.terms_acceptances
  for each statement execute function public.terms_append_only();
create trigger terms_versions_append_only
  before update or delete on public.terms_versions
  for each row execute function public.terms_append_only();
create trigger terms_versions_no_truncate
  before truncate on public.terms_versions
  for each statement execute function public.terms_append_only();

-- ─── Recording ───────────────────────────────────────────────────────────────

-- Records the caller's own decision on the text currently published (the newest
-- one already in force). Who, the name and the role come from the session, never
-- from the arguments; the time is the server's. Every decision is a row, also a
-- refusal, and a later one does not erase an earlier one. `p_id` is minted by the
-- phone so that a retry after a lost answer saves nothing twice: it only counts as
-- a retry when the row is the caller's own and says the same thing.
create function public.record_terms_decision(
  p_id uuid,
  p_version text,
  p_text_sha256 text,
  p_accepted boolean,
  p_platform public.client_platform,
  p_app_version text,
  p_client_decided_at timestamptz
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted integer;
begin
  if auth.uid() is null or not public.has_app_role() then
    raise exception 'Solo las personas de la app deciden sobre los términos.' using errcode = '42501';
  end if;

  if p_id is null or p_accepted is null or p_platform is null then
    raise exception 'Faltan datos de la decisión.' using errcode = '22023';
  end if;

  -- The pair must be the current published text: the newest one, with its hash.
  if not exists (
    select 1
    from (
      select v.version, v.text_sha256
      from public.terms_versions v
      where v.published_at <= now()
      order by v.published_at desc, v.version desc
      limit 1
    ) current_terms
    where current_terms.version = p_version and current_terms.text_sha256 = p_text_sha256
  ) then
    raise exception 'Esa versión de los términos no está vigente.' using errcode = '22023';
  end if;

  insert into public.terms_acceptances (
    id, user_id, user_name, role, terms_version, accepted, platform, app_version,
    client_decided_at, decided_at
  ) values (
    p_id,
    auth.uid(),
    left(public.author_display_name(), 120),
    left(public.jwt_role(), 40),
    p_version,
    p_accepted,
    p_platform,
    p_app_version,
    p_client_decided_at,
    clock_timestamp()
  )
  on conflict (id) do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted = 0 and not exists (
    select 1 from public.terms_acceptances a
    where a.id = p_id and a.user_id = auth.uid()
      and a.terms_version = p_version and a.accepted = p_accepted
  ) then
    -- Someone else's id, or the same id with another answer: never reveal nor overwrite.
    raise exception 'Esa decisión no se puede registrar.' using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.record_terms_decision(uuid, text, text, boolean, public.client_platform, text, timestamptz)
  from public, anon;
grant execute on function public.record_terms_decision(uuid, text, text, boolean, public.client_platform, text, timestamptz)
  to authenticated;

-- ─── Reading one's own ───────────────────────────────────────────────────────

-- The newest published version (with its text's hash) and the caller's last
-- decision, in one row. A version counts once its `published_at` has come. Runs
-- with the caller's rights: the policies already show her only her own rows.
create function public.my_terms_status()
returns table (
  current_version text, current_text_sha256 text,
  decided_version text, accepted boolean, decided_at timestamptz
)
language sql stable
set search_path = ''
as $$
  select c.version, c.text_sha256, d.terms_version,
    d.accepted,
    d.decided_at
  from (select 1) one
  left join lateral (
    select v.version, v.text_sha256
    from public.terms_versions v
    where v.published_at <= now()
    order by v.published_at desc, v.version desc
    limit 1
  ) c on true
  left join lateral (
    select a.terms_version, a.accepted, a.decided_at
    from public.terms_acceptances a
    where a.user_id = auth.uid()
    order by a.decided_at desc, a.id desc
    limit 1
  ) d on true
$$;

revoke execute on function public.my_terms_status() from public, anon;
grant execute on function public.my_terms_status() to authenticated;

-- Whether the caller's last decision up to `p_at` was to accept, of any version:
-- a newer version is asked for by the app, not by the database, so that nothing
-- already waiting to be sent gets stuck.
create function public.has_accepted_terms(p_at timestamptz) returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce((
    select a.accepted
    from public.terms_acceptances a
    where a.user_id = auth.uid() and a.decided_at <= p_at
    order by a.decided_at desc, a.id desc
    limit 1
  ), false)
$$;

revoke execute on function public.has_accepted_terms(timestamptz) from public, anon;
grant execute on function public.has_accepted_terms(timestamptz) to authenticated;
