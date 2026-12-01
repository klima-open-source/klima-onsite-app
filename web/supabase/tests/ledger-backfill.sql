-- After the visits migration over rows that were there before it (legacy-om-evidence.sql):
-- they are chained in the order they happened, the chain verifies, and it goes on.
do $$
begin
  assert (select array_agg(table_name || ':' || row_id order by seq) from public.om_ledger)
    = array[
      'terms_acceptances:30000000-0000-0000-0000-00000000b301',
      'om_farm_points:40000000-0000-0000-0000-00000000b401',
      'om_farm_points:40000000-0000-0000-0000-00000000b402'],
    'the decision and the two corrections are chained by when they were written';
  assert (select prev_hash from public.om_ledger order by seq limit 1) = repeat('0', 64), 'from the start of the chain';
end $$;

begin;
-- The robot's session: verifying is for auditors and the robot, and only the claims are needed here.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000010","app_metadata":{"role":"robot_recordatorios"}}', true);
do $$
begin
  assert (select (ok, checked) from public.verify_om_ledger()) = (true, 3::bigint), 'what was chained verifies';
end $$;
commit;

-- A correction written after the migration continues the same chain.
insert into public.om_farm_points (project_id, latitude, longitude, radius_m, reason, set_by, set_by_name)
values ('10000000-0000-0000-0000-00000000b101', 9.5, -74.5, 300, 'Otra corrección', '00000000-0000-0000-0000-00000000b001', 'Lalo Legado');
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000010","app_metadata":{"role":"robot_recordatorios"}}', true);
do $$
begin
  assert (select (ok, checked) from public.verify_om_ledger()) = (true, 4::bigint), 'and the chain goes on after it';
end $$;
commit;
