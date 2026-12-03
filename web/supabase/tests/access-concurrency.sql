-- After test-db.sh made the way in race: an entry against a retirement, an activation against a reset and against
-- itself, each with one session holding the person's lock inside an open transaction while the other arrived. Whoever
-- comes second finds the person as the first left her, and nothing gets through that the first one shut.
begin;
do $$
declare
  x uuid := test.cc('x_person')::uuid;
  y uuid := test.cc('y_person')::uuid;
  z uuid := test.cc('z_person')::uuid;
  w uuid := test.cc('w_person')::uuid;
begin
  -- 1. A retirement, and an entry that began after it began: the entry finds her retired.
  assert (select status::text from public.people where id = x) = 'retirado', 'X was retired by A';
  assert (select user_id from public.people where id = x) = '00000000-0000-0000-0000-0000ce0000a1', 'and B, who arrived while A held the lock, did not take her binding';
  assert not exists (select 1 from public.project_assignments where user_id = test.cc('d1')::uuid), 'nor was an assignment put on his account';
  assert (select outcome from test.cc_results where k = 'b_retired_entry') = 'credenciales_invalidas', 'B was told the neutral thing';
  assert (select waited_ms from test.cc_results where k = 'b_retired_entry') >= 700, 'and he waited for A: the lock is held to the commit';
  -- 2. An entry, and a retirement that arrived while it held the lock: the retirement ends what the entry made.
  assert (select status::text from public.people where id = (select id from public.people where cedula_hmac = test.hmac('2000000005'))) = 'retirado', 'the late retirement landed';
  assert not exists (select 1 from public.project_assignments where ended_at is null and user_name = 'Persona omar'), 'and left no open assignment: not even one made by the entry in flight';
  assert (select outcome from test.cc_results where k = 'a_entry_then_retire') = 'ok', 'the entry that came first was fine';
  -- 3. A reset, and an activation with the key it replaced: the old key is dead.
  assert (select outcome from test.cc_results where k = 'b_old_key') = 'credenciales_invalidas', 'the superseded key does not activate';
  assert (select waited_ms from test.cc_results where k = 'b_old_key') >= 700, 'after waiting for the reset to commit';
  assert (select user_id from public.people where id = y) = test.cc('d4')::uuid, 'she is bound to the account of the NEW key, never to the one that came with the revoked one';
  assert (select outcome from test.cc_results where k = 'y_new_key') = 'ok', 'the new key opens';
  -- 4. The same key twice at once: exactly one wins.
  assert (select count(*) from test.cc_results where k like 'z_%' and outcome = 'ok') = 1 and (select count(*) from test.cc_results where k like 'z_%') = 2,
    'two activations with one key: one succeeds and the other is told the neutral thing';
  assert (select count(*) from public.project_assignments where ended_at is null and user_name = 'Persona 0003') = 1, 'one account, one assignment';
  -- 5. An activation, and a reset that arrived while it held the lock: the reset comes after and wins, the account loses its role.
  assert (select status::text from public.people where id = w) = 'registrada' and (select user_id from public.people where id = w) is null, 'the reset left her registered and bound to nobody';
  assert not exists (select 1 from public.project_assignments where ended_at is null and user_id = test.cc('d9')::uuid), 'and the account the activation had bound has no assignment';
  assert test.as_uid(test.cc('d9')::uuid, 'select to_jsonb(public.my_role())') = '""', 'and no role';
end $$;
commit;
