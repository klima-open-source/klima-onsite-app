-- «Inventario hablado»: the storekeeper SAYS the stock movements («llegaron 40 paneles, salieron 12 para la mesa 3»),
-- the server turns the audio into PROPOSED movements (the same transcription and structured reading the reports go
-- through), the person confirms, edits or discards each one, and what is confirmed is the obra's movement log.
-- Rama aparte `inventario-hablado`: not part of the December release.
--
-- WHAT IS STORED.
--   * `inventory_dictations`: one spoken dictation — who, which obra, when, and the TRANSCRIPT (the audio itself is
--     not kept: what the person said is what the proposals came from). The id is made by the phone, so a retry of the
--     upload is the same dictation.
--   * `inventory_movements`: one movement. A proposal (`propuesto`) is the model's reading and nobody's word until the
--     person confirms it (`confirmado`) or throws it away (`descartado`). `quantity` is null only while it is a
--     proposal: the model never invents a number, and the person fills in what was not said.
--   * `inventory_items`: the obra's catalogue, LEARNED from confirmed movements by a trigger, so the next reading
--     matches what was said before. Nobody writes it directly.
--   * `inventory_item_links`: where Edgar and Camilo map our normalised item key to the external platform's SKU
--     (docs/inventario-conector.md). Empty today; admin only.
--
-- KINDS. `entrada` adds to the stock, `salida` takes from it, `devolucion` is something that CAME BACK to the
-- store (it adds), and `ajuste` is a correction with a direction (`adjust_direction`: `suma` or `resta`). The balance
-- is entradas + devoluciones - salidas ± ajustes, from CONFIRMED movements only (`inventory_balances`).
--
-- NOBODY EDITS A CONFIRMED MOVEMENT. A correction is a new `ajuste`. A trigger refuses any change to a confirmed row
-- except the four `external_*` columns, which carry the hand-off to the external inventory platform: they are written
-- by the server with the person's own token (never the `service_role`), after the response. A discarded row never
-- changes. There are no deletes at all: no grant and no policy.
--
-- WHO. Read: an admin, and the people assigned to the project today in a reporting role (resident, SST, storekeeper);
-- and anyone's own rows by her PERSON (`my_accounts()`), so a person who entered on a new phone still reads what her old
-- one said. Write (propose, edit a proposal, confirm, discard): only OWN rows (`created_by in my_accounts()`) of the
-- storekeeper or the resident assigned to the project. An SST reads and cannot confirm; a storekeeper of another obra
-- reads and writes nothing here.
--
-- Locks on existing tables, held until the migration commits: `projects` and `auth.users` SHARE ROW EXCLUSIVE while the
-- foreign keys are created. Nothing is rewritten. Run it in its own transaction.

set local lock_timeout = '3s';

create type public.inventory_kind as enum ('entrada', 'salida', 'devolucion', 'ajuste');
-- A small closed set; anything else is `otro` with the words said in `unit_other`.
create type public.inventory_unit as enum ('unidad', 'caja', 'rollo', 'metro', 'kilo', 'litro', 'bolsa', 'paquete', 'par', 'otro');
create type public.inventory_status as enum ('propuesto', 'confirmado', 'descartado');
create type public.inventory_adjust_direction as enum ('suma', 'resta');
create type public.inventory_sync_state as enum ('pendiente', 'enviado', 'fallido', 'no_configurado');

-- ─── Who is asking ───────────────────────────────────────────────────────────

-- Who writes movements of this obra: the storekeeper, and the resident, assigned to it today.
create function public.can_move_inventory(p_project_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select public.jwt_role() in ('almacenista', 'residente') and public.is_assigned_to_project(p_project_id)
$$;

revoke execute on function public.can_move_inventory(uuid) from public, anon;
grant execute on function public.can_move_inventory(uuid) to authenticated;

-- Who reads the movements of this obra: an admin, and the reporting roles assigned to it today.
create function public.can_read_inventory(p_project_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select public.is_admin()
      or (public.jwt_role() in ('residente', 'sst', 'almacenista') and public.is_assigned_to_project(p_project_id))
$$;

revoke execute on function public.can_read_inventory(uuid) from public, anon;
grant execute on function public.can_read_inventory(uuid) to authenticated;

-- ─── Dictations ──────────────────────────────────────────────────────────────

create table public.inventory_dictations (
  -- Made by the phone with the recording, so a retry of the upload is the same dictation.
  id uuid primary key,
  project_id uuid not null references public.projects (id),
  created_by uuid not null default auth.uid() references auth.users (id),
  -- What was said, as Whisper wrote it. Null until it is transcribed.
  transcript text check (transcript is null or char_length(transcript) <= 6000),
  spoken_at timestamptz not null,
  created_at timestamptz not null default now(),
  -- Set once the proposals were made (or none was found): a dictation read is never read again.
  read_at timestamptz,
  -- The composite key the movements point at, so a movement can never name a dictation of another obra.
  unique (id, project_id)
);

create index inventory_dictations_project_idx on public.inventory_dictations (project_id, created_at);
create index inventory_dictations_created_by_idx on public.inventory_dictations (created_by);

alter table public.inventory_dictations enable row level security;

create policy inventory_dictations_select on public.inventory_dictations for select to authenticated
  using (public.can_read_inventory(project_id) or created_by in (select public.my_accounts()));
create policy inventory_dictations_insert on public.inventory_dictations for insert to authenticated
  with check (
    created_by = auth.uid() and read_at is null
    and public.can_move_inventory(project_id)
  );
-- Only to write the transcript and mark it read, and only while it is not read yet.
create policy inventory_dictations_update on public.inventory_dictations for update to authenticated
  using (created_by in (select public.my_accounts()) and read_at is null and public.can_move_inventory(project_id))
  with check (created_by in (select public.my_accounts()) and public.can_move_inventory(project_id));

revoke all on public.inventory_dictations from public, anon, authenticated;
grant select on public.inventory_dictations to authenticated;
grant insert (id, project_id, transcript, spoken_at) on public.inventory_dictations to authenticated;
grant update (transcript, read_at) on public.inventory_dictations to authenticated;

-- ─── Movements ───────────────────────────────────────────────────────────────

create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id),
  -- The spoken source: the dictation these were read from. Null for what no dictation made.
  dictation_id uuid,
  kind public.inventory_kind not null,
  -- Only an `ajuste` has one: it is what makes a positive quantity a correction up or down.
  adjust_direction public.inventory_adjust_direction,
  -- The item as it was SAID, and the normalised key the balance and the catalogue group by.
  item_name text not null check (char_length(btrim(item_name)) between 1 and 80),
  item_key text not null check (char_length(item_key) between 1 and 80 and item_key = lower(btrim(item_key))),
  -- Null only while it is a proposal: the model never invents a number.
  quantity numeric(12, 3) check (quantity is null or (quantity > 0 and quantity <= 1000000)),
  unit public.inventory_unit not null,
  unit_other text check (unit_other is null or char_length(btrim(unit_other)) between 1 and 20),
  -- Where it went to (a salida) or came from (an entrada), in the words said.
  place text check (place is null or char_length(btrim(place)) between 1 and 80),
  note text check (note is null or char_length(btrim(note)) between 1 and 200),
  spoken_at timestamptz not null,
  -- The account that acted. «Mine» is read by person (`my_accounts()`).
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  status public.inventory_status not null default 'propuesto',
  confirmed_at timestamptz,
  -- THE HAND-OFF to the external inventory platform (docs/inventario-conector.md). Nothing here is ours to decide:
  -- the connector (`server/utils/inventory-connector.ts`) says what happened.
  external_sync_state public.inventory_sync_state not null default 'pendiente',
  external_ref text check (external_ref is null or char_length(external_ref) between 1 and 200),
  external_error text check (external_error is null or char_length(external_error) between 1 and 300),
  -- Pushes tried, so a movement the platform keeps refusing is not tried forever.
  external_attempts smallint not null default 0 check (external_attempts >= 0),
  foreign key (dictation_id, project_id) references public.inventory_dictations (id, project_id),
  check ((unit = 'otro') = (unit_other is not null)),
  check ((kind = 'ajuste') = (adjust_direction is not null)),
  check ((status = 'confirmado') = (confirmed_at is not null)),
  -- A confirmed movement has its number: only a proposal may be missing it.
  check (status <> 'confirmado' or quantity is not null),
  check (external_ref is null or external_sync_state = 'enviado'),
  check (external_error is null or external_sync_state = 'fallido'),
  -- Nothing leaves for the platform before the person has confirmed it.
  check (status = 'confirmado' or (external_sync_state = 'pendiente' and external_attempts = 0))
);

create index inventory_movements_project_status_idx on public.inventory_movements (project_id, status, created_at);
create index inventory_movements_confirmed_idx on public.inventory_movements (project_id, confirmed_at desc) where status = 'confirmado';
create index inventory_movements_balance_idx on public.inventory_movements (project_id, item_key) where status = 'confirmado';
create index inventory_movements_created_by_idx on public.inventory_movements (created_by);
create index inventory_movements_dictation_idx on public.inventory_movements (dictation_id, project_id) where dictation_id is not null;
-- What is waiting for the platform: confirmed and not sent.
create index inventory_movements_unsent_idx on public.inventory_movements (project_id, confirmed_at)
  where status = 'confirmado' and external_sync_state <> 'enviado';

alter table public.inventory_movements enable row level security;

create policy inventory_movements_select on public.inventory_movements for select to authenticated
  using (public.can_read_inventory(project_id) or created_by in (select public.my_accounts()));
-- A proposal, her own, in an obra she is assigned to. Nothing is born confirmed.
create policy inventory_movements_insert on public.inventory_movements for insert to authenticated
  with check (
    created_by = auth.uid() and status = 'propuesto'
    and public.can_move_inventory(project_id)
  );
-- Her own rows, while she is still assigned. Which changes are allowed is the trigger's (below).
create policy inventory_movements_update on public.inventory_movements for update to authenticated
  using (created_by in (select public.my_accounts()) and public.can_move_inventory(project_id))
  with check (created_by in (select public.my_accounts()) and public.can_move_inventory(project_id));
-- No delete policy and no delete grant: a movement is never deleted, a correction is a new `ajuste`.

revoke all on public.inventory_movements from public, anon, authenticated;
grant select on public.inventory_movements to authenticated;
grant insert (
  id, project_id, dictation_id, kind, adjust_direction, item_name, item_key, quantity, unit, unit_other, place, note, spoken_at
) on public.inventory_movements to authenticated;
grant update (
  kind, adjust_direction, item_name, item_key, quantity, unit, unit_other, place, note, status,
  external_sync_state, external_ref, external_error, external_attempts
) on public.inventory_movements to authenticated;

-- What may change, and when. Security INVOKER: it only reads the two rows it is given.
create function public.guard_inventory_movement() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_external text[] := array['external_sync_state', 'external_ref', 'external_error', 'external_attempts'];
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_key text;
begin
  if old.status = 'descartado' then
    raise exception 'Un movimiento descartado ya no se cambia.' using errcode = 'P0001';
  end if;

  if old.status = 'confirmado' then
    -- Only the hand-off to the platform moves: everything else, status included, is as it was confirmed.
    foreach v_key in array v_external loop
      v_old := v_old - v_key;
      v_new := v_new - v_key;
    end loop;
    if v_old <> v_new then
      raise exception 'Un movimiento confirmado no se edita: se corrige con un ajuste.' using errcode = 'P0001';
    end if;
    -- What the platform already has stays sent; the attempts only go up.
    if old.external_sync_state = 'enviado' and new.external_sync_state <> 'enviado' then
      raise exception 'Un movimiento ya enviado no vuelve a pendiente.' using errcode = 'P0001';
    end if;
    if new.external_attempts < old.external_attempts then
      raise exception 'Los intentos de envío no se reducen.' using errcode = 'P0001';
    end if;
    return new;
  end if;

  -- A proposal: free to edit, then confirmed or discarded. The hand-off is not touched before it is confirmed.
  if new.external_sync_state <> old.external_sync_state or new.external_ref is not null
     or new.external_error is not null or new.external_attempts <> old.external_attempts then
    raise exception 'Todavía no se envía nada de lo que no está confirmado.' using errcode = 'P0001';
  end if;
  if new.status = 'confirmado' then
    new.confirmed_at := public.report_clock();
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_inventory_movement() from public, anon, authenticated;

create trigger inventory_movements_guard before update on public.inventory_movements
  for each row execute function public.guard_inventory_movement();

-- ─── The catalogue, learned ──────────────────────────────────────────────────

create table public.inventory_items (
  project_id uuid not null references public.projects (id),
  item_key text not null check (char_length(item_key) between 1 and 80),
  -- The last way it was said.
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  unit public.inventory_unit not null,
  unit_other text check (unit_other is null or char_length(btrim(unit_other)) between 1 and 20),
  times_seen integer not null default 1 check (times_seen >= 1),
  last_seen_at timestamptz not null,
  primary key (project_id, item_key),
  check ((unit = 'otro') = (unit_other is not null))
);

create index inventory_items_recent_idx on public.inventory_items (project_id, last_seen_at desc);

alter table public.inventory_items enable row level security;

create policy inventory_items_select on public.inventory_items for select to authenticated
  using (public.can_read_inventory(project_id));
-- No insert, update or delete policy and no such grant: `learn_inventory_item` is the only writer.

revoke all on public.inventory_items from public, anon, authenticated;
grant select on public.inventory_items to authenticated;

-- A movement just confirmed teaches the catalogue of its obra: the key, how it was said and in which unit.
create function public.learn_inventory_item() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.inventory_items (project_id, item_key, display_name, unit, unit_other, last_seen_at)
  values (new.project_id, new.item_key, new.item_name, new.unit, new.unit_other, new.confirmed_at)
  on conflict (project_id, item_key) do update
    set display_name = excluded.display_name,
        unit = excluded.unit,
        unit_other = excluded.unit_other,
        times_seen = public.inventory_items.times_seen + 1,
        last_seen_at = excluded.last_seen_at;
  return null;
end;
$$;

revoke execute on function public.learn_inventory_item() from public, anon, authenticated;

create trigger inventory_movements_learn after update of status on public.inventory_movements
  for each row when (old.status = 'propuesto' and new.status = 'confirmado')
  execute function public.learn_inventory_item();

-- ─── The balance ─────────────────────────────────────────────────────────────

-- Per item and unit (two units of one item are never added together), from CONFIRMED movements only:
-- entradas + devoluciones - salidas ± ajustes. Runs with the caller's rights: the policies decide what she sums.
create function public.inventory_balances(p_project_id uuid, p_limit integer, p_offset integer)
returns table (item_key text, item_name text, unit public.inventory_unit, unit_other text, balance numeric, moved_at timestamptz)
language sql stable
set search_path = ''
as $$
  select m.item_key,
         (array_agg(m.item_name order by m.confirmed_at desc))[1],
         m.unit,
         m.unit_other,
         sum(case
               when m.kind in ('entrada', 'devolucion') then m.quantity
               when m.kind = 'salida' then -m.quantity
               when m.adjust_direction = 'suma' then m.quantity
               else -m.quantity
             end),
         max(m.confirmed_at)
  from public.inventory_movements m
  where m.project_id = p_project_id and m.status = 'confirmado'
  group by m.item_key, m.unit, m.unit_other
  order by m.item_key, m.unit, m.unit_other nulls first
  limit least(coalesce(p_limit, 50), 200) offset greatest(coalesce(p_offset, 0), 0)
$$;

revoke execute on function public.inventory_balances(uuid, integer, integer) from public, anon;
grant execute on function public.inventory_balances(uuid, integer, integer) to authenticated;

-- ─── The doors the server uses ───────────────────────────────────────────────

-- Saves what the model proposed for a dictation, and marks the dictation read, in ONE transaction: a retry after a lost
-- answer can never leave proposals twice. Security INVOKER: the policies decide, so a person saves only into her own
-- dictation. A dictation already read, or not hers, saves nothing and answers 0 — the same answer for both.
create function public.save_inventory_proposals(p_dictation_id uuid, p_movements jsonb) returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_project uuid;
  v_spoken timestamptz;
  v_saved integer;
begin
  select d.project_id, d.spoken_at into v_project, v_spoken
  from public.inventory_dictations d
  where d.id = p_dictation_id and d.read_at is null and d.created_by in (select public.my_accounts());
  if v_project is null then
    return 0;
  end if;

  insert into public.inventory_movements (
    id, project_id, dictation_id, kind, adjust_direction, item_name, item_key, quantity, unit, unit_other, place, note, spoken_at
  )
  select m.id, v_project, p_dictation_id, m.kind, m.adjust_direction, m.item_name, m.item_key, m.quantity, m.unit,
         m.unit_other, m.place, m.note, v_spoken
  from jsonb_to_recordset(coalesce(p_movements, '[]'::jsonb)) as m (
    id uuid, kind public.inventory_kind, adjust_direction public.inventory_adjust_direction, item_name text,
    item_key text, quantity numeric, unit public.inventory_unit, unit_other text, place text, note text
  );
  get diagnostics v_saved = row_count;

  update public.inventory_dictations set read_at = public.report_clock() where id = p_dictation_id;
  return v_saved;
end;
$$;

revoke execute on function public.save_inventory_proposals(uuid, jsonb) from public, anon;
grant execute on function public.save_inventory_proposals(uuid, jsonb) to authenticated;

-- «Confirmar»: the proposals the person kept, with the edits she made (the whole movement as she left it), and the
-- ones she threw away, all or nothing. Answers the ids confirmed NOW: a proposal already decided (a retry) is left as it
-- is and not answered. Security INVOKER: only her own proposals move, and the trigger above decides what may change.
create function public.confirm_inventory_movements(p_confirm jsonb, p_discard uuid[]) returns setof uuid
language plpgsql
set search_path = ''
as $$
declare
  v_edit record;
  v_id uuid;
begin
  for v_edit in
    select * from jsonb_to_recordset(coalesce(p_confirm, '[]'::jsonb)) as e (
      id uuid, kind public.inventory_kind, adjust_direction public.inventory_adjust_direction, item_name text,
      item_key text, quantity numeric, unit public.inventory_unit, unit_other text, place text
    )
  loop
    update public.inventory_movements m
    set kind = v_edit.kind, adjust_direction = v_edit.adjust_direction, item_name = v_edit.item_name,
        item_key = v_edit.item_key, quantity = v_edit.quantity, unit = v_edit.unit, unit_other = v_edit.unit_other,
        place = v_edit.place, status = 'confirmado'
    where m.id = v_edit.id and m.status = 'propuesto' and m.created_by in (select public.my_accounts())
    returning m.id into v_id;
    if found then
      return next v_id;
    end if;
  end loop;

  update public.inventory_movements m set status = 'descartado'
  where m.id = any (coalesce(p_discard, '{}'::uuid[])) and m.status = 'propuesto' and m.created_by in (select public.my_accounts());
end;
$$;

revoke execute on function public.confirm_inventory_movements(jsonb, uuid[]) from public, anon;
grant execute on function public.confirm_inventory_movements(jsonb, uuid[]) to authenticated;

-- ─── The link to the platform's SKUs ─────────────────────────────────────────

-- Where the mapping between OUR item key and the platform's SKU belongs (docs/inventario-conector.md). Empty today.
create table public.inventory_item_links (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id),
  item_key text not null check (char_length(item_key) between 1 and 80),
  platform_sku text not null check (char_length(btrim(platform_sku)) between 1 and 120),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  unique (project_id, item_key)
);

create index inventory_item_links_created_by_idx on public.inventory_item_links (created_by);

alter table public.inventory_item_links enable row level security;

create policy inventory_item_links_select on public.inventory_item_links for select to authenticated using (public.is_admin());
create policy inventory_item_links_insert on public.inventory_item_links for insert to authenticated
  with check (public.is_admin() and created_by = auth.uid());
create policy inventory_item_links_update on public.inventory_item_links for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
-- No delete: a wrong mapping is corrected (`platform_sku`), never lost.

revoke all on public.inventory_item_links from public, anon, authenticated;
grant select on public.inventory_item_links to authenticated;
grant insert (project_id, item_key, platform_sku) on public.inventory_item_links to authenticated;
grant update (platform_sku) on public.inventory_item_links to authenticated;

-- The platform's SKU of each item key of an obra, for the push to the platform (`inventory_item_links` is the admin's
-- to edit and to read; whoever pushes runs with the person's own token, so it reads through this). Only the keys asked
-- for, and only to someone who reads that obra's inventory. Security DEFINER, and nothing else of the table leaves.
create function public.inventory_platform_skus(p_project_id uuid, p_item_keys text[])
returns table (item_key text, platform_sku text)
language sql stable
security definer
set search_path = ''
as $$
  select l.item_key, l.platform_sku
  from public.inventory_item_links l
  where public.can_read_inventory(p_project_id) and l.project_id = p_project_id
    and l.item_key = any (coalesce(p_item_keys, '{}'::text[]))
$$;

revoke execute on function public.inventory_platform_skus(uuid, text[]) from public, anon;
grant execute on function public.inventory_platform_skus(uuid, text[]) to authenticated;
