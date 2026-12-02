-- The farm catalog a technician's phone downloads, and when it did.
--
-- The phone judges where it is against the points and radii of `visitable_farms`; a `fuera`
-- that comes from an old catalog (a point corrected since) has to be explainable. Each
-- download is a row here: who, when, and which catalog (a hash of exactly what was served,
-- and how many farms). Nothing about a person's position, no address of the phone: the
-- catalog is the same for everyone in the same zones, and the phone says nothing to get it.
--
-- Append-only for everyone, like the record of visits, but NOT chained into `om_ledger`:
-- it is not evidence about a person's presence, only about what the phone could have
-- known. Technicians read their own; auditors read all; nobody else reads any.
--
-- Additive only: nothing that exists changes. It runs after `20261202020000_oym_visits`
-- (it uses `om_forbid_change`) and before any later O&M migration.

set local lock_timeout = '3s';

create table public.om_catalog_fetches (
  id uuid primary key default gen_random_uuid(),
  technician_id uuid not null references auth.users (id) on delete restrict,
  fetched_at timestamptz not null default now(),
  catalog_hash text not null check (catalog_hash ~ '^[0-9a-f]{64}$'),
  farm_count integer not null check (farm_count >= 0)
);

create index om_catalog_fetches_technician_idx on public.om_catalog_fetches (technician_id, fetched_at desc);
create index om_catalog_fetches_fetched_idx on public.om_catalog_fetches (fetched_at);

alter table public.om_catalog_fetches enable row level security;
create policy om_catalog_fetches_select on public.om_catalog_fetches for select to authenticated
  using (technician_id = auth.uid() or public.is_auditor());

-- Only the function below writes; not even the API's roles may try.
revoke all on public.om_catalog_fetches from anon;
revoke insert, update, delete, truncate on public.om_catalog_fetches from authenticated;

create trigger om_catalog_fetches_immutable before update or delete on public.om_catalog_fetches
  for each row execute function public.om_forbid_change();
create trigger om_catalog_fetches_no_truncate before truncate on public.om_catalog_fetches
  for each statement execute function public.om_forbid_change();

-- The catalog and the record of its download, in one statement: what is logged is what is
-- served, never a hash the caller names, and once per catalog per ten minutes. A technician only (anyone else: 42501). The hash
-- is of the catalog as JSON in code order, with the float format pinned, so the same
-- catalog hashes the same; the phone keeps it as its version (the server's ETag).
-- Nothing about terms or readings is asked: the points of the farms are not personal data.
create function public.fetch_visitable_farms()
returns table (catalog_hash text, farms jsonb)
language plpgsql
security definer
set search_path = ''
set extra_float_digits = '1'
as $$
#variable_conflict use_column
declare
  v_farms jsonb;
  v_hash text;
begin
  if auth.uid() is null or not public.is_om_technician() then
    raise exception 'No eres técnico de O&M.' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(f) order by f.code, f.id), '[]'::jsonb) into v_farms
  from public.visitable_farms() f;
  v_hash := encode(sha256(convert_to(v_farms::text, 'UTF8')), 'hex');

  -- The same catalog to the same technician within OM_CATALOG_LOG_MINUTES (10) is one download
  -- (a phone that asks again and again is not a hundred rows); a different catalog, or the
  -- same one later, is another.
  if not exists (
    select 1 from public.om_catalog_fetches c
    where c.technician_id = auth.uid() and c.catalog_hash = v_hash
      and c.fetched_at > clock_timestamp() - interval '10 minutes'
  ) then
    insert into public.om_catalog_fetches (technician_id, fetched_at, catalog_hash, farm_count)
    values (auth.uid(), clock_timestamp(), v_hash, jsonb_array_length(v_farms));
  end if;

  return query select v_hash, v_farms;
end;
$$;

revoke execute on function public.fetch_visitable_farms() from public, anon;
grant execute on function public.fetch_visitable_farms() to authenticated;

-- The server's service key reads and writes none of it (where the role does not exist, as
-- in a plain Postgres, there is nothing to revoke).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke insert, update, delete, truncate on public.om_catalog_fetches from service_role;
    revoke select on public.om_catalog_fetches from service_role;
  end if;
end $$;
