-- After test-db.sh made writers race for the chain: A held the lock inside an open
-- transaction while B tried to write, then two writers wrote 25 corrections each at once.
-- The chain has one order, no two links share a predecessor, and it verifies.
begin;
select test.sign_in_as('ines');
do $$
declare
  v_a record;
  v_b record;
begin
  assert (select count(*) from public.om_ledger where table_name = 'om_farm_points') = 52,
    'every write left its link: 2 + 50';
  assert (select count(*) from public.om_ledger) = (select count(distinct prev_hash) from public.om_ledger),
    'no two links name the same predecessor: the chain did not fork';
  assert (select (ok, checked) from public.verify_om_ledger())
    = (true, (select count(*) from public.om_ledger)), 'and the whole chain verifies';

  select l.seq, l.hash into v_a from public.om_ledger l
    join public.om_farm_points f on f.id::text = l.row_id where f.reason = 'carrera A';
  select l.seq, l.prev_hash into v_b from public.om_ledger l
    join public.om_farm_points f on f.id::text = l.row_id where f.reason = 'carrera B';
  assert v_b.seq = v_a.seq + 1 and v_b.prev_hash = v_a.hash,
    'B, who arrived while A held the lock, came after A and read the head A left';
end $$;
commit;
