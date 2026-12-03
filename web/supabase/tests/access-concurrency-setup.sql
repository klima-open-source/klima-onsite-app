-- The fixtures of the access races (test-db.sh runs them after access.sql, whose functions it uses). Committed on
-- purpose: the sessions that race are separate connections.
select test.cedula_setup();
create table test.cc (k text primary key, v text not null);
create table test.cc_results (k text primary key, outcome text not null, waited_ms integer);
create function test.cc(p_key text) returns text language sql stable as $$
  select v from test.cc where k = p_key
$$;
grant usage on schema test to authenticated, anon;
grant select on test.cc to authenticated;

-- X: active, with her PIN, for the races of an entry against a retirement.
select test.person('nora', '2000000001', 'almacenista');
insert into test.cc values ('x_person', test.person_id('2000000001')::text);
insert into test.cc select 'd' || g, test.new_account()::text from generate_series(1, 10) g;
-- Y, Z: registered, each with a key, for the races of an activation against a reset and against itself.
insert into test.cc values ('k_y', test.register('dario', '2000000002'));
insert into test.cc values ('y_person', test.person_id('2000000002')::text);
insert into test.cc values ('k_z', test.register('dario', '2000000003'));
insert into test.cc values ('z_person', test.person_id('2000000003')::text);
-- W: registered, then activated by A while B resets her.
insert into test.cc values ('k_w', test.register('dario', '2000000004'));
insert into test.cc values ('w_person', test.person_id('2000000004')::text);
-- Q: active, for the race of an entry against a late retirement.
select test.person('omar', '2000000005', 'almacenista');
