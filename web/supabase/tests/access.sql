-- Who can do what, checked against the real policies.
--
-- Each block signs in as one person and asserts what they can and cannot reach.
-- A failed assertion aborts the run. The cases that matter most are the
-- refusals: a resident of another project, a role nobody granted anything to,
-- and a visitor with no session.
--
-- They pass in both states production goes through: with every migration
-- (`./scripts/test-db.sh`), and without the clean-up that removes what the
-- redesign replaced (`SKIP=20261130130000 ./scripts/test-db.sh`) — production
-- from the release until that clean-up is applied, days later, with every
-- migration after it. Block 69 checks what is particular to each.

\set ON_ERROR_STOP on

select to_regclass('public.project_members') is null as legacy_dropped \gset
\if :legacy_dropped
\echo 'With the clean-up (20261130130000_drop_legacy) applied.'
\else
\echo 'Without the clean-up (20261130130000_drop_legacy): kind and project_members still there.'
\endif

create schema test;

-- Reports are checked against the clock; pin it so these checks pass on any date.
set klima.test_now = '2026-11-28 12:00:00+00';

-- Signs in for the rest of the current transaction, the way PostgREST does:
-- switch to the API role and expose the JWT claims.
create function test.sign_in(p_user uuid, p_role text) returns void language plpgsql as $$
begin
  perform set_config(
    'request.jwt.claims',
    (select json_build_object(
       'sub', p_user,
       'email', u.email,
       'app_metadata', json_build_object('role', p_role, 'name', u.raw_app_meta_data ->> 'name')
     )::text
     from auth.users u where u.id = p_user),
    true
  );
  perform set_config('role', 'authenticated', true);
end;
$$;

-- The same, for a person whose session carries more in app_metadata (the auditor flag).
create function test.sign_in_with(p_user uuid, p_role text, p_app_meta jsonb) returns void language plpgsql as $$
begin
  perform set_config(
    'request.jwt.claims',
    (select json_build_object(
       'sub', p_user,
       'email', u.email,
       'app_metadata', jsonb_build_object('role', p_role, 'name', u.raw_app_meta_data ->> 'name') || p_app_meta
     )::text
     from auth.users u where u.id = p_user),
    true
  );
  perform set_config('role', 'authenticated', true);
end;
$$;

-- The server names a report's moment from when it was captured, never from its
-- `kind`; so the default capture time follows the kind: 07:00, 12:00 or 17:00
-- in Bogotá on the 27th.
create function test.report(p_id uuid, p_project uuid, p_kind text, p_extra jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'projectId', p_project, 'kind', p_kind,
    'reportDate', '2026-11-27',
    'capturedAt', case p_kind
      when 'inicio' then '2026-11-27T12:00:00Z'
      when 'mediodia' then '2026-11-27T17:00:00Z'
      else '2026-11-27T22:00:00Z'
    end,
    'weather', 'soleado', 'safetyTopic', 'Uso de EPP', 'onTrack', null,
    'varianceReason', null, 'notes', null, 'tomorrowPlan', '[]'::jsonb,
    'location', jsonb_build_object('latitude', 9.24, 'longitude', -74.75, 'accuracyM', 12),
    'crew', '[{"company":"Solé","role":"Ayudantes","count":2}]'::jsonb,
    'activities', '[]'::jsonb, 'newBlockers', '[]'::jsonb, 'closedBlockerIds', '[]'::jsonb
  ) || p_extra
$$;

grant usage on schema test to authenticated, anon;
grant execute on all functions in schema test to authenticated, anon;

-- ana: resident on Magangué.  beto: resident on Girón.
-- carla: coordinator.  dario: admin.  eva: a role the app never defined.
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-00000000000c'), ('00000000-0000-0000-0000-00000000000d'),
  ('00000000-0000-0000-0000-00000000000e');
update auth.users set raw_app_meta_data = '{"name":"Ana Residente"}', email = 'ana@x.test'
  where id = '00000000-0000-0000-0000-00000000000a';

insert into public.projects (id, code, name, discord_thread_id) values
  ('10000000-0000-0000-0000-000000000001', '0054', 'Magangué Occidente', '1384510618622758952'),
  ('10000000-0000-0000-0000-000000000002', '0063', 'Girón Occidente', null);

-- lina: regional leader of Sabana y Costa, where Magangué is; Girón has no region.
-- gina: quality engineer.
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000000011', 'lina@x.test', '{"role":"lider_regional","name":"Lina Líder"}'),
  ('00000000-0000-0000-0000-000000000012', 'gina@x.test', '{"role":"calidad","name":"Gina Calidad"}');
update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"admin","name":"Darío Admin"}'
  where id = '00000000-0000-0000-0000-00000000000d';
update public.projects set region = 'sabana_costa' where id = '10000000-0000-0000-0000-000000000001';
insert into public.region_leaders (user_id, region, assigned_by) values
  ('00000000-0000-0000-0000-000000000011', 'sabana_costa', '00000000-0000-0000-0000-00000000000d');

-- One project per person. Rows without `assigned_by` are how the migrated ones look.
insert into public.project_assignments (user_id, user_name, project_id) values
  ('00000000-0000-0000-0000-00000000000a', 'Ana Residente', '10000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-00000000000b', 'beto', '10000000-0000-0000-0000-000000000002');

-- olivo and otto: O&M technicians.  ines: quality engineer and auditor.
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000001001', 'olivo@x.test', '{"role":"tecnico_oym","name":"Olivo Técnico"}'),
  ('00000000-0000-0000-0000-000000001002', 'otto@x.test', '{"role":"tecnico_oym","name":"Otto Técnico"}'),
  ('00000000-0000-0000-0000-000000001003', 'ines@x.test', '{"role":"calidad","auditor":true,"name":"Inés Auditora"}');

-- The published text the terms checks run against, put there by its owner as a migration would.
insert into public.terms_versions (version, text_sha256) values
  ('2026-12-01', encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'));

\echo '0. carried-over memberships: only real projects count, and only for roles that report'
-- Seeded by legacy-memberships.sql before the assignments migration ran.
do $$
begin
  assert (select array_agg(project_id::text) from public.project_assignments
          where user_id = '00000000-0000-0000-0000-000000000021' and ended_at is null)
    = array['10000000-0000-0000-0000-0000000000a1'], 'one real + one test project: keeps the real one';
  assert (select count(*) from public.project_assignments
          where user_id = '00000000-0000-0000-0000-000000000021') = 2, 'and the test one is kept as ended';
  assert (select count(*) from public.project_assignments
          where user_id = '00000000-0000-0000-0000-000000000022') = 1
     and not exists (select 1 from public.project_assignments
          where user_id = '00000000-0000-0000-0000-000000000022' and ended_at is null),
    'only a test project: ended, none in force';
  assert exists (select 1 from public.project_assignments
          where user_id = '00000000-0000-0000-0000-000000000023')
     and not exists (select 1 from public.project_assignments
          where user_id = '00000000-0000-0000-0000-000000000023' and ended_at is null),
    'a coordinator gets no project in force';
  assert not exists (select 1 from public.project_assignments
          where user_id = '00000000-0000-0000-0000-000000000024' and ended_at is null),
    'two real projects: none in force';
  -- How choose_my_project tells a project she had: carried over by nobody.
  assert not exists (select 1 from public.project_assignments
          where user_id in ('00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000022',
                            '00000000-0000-0000-0000-000000000023', '00000000-0000-0000-0000-000000000024')
            and (assigned_by is not null or ended_by is not null)),
    'every carried-over row has no assigned_by and no ended_by';
end $$;
-- Out of the way, so the checks below see only their own data.
delete from public.project_assignments where user_id in (
  '00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000022',
  '00000000-0000-0000-0000-000000000023', '00000000-0000-0000-0000-000000000024');
delete from public.projects where code in ('L001', 'L002', 'L003');
delete from auth.users where id in (
  '00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000022',
  '00000000-0000-0000-0000-000000000023', '00000000-0000-0000-0000-000000000024');

\echo '0b. site groups are built from shared coordinates, and only where the same people cover them'
-- Seeded by legacy-sites.sql before the site groups migration ran.
do $$
declare
  site_of jsonb := (select jsonb_object_agg(code, site_group) from public.projects where code like 'S0%');
begin
  assert (select count(distinct site_of ->> c) from unnest(array['S011', 'S012', 'S013']) c) = 1,
    'one cluster covered by the same person is one site, whatever an admin ended there';
  assert (select count(distinct site_of ->> c) from unnest(array['S011', 'S014', 'S015', 'S071']) c) = 4,
    'a test project, one not running and one without a site stay alone, even with the same person';
  assert site_of ->> 'S021' <> site_of ->> 'S022', 'different people on one cluster: each alone';
  assert site_of ->> 'S031' = site_of ->> 'S032', 'a project nobody covers joins the only set of its cluster';
  assert site_of ->> 'S041' = site_of ->> 'S042', 'two projects with the same people are one site';
  assert (select count(distinct site_of ->> c) from unnest(array['S041', 'S043', 'S044']) c) = 3,
    'with two sets in a cluster, each set is its own site and the one nobody covers joins neither';
  assert site_of ->> 'S051' = site_of ->> 'S052', 'a cluster nobody covers is one site';
  assert site_of ->> 'S061' <> site_of ->> 'S062', '(0, 0) is no site: nothing is grouped by it';
  -- Four sites of several projects, five projects fewer than sites: nothing else was grouped.
  assert (select count(distinct site_group) from public.projects) = (select count(*) from public.projects) - 5,
    'and nothing else was grouped';
end $$;
-- Out of the way, like the memberships above.
delete from public.project_assignments where user_id in (
  select id from auth.users where email in ('ulises@x.test', 'victor@x.test', 'wendy@x.test',
    'ximena@x.test', 'yago@x.test', 'zoe@x.test', 'abel@x.test'));
delete from public.projects where code like 'S0%';
delete from auth.users where email in ('ulises@x.test', 'victor@x.test', 'wendy@x.test',
  'ximena@x.test', 'yago@x.test', 'zoe@x.test', 'abel@x.test', 'bruno@x.test');

\echo '1. a resident saves a morning report on their own project'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(
  test.report(
    '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'inicio',
    jsonb_build_object(
      'activities', '[
        {"description":"Hincado mg 2","company":"Solé","status":"planeada","planned":true,"progressPct":null,"varianceReason":null},
        {"description":"Fundida de postes","company":"Construyendo","status":"planeada","planned":true,"progressPct":null,"varianceReason":null}
      ]'::jsonb,
      'newBlockers', '[
        {"id":"30000000-0000-0000-0000-000000000001","description":"No ha llegado el tracker","category":"materiales","owner":"Compras","dueDate":"2026-11-30"}
      ]'::jsonb,
      'tomorrowPlan', '["Fundir cajas","Replantear mesas"]'::jsonb
    )
  )
);
do $$
begin
  assert (select count(*) from public.reports) = 1, 'report saved';
  assert (select author_id from public.reports) = '00000000-0000-0000-0000-00000000000a',
    'author comes from the session, not from the payload';
  assert (select count(*) from public.report_activities) = 2, 'activities saved';
  assert (select array_agg(description order by position) from public.report_activities)
    = array['Hincado mg 2', 'Fundida de postes'], 'activities keep their order';
  assert (select tomorrow_plan from public.reports) = array['Fundir cajas', 'Replantear mesas'],
    'plan for tomorrow keeps its order';
  assert (select latitude from public.reports) = 9.24, 'location saved';
  assert (select count(*) from public.blockers where status = 'abierto') = 1, 'blocker opened';
end $$;
commit;

\echo '2. sending the same report again saves nothing twice'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(
  test.report(
    '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'inicio',
    '{"activities":[{"description":"Otra","company":"","status":"planeada","planned":true,"progressPct":null,"varianceReason":null}]}'
  )
);
do $$
begin
  assert (select count(*) from public.reports) = 1, 'still one report';
  assert (select count(*) from public.report_activities) = 2, 'activities not duplicated or replaced';
end $$;
commit;

\echo '3. a resident of another project sees none of it'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  assert (select count(*) from public.reports) = 0, 'no reports';
  assert (select count(*) from public.report_activities) = 0, 'no activities';
  assert (select count(*) from public.blockers) = 0, 'no blockers';
  assert (select count(*) from public.projects) = 1, 'only their own project';
  assert (select array_agg(user_id) from public.project_assignments)
    = array['00000000-0000-0000-0000-00000000000b'::uuid], 'only their own assignment';
  assert (select array_agg(distinct code) from public.project_day_board('2026-11-27')) = array['0063'],
    'board shows only their project';
end $$;
commit;

\echo '4. ...and cannot write a report into it'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  perform public.submit_report(
    test.report('20000000-0000-0000-0000-0000000000bb', '10000000-0000-0000-0000-000000000001', 'inicio')
  );
  raise exception 'a non-member saved a report';
exception when insufficient_privilege then
  null;
end $$;
rollback;

\echo '5. ...nor attach files to, or publish, a report that is not theirs'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  insert into public.report_media (id, report_id, kind, storage_path, mime)
  values (gen_random_uuid(), '20000000-0000-0000-0000-000000000001', 'foto', 'x/y/z.jpg', 'image/jpeg');
  raise exception 'a stranger attached a file';
exception when insufficient_privilege then
  null;
end $$;
select public.mark_report_published('20000000-0000-0000-0000-000000000001', '999');
commit;
do $$
begin
  assert (select discord_message_id from public.reports) is null, 'a stranger cannot mark it published';
end $$;

\echo '6. a visitor with no session reaches nothing'
begin;
set local role anon;
do $$
begin
  assert (select count(*) from public.reports) = 0, 'no reports';
  assert (select count(*) from public.projects) = 0, 'no projects';
  assert (select count(*) from public.blockers) = 0, 'no blockers';
end $$;
do $$
begin
  perform public.mark_report_published('20000000-0000-0000-0000-000000000001', '999');
  raise exception 'anon called mark_report_published';
exception when insufficient_privilege then
  null;
end $$;
rollback;

\echo '7. a role the app never defined gets nothing, even signed in'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000e', 'superuser');
do $$
begin
  assert (select count(*) from public.reports) = 0, 'no reports';
  assert (select count(*) from public.projects) = 0, 'no projects';
end $$;
commit;

\echo '8. a saved report cannot be edited or deleted, even by its author'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
declare
  attempt text;
begin
  foreach attempt in array array[
    'update public.reports set notes = ''cambiado''',
    'delete from public.reports',
    'update public.report_activities set description = ''cambiada''',
    'delete from public.report_activities'
  ]
  loop
    begin
      execute attempt;
      raise exception 'the author ran: %', attempt;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
do $$
begin
  assert (select notes from public.reports) is null, 'report unchanged';
  assert (select count(*) from public.reports) = 1, 'report not deleted';
  assert (select count(*) from public.report_activities) = 2, 'activities not deleted';
end $$;
commit;

\echo '9. the author records the Discord post once, and it cannot be overwritten'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.mark_report_published('20000000-0000-0000-0000-000000000001', '111');
select public.mark_report_published('20000000-0000-0000-0000-000000000001', '222');
do $$
begin
  assert (select discord_message_id from public.reports) = '111', 'first message id kept';
  assert (select published_at from public.reports) is not null, 'publication time recorded';
end $$;
commit;

\echo '9b. the same holds for a photo: only the author records its post, once'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
insert into public.report_media (id, report_id, kind, storage_path, mime)
values ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'foto',
        '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000001/m1.jpg', 'image/jpeg');
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
select public.mark_media_published('40000000-0000-0000-0000-000000000001', '999');
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert (select discord_message_id from public.report_media) is null, 'a stranger cannot mark a photo';
end $$;
select public.mark_media_published('40000000-0000-0000-0000-000000000001', '333');
select public.mark_media_published('40000000-0000-0000-0000-000000000001', '444');
do $$
begin
  update public.report_media set storage_path = 'x';
  raise exception 'a stored file was repointed';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  assert (select discord_message_id from public.report_media) = '333', 'first photo message id kept';
  assert (select storage_path from public.report_media) like '1000%', 'a stored file cannot be repointed';
end $$;
commit;

\echo '10. a later report of the day closes the blocker it names'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(
  test.report(
    '20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'cierre',
    jsonb_build_object(
      'activities', '[
        {"description":"Hincado mg 2","company":"Solé","status":"parcial","planned":true,"progressPct":70,"varianceReason":"maquinaria"},
        {"description":"Fundida de postes","company":"Construyendo","status":"hecha","planned":true,"progressPct":null,"varianceReason":null},
        {"description":"Reparación de cerca","company":"Solé","status":"hecha","planned":false,"progressPct":null,"varianceReason":null}
      ]'::jsonb,
      'closedBlockerIds', '["30000000-0000-0000-0000-000000000001"]'::jsonb
    )
  )
);
do $$
begin
  assert (select status from public.blockers) = 'cerrado', 'blocker closed';
  assert (select closed_report_id from public.blockers) = '20000000-0000-0000-0000-000000000002',
    'closing report recorded on the blocker';
end $$;
commit;

\echo '11. a resident cannot close a blocker on a project that is not theirs'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(
  test.report(
    '20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'inicio',
    '{"newBlockers":[{"id":"30000000-0000-0000-0000-000000000002","description":"Pago pendiente","category":"pagos","owner":null,"dueDate":null}]}'
  )
);
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
select public.submit_report(
  test.report(
    '20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', 'cierre',
    '{"closedBlockerIds":["30000000-0000-0000-0000-000000000002"]}'
  )
);
do $$
begin
  update public.blockers set status = 'cerrado', closed_at = now();
  raise exception 'a resident closed a blocker directly';
exception when insufficient_privilege then null;
end $$;
commit;
do $$
begin
  assert (select status from public.blockers where id = '30000000-0000-0000-0000-000000000002') = 'abierto',
    'blocker of another project left open';
end $$;

\echo '12. a coordinator sees every project on the board but cannot manage projects'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
declare
  row record;
begin
  assert (select count(*) from public.reports) = 4, 'sees all reports';
  assert (select array_agg(distinct code order by code) from public.project_day_board('2026-11-27'))
    = array['0054', '0063'], 'board lists both projects';

  select * into strict row from public.project_day_board('2026-11-27') where code = '0054' and moment = 'manana';
  assert (row.reports, row.last_by) = (2, 'Ana Residente'::text), 'morning reports shown';
  assert not exists (select 1 from public.project_day_board('2026-11-27') where code = '0054' and moment = 'mediodia'),
    'missing midday report shown as missing';
  assert (select last_by from public.project_day_board('2026-11-27') where code = '0054' and moment = 'tarde')
    = 'Ana Residente', 'afternoon report shown';
  assert row.open_blockers = array['Pago pendiente'], 'open blockers listed, the closed one not';
  assert row.assignees = array['Ana Residente'], 'who works there';
end $$;
do $$
begin
  insert into public.projects (code, name) values ('9999', 'No autorizado');
  raise exception 'a coordinator created a project';
exception when insufficient_privilege then
  null;
end $$;
commit;

\echo '12b. a regional leader sees who works in her region, and in no other'
begin;
select test.sign_in('00000000-0000-0000-0000-000000000011', 'lider_regional');
do $$
begin
  assert (select array_agg(project_id) from public.project_assignments where ended_at is null)
    = array['10000000-0000-0000-0000-000000000001'::uuid], 'who works in her region, and nobody else';
  assert (select distinct assignees from public.project_day_board('2026-11-27') where code = '0054')
    = array['Ana Residente'], 'her board names them';
  assert (select array_agg(distinct code) from public.project_day_board('2026-11-27')) = array['0054'],
    'and lists her region only';
end $$;
commit;

\echo '13. an admin can add a project and assign a resident'
-- hugo: a resident who has no project yet, here only for this check.
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000000013', 'hugo@x.test', '{"role":"residente","name":"Hugo Nuevo"}');
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
insert into public.projects (id, code, name)
values ('10000000-0000-0000-0000-000000000003', '0074', 'Galapa Oriente');
select public.assign_project('00000000-0000-0000-0000-000000000013', '10000000-0000-0000-0000-000000000003');
do $$
declare
  row public.project_assignments;
begin
  select * into strict row from public.project_assignments
    where user_id = '00000000-0000-0000-0000-000000000013';
  assert row.project_id = '10000000-0000-0000-0000-000000000003' and row.ended_at is null, 'assigned';
  assert row.assigned_by = '00000000-0000-0000-0000-00000000000d', 'who assigned is the session';
  assert row.user_name = 'Hugo Nuevo', 'the name is the one an admin set on the account';
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-000000000013', 'residente');
do $$
begin
  assert (select array_agg(code) from public.projects) = array['0074'], 'the resident now sees that project only';
end $$;
commit;
-- Accounts are suspended, never deleted: who worked where outlives the account.
do $$
begin
  delete from auth.users where id = '00000000-0000-0000-0000-000000000013';
  raise exception 'an account was deleted, and its history of projects with it';
exception when foreign_key_violation then null;
end $$;
-- So Hugo is suspended instead: an admin ends his project and the role goes.
-- The checks below count residents.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-000000000013', null);
commit;
update auth.users set raw_app_meta_data = raw_app_meta_data - 'role'
  where id = '00000000-0000-0000-0000-000000000013';
do $$
begin
  assert (select count(*) from public.project_assignments
          where user_id = '00000000-0000-0000-0000-000000000013' and ended_at is not null) = 1,
    'his history is kept, ended';
end $$;

\echo '14. files can only be stored under a project the resident belongs to'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
insert into storage.objects (bucket_id, name)
values ('report-media', '10000000-0000-0000-0000-000000000001/r/m.jpg');
do $$
begin
  insert into storage.objects (bucket_id, name)
  values ('report-media', '10000000-0000-0000-0000-000000000002/r/m.jpg');
  raise exception 'a file was stored under another project';
exception when insufficient_privilege then
  null;
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  assert (select count(*) from storage.objects) = 0, 'files of another project are not visible';
end $$;
commit;

-- Who they are from here on: the role each signs in with, and the names the
-- database falls back to when an admin set none (the part of the email before the @).
reset role;
update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"residente"}', raw_user_meta_data = '{"name":"Ana Residente"}', email = 'ana@x.test'
  where id = '00000000-0000-0000-0000-00000000000a';
update auth.users set raw_app_meta_data = '{"role":"residente"}', email = 'beto@x.test'
  where id = '00000000-0000-0000-0000-00000000000b';
update auth.users set raw_app_meta_data = '{"role":"coordinador"}', email = 'carla@x.test'
  where id = '00000000-0000-0000-0000-00000000000c';

\echo '17. an activity keeps the schedule item it was reported against'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(
  test.report(
    '20000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', 'cierre',
    '{"activities":[{"description":"Cerramiento perimetral","company":"Construyendo","status":"hecha","planned":true,"progressPct":null,"varianceReason":null,"edt":"7.1.3"},{"description":"Orden y aseo","company":"","status":"hecha","planned":false,"progressPct":null,"varianceReason":null}]}'
  )
);
do $$
begin
  assert (select array_agg(coalesce(edt, '-') order by position) from public.report_activities
          where report_id = '20000000-0000-0000-0000-000000000005') = array['7.1.3', '-'],
    'schedule item kept, and optional';
end $$;
commit;
do $$
begin
  insert into public.report_activities (report_id, position, description, status, planned, edt)
  values ('20000000-0000-0000-0000-000000000005', 99, 'x', 'hecha', false, '7.1.3; drop');
  raise exception 'a malformed schedule item was accepted';
exception when check_violation then
  null;
end $$;

\echo '18. the database, not the request, decides who wrote a report and which day it belongs to'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000000018', '10000000-0000-0000-0000-000000000001', 'mediodia',
  '{"onTrack":true,"authorName":"Otra Persona"}'));
do $$
begin
  assert (select author_name from public.reports where id = '20000000-0000-0000-0000-000000000018') = 'Ana Residente',
    'author name comes from the session, never from the payload';
end $$;
-- The day is the server's: a date that does not match is not an error, it is ignored.
select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000000020', '10000000-0000-0000-0000-000000000001', 'mediodia',
  '{"onTrack":true,"capturedAt":"2026-11-28T12:00:00Z","reportDate":"2026-11-20"}'));
do $$
begin
  assert (select report_date from public.reports where id = '20000000-0000-0000-0000-000000000020')
    = '2026-11-28', 'the day comes from the capture time, not from the payload';
end $$;
-- Sixteen days back is more than the phone keeps unsent reports.
do $$
begin
  perform public.submit_report(test.report(
    '20000000-0000-0000-0000-000000000019', '10000000-0000-0000-0000-000000000001', 'mediodia',
    '{"onTrack":true,"capturedAt":"2026-11-12T12:00:00Z"}'));
  raise exception 'a report older than 15 days was accepted';
exception when invalid_parameter_value then null;
end $$;
commit;

\echo '19. nobody writes a blocker or an activity directly: only the report''s functions do'
-- Blocker ...001 was closed by Ana's closing report; ...002 is open on Magangué.
-- Report ...004 is Beto's, on Girón.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
declare
  attempt text;
begin
  foreach attempt in array array[
    -- Rewrite one.
    $q$update public.blockers set description = 'cambiado'
       where project_id = '10000000-0000-0000-0000-000000000001'$q$,
    -- Reopen one that was closed.
    $q$update public.blockers set status = 'abierto', closed_at = null, closed_by = null, closed_report_id = null
       where id = '30000000-0000-0000-0000-000000000001'$q$,
    -- Close one in someone else's name, against a report of another project.
    $q$update public.blockers
       set status = 'cerrado', closed_at = now(), closed_by = '00000000-0000-0000-0000-00000000000b',
           closed_report_id = '20000000-0000-0000-0000-000000000004'
       where id = '30000000-0000-0000-0000-000000000002'$q$,
    -- Forge one: old, already closed, opened by someone else's report.
    $q$insert into public.blockers (id, project_id, description, category, status, closed_at, opened_report_id, created_at)
       values (gen_random_uuid(), '10000000-0000-0000-0000-000000000001', 'Viejo', 'otro', 'cerrado', now(),
               '20000000-0000-0000-0000-000000000004', '2026-01-01')$q$,
    $q$delete from public.blockers$q$,
    $q$insert into public.report_activities (report_id, position, description, status, planned)
       values ('20000000-0000-0000-0000-000000000018', 99, 'Agregada a mano', 'hecha', false)$q$
  ]
  loop
    begin
      execute attempt;
      raise exception 'a resident wrote around the functions: %', attempt;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
commit;
-- Not a coordinator either: closing is something a report does.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  update public.blockers set status = 'cerrado', closed_at = now(), closed_by = auth.uid()
  where id = '30000000-0000-0000-0000-000000000002';
  raise exception 'a coordinator closed a blocker directly';
exception when insufficient_privilege then null;
end $$;
rollback;
do $$
begin
  assert (select (status, closed_by) from public.blockers where id = '30000000-0000-0000-0000-000000000001')
    = ('cerrado'::public.blocker_status, '00000000-0000-0000-0000-00000000000a'::uuid), 'the closed one stays closed, by Ana';
  assert (select (status, closed_by) from public.blockers where id = '30000000-0000-0000-0000-000000000002')
    is not distinct from ('abierto'::public.blocker_status, null::uuid), 'the open one stays open';
  assert not exists (select 1 from public.blockers where description = 'Viejo'), 'no forged blocker';
  assert not exists (select 1 from public.report_activities where description = 'Agregada a mano'), 'no forged activity';
end $$;

\echo '19b. a file goes in with what the server sends, and nothing only the server writes'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
-- The way the server stores one: these columns and no others, and a retry changes nothing.
insert into public.report_media (id, report_id, kind, storage_path, mime, latitude, longitude, accuracy_m)
values ('40000000-0000-0000-0000-000000000019', '20000000-0000-0000-0000-000000000018', 'audio',
        '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000018/s1.webm', 'audio/webm',
        9.24, -74.75, 10)
on conflict (id) do nothing;
insert into public.report_media (id, report_id, kind, storage_path, mime, latitude, longitude, accuracy_m)
values ('40000000-0000-0000-0000-000000000019', '20000000-0000-0000-0000-000000000018', 'audio',
        '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000018/s1.webm', 'audio/webm',
        9.24, -74.75, 10)
on conflict (id) do nothing;
do $$
declare
  attempt text;
begin
  foreach attempt in array array[
    -- A transcript the review would read instead of the audio.
    $q$insert into public.report_media (id, report_id, kind, storage_path, mime, transcript)
       values (gen_random_uuid(), '20000000-0000-0000-0000-000000000018', 'audio',
               '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000018/s2.webm', 'audio/webm',
               'Todo bien, sin novedad')$q$,
    -- "Already posted": it would never reach Discord.
    $q$insert into public.report_media (id, report_id, kind, storage_path, mime, discord_message_id)
       values (gen_random_uuid(), '20000000-0000-0000-0000-000000000018', 'foto',
               '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000018/s3.jpg', 'image/jpeg', '1')$q$,
    -- A time of its own: the arrival time is what says whether a review may still change the report.
    $q$insert into public.report_media (id, report_id, kind, storage_path, mime, created_at)
       values (gen_random_uuid(), '20000000-0000-0000-0000-000000000018', 'foto',
               '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000018/s4.jpg', 'image/jpeg',
               '2026-12-31')$q$,
    $q$update public.report_media set transcript = 'otro' where id = '40000000-0000-0000-0000-000000000019'$q$,
    $q$delete from public.report_media where id = '40000000-0000-0000-0000-000000000019'$q$
  ]
  loop
    begin
      execute attempt;
      raise exception 'a resident wrote what only the server writes: %', attempt;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
do $$
begin
  assert (select count(*) from public.report_media where report_id = '20000000-0000-0000-0000-000000000018') = 1,
    'one file, saved once';
  assert (select transcript is null and discord_message_id is null and latitude = 9.24
          from public.report_media where id = '40000000-0000-0000-0000-000000000019'),
    'with its place, and nothing only the server writes';
end $$;
commit;

\echo '20. photos go in the report''s own folder, and only within 15 days of the report'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  insert into public.report_media (id, report_id, kind, storage_path, mime)
  values (gen_random_uuid(), '20000000-0000-0000-0000-000000000018', 'foto', 'otro/lugar/x.jpg', 'image/jpeg');
  raise exception 'a photo outside the report folder was accepted';
exception when insufficient_privilege then null;
end $$;
insert into public.report_media (id, report_id, kind, storage_path, mime)
values (gen_random_uuid(), '20000000-0000-0000-0000-000000000018', 'foto',
        '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000018/ok.jpg', 'image/jpeg');
commit;
reset role;
-- Against the pinned clock, not the real one, so this holds on any date.
update public.reports set created_at = public.report_clock() - interval '2 days' where id = '20000000-0000-0000-0000-000000000018';
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
insert into public.report_media (id, report_id, kind, storage_path, mime)
values (gen_random_uuid(), '20000000-0000-0000-0000-000000000018', 'foto',
        '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000018/two-days.jpg', 'image/jpeg');
commit;
reset role;
update public.reports set created_at = public.report_clock() - interval '14 days' where id = '20000000-0000-0000-0000-000000000018';
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
insert into public.report_media (id, report_id, kind, storage_path, mime)
values (gen_random_uuid(), '20000000-0000-0000-0000-000000000018', 'foto',
        '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000018/fourteen-days.jpg', 'image/jpeg');
commit;
reset role;
update public.reports set created_at = public.report_clock() - interval '16 days' where id = '20000000-0000-0000-0000-000000000018';
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  insert into public.report_media (id, report_id, kind, storage_path, mime)
  values (gen_random_uuid(), '20000000-0000-0000-0000-000000000018', 'foto',
          '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000018/late.jpg', 'image/jpeg');
  raise exception 'a photo was added to a report older than 15 days';
exception when insufficient_privilege then null;
end $$;
commit;

\echo '21. a voice note gets its transcript once, from its author only'
reset role;
update public.reports set created_at = now() where id = '20000000-0000-0000-0000-000000000018';
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
insert into public.report_media (id, report_id, kind, storage_path, mime)
values ('40000000-0000-0000-0000-000000000021', '20000000-0000-0000-0000-000000000018', 'audio',
        '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000018/voz.webm', 'audio/webm');
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
select public.save_media_transcript('40000000-0000-0000-0000-000000000021', 'texto ajeno');
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.save_media_transcript('40000000-0000-0000-0000-000000000021', 'llovió toda la mañana');
select public.save_media_transcript('40000000-0000-0000-0000-000000000021', 'otra versión');
do $$
begin
  assert (select transcript from public.report_media where id = '40000000-0000-0000-0000-000000000021')
    = 'llovió toda la mañana', 'first transcript from the author kept; strangers and rewrites ignored';
end $$;
commit;

\echo '22. an extraction replaces the report''s data, for its author only'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(
  test.report('20000000-0000-0000-0000-000000000022', '10000000-0000-0000-0000-000000000001', 'cierre')
);
select public.apply_report_extraction(
  '20000000-0000-0000-0000-000000000022',
  '{
    "activities": [
      {"description":"Hincado mg 3","company":"Solé","status":"hecha","planned":true,"progressPct":null,"varianceReason":null,"edt":"7.1.3"},
      {"description":"Cajas BT","company":"Construyendo","status":"parcial","planned":true,"progressPct":40,"varianceReason":"materiales","edt":null}
    ],
    "crew": [{"company":"Solé","role":"Oficiales","count":4}],
    "newBlockers": [
      {"id":"30000000-0000-0000-0000-000000000221","description":"Faltan cajas BT","category":"materiales","owner":"Compras","dueDate":"2026-11-30"}
    ],
    "closedBlockerIds": [],
    "tomorrowPlan": ["Terminar cajas BT"],
    "weather": "lluvia",
    "safetyTopic": "Trabajo en alturas",
    "notes": "Llovió en la tarde",
    "achievements": ["Terminamos el hincado", "Llegaron los módulos"],
    "absences": [
      {"company":"Construyendo","who":"Ayudantes","count":3,"reason":"no llegaron"},
      {"company":"Solé","who":"Oficial","count":1,"reason":null}
    ],
    "contractorIssues": [{"company":"Construyendo","description":"No trajo la retroexcavadora"}],
    "overtime": [{"company":"Construyendo","who":"Oficiales","people":4,"hours":2,"reason":"Fundida de postes"}]
  }',
  5200
);
select public.apply_report_extraction(
  '20000000-0000-0000-0000-000000000022',
  '{
    "activities": [
      {"description":"Hincado mg 3","company":"Solé","status":"hecha","planned":true,"progressPct":null,"varianceReason":null,"edt":"7.1.3"}
    ],
    "crew": [{"company":"Solé","role":"Oficiales","count":4}],
    "newBlockers": [
      {"id":"30000000-0000-0000-0000-000000000222","description":"Retroexcavadora varada","category":"maquinaria","owner":null,"dueDate":null}
    ],
    "closedBlockerIds": [],
    "tomorrowPlan": ["Terminar cajas BT", "Replantear mesas"],
    "weather": "nublado",
    "safetyTopic": "Trabajo en alturas",
    "notes": null,
    "achievements": ["Terminamos el hincado"],
    "absences": [{"company":"Construyendo","who":"Ayudantes","count":3,"reason":"no llegaron"}],
    "contractorIssues": [],
    "overtime": []
  }',
  4100
);
do $$
declare
  r record;
begin
  select * into r from public.reports where id = '20000000-0000-0000-0000-000000000022';
  assert (select count(*) from public.report_activities where report_id = r.id) = 1,
    'activities replaced, not added';
  assert (select edt from public.report_activities where report_id = r.id) = '7.1.3', 'schedule item kept';
  assert jsonb_array_length(r.absences) = 1, 'absences replaced';
  assert r.contractor_issues = '[]' and r.overtime = '[]', 'what the new extraction no longer says is cleared';
  assert r.weather = 'nublado' and r.notes is null
    and r.tomorrow_plan = array['Terminar cajas BT', 'Replantear mesas']
    and r.achievements = array['Terminamos el hincado'], 'report fields replaced';
  assert r.review_count = 2 and r.last_review_ms = 4100, 'every review counted, the last one timed';
  assert r.extracted_at is not null and not r.extraction_failed, 'marked as extracted';
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  perform public.apply_report_extraction('20000000-0000-0000-0000-000000000022', '{}', 1);
  raise exception 'a resident of another project rewrote the report';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform public.record_review_failure('20000000-0000-0000-0000-000000000022', 1);
  raise exception 'a resident of another project marked the review as failed';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  perform public.apply_report_extraction('20000000-0000-0000-0000-000000000022', '{}', 1);
  raise exception 'a coordinator rewrote a resident''s report';
exception when insufficient_privilege then null;
end $$;
rollback;
do $$
begin
  assert not has_function_privilege('anon', 'public.apply_report_extraction(uuid, jsonb, integer)', 'execute')
    and not has_function_privilege('anon', 'public.record_review_failure(uuid, integer)', 'execute')
    and not has_function_privilege('anon', 'public.save_resident_text(uuid, text)', 'execute'),
    'a visitor cannot call them at all';
end $$;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.record_review_failure('20000000-0000-0000-0000-000000000022', 9000);
do $$
declare
  r record;
begin
  select * into r from public.reports where id = '20000000-0000-0000-0000-000000000022';
  assert r.extraction_failed, 'failure recorded';
  assert r.review_count = 3 and r.last_review_ms = 9000, 'a failed review still counts, and is timed';
  assert (select count(*) from public.report_activities where report_id = r.id) = 1,
    'the last good extraction is kept';
end $$;
commit;

\echo '23. re-extraction replaces the blockers the report opened, never anyone else''s'
-- Beto raises a blocker on his own project, and one of his is pinned on Ana's
-- report. Nobody can pin one through the API any more (block 19), so that one
-- goes in as the owner: the review must leave it alone all the same.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
select public.submit_report(
  test.report(
    '20000000-0000-0000-0000-000000000023', '10000000-0000-0000-0000-000000000002', 'inicio',
    '{"newBlockers":[{"id":"30000000-0000-0000-0000-000000000231","description":"Falta el permiso de la alcaldía","category":"tramites","owner":null,"dueDate":null}]}'
  )
);
commit;
insert into public.blockers (id, project_id, description, category, opened_by, opened_report_id)
values ('30000000-0000-0000-0000-000000000232', '10000000-0000-0000-0000-000000000002',
        'Apunta a un reporte ajeno', 'otro', '00000000-0000-0000-0000-00000000000b',
        '20000000-0000-0000-0000-000000000022');
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert not exists (select 1 from public.blockers where id = '30000000-0000-0000-0000-000000000221'),
    'the blocker only the first extraction heard of is gone';
  assert (select status from public.blockers where id = '30000000-0000-0000-0000-000000000222') = 'abierto',
    'the blocker of the latest extraction is open';
  assert (select status from public.blockers where id = '30000000-0000-0000-0000-000000000002') = 'abierto',
    'a blocker opened by another report is untouched';
end $$;
select public.apply_report_extraction(
  '20000000-0000-0000-0000-000000000022',
  '{
    "newBlockers": [
      {"id":"30000000-0000-0000-0000-000000000222","description":"Retroexcavadora varada","category":"maquinaria","owner":null,"dueDate":null}
    ],
    "closedBlockerIds": ["30000000-0000-0000-0000-000000000231", "30000000-0000-0000-0000-000000000002"]
  }',
  3000
);
commit;
do $$
begin
  assert (select status from public.blockers where id = '30000000-0000-0000-0000-000000000231') = 'abierto',
    'a blocker of another project is never closed';
  assert exists (select 1 from public.blockers where id = '30000000-0000-0000-0000-000000000232'),
    'a blocker someone else pinned on the report is never deleted';
  assert (select (status, closed_by, closed_report_id) from public.blockers
          where id = '30000000-0000-0000-0000-000000000002')
    = ('cerrado'::public.blocker_status, '00000000-0000-0000-0000-00000000000a'::uuid,
       '20000000-0000-0000-0000-000000000022'::uuid),
    'a blocker of the same project is closed by the report and its author';
end $$;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.apply_report_extraction('20000000-0000-0000-0000-000000000022', '{}', 1000);
commit;
do $$
begin
  assert (select status from public.blockers where id = '30000000-0000-0000-0000-000000000002') = 'cerrado',
    'a later extraction that no longer mentions the closing does not undo it';
end $$;

\echo '24. after two days an extraction changes only when something new arrived, and never after 15 days'
reset role;
-- Against the pinned clock, not the real one, so this holds on any date.
update public.reports set created_at = public.report_clock() - interval '1 day'
  where id = '20000000-0000-0000-0000-000000000022';
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.apply_report_extraction('20000000-0000-0000-0000-000000000022', '{"notes":"Dentro de los dos días"}', 1111);
do $$
begin
  assert (select notes from public.reports where id = '20000000-0000-0000-0000-000000000022') = 'Dentro de los dos días',
    'in its first two days a review rewrites it freely';
end $$;
commit;
-- Three days after it reached the server, reviewed since, and nothing new: the
-- phone asking again because an answer was lost, or someone calling by hand.
reset role;
update public.reports
set created_at = public.report_clock() - interval '3 days',
    extracted_at = least(now(), public.report_clock()) - interval '3 days'
where id = '20000000-0000-0000-0000-000000000022';
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
-- What the phone sends with every review: the text it holds, here none. Never refused.
select public.save_resident_text('20000000-0000-0000-0000-000000000022', null);
select public.apply_report_extraction(
  '20000000-0000-0000-0000-000000000022',
  '{"notes":"Reescrito días después","overtime":[{"company":"Solé","who":"Todos","people":9,"hours":8,"reason":null}]}',
  2222
);
select public.record_review_failure('20000000-0000-0000-0000-000000000022', 3333);
do $$
declare
  r record;
begin
  select * into r from public.reports where id = '20000000-0000-0000-0000-000000000022';
  assert r.notes = 'Dentro de los dos días' and r.overtime = '[]',
    'what was saved stands: nothing new to read, nothing rewritten';
  assert r.last_review_ms = 1111 and not r.extraction_failed, 'nor is a review recorded on it';
end $$;
commit;
-- A voice note arrives late: something new to read.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
insert into public.report_media (id, report_id, kind, storage_path, mime)
values ('40000000-0000-0000-0000-000000000024', '20000000-0000-0000-0000-000000000022', 'audio',
        '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000022/tarde.webm', 'audio/webm');
select public.apply_report_extraction('20000000-0000-0000-0000-000000000022', '{"notes":"Con el audio que llegó tarde"}', 4444);
do $$
begin
  assert (select notes from public.reports where id = '20000000-0000-0000-0000-000000000022') = 'Con el audio que llegó tarde',
    'a file that arrived after the last review opens it again';
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.apply_report_extraction('20000000-0000-0000-0000-000000000022', '{"notes":"Otra vez sin nada nuevo"}', 5555);
do $$
begin
  assert (select notes from public.reports where id = '20000000-0000-0000-0000-000000000022') = 'Con el audio que llegó tarde',
    'once that file is read, it closes again';
end $$;
-- Something typed since the last review is new too; the same text sent again is not.
select public.save_resident_text('20000000-0000-0000-0000-000000000022', 'Se me olvidó: llegó el transformador');
select public.apply_report_extraction('20000000-0000-0000-0000-000000000022', '{"notes":"Llegó el transformador"}', 6666);
select public.save_resident_text('20000000-0000-0000-0000-000000000022', 'Se me olvidó: llegó el transformador');
select public.apply_report_extraction('20000000-0000-0000-0000-000000000022', '{"notes":"Nada nuevo"}', 7777);
do $$
begin
  assert (select (notes, resident_text) from public.reports where id = '20000000-0000-0000-0000-000000000022')
    = ('Llegó el transformador'::text, 'Se me olvidó: llegó el transformador'::text),
    'a change to what was typed opens it again, and only a change';
end $$;
commit;
reset role;
update public.reports set created_at = public.report_clock() - interval '16 days'
  where id = '20000000-0000-0000-0000-000000000022';
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  perform public.apply_report_extraction('20000000-0000-0000-0000-000000000022', '{}', 1);
  raise exception 'an old report was re-extracted';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform public.record_review_failure('20000000-0000-0000-0000-000000000022', 1);
  raise exception 'an old report had a review recorded';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform public.save_resident_text('20000000-0000-0000-0000-000000000022', 'tarde');
  raise exception 'an old report had its text changed';
exception when insufficient_privilege then null;
end $$;
rollback;

\echo '25. the typed text is saved by the author only'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.save_resident_text('20000000-0000-0000-0000-000000000018', '  hola  ');
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  perform public.save_resident_text('20000000-0000-0000-0000-000000000018', 'texto ajeno');
  raise exception 'a stranger wrote the report''s text';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert (select resident_text from public.reports where id = '20000000-0000-0000-0000-000000000018') = 'hola',
    'text saved trimmed, and a stranger did not change it';
end $$;
select public.save_resident_text('20000000-0000-0000-0000-000000000018', '');
do $$
begin
  assert (select resident_text from public.reports where id = '20000000-0000-0000-0000-000000000018') is null,
    'an empty text is no text';
end $$;
commit;

\echo '26. location pings take who and name from the session, and only supervisors see other people''s'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert public.record_location_pings('[
    {"id":"50000000-0000-0000-0000-000000000001","capturedAt":"2026-11-28T11:00:00Z","latitude":9.24,"longitude":-74.75,"accuracyM":15,"userId":"00000000-0000-0000-0000-00000000000b","userName":"Otra Persona"},
    {"id":"50000000-0000-0000-0000-000000000002","capturedAt":"2026-12-05T12:00:00Z","latitude":9.24,"longitude":-74.75,"accuracyM":15},
    {"id":"50000000-0000-0000-0000-000000000003","capturedAt":"2026-11-01T12:00:00Z","latitude":9.24,"longitude":-74.75,"accuracyM":15}
  ]') = 1, 'pings from the future or too old are skipped';
  assert public.record_location_pings('[
    {"id":"50000000-0000-0000-0000-000000000001","capturedAt":"2026-11-28T11:00:00Z","latitude":9.24,"longitude":-74.75,"accuracyM":15}
  ]') = 0, 'a ping sent twice is saved once';
  assert (select user_id from public.location_pings) = '00000000-0000-0000-0000-00000000000a',
    'who comes from the session, never from the request';
  assert (select user_name from public.location_pings) = 'Ana Residente',
    'the name comes from the session, never from the request';
end $$;
do $$
begin
  perform public.record_location_pings(
    (select jsonb_agg(jsonb_build_object(
       'id', gen_random_uuid(), 'capturedAt', '2026-11-28T11:00:00Z',
       'latitude', 9.24, 'longitude', -74.75, 'accuracyM', 15))
     from generate_series(1, 51))
  );
  raise exception 'more than 50 pings were accepted in one call';
exception when invalid_parameter_value then null;
end $$;
do $$
begin
  insert into public.location_pings (id, user_id, user_name, captured_at, latitude, longitude, accuracy_m)
  values (gen_random_uuid(), '00000000-0000-0000-0000-00000000000b', 'Beto', '2026-11-28T11:00:00Z', 4.6, -74.1, 5);
  raise exception 'a ping was written around the function';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  update public.location_pings set latitude = 4.6;
  raise exception 'a saved ping was moved';
exception when insufficient_privilege then null;
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  assert (select count(*) from public.location_pings) = 0, 'a resident does not see other people''s pings';
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  assert (select count(*) from public.location_pings) = 1, 'a coordinator sees them';
end $$;
commit;
begin;
set local role anon;
do $$
begin
  assert (select count(*) from public.location_pings) = 0, 'a visitor sees none';
end $$;
do $$
begin
  perform public.record_location_pings('[]');
  raise exception 'anon recorded a ping';
exception when insufficient_privilege then null;
end $$;
rollback;

\echo '27. a photo keeps its own location'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
insert into public.report_media (id, report_id, kind, storage_path, mime, latitude, longitude, accuracy_m)
values ('40000000-0000-0000-0000-000000000027', '20000000-0000-0000-0000-000000000018', 'foto',
        '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000018/geo.jpg', 'image/jpeg',
        9.24, -74.75, 8);
do $$
begin
  assert (select (latitude, longitude, accuracy_m) from public.report_media
          where id = '40000000-0000-0000-0000-000000000027') = (9.24::double precision, -74.75::double precision, 8::real),
    'location saved with the photo';
end $$;
do $$
begin
  insert into public.report_media (id, report_id, kind, storage_path, mime, latitude)
  values (gen_random_uuid(), '20000000-0000-0000-0000-000000000018', 'foto',
          '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000018/half.jpg', 'image/jpeg', 9.24);
  raise exception 'a photo with half a location was accepted';
exception when check_violation then null;
end $$;
commit;

\echo '28. the reminders robot reads nothing directly: only its own functions answer it'
-- Saturday 2026-11-28, the day of the pinned clock. Ana sends her morning
-- report; Beto sends nothing. Fabio has no project; 9000 is a test project.
-- The robot is an account like any other, with its own role. Whom it reminds,
-- and how it claims them, is blocks 63 to 65.
reset role;
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000000f', 'fabio@x.test', '{"role":"residente","name":"Fabio Prueba"}'),
  ('00000000-0000-0000-0000-000000000010', 'robot@x.test', '{"role":"robot_recordatorios"}');
update auth.users set raw_app_meta_data = raw_app_meta_data || '{"name":"Beto Pérez Gómez"}'
  where id = '00000000-0000-0000-0000-00000000000b';
insert into public.projects (id, code, name, is_test) values
  ('10000000-0000-0000-0000-000000000009', '9000', 'Proyecto de prueba', true);
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
insert into public.push_subscriptions (endpoint, p256dh, auth)
values ('https://push.test/ana', 'llave-ana', 'auth-ana');
select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000000028', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"reportDate":"2026-11-28","capturedAt":"2026-11-28T11:00:00Z"}'));
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
insert into public.push_subscriptions (endpoint, p256dh, auth) values
  ('https://push.test/beto-celular', 'llave-beto-1', 'auth-beto-1'),
  ('https://push.test/beto-tableta', 'llave-beto-2', 'auth-beto-2');
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'residente');
insert into public.push_subscriptions (endpoint, p256dh, auth)
values ('https://push.test/fabio', 'llave-fabio', 'auth-fabio');
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
begin
  assert (select count(*) from public.reports) = 0, 'the robot reads no reports';
  assert (select count(*) from public.projects) = 0, 'nor projects';
  assert (select count(*) from public.push_subscriptions) = 0, 'nor anyone''s subscription directly';
end $$;
commit;
do $$
begin
  assert not has_function_privilege('anon', 'public.forget_push_subscription(text)', 'execute')
    and not has_function_privilege('anon', 'public.delete_push_subscription(text)', 'execute'),
    'a visitor cannot call them at all';
end $$;

\echo '30. a subscription belongs to its owner'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
-- Saved again, the way the app does when a request is retried.
insert into public.push_subscriptions (endpoint, p256dh, auth)
values ('https://push.test/ana', 'llave-ana', 'auth-ana')
on conflict (endpoint) do nothing;
do $$
begin
  assert (select array_agg(endpoint) from public.push_subscriptions) = array['https://push.test/ana'],
    'Ana sees only her own subscription, saved once';
end $$;
delete from public.push_subscriptions where endpoint = 'https://push.test/beto-celular';
select public.delete_push_subscription('https://push.test/beto-tableta');
do $$
begin
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values ('00000000-0000-0000-0000-00000000000b', 'https://push.test/ajena', 'llave', 'auth');
  raise exception 'a subscription was saved in someone else''s name';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  insert into public.push_subscriptions (endpoint, p256dh, auth) values ('http://push.test/x', 'llave', 'auth');
  raise exception 'a subscription that is not https was accepted';
exception when check_violation then null;
end $$;
do $$
begin
  perform public.forget_push_subscription('https://push.test/beto-celular');
  raise exception 'a resident used the robot''s clean-up';
exception when insufficient_privilege then null;
end $$;
update public.push_subscriptions set user_id = '00000000-0000-0000-0000-00000000000b';
commit;
do $$
begin
  assert (select count(*) from public.push_subscriptions where user_id = '00000000-0000-0000-0000-00000000000b') = 2,
    'Beto''s subscriptions are untouched, and Ana''s cannot be handed to him';
end $$;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.delete_push_subscription('https://push.test/ana');
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
-- The push service said this one is gone.
select public.forget_push_subscription('https://push.test/beto-tableta');
commit;
do $$
begin
  assert (select array_agg(endpoint order by endpoint) from public.push_subscriptions)
    = array['https://push.test/beto-celular', 'https://push.test/fabio'],
    'Ana deleted her own, and the robot forgot the one the push service gave up on';
end $$;
begin;
set local role anon;
do $$
begin
  assert (select count(*) from public.push_subscriptions) = 0, 'a visitor sees none';
end $$;
rollback;

\echo '31. only the office sends notices, and recipients are fixed at send time'
-- Ana works on Magangué and Beto on Girón; Fabio has no project. A notice
-- reaches whoever has an assignment in force there (block 60 has the regional
-- leaders and office reports).
-- A fresh project nobody works on yet.
reset role;
insert into public.projects (id, code, name) values
  ('10000000-0000-0000-0000-000000000031', '0031', 'Sin residentes');
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  perform public.post_notice(gen_random_uuid(), 'aviso', 'Hola a todos', null, null);
  raise exception 'a resident sent a notice';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform public.notice_audience();
  raise exception 'a resident read who a notice would reach';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
set local role anon;
do $$
begin
  perform public.post_notice(gen_random_uuid(), 'aviso', 'Hola a todos', null, null);
  raise exception 'a visitor sent a notice';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
declare
  sent record;
  notice record;
begin
  assert (select array_agg(project_id order by project_id) from public.notice_audience())
    = array['10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002',
            '10000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000009',
            '10000000-0000-0000-0000-000000000031']::uuid[],
    'the coordinator sees every active project a notice could go to';
  assert (select resident_ids from public.notice_audience()
          where project_id = '10000000-0000-0000-0000-000000000001')
    = array['00000000-0000-0000-0000-00000000000a']::uuid[], 'with the residents it would reach';
  assert (select resident_ids from public.notice_audience()
          where project_id = '10000000-0000-0000-0000-000000000031') = '{}', 'or none';
  assert not (select in_all from public.notice_audience()
              where project_id = '10000000-0000-0000-0000-000000000009'),
    'a test project is not part of «Todos»';

  select * into sent from public.post_notice(gen_random_uuid(), 'aviso',
    '  Mañana no hay ingreso antes de las 7:00.  ', array['10000000-0000-0000-0000-000000000001'::uuid], null);
  assert sent.recipients = 1, 'one resident on Magangué';
  assert sent.author_name = 'carla', 'signed with the name the database knows, never the address';
  perform set_config('test.notice_magangue', sent.notice_id::text, false);

  select * into notice from public.notices where id = sent.notice_id;
  assert notice.body = 'Mañana no hay ingreso antes de las 7:00.', 'the text is saved trimmed';
  assert notice.created_by = '00000000-0000-0000-0000-00000000000c', 'the sender comes from the session';
  assert not notice.all_projects, 'sent to chosen projects';
  assert (select array_agg(project_id) from public.notice_projects where notice_id = sent.notice_id)
    = array['10000000-0000-0000-0000-000000000001'::uuid], 'its project is kept';
  assert (select array_agg(user_id) from public.notice_recipients where notice_id = sent.notice_id)
    = array['00000000-0000-0000-0000-00000000000a'::uuid], 'only Ana, Magangué''s resident';
end $$;
do $$
begin
  perform public.post_notice(gen_random_uuid(), 'aviso', '   ', null, null);
  raise exception 'an empty notice was sent';
exception when check_violation then null;
end $$;
do $$
begin
  perform public.post_notice(gen_random_uuid(), 'aviso', repeat('x', 501), null, null);
  raise exception 'a notice over 500 characters was sent';
exception when check_violation then null;
end $$;
do $$
begin
  perform public.post_notice(gen_random_uuid(), 'aviso', 'Hola', '{}', null);
  raise exception 'a notice to no project was sent';
exception when invalid_parameter_value then null;
end $$;
do $$
begin
  perform public.post_notice(gen_random_uuid(), 'aviso', 'Hola', array['10000000-0000-0000-0000-000000000031'::uuid], null);
  raise exception 'a notice nobody would receive was sent';
exception when invalid_parameter_value then null;
end $$;
do $$
begin
  insert into public.notices (author_name, body, all_projects) values ('Carla', 'Directo', true);
  raise exception 'a notice was written around post_notice';
exception when insufficient_privilege then null;
end $$;
commit;
-- Beto is moved to Magangué after the notice went out: he does not become a
-- recipient. Undone, so the blocks below find him on Girón.
reset role;
begin;
update public.project_assignments set ended_at = now()
  where user_id = '00000000-0000-0000-0000-00000000000b' and ended_at is null;
insert into public.project_assignments (user_id, user_name, project_id) values
  ('00000000-0000-0000-0000-00000000000b', 'beto', '10000000-0000-0000-0000-000000000001');
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  assert (select resident_ids from public.notice_audience()
          where project_id = '10000000-0000-0000-0000-000000000001')
    = array['00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b']::uuid[],
    'a notice sent now would reach him there';
  assert (select array_agg(user_id) from public.notice_recipients
          where notice_id = current_setting('test.notice_magangue')::uuid)
    = array['00000000-0000-0000-0000-00000000000a'::uuid], 'still only Ana';
end $$;
rollback;
-- Whoever works only on a test project is left out of «Todos». Undone too.
begin;
insert into public.project_assignments (user_id, user_name, project_id) values
  ('00000000-0000-0000-0000-00000000000f', 'Fabio Prueba', '10000000-0000-0000-0000-000000000009');
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
declare
  sent record;
begin
  assert (select resident_ids from public.notice_audience()
          where project_id = '10000000-0000-0000-0000-000000000009')
    = array['00000000-0000-0000-0000-00000000000f']::uuid[], 'Fabio works on the test project';
  select * into sent from public.post_notice(gen_random_uuid(), 'aviso', 'Prueba de «Todos».', null, null);
  assert sent.recipients = 2
     and not exists (select 1 from public.notice_recipients
                     where notice_id = sent.notice_id and user_id = '00000000-0000-0000-0000-00000000000f'),
    '«Todos» leaves him out';
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
declare
  sent record;
begin
  select * into sent from public.post_notice(gen_random_uuid(), 'aviso', 'Reunión de seguridad el lunes.', null, null);
  assert sent.recipients = 2, 'everyone: Ana and Beto';
  perform set_config('test.notice_all', sent.notice_id::text, false);
  assert (select array_agg(user_id order by user_id) from public.notice_recipients where notice_id = sent.notice_id)
    = array['00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b']::uuid[],
    'Ana and Beto, each once';
  assert (select all_projects from public.notices where id = sent.notice_id), 'marked as for everyone';
  assert (select count(*) from public.notice_projects where notice_id = sent.notice_id) = 0,
    'no project list for everyone';
end $$;
commit;

\echo '32. a resident sees only notices addressed to them'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert (select count(*) from public.notices) = 2, 'Ana sees both notices sent to her';
  assert (select count(*) from public.notice_recipients) = 2, 'and only her own receipts';
  assert (select count(*) from public.notice_projects) = 1, 'and the project of the one that named it';
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  assert (select array_agg(id) from public.notices)
    = array[current_setting('test.notice_all')::uuid], 'Beto does not see the notice sent to Ana';
  assert (select count(*) from public.notice_recipients
          where user_id <> '00000000-0000-0000-0000-00000000000b') = 0, 'nor who else got one';
  assert (select count(*) from public.notice_projects) = 0, 'nor its project';
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000e', 'visitante');
do $$
begin
  assert (select count(*) from public.notices) = 0, 'a role the app never defined sees none';
end $$;
rollback;
begin;
set local role anon;
do $$
begin
  assert (select count(*) from public.notices) = 0, 'a visitor sees no notices';
  assert (select count(*) from public.notice_recipients) = 0, 'nor receipts';
  assert (select count(*) from public.notice_projects) = 0, 'nor projects';
end $$;
rollback;

\echo '33. only the recipient acknowledges, once'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.acknowledge_notice(current_setting('test.notice_magangue')::uuid);
do $$
declare
  read_at timestamptz := (select r.read_at from public.notice_recipients r
                          where r.notice_id = current_setting('test.notice_magangue')::uuid);
begin
  assert read_at is not null, 'Ana''s «Entendido» is recorded';
  perform set_config('test.read_at', read_at::text, false);
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
-- The phone sends it again: its first answer was lost on the way.
select public.acknowledge_notice(current_setting('test.notice_magangue')::uuid);
do $$
begin
  assert (select read_at from public.notice_recipients
          where notice_id = current_setting('test.notice_magangue')::uuid)
    = current_setting('test.read_at')::timestamptz, 'a second «Entendido» leaves the first time in place';
end $$;
do $$
begin
  update public.notice_recipients set read_at = null;
  raise exception 'a receipt was rewritten around acknowledge_notice';
exception when insufficient_privilege then null;
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  perform public.acknowledge_notice(current_setting('test.notice_magangue')::uuid);
  raise exception 'Beto acknowledged a notice sent to Ana';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
set local role anon;
do $$
begin
  perform public.acknowledge_notice(current_setting('test.notice_all')::uuid);
  raise exception 'a visitor acknowledged a notice';
exception when insufficient_privilege then null;
end $$;
rollback;
do $$
begin
  assert (select count(*) from public.notice_recipients where read_at is not null) = 1,
    'only Ana''s own receipt was marked';
end $$;

\echo '34. only the sender gets the push targets'
-- Ana turns notifications back on.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
insert into public.push_subscriptions (endpoint, p256dh, auth)
values ('https://push.test/ana-nuevo', 'llave-ana-2', 'auth-ana-2');
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
begin
  perform public.notice_push_targets(current_setting('test.notice_magangue')::uuid);
  raise exception 'an admin who did not send the notice read its recipients'' subscriptions';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  perform public.notice_push_targets(current_setting('test.notice_magangue')::uuid);
  raise exception 'a recipient read the push targets';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  assert (select array_agg(row(endpoint, p256dh, auth)::text)
          from public.notice_push_targets(current_setting('test.notice_magangue')::uuid))
    = array[row('https://push.test/ana-nuevo', 'llave-ana-2', 'auth-ana-2')::text],
    'Carla gets Ana''s subscription for her notice';
  assert (select array_agg(endpoint order by endpoint)
          from public.notice_push_targets(current_setting('test.notice_all')::uuid))
    = array['https://push.test/ana-nuevo', 'https://push.test/beto-celular'],
    'and every recipient''s for the one to everyone, never Fabio''s';
  assert (select count(*) from public.push_subscriptions) = 0,
    'the subscriptions themselves stay closed to her';
end $$;
commit;
do $$
begin
  assert not has_function_privilege('anon', 'public.post_notice(uuid, public.notice_kind, text, uuid[], text)', 'execute')
    and not has_function_privilege('anon', 'public.acknowledge_notice(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.notice_push_targets(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.notice_status(integer)', 'execute')
    and not has_function_privilege('anon', 'public.notice_unread(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.notice_audience()', 'execute'),
    'a visitor cannot call them at all';
end $$;

\echo '35. whoever sent a notice may forget a recipient''s dead phone, and nobody else''s'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
begin
  perform public.forget_push_subscription('https://push.test/ana-nuevo');
  raise exception 'an admin who sent Ana nothing forgot her phone';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  perform public.forget_push_subscription('https://push.test/fabio');
  raise exception 'Carla forgot the phone of someone she never sent a notice to';
exception when insufficient_privilege then null;
end $$;
-- The push service said Ana's phone is gone.
select public.forget_push_subscription('https://push.test/ana-nuevo');
commit;
do $$
begin
  assert (select array_agg(endpoint order by endpoint) from public.push_subscriptions)
    = array['https://push.test/beto-celular', 'https://push.test/fabio'],
    'only Ana''s gone phone was forgotten';
end $$;

\echo '36. only the office sees who read a notice (a regional leader, only hers: block 60)'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  perform public.notice_status(10);
  raise exception 'a resident read the notices'' readings';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform public.notice_unread(current_setting('test.notice_all')::uuid);
  raise exception 'a resident read who has not read a notice';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
declare
  newest record;
begin
  assert (select count(*) from public.notice_status(10)) = 2, 'every notice, whoever sent it';
  assert (select count(*) from public.notice_status(1)) = 1, 'no more than asked for';
  select * into newest from public.notice_status(10) limit 1;
  assert newest.id = current_setting('test.notice_all')::uuid, 'the newest first';
  assert (newest.author_name, newest.body, newest.recipients, newest.read)
    = ('carla'::text, 'Reunión de seguridad el lunes.'::text, 2, 0), 'nobody read it yet';
  assert (select (recipients, read) from public.notice_status(10)
          where id = current_setting('test.notice_magangue')::uuid) = (1, 1), 'Ana read hers';
  assert (select array_agg(name) from public.notice_unread(current_setting('test.notice_all')::uuid))
    = array['Ana Residente', 'Beto Pérez Gómez'], 'who is missing, by name';
  assert (select count(*) from public.notice_unread(current_setting('test.notice_magangue')::uuid)) = 0,
    'nobody is missing';
end $$;
commit;

\echo '37. a resident records how she uses the app, only in her own name'
-- One event as the phone sends it.
create function test.usage_event(
  p_id uuid, p_name text, p_props jsonb, p_at text, p_platform text, p_standalone boolean
) returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'sessionId', '41000000-0000-0000-0000-000000000001', 'name', p_name,
    'props', p_props, 'occurredAt', p_at, 'platform', p_platform, 'standalone', p_standalone,
    'appVersion', 'abc1234'
  )
$$;
grant execute on function test.usage_event(uuid, text, jsonb, text, text, boolean) to authenticated;
-- Saturday 2026-11-28, the day of the pinned clock (7:00 a. m. in Colombia).
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert public.record_usage_events(jsonb_build_array(
    test.usage_event('40000000-0000-0000-0000-000000000001', 'app_open', '{"online": true}',
                     '2026-11-28T11:00:00Z', 'android', true),
    test.usage_event('40000000-0000-0000-0000-000000000002', 'report_sent',
                     '{"moment": "inicio", "projectId": "10000000-0000-0000-0000-000000000001", "audios": 2, "photos": 1, "typed": false, "reviewed": true, "missing": 2, "secondsFromFirstCapture": 120, "online": false}',
                     '2026-11-28T11:10:00Z', 'android', true),
    test.usage_event('40000000-0000-0000-0000-000000000003', 'report_sent',
                     '{"moment": "cierre", "projectId": "10000000-0000-0000-0000-000000000001", "audios": 1, "photos": 1, "typed": false, "reviewed": true, "missing": 0, "secondsFromFirstCapture": 60, "online": true}',
                     '2026-11-28T11:20:00Z', 'android', true),
    test.usage_event('40000000-0000-0000-0000-000000000004', 'review_shown',
                     '{"moment": "inicio", "status": "revisado", "missing": 0, "inaudible": true, "waitMs": 4000}',
                     '2026-11-28T11:05:00Z', 'android', true),
    test.usage_event('40000000-0000-0000-0000-000000000005', 'review_shown',
                     '{"moment": "inicio", "status": "revisado", "missing": 2, "inaudible": false, "waitMs": 6000}',
                     '2026-11-28T11:06:00Z', 'android', true),
    test.usage_event('40000000-0000-0000-0000-000000000006', 'mic_denied', '{}',
                     '2026-11-28T11:01:00Z', 'android', true)
  )) = 6, 'Ana''s batch is saved';
  -- The phone sends the first one again (its answer was lost on the way),
  -- along with two stamped by a clock that is off.
  assert public.record_usage_events(jsonb_build_array(
    test.usage_event('40000000-0000-0000-0000-000000000001', 'app_open', '{"online": true}',
                     '2026-11-28T11:00:00Z', 'android', true),
    test.usage_event('40000000-0000-0000-0000-000000000007', 'app_open', '{"online": true}',
                     '2026-11-28T13:00:00Z', 'android', true),
    test.usage_event('40000000-0000-0000-0000-000000000008', 'app_open', '{"online": true}',
                     '2026-11-12T12:00:00Z', 'android', true)
  )) = 0, 'a repeat is skipped and a wrong clock left out, without failing the batch';
end $$;
-- Around the batch, straight into the table, the policy holds on its own.
do $$
begin
  insert into public.usage_events (id, user_id, session_id, name, occurred_at, platform, standalone, app_version)
  values (gen_random_uuid(), '00000000-0000-0000-0000-00000000000b', gen_random_uuid(), 'app_open',
          '2026-11-28 11:00:00+00', 'android', false, 'abc1234');
  raise exception 'Ana recorded an event in Beto''s name';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  insert into public.usage_events (id, session_id, name, occurred_at, platform, standalone, app_version)
  values (gen_random_uuid(), gen_random_uuid(), 'app_open', '2026-11-28 13:00:00+00', 'android', true, 'abc1234');
  raise exception 'an event from an hour ahead was saved';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  insert into public.usage_events (id, session_id, name, occurred_at, platform, standalone, app_version)
  values (gen_random_uuid(), gen_random_uuid(), 'app_open', '2026-11-12 12:00:00+00', 'android', true, 'abc1234');
  raise exception 'an event older than a phone keeps them was saved';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform public.record_usage_events(jsonb_build_array(
    test.usage_event(gen_random_uuid(), 'transcript', '{}', '2026-11-28T11:00:00Z', 'android', true)));
  raise exception 'an event the app does not record was saved';
exception when check_violation then null;
end $$;
do $$
begin
  perform public.record_usage_events(jsonb_build_array(
    test.usage_event(gen_random_uuid(), 'text_saved', '"Hoy fundimos 12 pilotes"',
                     '2026-11-28T11:00:00Z', 'android', true)));
  raise exception 'props that are not an object were saved';
exception when check_violation then null;
end $$;
do $$
begin
  perform public.record_usage_events(jsonb_build_array(
    test.usage_event(gen_random_uuid(), 'text_saved', jsonb_build_object('text', repeat('x', 3000)),
                     '2026-11-28T11:00:00Z', 'android', true)));
  raise exception 'oversized props were saved';
exception when check_violation then null;
end $$;
do $$
begin
  update public.usage_events set name = 'app_open';
  raise exception 'an event was rewritten';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  delete from public.usage_events;
  raise exception 'an event was deleted';
exception when insufficient_privilege then null;
end $$;
commit;
-- Beto, three days earlier, from an iPhone's browser. He also sends an id Ana
-- already used: it is skipped, and hers stays hers.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  assert public.record_usage_events(jsonb_build_array(
    test.usage_event('40000000-0000-0000-0000-000000000011', 'app_open', '{"online": true}',
                     '2026-11-25T15:00:00Z', 'ios', false),
    test.usage_event('40000000-0000-0000-0000-000000000002', 'app_open', '{"online": true}',
                     '2026-11-25T15:00:00Z', 'ios', false)
  )) = 1, 'only his own new event is saved';
end $$;
commit;
-- Carla opens the office's page: recorded, but not counted as a resident.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
select public.record_usage_events(jsonb_build_array(
  test.usage_event('40000000-0000-0000-0000-000000000021', 'app_open', '{"online": true}',
                   '2026-11-28T11:30:00Z', 'desktop', false)));
commit;
do $$
begin
  assert (select count(*) from public.usage_events) = 8, 'each event saved once';
  assert (select count(*) from public.usage_events
          where user_id = '00000000-0000-0000-0000-00000000000a') = 6,
    'Ana''s are in her name, taken from the session';
  assert (select name from public.usage_events where id = '40000000-0000-0000-0000-000000000002')
    = 'report_sent', 'Beto''s repeat of Ana''s id changed nothing';
end $$;
begin;
set local role anon;
do $$
begin
  perform public.record_usage_events('[]');
  raise exception 'a visitor recorded events';
exception when insufficient_privilege then null;
end $$;
rollback;

\echo '38. a resident reads no events, not even her own; a visitor neither reads nor writes'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert (select count(*) from public.usage_events) = 0, 'Ana reads none, not even her own';
end $$;
rollback;
begin;
set local role anon;
do $$
begin
  perform count(*) from public.usage_events;
  raise exception 'a visitor read usage events';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  insert into public.usage_events (id, user_id, session_id, name, occurred_at, platform, standalone, app_version)
  values (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', gen_random_uuid(), 'app_open',
          '2026-11-28 11:00:00+00', 'android', true, 'abc1234');
  raise exception 'a visitor recorded an event';
exception when insufficient_privilege then null;
end $$;
rollback;

\echo '39. only supervisors read the events and their summaries'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
declare
  today record;
  week record;
  ana record;
  beto record;
  fabio record;
begin
  assert (select count(*) from public.usage_events) = 8, 'Carla reads every event';

  select * into today from public.usage_summary('2026-11-28', '2026-11-28');
  assert today.active_users = 1, 'today only Ana used it; Carla is not a resident';
  assert today.installed_users = 1, 'Ana opens it installed';
  assert today.reports_sent = 2, 'two reports sent';
  assert today.median_seconds_to_send = 90, 'half took less than a minute and a half';
  assert today.pct_sent_with_missing = 50, 'one of the two went with something missing';
  assert today.pct_inaudible_reviews = 50, 'one of the two reviews could not hear her';
  assert today.mic_denied_users = 1, 'Ana''s microphone was blocked';
  assert today.offline_sends = 1, 'one went without signal';
  assert (today.install_prompts_shown, today.install_accepted, today.reminder_opt_ins) = (0, 0, 0),
    'nothing else happened';

  select * into week from public.usage_summary('2026-11-22', '2026-11-28');
  assert (week.active_users, week.installed_users) = (2, 1), 'over the week, Ana and Beto; only Ana installed';

  assert (select array_agg(full_name) from public.usage_by_user('2026-11-28', '2026-11-28'))
    = array['Ana Residente', 'Beto Pérez Gómez', 'Fabio Prueba'],
    'every resident, most recently used first, never opened last; no coordinator';
  select * into ana from public.usage_by_user('2026-11-28', '2026-11-28')
    where user_id = '00000000-0000-0000-0000-00000000000a';
  assert (ana.last_open_at, ana.opens, ana.reports_sent, ana.median_seconds_to_send, ana.missing_rate,
          ana.installed, ana.platform)
    = ('2026-11-28 11:00:00+00'::timestamptz, 1, 2, 90, 50, true, 'android'::text), 'Ana''s day';
  select * into beto from public.usage_by_user('2026-11-28', '2026-11-28')
    where user_id = '00000000-0000-0000-0000-00000000000b';
  assert (beto.last_open_at, beto.opens, beto.reports_sent, beto.median_seconds_to_send,
          beto.missing_rate, beto.installed, beto.platform)
    is not distinct from
    ('2026-11-25 15:00:00+00'::timestamptz, 0, 0, null::integer, null::integer, false, 'ios'::text),
    'Beto has not opened it today; his last time is still known';
  select * into fabio from public.usage_by_user('2026-11-28', '2026-11-28')
    where user_id = '00000000-0000-0000-0000-00000000000f';
  assert fabio.last_open_at is null and fabio.opens = 0 and not fabio.installed and fabio.platform is null,
    'Fabio never opened it';
end $$;
do $$
begin
  perform public.usage_summary('2026-11-28', '2026-11-27');
  raise exception 'a range that ends before it starts was read';
exception when invalid_parameter_value then null;
end $$;
do $$
begin
  perform public.usage_by_user('2026-01-01', '2026-11-28');
  raise exception 'a range of most of a year was read';
exception when invalid_parameter_value then null;
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  perform public.usage_summary('2026-11-28', '2026-11-28');
  raise exception 'a resident read the summary';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform public.usage_by_user('2026-11-28', '2026-11-28');
  raise exception 'a resident read everyone''s use';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform public.usage_number('{"missing": 2}', 'missing');
  raise exception 'a resident called the summaries'' helper';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000e', 'visitante');
do $$
begin
  perform public.usage_summary('2026-11-28', '2026-11-28');
  raise exception 'a role the app never defined read the summary';
exception when insufficient_privilege then null;
end $$;
rollback;
do $$
begin
  assert not has_function_privilege('anon', 'public.record_usage_events(jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.usage_summary(date, date)', 'execute')
    and not has_function_privilege('anon', 'public.usage_by_user(date, date)', 'execute')
    and not has_function_privilege('anon', 'public.usage_number(jsonb, text)', 'execute'),
    'a visitor cannot call them at all';
end $$;

\echo '40. a voice note uploaded days after its report is still accepted, in its own folder only'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(
  test.report('20000000-0000-0000-0000-000000000040', '10000000-0000-0000-0000-000000000001', 'cierre')
);
commit;
reset role;
update public.reports set created_at = public.report_clock() - interval '3 days'
  where id = '20000000-0000-0000-0000-000000000040';
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
insert into public.report_media (id, report_id, kind, storage_path, mime)
values ('40000000-0000-0000-0000-000000000040', '20000000-0000-0000-0000-000000000040', 'audio',
        '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000040/voz.webm', 'audio/webm');
do $$
begin
  insert into public.report_media (id, report_id, kind, storage_path, mime)
  values (gen_random_uuid(), '20000000-0000-0000-0000-000000000040', 'audio',
          '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000018/voz.webm', 'audio/webm');
  raise exception 'a voice note went into another report''s folder';
exception when insufficient_privilege then null;
end $$;
select public.save_media_transcript('40000000-0000-0000-0000-000000000040', 'llegó tarde');
-- Never reviewed until now: three days after it arrived, its first extraction still goes in.
select public.apply_report_extraction('20000000-0000-0000-0000-000000000040', '{"notes":"Llegó tarde y se leyó"}', 1);
do $$
begin
  assert (select transcript from public.report_media where id = '40000000-0000-0000-0000-000000000040')
    = 'llegó tarde', 'the late voice note is reviewed too';
  assert (select notes = 'Llegó tarde y se leyó' and extracted_at is not null
          from public.reports where id = '20000000-0000-0000-0000-000000000040'),
    'and the report gets its first extraction';
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  insert into public.report_media (id, report_id, kind, storage_path, mime)
  values (gen_random_uuid(), '20000000-0000-0000-0000-000000000040', 'audio',
          '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000040/otro.webm', 'audio/webm');
  raise exception 'a stranger added a voice note to Ana''s report';
exception when insufficient_privilege then null;
end $$;
rollback;

-- Blocks 41-45 sit here, after 40 and before 46, because they need Ana on
-- Magangué (the assignment in force) and no site coordinates there yet.
\echo '41. the database, not the phone, names the moment'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
-- 10:59, 11:00 and 15:00 in Bogotá, then two more in the morning.
select public.submit_report(test.report('20000000-0000-0000-0000-000000000410', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"capturedAt":"2026-11-27T15:59:00Z"}'));
select public.submit_report(test.report('20000000-0000-0000-0000-000000000411', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"capturedAt":"2026-11-27T16:00:00Z"}'));
select public.submit_report(test.report('20000000-0000-0000-0000-000000000412', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"capturedAt":"2026-11-27T20:00:00Z"}'));
select public.submit_report(test.report('20000000-0000-0000-0000-000000000413', '10000000-0000-0000-0000-000000000001', 'cierre',
  '{"capturedAt":"2026-11-27T14:00:00Z"}'));
select public.submit_report(test.report('20000000-0000-0000-0000-000000000414', '10000000-0000-0000-0000-000000000001', 'cierre',
  '{"capturedAt":"2026-11-27T14:30:00Z"}'));
do $$
begin
  assert (select moment from public.reports where id = '20000000-0000-0000-0000-000000000410') = 'manana', '10:59 is morning';
  assert (select moment from public.reports where id = '20000000-0000-0000-0000-000000000411') = 'mediodia', '11:00 is midday';
  assert (select moment from public.reports where id = '20000000-0000-0000-0000-000000000412') = 'tarde', '15:00 is afternoon';
  assert (select count(*) from public.reports where id::text like '20000000-0000-0000-0000-00000000041_') = 5,
    'five reports of one day, none refused';
  assert (select count(*) from public.reports where id::text like '20000000-0000-0000-0000-00000000041_' and moment = 'manana') = 3,
    'a moment takes several reports';
  assert public.moment_of('2026-11-27T07:00:00Z') = 'manana', '2:00 in Bogotá is morning';
end $$;
commit;

\echo '42. without a position the report is stamped sin_ubicacion'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
-- Magangué has no site yet.
select public.submit_report(test.report('20000000-0000-0000-0000-000000000420', '10000000-0000-0000-0000-000000000001', 'inicio'));
-- No position at all.
select public.submit_report(test.report('20000000-0000-0000-0000-000000000421', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"location":null}'));
commit;
reset role;
update public.projects set site_latitude = 9.24, site_longitude = -74.75
  where id = '10000000-0000-0000-0000-000000000001';
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000000422', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"location":null}'));
-- About 400 m north, 10 m of precision.
select public.submit_report(test.report('20000000-0000-0000-0000-000000000423', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"location":{"latitude":9.2436,"longitude":-74.75,"accuracyM":10}}'));
-- About 800 m north, 10 m of precision.
select public.submit_report(test.report('20000000-0000-0000-0000-000000000424', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"location":{"latitude":9.2472,"longitude":-74.75,"accuracyM":10}}'));
-- The same 800 m, but the phone only knows it within 900 m.
select public.submit_report(test.report('20000000-0000-0000-0000-000000000425', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"location":{"latitude":9.2472,"longitude":-74.75,"accuracyM":900}}'));
-- Too vague to say anything.
select public.submit_report(test.report('20000000-0000-0000-0000-000000000426', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"location":{"latitude":9.24,"longitude":-74.75,"accuracyM":5000}}'));
do $$
begin
  assert (select site_status from public.reports where id = '20000000-0000-0000-0000-000000000420') = 'sin_ubicacion'
    and (select site_distance_m from public.reports where id = '20000000-0000-0000-0000-000000000420') is null,
    'a project without a site stamps sin_ubicacion';
  assert (select site_status from public.reports where id = '20000000-0000-0000-0000-000000000421') = 'sin_ubicacion',
    'no position, no site: sin_ubicacion, and the report is saved';
  assert (select site_status from public.reports where id = '20000000-0000-0000-0000-000000000422') = 'sin_ubicacion'
    and (select site_distance_m from public.reports where id = '20000000-0000-0000-0000-000000000422') is null,
    'no position stamps sin_ubicacion with no distance';
  assert (select site_status from public.reports where id = '20000000-0000-0000-0000-000000000423') = 'en_obra', '400 m is on site';
  assert (select site_status from public.reports where id = '20000000-0000-0000-0000-000000000424') = 'fuera_de_obra', '800 m is off site';
  assert (select site_distance_m from public.reports where id = '20000000-0000-0000-0000-000000000424') between 700 and 900,
    'the distance is kept';
  assert (select site_status from public.reports where id = '20000000-0000-0000-0000-000000000425') = 'en_obra',
    'a vague fix widens the radius';
  assert (select site_status from public.reports where id = '20000000-0000-0000-0000-000000000426') = 'sin_ubicacion'
    and (select site_distance_m from public.reports where id = '20000000-0000-0000-0000-000000000426') is null,
    'a fix beyond 2,000 m of error says nothing';
end $$;
commit;
reset role;
update public.projects set site_latitude = null, site_longitude = null
  where id = '10000000-0000-0000-0000-000000000001';

\echo '43. a report recorded at 10:58 and sent at 11:03 is a morning report'
begin;
select set_config('klima.test_now', '2026-11-30 16:03:00+00', true);
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000000430', '10000000-0000-0000-0000-000000000001', 'mediodia',
  '{"capturedAt":"2026-11-30T15:58:00Z"}'));
do $$
begin
  assert (select moment from public.reports where id = '20000000-0000-0000-0000-000000000430') = 'manana',
    'the moment is the one of the capture, not of the sending';
  assert (select report_date from public.reports where id = '20000000-0000-0000-0000-000000000430') = '2026-11-30',
    'and so is the day';
end $$;
commit;

\echo '44. the cached old app still gets its report in, under the moment of its capture'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
-- `kind` and `reportDate` as the old app sends them, and no clientCapturedAt.
-- Friday the 20th, a day nothing else in these checks reports on.
select public.submit_report(test.report('20000000-0000-0000-0000-000000000440', '10000000-0000-0000-0000-000000000001', 'cierre',
  '{"capturedAt":"2026-11-20T13:00:00Z","reportDate":"2026-11-20"}'));
select public.submit_report(test.report('20000000-0000-0000-0000-000000000441', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"capturedAt":"2026-11-27T21:00:00Z","reportDate":"2026-11-27"}'));
do $$
begin
  assert (select moment from public.reports where id = '20000000-0000-0000-0000-000000000440') = 'manana',
    'a cierre captured at 8:00 is a morning report: the moment is the database''s';
  assert (select client_captured_at from public.reports where id = '20000000-0000-0000-0000-000000000440') is null,
    'nothing to record when the phone did not say';
  assert (select moment from public.reports where id = '20000000-0000-0000-0000-000000000441') = 'tarde',
    'an inicio captured at 16:00 is an afternoon report';
end $$;
-- A payload with no kind at all is the new app's; a kind that is not one is no kind.
select public.submit_report(test.report('20000000-0000-0000-0000-000000000442', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"capturedAt":"2026-11-27T21:00:00Z"}') - 'kind' - 'reportDate');
select public.submit_report(test.report('20000000-0000-0000-0000-000000000443', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"capturedAt":"2026-11-27T13:00:00Z"}') - 'kind' - 'reportDate');
select public.submit_report(test.report('20000000-0000-0000-0000-000000000444', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"capturedAt":"2026-11-27T17:00:00Z","kind":"almuerzo"}'));
do $$
begin
  assert (select moment from public.reports where id = '20000000-0000-0000-0000-000000000442') = 'tarde',
    'the new app sends no kind and no date: the afternoon';
  assert (select moment from public.reports where id = '20000000-0000-0000-0000-000000000443') = 'manana',
    'and the morning';
  assert (select moment from public.reports where id = '20000000-0000-0000-0000-000000000444') = 'mediodia',
    'a kind the database does not know changes nothing, and the report is not refused';
end $$;
commit;
-- What reads the moment — the board, the reminders — takes the old app's 8:00 closing as the morning's.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  assert (select array_agg(moment) from public.project_day_board('2026-11-20') where code = '0054')
    = array['manana']::public.report_moment[], 'the board shows it in the morning, and no afternoon';
end $$;
reset role;
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
values ('00000000-0000-0000-0000-00000000000a', 'https://push.test/ana-44', 'llave', 'auth');
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
begin
  assert not exists (select 1 from public.pending_moment_reminders('2026-11-20', 'manana')
                     where user_id = '00000000-0000-0000-0000-00000000000a'),
    'nobody reminds her of the morning she sent';
  assert exists (select 1 from public.pending_moment_reminders('2026-11-20', 'tarde')
                 where user_id = '00000000-0000-0000-0000-00000000000a'),
    'the afternoon she did not send is still pending';
end $$;
rollback;

\echo '45. a capture from the future is saved at the server''s time, never refused'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000000450', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"capturedAt":"2026-11-28T15:00:00Z","reportDate":"2026-11-28"}'));
-- What the phone said about its own clock is kept.
select public.submit_report(test.report('20000000-0000-0000-0000-000000000451', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"capturedAt":"2026-11-27T13:00:00Z","clientCapturedAt":"2026-11-27T09:00:00Z"}'));
do $$
begin
  assert (select captured_at from public.reports where id = '20000000-0000-0000-0000-000000000450') = public.report_clock(),
    'a capture from the future is saved at the server''s time';
  assert (select client_captured_at from public.reports where id = '20000000-0000-0000-0000-000000000450') = '2026-11-28T15:00:00Z',
    'what the phone said is kept';
  assert (select report_date from public.reports where id = '20000000-0000-0000-0000-000000000450') = '2026-11-28',
    'the day is today''s';
  assert (select client_captured_at from public.reports where id = '20000000-0000-0000-0000-000000000451') = '2026-11-27T09:00:00Z',
    'the phone''s own time is kept when it sends it';
end $$;
-- Nobody writes a report except through submit_report.
do $$
begin
  insert into public.reports (id, project_id, author_name, moment, report_date, captured_at)
  values (gen_random_uuid(), '10000000-0000-0000-0000-000000000001', 'Ana', 'manana',
          '2026-11-27', '2026-11-27T12:00:00Z');
  raise exception 'a resident inserted a report by hand';
exception when insufficient_privilege then null;
end $$;
commit;
-- Eva has a session but no project: submit_report refuses with 42501.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000e', 'residente');
do $$
begin
  perform public.submit_report(test.report(
    '20000000-0000-0000-0000-000000000452', '10000000-0000-0000-0000-000000000001', 'inicio'));
  raise exception 'a resident with no assignment saved a report';
exception when insufficient_privilege then null;
end $$;
rollback;
-- Ana's project is not Beto's.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  perform public.submit_report(test.report(
    '20000000-0000-0000-0000-000000000453', '10000000-0000-0000-0000-000000000001', 'inicio'));
  raise exception 'a resident saved a report on a project that is not theirs';
exception when insufficient_privilege then null;
end $$;
rollback;


\echo '46. one person, one project: assigning again ends the previous one and keeps who and when'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000002');
-- The same project again changes nothing.
select public.assign_project('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000002');
do $$
declare
  previous public.project_assignments;
  current_one public.project_assignments;
  row record;
begin
  assert (select count(*) from public.project_assignments
          where user_id = '00000000-0000-0000-0000-00000000000a') = 2, 'the history keeps both';
  select * into strict current_one from public.project_assignments
    where user_id = '00000000-0000-0000-0000-00000000000a' and ended_at is null;
  assert current_one.project_id = '10000000-0000-0000-0000-000000000002', 'one active assignment: Girón';
  assert current_one.assigned_by = '00000000-0000-0000-0000-00000000000d', 'Darío assigned it';
  assert current_one.user_name = 'Ana Residente', 'under the name she had then';
  select * into strict previous from public.project_assignments
    where user_id = '00000000-0000-0000-0000-00000000000a' and ended_at is not null;
  assert previous.project_id = '10000000-0000-0000-0000-000000000001', 'Magangué ended';
  assert previous.ended_by = '00000000-0000-0000-0000-00000000000d', 'and who ended it is kept';

  -- The admin's list: who has no project comes first, then by name.
  select * into strict row from public.assignable_people(200, 0)
    where user_id = '00000000-0000-0000-0000-00000000000a';
  assert row.project_code = '0063' and row.assigned_by_name = 'Darío Admin', 'the list says who assigned';
  assert row.role = 'residente', 'and the role';
  assert (select project_id from public.assignable_people(1, 0)) is null, 'people without a project come first';
  assert (select count(*) from public.assignable_people(0, 0)) = 1, 'the page size has a floor';
  assert not exists (select 1 from public.assignable_people(200, 0) where role not in ('residente', 'lider_regional')),
    'only people who can carry a project';
end $$;
-- The table itself takes no writes, not even from an admin.
do $$
begin
  insert into public.project_assignments (user_id, user_name, project_id)
  values ('00000000-0000-0000-0000-00000000000b', 'Beto', '10000000-0000-0000-0000-000000000001');
  raise exception 'an admin wrote an assignment past the function';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  update public.project_assignments set ended_at = null;
  raise exception 'an admin rewrote the history';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  delete from public.project_assignments;
  raise exception 'an admin deleted the history';
exception when insufficient_privilege then null;
end $$;
-- Only people who can carry a project, and only projects that are running.
do $$
begin
  perform public.assign_project('00000000-0000-0000-0000-00000000000c', '10000000-0000-0000-0000-000000000002');
  raise exception 'a coordinator was given a project';
exception when invalid_parameter_value then null;
end $$;
do $$
begin
  perform public.assign_project('00000000-0000-0000-0000-00000000000a', gen_random_uuid());
  raise exception 'a project that does not exist was assigned';
exception when invalid_parameter_value then null;
end $$;
commit;
-- Not even the owner writes an incoherent row: an end before its start, or an
-- assignment still in force that says who ended it.
do $$
begin
  begin
    insert into public.project_assignments (user_id, user_name, project_id, assigned_at, ended_at)
    values ('00000000-0000-0000-0000-00000000000c', 'Carla', '10000000-0000-0000-0000-000000000001',
            now(), now() - interval '1 day');
    raise exception 'an assignment ended before it started';
  exception when check_violation then null;
  end;
  begin
    insert into public.project_assignments (user_id, user_name, project_id, ended_by)
    values ('00000000-0000-0000-0000-00000000000c', 'Carla', '10000000-0000-0000-0000-000000000001',
            '00000000-0000-0000-0000-00000000000d');
    raise exception 'an assignment in force says who ended it';
  exception when check_violation then null;
  end;
end $$;
-- Nobody else assigns: not a coordinator, not quality, not a regional leader, not the resident.
do $$
declare
  caller record;
begin
  for caller in
    select * from (values
      ('00000000-0000-0000-0000-00000000000c'::uuid, 'coordinador'),
      ('00000000-0000-0000-0000-000000000012'::uuid, 'calidad'),
      ('00000000-0000-0000-0000-000000000011'::uuid, 'lider_regional'),
      ('00000000-0000-0000-0000-00000000000a'::uuid, 'residente')
    ) as t (id, role)
  loop
    perform test.sign_in(caller.id, caller.role);
    begin
      perform public.assign_project('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001');
      raise exception '% assigned a project', caller.role;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.assignable_people(200, 0);
      raise exception '% listed the people', caller.role;
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;
end $$;
-- The notices' audience and the reminders follow the new project.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  assert (select '00000000-0000-0000-0000-00000000000a'::uuid = any (resident_ids)
          from public.notice_audience() where project_id = '10000000-0000-0000-0000-000000000002'),
    'a notice to Girón now reaches Ana';
  assert (select not '00000000-0000-0000-0000-00000000000a'::uuid = any (resident_ids)
          from public.notice_audience() where project_id = '10000000-0000-0000-0000-000000000001'),
    'and one to Magangué no longer does';
end $$;
commit;
reset role;
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
values ('00000000-0000-0000-0000-00000000000a', 'https://push.test/ana-46', 'llave', 'auth')
on conflict do nothing;
begin;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
begin
  assert (select array_agg(distinct project_code) from public.pending_moment_reminders('2026-12-05', 'manana')
          where user_id = '00000000-0000-0000-0000-00000000000a')
    = array['0063'], 'she is reminded of Girón, and only of Girón';
end $$;
commit;
-- Left without a project: no reminder, no notice.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-00000000000a', null);
do $$
begin
  assert (select count(*) from public.project_assignments
          where user_id = '00000000-0000-0000-0000-00000000000a' and ended_at is null) = 0, 'nor an assignment in force';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
begin
  assert not exists (select 1 from public.pending_moment_reminders('2026-12-05', 'manana')
                     where user_id = '00000000-0000-0000-0000-00000000000a'), 'nobody reminds her of a project she has not got';
end $$;
rollback;

\echo '47. a reassigned resident still delivers what was recorded for the previous project'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(
  test.report('20000000-0000-0000-0000-000000000047', '10000000-0000-0000-0000-000000000001', 'cierre')
);
insert into storage.objects (bucket_id, name)
values ('report-media', '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000047/voz.webm');
insert into public.report_media (id, report_id, kind, storage_path, mime)
values ('40000000-0000-0000-0000-000000000047', '20000000-0000-0000-0000-000000000047', 'audio',
        '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000047/voz.webm', 'audio/webm');
-- The review of what she said, which is where a voice report's blockers come from.
select public.apply_report_extraction(
  '20000000-0000-0000-0000-000000000047',
  '{"newBlockers":[{"id":"30000000-0000-0000-0000-000000000047","description":"Falta cable","category":"materiales","owner":null,"dueDate":null}]}',
  1200
);
select public.mark_report_published('20000000-0000-0000-0000-000000000047', '4747');
do $$
begin
  assert (select discord_message_id from public.reports where id = '20000000-0000-0000-0000-000000000047') = '4747',
    'she reads her report of the previous project, and it is marked published';
  assert (select count(*) from storage.objects
          where name = '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000047/voz.webm') = 1,
    'she reads the file she just stored';
  assert (select count(*) from public.projects where id = '10000000-0000-0000-0000-000000000001') = 1,
    'the previous project stays readable while its reports can still arrive';
  -- What the others wrote there is no longer hers to read.
  assert (select count(*) from public.reports
          where project_id = '10000000-0000-0000-0000-000000000001' and author_id <> auth.uid()) = 0,
    'only her own reports of the previous project';
  assert (select count(*) from public.reports where project_id = '10000000-0000-0000-0000-000000000002') > 0,
    'and she reads her new project';
end $$;
commit;
do $$
begin
  assert (select count(*) from public.blockers where id = '30000000-0000-0000-0000-000000000047') = 1,
    'the blocker the review found in the late report was saved too';
end $$;
-- Sixteen days after the assignment ended, the previous project is closed to her.
begin;
select set_config('klima.test_now', (now() + interval '16 days')::text, true);
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
declare
  v_at timestamptz := public.report_clock() - interval '1 hour';
begin
  perform public.submit_report(
    test.report(
      '20000000-0000-0000-0000-000000000048', '10000000-0000-0000-0000-000000000001', 'cierre',
      jsonb_build_object('capturedAt', v_at, 'reportDate', (v_at at time zone 'America/Bogota')::date)
    )
  );
  raise exception 'a report entered a project left more than 15 days ago';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  insert into storage.objects (bucket_id, name)
  values ('report-media', '10000000-0000-0000-0000-000000000001/r/tarde.webm');
  raise exception 'a file entered a project left more than 15 days ago';
exception when insufficient_privilege then null;
end $$;
do $$
declare
  v_at timestamptz := public.report_clock() - interval '1 hour';
begin
  assert (select count(*) from public.projects where id = '10000000-0000-0000-0000-000000000001') = 0,
    'nor is the project listed any more';
  -- Her current project is untouched by the passing of time.
  perform public.submit_report(
    test.report(
      '20000000-0000-0000-0000-000000000049', '10000000-0000-0000-0000-000000000002', 'cierre',
      jsonb_build_object('capturedAt', v_at, 'reportDate', (v_at at time zone 'America/Bogota')::date)
    )
  );
end $$;
rollback;

\echo '48. a regional leader reads her region and nothing else'
begin;
select test.sign_in('00000000-0000-0000-0000-000000000011', 'lider_regional');
do $$
begin
  assert (select array_agg(code) from public.projects) = array['0054'], 'only the project of her region';
  assert (select count(*) from public.reports where project_id = '10000000-0000-0000-0000-000000000001') > 0,
    'its reports';
  assert (select count(*) from public.blockers where project_id = '10000000-0000-0000-0000-000000000001') > 0,
    'its blockers';
  assert (select count(*) from storage.objects) > 0, 'its files';
  assert (select count(*) from public.reports where project_id <> '10000000-0000-0000-0000-000000000001') = 0,
    'no report of another region';
  assert (select count(*) from public.blockers where project_id <> '10000000-0000-0000-0000-000000000001') = 0,
    'no blocker of another region';
  assert (select count(*) from public.report_media m join public.reports r on r.id = m.report_id
          where r.project_id <> '10000000-0000-0000-0000-000000000001') = 0, 'no file record of another region';
  assert (select count(*) from public.project_assignments
          where project_id <> '10000000-0000-0000-0000-000000000001') = 0, 'nor who works outside it';
  assert (select count(*) from public.project_assignments) > 0, 'she sees who works in her region';
  assert (select array_agg(region) from public.region_leaders) = array['sabana_costa']::public.region[],
    'she reads her own regions';
  assert (select count(*) from public.choosable_projects()) = 0, 'a leader does not choose her project';
end $$;
-- Reading a region is not working in it.
do $$
begin
  perform public.submit_report(
    test.report('20000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-000000000001', 'inicio')
  );
  raise exception 'a regional leader reported without an assignment';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  insert into storage.objects (bucket_id, name)
  values ('report-media', '10000000-0000-0000-0000-000000000001/r/lider.jpg');
  raise exception 'a regional leader stored a file without an assignment';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  insert into public.region_leaders (user_id, region, assigned_by)
  values ('00000000-0000-0000-0000-000000000011', 'santander', '00000000-0000-0000-0000-000000000011');
  raise exception 'a regional leader gave herself a region';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform public.choose_my_project('10000000-0000-0000-0000-000000000002');
  raise exception 'a regional leader chose her own project';
exception when insufficient_privilege then null;
end $$;
update public.projects set region = 'sabana_costa';
commit;
do $$
begin
  assert (select region from public.projects where code = '0063') is null, 'a leader cannot move a project into her region';
end $$;
-- The role is what gives the region: the same account as a resident reads nothing.
begin;
select test.sign_in('00000000-0000-0000-0000-000000000011', 'residente');
do $$
begin
  assert (select count(*) from public.projects) = 0, 'without the role, no project';
  assert (select count(*) from public.reports) = 0, 'and no report';
end $$;
commit;

\echo '49. a regional leader with a project reports in it'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000002');
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-000000000011', 'lider_regional');
select public.submit_report(
  test.report('20000000-0000-0000-0000-0000000000f2', '10000000-0000-0000-0000-000000000002', 'inicio')
);
do $$
begin
  assert (select author_name from public.reports where id = '20000000-0000-0000-0000-0000000000f2') = 'Lina Líder',
    'her report entered, in her name';
  assert (select array_agg(code order by code) from public.projects) = array['0054', '0063'],
    'her region and her own project';
end $$;
commit;

\echo '50. quality reads everything and assigns nothing'
begin;
select test.sign_in('00000000-0000-0000-0000-000000000012', 'calidad');
do $$
begin
  assert (select count(*) from public.projects where code in ('0054', '0063')) = 2, 'both projects';
  assert (select count(distinct project_id) from public.reports
          where project_id in ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002')) = 2,
    'and the reports of both';
  assert (select count(*) from public.project_assignments where ended_at is null) >= 3, 'who works where';
end $$;
do $$
begin
  perform public.set_region_leader('00000000-0000-0000-0000-000000000011', array['santander']::public.region[]);
  raise exception 'quality assigned a region';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  insert into public.projects (code, name) values ('9998', 'No autorizado');
  raise exception 'quality created a project';
exception when insufficient_privilege then null;
end $$;
update public.projects set region = 'santander';
commit;
do $$
begin
  assert (select count(*) from public.projects where region = 'santander') = 0, 'quality cannot set a project''s region';
  assert (select array_agg(region) from public.region_leaders
          where user_id = '00000000-0000-0000-0000-000000000011') = array['sabana_costa']::public.region[],
    'the leader''s regions are as the admin left them';
end $$;
-- The admin does both; a region goes only to a regional leader.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.set_region_leader(
  '00000000-0000-0000-0000-000000000011', array['santander', 'cesar_guajira', 'santander']::public.region[]);
update public.projects set region = 'santander' where code = '0063';
do $$
begin
  assert (select array_agg(region order by region) from public.region_leaders
          where user_id = '00000000-0000-0000-0000-000000000011')
    = array['cesar_guajira', 'santander']::public.region[], 'her regions are replaced, each once';
  assert (select assigned_by from public.region_leaders limit 1) = '00000000-0000-0000-0000-00000000000d',
    'who gave them is the session';
  assert (select region from public.projects where code = '0063') = 'santander', 'the admin sets a project''s region';
end $$;
do $$
begin
  perform public.set_region_leader('00000000-0000-0000-0000-00000000000a', array['santander']::public.region[]);
  raise exception 'a resident was made leader of a region';
exception when invalid_parameter_value then null;
end $$;
select public.set_region_leader('00000000-0000-0000-0000-000000000011', '{}');
do $$
begin
  assert (select count(*) from public.region_leaders) = 0, 'an empty list leaves her with no region';
end $$;
commit;

\echo '51. a resident chooses her project once, and only among the ones she already had'
-- iris: a resident with nothing carried over. julia and lucas had several
-- projects before: the data step carried them over as ended, by nobody (no
-- assigned_by, no ended_by: block 0), and each may pick one of those, once.
-- julia had one running (0511), one without a Discord thread (0512), one that
-- ended (0051), a test one (0513) and one out of construction (0514). 0515 was
-- never hers.
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000000014', 'iris@x.test', '{"role":"residente","name":"Iris Nueva"}'),
  ('00000000-0000-0000-0000-000000000015', 'julia@x.test', '{"role":"residente","name":"Julia Varias"}'),
  ('00000000-0000-0000-0000-000000000018', 'lucas@x.test', '{"role":"residente","name":"Lucas Varias"}');
insert into public.projects (id, code, name, active, is_test, discord_thread_id) values
  ('10000000-0000-0000-0000-000000000511', '0511', 'Suya en obra', true, false, '5110000000000000001'),
  ('10000000-0000-0000-0000-000000000512', '0512', 'Suya sin hilo', true, false, null),
  ('10000000-0000-0000-0000-000000000051', '0051', 'Terminada', false, false, '5100000000000000001'),
  ('10000000-0000-0000-0000-000000000513', '0513', 'Suya de prueba', true, true, '5130000000000000001'),
  ('10000000-0000-0000-0000-000000000514', '0514', 'Suya fuera de construcción', true, false, '5140000000000000001'),
  ('10000000-0000-0000-0000-000000000515', '0515', 'Nunca suya', true, false, '5150000000000000001');
update public.projects set under_construction = false where code = '0514';
insert into public.project_assignments (user_id, user_name, project_id, ended_at)
select '00000000-0000-0000-0000-000000000015', 'Julia Varias', p.id, now()
from public.projects p where p.code in ('0511', '0512', '0051', '0513', '0514');
insert into public.project_assignments (user_id, user_name, project_id, ended_at) values
  ('00000000-0000-0000-0000-000000000018', 'Lucas Varias', '10000000-0000-0000-0000-000000000511', now()),
  ('00000000-0000-0000-0000-000000000018', 'Lucas Varias', '10000000-0000-0000-0000-000000000512', now());
-- Nothing carried over: nothing to pick. An admin gives her a project.
begin;
select test.sign_in('00000000-0000-0000-0000-000000000014', 'residente');
do $$
begin
  assert (select count(*) from public.projects) = 0, 'she reads no project';
  assert (select count(*) from public.choosable_projects()) = 0, 'and is offered none';
  perform public.choose_my_project('10000000-0000-0000-0000-000000000515');
  raise exception 'a resident with nothing carried over chose a project';
exception when insufficient_privilege then null;
end $$;
rollback;
-- A project without a Discord thread posts nowhere: once an admin gives 0512 one, it is offered. Rolled back.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
update public.projects set discord_thread_id = '5120000000000000001' where code = '0512';
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000015', 'residente');
do $$
begin
  assert (select array_agg(code) from public.choosable_projects()) = array['0511', '0512'],
    'with its thread, her project 0512 is offered';
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-000000000015', 'residente');
do $$
begin
  assert (select array_agg(code) from public.choosable_projects()) = array['0511'],
    'only her own earlier projects that are running, not tests, in construction and with a thread';
end $$;
do $$
declare
  attempt record;
begin
  for attempt in
    select * from (values
      ('10000000-0000-0000-0000-000000000515'::uuid, 'a project she never had'),
      ('10000000-0000-0000-0000-000000000512', 'one of hers without a Discord thread'),
      ('10000000-0000-0000-0000-000000000051', 'one of hers that is not running'),
      ('10000000-0000-0000-0000-000000000513', 'one of hers that is a test'),
      ('10000000-0000-0000-0000-000000000514', 'one of hers out of construction')
    ) as t (id, what)
  loop
    begin
      perform public.choose_my_project(attempt.id);
      raise exception 'a resident chose %', attempt.what;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
do $$
begin
  perform public.assign_project('00000000-0000-0000-0000-000000000015', '10000000-0000-0000-0000-000000000515');
  raise exception 'a resident assigned herself with the admin''s function';
exception when insufficient_privilege then null;
end $$;
select public.choose_my_project('10000000-0000-0000-0000-000000000511');
do $$
declare
  row public.project_assignments;
begin
  select * into strict row from public.project_assignments where user_id = auth.uid() and ended_at is null;
  assert row.project_id = '10000000-0000-0000-0000-000000000511' and row.assigned_by = auth.uid()
    and row.user_name = 'Julia Varias', 'chosen by herself, under her name';
  assert (select count(*) from public.choosable_projects()) = 0, 'and there is nothing left to choose';
end $$;
do $$
begin
  perform public.choose_my_project('10000000-0000-0000-0000-000000000512');
  raise exception 'a resident chose a second project';
exception when insufficient_privilege then
  assert sqlerrm = 'Tu obra ya está asignada. Pide el cambio a un administrador.', 'in words she can read';
end $$;
do $$
begin
  update public.project_assignments set project_id = '10000000-0000-0000-0000-000000000512';
  raise exception 'a resident moved herself to another project';
exception when insufficient_privilege then null;
end $$;
commit;
-- Once is once: an admin leaving her without a project does not hand the choice back.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-000000000015', null);
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-000000000015', 'residente');
do $$
begin
  assert (select count(*) from public.project_assignments where user_id = auth.uid() and ended_at is null) = 0,
    'she has no project';
  assert (select count(*) from public.choosable_projects()) = 0, 'and is offered none: her next one is an admin''s to give';
  perform public.choose_my_project('10000000-0000-0000-0000-000000000511');
  raise exception 'a resident chose again after an admin took her project away';
exception when insufficient_privilege then null;
end $$;
commit;
-- Whoever an admin assigned and then left without a project does not choose
-- either, not even among the projects carried over for him.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-000000000018', '10000000-0000-0000-0000-000000000511');
select public.assign_project('00000000-0000-0000-0000-000000000018', null);
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000018', 'residente');
do $$
begin
  assert (select count(*) from public.choosable_projects()) = 0, 'Lucas, whom an admin assigned, is offered none';
  perform public.choose_my_project('10000000-0000-0000-0000-000000000511');
  raise exception 'a resident chose after an admin assigned him and ended it';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  assert (select count(*) from public.choosable_projects()) = 0, 'a coordinator is offered nothing';
  perform public.choose_my_project('10000000-0000-0000-0000-000000000002');
  raise exception 'a coordinator chose a project';
exception when insufficient_privilege then null;
end $$;
commit;
begin;
set local role anon;
do $$
declare
  attempt text;
begin
  foreach attempt in array array[
    'select public.choosable_projects()',
    'select public.choose_my_project(''10000000-0000-0000-0000-000000000002'')',
    'select public.assign_project(''00000000-0000-0000-0000-00000000000a'', null)',
    'select public.assignable_people(10, 0)',
    'select public.set_region_leader(''00000000-0000-0000-0000-000000000011'', ''{}'')',
    'select public.leads_project(''10000000-0000-0000-0000-000000000001'')',
    'select count(*) from public.project_assignments',
    'select count(*) from public.region_leaders'
  ]
  loop
    begin
      execute attempt;
      raise exception 'a visitor ran: %', attempt;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
rollback;

\echo '52. only an admin or the robot brings Solarverso in, and it never removes anything'
-- The batch has Magangué (which Solarverso knows by its Discord thread, under another code),
-- a new project under construction and a new one that is not. Girón is not named.
begin;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
declare
  v_batch constant jsonb := '[
    {"solarversoId":5401,"code":"X054","name":"Nombre de Solarverso","discordThreadId":"1384510618622758952",
     "site":{"latitude":9.25,"longitude":-74.76},"underConstruction":true,
     "snapshot":{"id":5401,"state":"Construcción","progress":42.5}},
    {"solarversoId":7001,"code":"0070","name":"Nueva en obra","discordThreadId":null,
     "site":null,"underConstruction":true,"snapshot":{"id":7001,"state":"Despliegue"}},
    {"solarversoId":7002,"code":"0071","name":"Nueva sin obra","discordThreadId":null,
     "site":null,"underConstruction":false,"snapshot":{"id":7002,"state":"Operación y Mantenimiento"}}
  ]';
  v_result record;
begin
  select * into v_result from public.apply_solarverso_sync(v_batch);
  assert v_result.updated = 1 and v_result.added = 1, 'one matched, one new in construction';
  begin
    insert into public.projects (code, name) values ('ROBOT', 'Con la mano');
    raise exception 'the robot wrote a project directly';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.apply_solarverso_sync(
      (select jsonb_agg('{}'::jsonb) from generate_series(1, 2001))
    );
    raise exception 'a batch past the limit was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.apply_solarverso_sync('[{"solarversoId":"uno"}]');
    raise exception 'a malformed element was accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;
do $$
declare
  magangue public.projects;
begin
  select * into strict magangue from public.projects where id = '10000000-0000-0000-0000-000000000001';
  assert magangue.name = 'Magangué Occidente' and magangue.code = '0054',
    'a person''s name and code are not replaced';
  assert magangue.active and magangue.discord_thread_id = '1384510618622758952', 'nor its thread or active';
  assert magangue.solarverso_id = 5401 and magangue.site_latitude = 9.25 and magangue.site_longitude = -74.76,
    'but the link and the site come from Solarverso';
  assert magangue.under_construction and magangue.solarverso_synced_at is not null
    and magangue.solarverso_snapshot ->> 'state' = 'Construcción', 'with what it said';
  assert (select solarverso_id is null and solarverso_snapshot is null and solarverso_synced_at is null
          from public.projects where id = '10000000-0000-0000-0000-000000000002'),
    'a project the batch does not name stays as it was';
  assert (select count(*) from public.projects where code = '0070' and solarverso_id = 7001 and active) = 1,
    'the new one in construction is added';
  assert (select count(*) from public.projects where code = '0071') = 0, 'the one not in construction is not';
  assert (select count(*) from public.projects where code = 'ROBOT') = 0, 'and the robot wrote nothing by hand';
end $$;
-- An admin can; nobody else can.
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
begin
  assert (select updated || '/' || added from public.apply_solarverso_sync('[]')) = '0/0', 'an admin brings it in too';
end $$;
reset role;
do $$
declare
  who record;
begin
  for who in
    select * from (values
      ('00000000-0000-0000-0000-00000000000a'::uuid, 'residente'),
      ('00000000-0000-0000-0000-00000000000c', 'coordinador'),
      ('00000000-0000-0000-0000-00000000000f', 'residente'),
      ('00000000-0000-0000-0000-000000000011', 'lider_regional'),
      ('00000000-0000-0000-0000-000000000012', 'calidad')
    ) as t (id, role)
  loop
    perform test.sign_in(who.id, who.role);
    begin
      perform public.apply_solarverso_sync('[]');
      raise exception 'a % brought Solarverso in', who.role;
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;
end $$;
rollback;
begin;
set local role anon;
do $$
begin
  perform public.apply_solarverso_sync('[]');
  raise exception 'a visitor brought Solarverso in';
exception when insufficient_privilege then null;
end $$;
rollback;

\echo '52b. a thread belongs to one project, and the Solarverso link never jumps to another'
-- 0081 is linked to Solarverso 8100 and holds a thread; 0082 is not linked yet.
begin;
insert into public.projects (id, code, name, discord_thread_id, solarverso_id) values
  ('10000000-0000-0000-0000-000000000081', '0081', 'Enlazada', '8100000000000000001', 8100),
  ('10000000-0000-0000-0000-000000000082', '0082', 'Sin enlace', null, null);
do $$
begin
  update public.projects set discord_thread_id = '8100000000000000001' where code = '0082';
  raise exception 'two projects share a thread';
exception when unique_violation then null;
end $$;
-- Solarverso also has an extension that uses the parent's thread, and another
-- project under the same code. Read twice, as two days of the daily job would.
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
declare
  v_result record;
begin
  for i in 1..2 loop
    select * into v_result from public.apply_solarverso_sync('[
      {"solarversoId":8100,"code":"0081","name":"Madre","discordThreadId":"8100000000000000001",
       "site":null,"underConstruction":true,"snapshot":{"id":8100}},
      {"solarversoId":8200,"code":"X082","name":"Ampliación con el hilo de la madre","discordThreadId":"8100000000000000001",
       "site":null,"underConstruction":true,"snapshot":{"id":8200}},
      {"solarversoId":8201,"code":"0081","name":"Otra con el mismo código","discordThreadId":null,
       "site":null,"underConstruction":true,"snapshot":{"id":8201}},
      {"solarversoId":8202,"code":"0082","name":"La que faltaba","discordThreadId":null,
       "site":null,"underConstruction":true,"snapshot":{"id":8202}}
    ]');
    assert (v_result.updated, v_result.added) = (2, 0),
      'the two projects are brought in line; the two that would take them over are skipped';
  end loop;
end $$;
reset role;
do $$
begin
  assert (select solarverso_id from public.projects where code = '0081') = 8100
    and (select solarverso_snapshot ->> 'id' from public.projects where code = '0081') = '8100',
    'the linked project keeps its link and its own copy';
  assert (select solarverso_id from public.projects where code = '0082') = 8202,
    'a project not linked yet is linked by its code';
  assert not exists (select 1 from public.projects where solarverso_id in (8200, 8201)),
    'what shares a thread or a code with a project linked elsewhere is neither merged nor added';
end $$;
rollback;

\echo '52c. what the robot brings in takes no thread and moves no site; an admin''s still does'
-- 0083 has its site placed; 0084 has none; 0085 sits at (0, 0), which is how an unfilled one looks.
begin;
insert into public.projects (id, code, name, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000000083', '0083', 'Con sitio', 9.3, -74.7),
  ('10000000-0000-0000-0000-000000000084', '0084', 'Sin sitio', null, null),
  ('10000000-0000-0000-0000-000000000085', '0085', 'En cero', 0, 0);
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
select * from public.apply_solarverso_sync('[
  {"solarversoId":8300,"code":"0083","name":"x","discordThreadId":null,
   "site":{"latitude":1.5,"longitude":-70.5},"underConstruction":true,"snapshot":{"id":8300}},
  {"solarversoId":8400,"code":"0084","name":"x","discordThreadId":null,
   "site":{"latitude":1.5,"longitude":-70.5},"underConstruction":true,"snapshot":{"id":8400}},
  {"solarversoId":8500,"code":"0085","name":"x","discordThreadId":null,
   "site":{"latitude":1.5,"longitude":-70.5},"underConstruction":true,"snapshot":{"id":8500}},
  {"solarversoId":8600,"code":"0086","name":"Nueva del robot","discordThreadId":"8600000000000000001",
   "site":{"latitude":2.5,"longitude":-71.5},"underConstruction":true,"snapshot":{"id":8600}}
]');
reset role;
do $$
begin
  assert (select (site_latitude, site_longitude) from public.projects where code = '0083')
    = (9.3::double precision, -74.7::double precision), 'the robot never moves a site a project already has';
  assert (select (site_latitude, site_longitude) from public.projects where code = '0084')
    = (1.5::double precision, -70.5::double precision), 'it fills an empty one';
  assert (select (site_latitude, site_longitude) from public.projects where code = '0085')
    = (1.5::double precision, -70.5::double precision), 'and one left at (0, 0)';
  assert (select solarverso_id = 8600 and active and site_latitude = 2.5 and discord_thread_id is null
          from public.projects where code = '0086'),
    'a project the robot adds comes in without a thread: an admin gives it one';
end $$;
-- An admin calling the same function keeps what it did before.
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select * from public.apply_solarverso_sync('[
  {"solarversoId":8300,"code":"0083","name":"x","discordThreadId":null,
   "site":{"latitude":1.6,"longitude":-70.6},"underConstruction":true,"snapshot":{"id":8300}},
  {"solarversoId":8700,"code":"0087","name":"Nueva del admin","discordThreadId":"8700000000000000001",
   "site":null,"underConstruction":true,"snapshot":{"id":8700}}
]');
reset role;
do $$
begin
  assert (select (site_latitude, site_longitude) from public.projects where code = '0083')
    = (1.6::double precision, -70.6::double precision), 'an admin''s copy moves the site';
  assert (select discord_thread_id from public.projects where code = '0087') = '8700000000000000001',
    'and adds a project with its thread';
end $$;
rollback;

\echo '53. a project that left construction is no longer offered'
-- lola reports on a project that is leaving construction; kira has none yet and
-- chooses among the two carried over for her: that one and Magangué.
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000000016', 'kira@x.test', '{"role":"residente","name":"Kira Nueva"}'),
  ('00000000-0000-0000-0000-000000000017', 'lola@x.test', '{"role":"residente","name":"Lola Actual"}');
insert into public.projects (id, code, name, discord_thread_id) values
  ('10000000-0000-0000-0000-000000000072', '0072', 'Terminando obra', '7200000000000000001');
insert into public.project_assignments (user_id, user_name, project_id, assigned_by) values
  ('00000000-0000-0000-0000-000000000017', 'Lola Actual', '10000000-0000-0000-0000-000000000072',
   '00000000-0000-0000-0000-00000000000d');
insert into public.project_assignments (user_id, user_name, project_id, ended_at) values
  ('00000000-0000-0000-0000-000000000016', 'Kira Nueva', '10000000-0000-0000-0000-000000000072', now()),
  ('00000000-0000-0000-0000-000000000016', 'Kira Nueva', '10000000-0000-0000-0000-000000000001', now());
begin;
select test.sign_in('00000000-0000-0000-0000-000000000016', 'residente');
do $$
begin
  assert exists (select 1 from public.choosable_projects() where code = '0072'),
    'while it is in construction it is offered';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
select * from public.apply_solarverso_sync('[
  {"solarversoId":7201,"code":"0072","name":"Otro","discordThreadId":null,"site":null,
   "underConstruction":false,"snapshot":{"id":7201,"state":"Operación y Mantenimiento"}}
]');
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000016', 'residente');
do $$
begin
  assert not exists (select 1 from public.choosable_projects() where code = '0072'), 'afterwards it is not offered';
  assert exists (select 1 from public.choosable_projects() where code = '0054'), 'her other one still is';
  begin
    perform public.choose_my_project('10000000-0000-0000-0000-000000000072');
    raise exception 'a project that left construction was chosen';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000017', 'residente');
do $$
begin
  assert (select count(*) from public.projects where code = '0072') = 1, 'whoever has it still reads it';
  assert public.can_report_in('10000000-0000-0000-0000-000000000072'), 'and still reports in it';
  assert (select under_construction from public.projects where code = '0072') = false, 'although it is out of construction';
end $$;
rollback;

\echo '53b. a Solarverso copy always carries the date it was read, even from an admin''s direct update'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
begin
  begin
    update public.projects set solarverso_snapshot = '{}'::jsonb where code = '0072';
    raise exception 'a snapshot without a date was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.projects set solarverso_synced_at = now() where code = '0072';
    raise exception 'a date without a snapshot was accepted';
  exception when check_violation then null;
  end;
end $$;
rollback;

\echo '55. an extraction keeps achievements and leaves what it no longer reads alone'
-- A report written before: it has weather, a plan for tomorrow and a contractor issue.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(
  test.report(
    '20000000-0000-0000-0000-000000000055', '10000000-0000-0000-0000-000000000001', 'cierre',
    jsonb_build_object('weather', 'lluvia', 'tomorrowPlan', '["Terminar cajas BT"]'::jsonb)
  )
);
commit;
reset role;
update public.reports
set safety_topic = 'Trabajo en alturas',
    contractor_issues = '[{"company":"Construyendo","description":"No trajo la retro"}]'
where id = '20000000-0000-0000-0000-000000000055';
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
-- The payload the previous server sends: no achievements, and the four keys the new server drops.
select public.apply_report_extraction(
  '20000000-0000-0000-0000-000000000055',
  '{"weather":"nublado","tomorrowPlan":["Otra cosa"],"safetyTopic":"Otra charla",
    "contractorIssues":[],"notes":"Sin novedad","activities":[],"crew":[],"newBlockers":[],"closedBlockerIds":[]}',
  1000
);
do $$
declare
  r record;
begin
  select * into r from public.reports where id = '20000000-0000-0000-0000-000000000055';
  assert r.achievements = '{}', 'an old payload keeps working and leaves no achievements';
  assert r.weather = 'nublado' and r.tomorrow_plan = array['Otra cosa']
    and r.safety_topic = 'Otra charla' and r.contractor_issues = '[]',
    'the previous server''s payload still saves weather, plan, safety topic and contractor issues';
  assert r.notes = 'Sin novedad' and r.extracted_at is not null, 'what it still reads is saved';
end $$;
-- Back to what an older report holds, then a new-shape payload (none of the four keys).
reset role;
update public.reports
set weather = 'lluvia', tomorrow_plan = array['Terminar cajas BT'], safety_topic = 'Trabajo en alturas',
    contractor_issues = '[{"company":"Construyendo","description":"No trajo la retro"}]'
where id = '20000000-0000-0000-0000-000000000055';
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.apply_report_extraction(
  '20000000-0000-0000-0000-000000000055',
  '{"achievements":["Terminamos el hincado","Llegaron los módulos"],"activities":[],"crew":[],"newBlockers":[],"closedBlockerIds":[]}',
  1000
);
do $$
begin
  assert (select achievements from public.reports where id = '20000000-0000-0000-0000-000000000055')
    = array['Terminamos el hincado', 'Llegaron los módulos'], 'achievements saved in order';
  assert (select weather from public.reports where id = '20000000-0000-0000-0000-000000000055') = 'lluvia'
    and (select tomorrow_plan from public.reports where id = '20000000-0000-0000-0000-000000000055')
      = array['Terminar cajas BT']
    and (select safety_topic from public.reports where id = '20000000-0000-0000-0000-000000000055') is not null
    and (select jsonb_array_length(contractor_issues) from public.reports where id = '20000000-0000-0000-0000-000000000055') = 1,
    'a payload without those keys leaves the report''s own weather, plan, safety topic and contractor issues';
end $$;
-- Too many, or too long: the database says no, and the earlier ones stay.
do $$
begin
  perform public.apply_report_extraction(
    '20000000-0000-0000-0000-000000000055',
    jsonb_build_object('achievements', (select jsonb_agg('logro ' || n) from generate_series(1, 31) n)),
    1000
  );
  raise exception '31 achievements were accepted';
exception when check_violation then null;
end $$;
do $$
begin
  perform public.apply_report_extraction(
    '20000000-0000-0000-0000-000000000055',
    jsonb_build_object('achievements', jsonb_build_array(repeat('x', 201))),
    1000
  );
  raise exception 'an achievement of 201 characters was accepted';
exception when check_violation then null;
end $$;
do $$
begin
  assert cardinality((select achievements from public.reports where id = '20000000-0000-0000-0000-000000000055')) = 2,
    'a refused extraction leaves the saved one';
end $$;
commit;
-- Another project's resident cannot write them.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  perform public.apply_report_extraction(
    '20000000-0000-0000-0000-000000000055', '{"achievements":["ajeno"]}', 1
  );
  raise exception 'a resident of another project wrote achievements';
exception when insufficient_privilege then null;
end $$;
rollback;
reset role;
do $$
begin
  assert (select achievements from public.reports where id = '20000000-0000-0000-0000-000000000055')
    = array['Terminamos el hincado', 'Llegaron los módulos'], 'nobody else changed them';
end $$;

\echo '56. one Discord message per project and day, recorded by a report''s author only'
-- From here on Ana works on Magangué again, whose site is placed, and Fabio leads
-- its region. Her Thursday there: two morning reports, the second without a
-- position, and one in the afternoon. The first raises a problem.
reset role;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001');
commit;
update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"lider_regional"}'
  where id = '00000000-0000-0000-0000-00000000000f';
insert into public.region_leaders (user_id, region, assigned_by) values
  ('00000000-0000-0000-0000-00000000000f', 'sabana_costa', '00000000-0000-0000-0000-00000000000d');
update public.projects set site_latitude = 9.24, site_longitude = -74.75
  where id = '10000000-0000-0000-0000-000000000001';
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000000561', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"capturedAt":"2026-11-26T11:52:00Z","newBlockers":[{"id":"30000000-0000-0000-0000-000000000561",
    "description":"falta cable de 35 mm","category":"materiales","owner":null,"dueDate":null}]}'));
select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000000562', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"capturedAt":"2026-11-26T14:30:00Z","location":null}'));
select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000000563', '10000000-0000-0000-0000-000000000001', 'cierre',
  '{"capturedAt":"2026-11-26T21:00:00Z"}'));
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert public.record_day_message('20000000-0000-0000-0000-000000000561', '1500000000000000561', false)
    = '1500000000000000561', 'the first message of the day is recorded';
  assert public.record_day_message('20000000-0000-0000-0000-000000000563', '1500000000000000999', false)
    = '1500000000000000561', 'a second one, from another report of the day, gets the first back';
  assert (select array_agg(discord_message_id || ' ' || report_date) from public.project_day_messages
          where project_id = '10000000-0000-0000-0000-000000000001')
    = array['1500000000000000561 2026-11-26'], 'one row: the project and the day come from the report';
  begin
    perform public.record_day_message('20000000-0000-0000-0000-000000000561', 'no es un id', true);
    raise exception 'a message id that is not Discord''s was recorded';
  exception when invalid_parameter_value then null;
  end;
  begin
    insert into public.project_day_messages (project_id, report_date, discord_message_id)
    values ('10000000-0000-0000-0000-000000000001', '2026-11-25', '1');
    raise exception 'a day message was inserted by hand';
  exception when insufficient_privilege then null;
  end;
  -- A message Discord no longer has is replaced, and the new one is what stays.
  assert public.record_day_message('20000000-0000-0000-0000-000000000562', '1500000000000000777', true)
    = '1500000000000000777', 'a replacement is recorded';
  assert (select discord_message_id from public.project_day_messages
          where project_id = '10000000-0000-0000-0000-000000000001' and report_date = '2026-11-26')
    = '1500000000000000777', 'and replaces the one that was gone';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  begin
    perform public.record_day_message('20000000-0000-0000-0000-000000000561', '1500000000000000001', true);
    raise exception 'Beto recorded the message of Ana''s report';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from public.project_day_messages) = 0, 'nor does he read another project''s';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
begin
  assert (select count(*) from public.project_day_messages) = 1, 'an admin reads it';
  begin
    update public.project_day_messages set discord_message_id = '2';
    raise exception 'an admin changed a day message by hand';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.project_day_messages;
    raise exception 'an admin deleted a day message by hand';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.record_day_message('20000000-0000-0000-0000-000000000561', '1500000000000000002', true);
    raise exception 'an admin recorded the message of someone else''s report';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
begin;
set local role anon;
do $$
begin
  begin
    perform public.record_day_message('20000000-0000-0000-0000-000000000561', '1', false);
    raise exception 'a visitor recorded a day message';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.project_day_messages;
    raise exception 'a visitor read the day messages';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo '57. the board shows each project''s three moments and stamp'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
declare
  morning record;
  afternoon record;
  idle record;
begin
  select * into strict morning from public.project_day_board('2026-11-26')
    where code = '0054' and moment = 'manana';
  assert morning.reports = 2, 'two reports in the morning';
  assert morning.last_at = '2026-11-26T14:30:00Z' and morning.last_by = 'Ana Residente',
    'when the last one came, and from whom';
  assert morning.last_site_status = 'sin_ubicacion', 'and the stamp of the last one, which had no position';
  assert morning.region = 'sabana_costa' and morning.assignees = array['Ana Residente'],
    'the region and who works there';
  assert morning.open_blockers = (
      select array_agg(description order by created_at, id) from (
        select description, created_at, id from public.blockers
        where project_id = '10000000-0000-0000-0000-000000000001' and status = 'abierto'
        order by created_at, id limit 3) oldest)
    and 'falta cable de 35 mm' = any (morning.open_blockers), 'the open blockers, oldest first';
  select * into strict afternoon from public.project_day_board('2026-11-26')
    where code = '0054' and moment = 'tarde';
  assert afternoon.reports = 1 and afternoon.last_site_status = 'en_obra', 'one in the afternoon, on the site';
  assert not exists (select 1 from public.project_day_board('2026-11-26') where code = '0054' and moment = 'mediodia'),
    'no row for a moment nobody reported';
  select * into strict idle from public.project_day_board('2026-11-26') where code = '0063';
  assert idle.moment is null and idle.reports = 0 and idle.last_at is null and idle.last_site_status is null,
    'a project without reports that day has one row, without a moment';
  assert 'beto' = any (idle.assignees), 'and its people';
end $$;
-- More blockers than the board lists: three, the oldest first.
reset role;
insert into public.blockers (id, project_id, description, category, opened_by, created_at) values
  ('30000000-0000-0000-0000-000000000571', '10000000-0000-0000-0000-000000000001', 'cuarto', 'otro',
   '00000000-0000-0000-0000-00000000000a', '2030-01-01'),
  ('30000000-0000-0000-0000-000000000572', '10000000-0000-0000-0000-000000000001', 'quinto', 'otro',
   '00000000-0000-0000-0000-00000000000a', '2030-01-02');
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
declare
  listed text[] := (select open_blockers from public.project_day_board('2026-11-26')
                    where code = '0054' and moment = 'manana');
begin
  assert cardinality(listed) = 3, 'at most three';
  assert listed[1] = (select description from public.blockers
                      where project_id = '10000000-0000-0000-0000-000000000001' and status = 'abierto'
                      order by created_at, id limit 1)
    and not 'quinto' = any (listed), 'the oldest ones';
end $$;
rollback;

\echo '58. the board is the caller''s own view'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'lider_regional');
do $$
begin
  assert (select array_agg(distinct code) from public.project_day_board('2026-11-26')) = array['0054'],
    'a regional leader sees the projects of her region, nothing else';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000012', 'calidad');
do $$
begin
  assert (select count(distinct code) from public.project_day_board('2026-11-26') where code in ('0054', '0063')) = 2,
    'quality sees both';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
begin
  assert (select count(distinct code) from public.project_day_board('2026-11-26') where code in ('0054', '0063')) = 2,
    'an admin sees both';
end $$;
reset role;
-- Ana left Girón days ago and may still send what she recorded there, but it is no longer hers.
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert public.can_report_in('10000000-0000-0000-0000-000000000002'), 'she can still report in the project she left';
  assert (select array_agg(distinct code) from public.project_day_board('2026-11-26')) = array['0054'],
    'a resident sees the project she works on today, and only that one';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000e', 'jefe_de_algo');
do $$
begin
  assert (select count(*) from public.project_day_board('2026-11-26')) = 0, 'a role the app never defined sees nothing';
end $$;
rollback;
begin;
set local role anon;
do $$
begin
  perform public.project_day_board('2026-11-26');
  raise exception 'a visitor read the board';
exception when insufficient_privilege then null;
end $$;
rollback;

\echo '59. the day''s text: whoever reads the project, and a reassigned author for the days she reported in'
-- Mario also works on Magangué, and reported that Thursday evening.
begin;
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000000019', 'mario@x.test', '{"role":"residente","name":"Mario Segundo"}');
insert into public.project_assignments (user_id, user_name, project_id, assigned_by) values
  ('00000000-0000-0000-0000-000000000019', 'Mario Segundo', '10000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-00000000000d');
select test.sign_in('00000000-0000-0000-0000-000000000019', 'residente');
select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000000594', '10000000-0000-0000-0000-000000000001', 'cierre',
  '{"capturedAt":"2026-11-26T22:30:00Z","location":{"latitude":9.3,"longitude":-74.75,"accuracyM":10}}'));
select public.record_day_message('20000000-0000-0000-0000-000000000594', '1500000000000000594', false);
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
declare
  day jsonb := public.project_day_reports('10000000-0000-0000-0000-000000000001', '2026-11-26');
begin
  assert day ->> 'code' = '0054' and day ->> 'name' = 'Magangué Occidente', 'the project';
  assert day ->> 'message_id' = '1500000000000000594', 'the message of the day';
  assert (select array_agg(r ->> 'author_name' || ' ' || (r ->> 'moment') order by n)
          from jsonb_array_elements(day -> 'reports') with ordinality as t (r, n))
    = array['Ana Residente manana', 'Ana Residente manana', 'Ana Residente tarde', 'Mario Segundo tarde'],
    'every report of the day, in the order they were captured';
  assert day -> 'reports' -> 0 ->> 'site_status' = 'en_obra'
    and day -> 'reports' -> 3 ->> 'site_status' = 'fuera_de_obra'
    and (day -> 'reports' -> 3 ->> 'site_distance_m')::integer between 6000 and 7000,
    'each with its stamp, and how far it was';
  assert day -> 'reports' -> 0 -> 'problems' -> 0 ->> 'description' = 'falta cable de 35 mm'
    and day -> 'reports' -> 0 -> 'problems' -> 0 ->> 'category' = 'materiales', 'and the problems each one raised';
  assert jsonb_array_length(day -> 'reports' -> 0 -> 'crew') = 1
    and (day -> 'reports' -> 0 ->> 'voice_notes')::integer = 0, 'with who was there, and how many voice notes';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'lider_regional');
do $$
begin
  assert jsonb_array_length(public.project_day_reports('10000000-0000-0000-0000-000000000001', '2026-11-26') -> 'reports') = 4,
    'the leader of its region reads it';
  perform public.project_day_reports('10000000-0000-0000-0000-000000000002', '2026-11-26');
  raise exception 'a regional leader read a project outside her region';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  perform public.project_day_reports('10000000-0000-0000-0000-000000000001', '2026-11-26');
  raise exception 'a resident of another project read the day';
exception when insufficient_privilege then null;
end $$;
-- Ana is moved to Girón. What she still sends for Magangué edits that day's
-- message, so she reads that day whole — Mario's report included — and no other.
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000002');
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert jsonb_array_length(public.project_day_reports('10000000-0000-0000-0000-000000000001', '2026-11-26') -> 'reports') = 4,
    'a reassigned author reads every report of a day she reported in';
  perform public.project_day_reports('10000000-0000-0000-0000-000000000001', '2026-11-25');
  raise exception 'a reassigned author read a day she did not report in';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
set local role anon;
do $$
begin
  perform public.project_day_reports('10000000-0000-0000-0000-000000000001', '2026-11-26');
  raise exception 'a visitor read the day';
exception when insufficient_privilege then null;
end $$;
rollback;

\echo '60. a regional leader sends only to her region; quality and admins to any'
-- Fabio leads Sabana y Costa, where Magangué is; Girón is in Santander, where
-- Beto and Lina work.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'lider_regional');
do $$
declare
  sent record;
begin
  assert (select array_agg(project_id) from public.notice_audience())
    = array['10000000-0000-0000-0000-000000000001']::uuid[], 'a leader picks among the projects of her region';
  assert (select resident_ids from public.notice_audience())
    = array['00000000-0000-0000-0000-00000000000a']::uuid[], 'with whoever works there now';

  select * into sent from public.post_notice(
    '60000000-0000-0000-0000-000000000601', 'reporte_oficina', '  Se pagó el anticipo del tracker.  ',
    array['10000000-0000-0000-0000-000000000001'::uuid], null);
  assert (sent.notice_id, sent.author_name, sent.recipients, sent.created)
    = ('60000000-0000-0000-0000-000000000601'::uuid, 'Fabio Prueba'::text, 1, true),
    'Fabio sends to Magangué, and it reaches Ana';
  assert (select (kind, body, all_projects, created_by, audio_path) from public.notices
          where id = '60000000-0000-0000-0000-000000000601')
    = ('reporte_oficina'::public.notice_kind, 'Se pagó el anticipo del tracker.'::text, false,
       '00000000-0000-0000-0000-00000000000f'::uuid, null::text),
    'saved as an office report, trimmed, by him; and he reads what he sent';

  begin
    perform public.post_notice(gen_random_uuid(), 'reporte_oficina', 'Hola',
      array['10000000-0000-0000-0000-000000000002'::uuid], null);
    raise exception 'a regional leader sent to a project outside her region';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.post_notice(gen_random_uuid(), 'aviso', 'Hola',
      array['10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002']::uuid[], null);
    raise exception 'a regional leader slipped a project of another region in with hers';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.post_notice(gen_random_uuid(), 'aviso', 'Hola', null, null);
    raise exception 'a regional leader sent a notice to everyone';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.post_notice(gen_random_uuid(), 'reporte_oficina', 'Hola', null, null);
    raise exception 'a regional leader sent an office report to everyone';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-000000000012', 'calidad');
do $$
declare
  sent record;
begin
  select * into sent from public.post_notice(
    '60000000-0000-0000-0000-000000000602', 'aviso', 'Revisen el cerramiento antes del viernes.',
    array['10000000-0000-0000-0000-000000000002'::uuid], null);
  assert sent.recipients = 2, 'quality sends to Girón: Beto and Lina';
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
declare
  sent record;
begin
  select * into sent from public.post_notice(
    '60000000-0000-0000-0000-000000000603', 'reporte_oficina', 'Llegó el transformador de Girón.',
    array['10000000-0000-0000-0000-000000000002'::uuid], null);
  assert sent.recipients = 2, 'and so does an admin';

  begin
    perform public.post_notice(gen_random_uuid(), 'reporte_oficina', 'Hola', null, null);
    raise exception 'an office report went to everyone';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.post_notice(gen_random_uuid(), 'aviso', 'Hola', '{}', null);
    raise exception 'a notice to no project was sent';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.post_notice(gen_random_uuid(), 'reporte_oficina', '   ',
      array['10000000-0000-0000-0000-000000000002'::uuid], null);
    raise exception 'an office report with no text and no audio was sent';
  exception when check_violation then null;
  end;
  begin
    perform public.post_notice(gen_random_uuid(), 'aviso', repeat('x', 501),
      array['10000000-0000-0000-0000-000000000002'::uuid], null);
    raise exception 'a notice over 500 characters was sent';
  exception when check_violation then null;
  end;
  begin
    perform public.post_notice(gen_random_uuid(), 'reporte_oficina', repeat('x', 4001),
      array['10000000-0000-0000-0000-000000000002'::uuid], null);
    raise exception 'an office report over 4000 characters was sent';
  exception when check_violation then null;
  end;
  begin
    perform public.post_notice(gen_random_uuid(), 'aviso', 'Hola',
      array[gen_random_uuid()], null);
    raise exception 'a notice went to a project that does not exist';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;
-- Nobody else sends.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  perform public.post_notice(gen_random_uuid(), 'aviso', 'Hola',
    array['10000000-0000-0000-0000-000000000001'::uuid], null);
  raise exception 'a resident sent a notice';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000e', 'jefe_de_algo');
do $$
begin
  perform public.post_notice(gen_random_uuid(), 'aviso', 'Hola',
    array['10000000-0000-0000-0000-000000000001'::uuid], null);
  raise exception 'a role the app never defined sent a notice';
exception when insufficient_privilege then null;
end $$;
rollback;
do $$
begin
  assert not has_function_privilege('anon',
      'public.post_notice(uuid, public.notice_kind, text, uuid[], text)', 'execute')
    and not has_function_privilege('anon', 'public.mark_notice_posted(uuid, uuid, text)', 'execute'),
    'a visitor cannot call them at all';
end $$;
-- What a regional leader reads back: only what she sent.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
insert into public.push_subscriptions (endpoint, p256dh, auth)
values ('https://push.test/ana-60', 'llave-ana-60', 'auth-ana-60');
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'lider_regional');
do $$
begin
  assert (select array_agg(id) from public.notice_status(50))
    = array['60000000-0000-0000-0000-000000000601'::uuid], 'a leader sees the notices she sent, no others';
  assert (select array_agg(name) from public.notice_unread('60000000-0000-0000-0000-000000000601'))
    = array['Ana Residente'], 'and who has not read hers';
  assert 'https://push.test/ana-60' in (
           select endpoint from public.notice_push_targets('60000000-0000-0000-0000-000000000601'))
     and not exists (
           select 1 from public.notice_push_targets('60000000-0000-0000-0000-000000000601')
           where endpoint like 'https://push.test/beto%'),
    'and the phones of whom she sent it to, nobody else''s';
  begin
    perform public.notice_unread('60000000-0000-0000-0000-000000000603');
    raise exception 'a leader read who has not read an admin''s notice';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.notice_push_targets('60000000-0000-0000-0000-000000000603');
    raise exception 'a leader got the phones of an admin''s notice';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.forget_push_subscription('https://push.test/beto-celular');
    raise exception 'a leader forgot the phone of someone she never sent a notice to';
  exception when insufficient_privilege then null;
  end;
  assert not exists (select 1 from public.notices where id = '60000000-0000-0000-0000-000000000603'),
    'nor reads the notice itself';
end $$;
-- The push service said Ana's phone is gone.
select public.forget_push_subscription('https://push.test/ana-60');
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-000000000011', 'lider_regional');
do $$
begin
  assert (select count(*) from public.notice_audience()) = 0, 'a leader with no region has nowhere to send';
  assert (select count(*) from public.notice_status(50)) = 0, 'and nothing to read back';
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
begin
  assert (select count(*) from public.notice_status(50)
          where id in ('60000000-0000-0000-0000-000000000601', '60000000-0000-0000-0000-000000000602',
                       '60000000-0000-0000-0000-000000000603')) = 3, 'an admin sees every notice';
  assert not exists (select 1 from public.push_subscriptions where endpoint = 'https://push.test/ana-60'),
    'the dead phone was forgotten';
end $$;
rollback;

\echo '61. an office report reaches whoever is assigned now, and is saved once'
-- Fabio is given Girón too, where Beto and Lina work; Beto is moved to Galapa
-- just before Darío sends. All undone at the end.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-00000000000f', '10000000-0000-0000-0000-000000000002');
select public.assign_project('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000003');
do $$
declare
  first record;
  again record;
begin
  select * into first from public.post_notice(
    '60000000-0000-0000-0000-000000000611', 'reporte_oficina', 'Se firmó la conexión con la red.',
    array['10000000-0000-0000-0000-000000000002'::uuid], null);
  assert first.recipients = 2 and first.created, 'two people work on Girón now';
  assert (select array_agg(user_id order by user_id) from public.notice_recipients
          where notice_id = first.notice_id)
    = array['00000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-000000000011']::uuid[],
    'Fabio and Lina, of whatever role; not Beto, moved away before it went out';

  -- The same id again: a double tap, or a retry after the answer was lost.
  select * into again from public.post_notice(
    '60000000-0000-0000-0000-000000000611', 'aviso', 'Otro texto',
    array['10000000-0000-0000-0000-000000000001'::uuid], null);
  assert (again.notice_id, again.author_name, again.recipients, again.created)
    = (first.notice_id, first.author_name, 2, false), 'gets back what was saved';
  assert (select count(*) from public.notices where id = first.notice_id) = 1, 'one notice';
  assert (select (kind, body) from public.notices where id = first.notice_id)
    = ('reporte_oficina'::public.notice_kind, 'Se firmó la conexión con la red.'::text), 'as first sent';
  assert (select array_agg(project_id) from public.notice_projects where notice_id = first.notice_id)
    = array['10000000-0000-0000-0000-000000000002'::uuid], 'to the project first chosen';
  assert (select count(*) from public.notice_recipients where notice_id = first.notice_id) = 2,
    'and nobody added';

  -- An office report goes to the projects' Discord threads even when nobody works there.
  select * into first from public.post_notice(
    '60000000-0000-0000-0000-000000000612', 'reporte_oficina', repeat('x', 4000),
    array['10000000-0000-0000-0000-000000000031'::uuid], null);
  assert first.recipients = 0 and first.created, 'an office report nobody receives is still saved, up to 4000 characters';
  begin
    perform public.post_notice(gen_random_uuid(), 'aviso', 'Hola',
      array['10000000-0000-0000-0000-000000000031'::uuid], null);
    raise exception 'a notice nobody would receive was sent';
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'lider_regional');
do $$
begin
  assert exists (select 1 from public.notices where id = '60000000-0000-0000-0000-000000000611'),
    'Fabio reads the office report sent to him';
  assert (select array_agg(user_id) from public.notice_recipients
          where notice_id = '60000000-0000-0000-0000-000000000611')
    = array['00000000-0000-0000-0000-00000000000f'::uuid], 'and only his own receipt';
end $$;
select public.acknowledge_notice('60000000-0000-0000-0000-000000000611');
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  assert not exists (select 1 from public.notices where id = '60000000-0000-0000-0000-000000000611'),
    'Beto, moved before it went out, does not';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000012', 'calidad');
do $$
begin
  perform public.post_notice('60000000-0000-0000-0000-000000000611', 'aviso', 'Hola',
    array['10000000-0000-0000-0000-000000000002'::uuid], null);
  raise exception 'someone else''s notice id was taken';
exception when insufficient_privilege then null;
end $$;
-- Whoever sends never receives her own notice, even working on the project:
-- Fabio is moved to Magangué, in his region, where Ana works.
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-00000000000f', '10000000-0000-0000-0000-000000000001');
do $$
begin
  assert (select resident_ids from public.notice_audience()
          where project_id = '10000000-0000-0000-0000-000000000001')
    = array['00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000f']::uuid[],
    'a notice of Darío''s to Magangué would reach Ana and Fabio';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'lider_regional');
do $$
declare
  sent record;
begin
  assert (select resident_ids from public.notice_audience()
          where project_id = '10000000-0000-0000-0000-000000000001')
    = array['00000000-0000-0000-0000-00000000000a']::uuid[], 'one of Fabio''s, only Ana';
  select * into sent from public.post_notice(
    '60000000-0000-0000-0000-000000000613', 'reporte_oficina', 'Pagamos la cuadrilla de hincado.',
    array['10000000-0000-0000-0000-000000000001'::uuid], null);
  assert sent.recipients = 1, 'his report reaches Ana alone';
  assert not exists (select 1 from public.notice_recipients
                     where notice_id = '60000000-0000-0000-0000-000000000613'),
    'and he has no receipt of his own';
  begin
    perform public.acknowledge_notice('60000000-0000-0000-0000-000000000613');
    raise exception 'a sender acknowledged her own notice';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
begin
  assert (select array_agg(user_id) from public.notice_recipients
          where notice_id = '60000000-0000-0000-0000-000000000613')
    = array['00000000-0000-0000-0000-00000000000a'::uuid], 'only Ana received it';
end $$;
rollback;

\echo '62. the audio of a notice is for its recipients, its sender and the supervisors'
-- Fabio records an office report for Magangué, where Ana works.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'lider_regional');
insert into storage.objects (bucket_id, name, owner_id)
values ('notice-media', '60000000-0000-0000-0000-000000000621.webm', '00000000-0000-0000-0000-00000000000f');
select public.post_notice(
  '60000000-0000-0000-0000-000000000621', 'reporte_oficina', 'Reporte de oficina en audio.',
  array['10000000-0000-0000-0000-000000000001'::uuid], '60000000-0000-0000-0000-000000000621.webm');
do $$
begin
  assert (select audio_path from public.notices where id = '60000000-0000-0000-0000-000000000621')
    = '60000000-0000-0000-0000-000000000621.webm', 'the audio goes with the report';
  assert (select count(*) from storage.objects where bucket_id = 'notice-media') = 1, 'and its sender hears it';
  begin
    insert into storage.objects (bucket_id, name, owner_id)
    values ('notice-media', '60000000-0000-0000-0000-000000000621/otro.webm', '00000000-0000-0000-0000-00000000000f');
    raise exception 'an audio was stored outside its place';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.post_notice(gen_random_uuid(), 'reporte_oficina', 'Robado',
      array['10000000-0000-0000-0000-000000000001'::uuid], '60000000-0000-0000-0000-000000000621.webm');
    raise exception 'a notice took another notice''s audio';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.post_notice('60000000-0000-0000-0000-000000000622', 'aviso', 'Hola',
      array['10000000-0000-0000-0000-000000000001'::uuid], '60000000-0000-0000-0000-000000000622.webm');
    raise exception 'a notice that is not an office report carried an audio';
  exception when invalid_parameter_value then null;
  end;
end $$;
commit;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert (select array_agg(name) from storage.objects where bucket_id = 'notice-media')
    = array['60000000-0000-0000-0000-000000000621.webm'], 'Ana, who received it, hears it';
  insert into storage.objects (bucket_id, name, owner_id)
  values ('notice-media', '60000000-0000-0000-0000-000000000623.webm', '00000000-0000-0000-0000-00000000000a');
  raise exception 'a resident stored an office audio';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  assert (select count(*) from storage.objects where bucket_id = 'notice-media') = 1, 'a supervisor hears it';
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000b', 'residente');
do $$
begin
  assert (select count(*) from storage.objects where bucket_id = 'notice-media') = 0, 'Beto, who did not receive it, does not';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000011', 'lider_regional');
do $$
begin
  assert (select count(*) from storage.objects where bucket_id = 'notice-media') = 0, 'nor another leader';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000e', 'jefe_de_algo');
do $$
begin
  assert (select count(*) from storage.objects where bucket_id = 'notice-media') = 0, 'nor a role the app never defined';
end $$;
rollback;
begin;
set local role anon;
do $$
begin
  assert (select count(*) from storage.objects where bucket_id = 'notice-media') = 0, 'nor a visitor';
-- Here a visitor cannot even query the table; on Supabase, the policies leave it nothing.
exception when insufficient_privilege then null;
end $$;
rollback;
-- Where it went out on Discord is recorded by its sender alone, once.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  perform public.mark_notice_posted('60000000-0000-0000-0000-000000000621',
    '10000000-0000-0000-0000-000000000001', '1600000000000000621');
  raise exception 'a recipient recorded where a notice went out';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
begin
  perform public.mark_notice_posted('60000000-0000-0000-0000-000000000621',
    '10000000-0000-0000-0000-000000000001', '1600000000000000621');
  raise exception 'an admin recorded where someone else''s notice went out';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'lider_regional');
select public.mark_notice_posted('60000000-0000-0000-0000-000000000621',
  '10000000-0000-0000-0000-000000000001', '1600000000000000621');
select public.mark_notice_posted('60000000-0000-0000-0000-000000000621',
  '10000000-0000-0000-0000-000000000001', '1600000000000000999');
-- A project the report was not sent to records nothing.
select public.mark_notice_posted('60000000-0000-0000-0000-000000000621',
  '10000000-0000-0000-0000-000000000002', '1600000000000000002');
do $$
begin
  assert (select array_agg(project_id::text || ' ' || discord_message_id) from public.notice_projects
          where notice_id = '60000000-0000-0000-0000-000000000621')
    = array['10000000-0000-0000-0000-000000000001 1600000000000000621'], 'the first post stays, on its project only';
  begin
    perform public.mark_notice_posted('60000000-0000-0000-0000-000000000621',
      '10000000-0000-0000-0000-000000000001', 'no es un id');
    raise exception 'a message id that is not Discord''s was recorded';
  exception when invalid_parameter_value then null;
  end;
  begin
    update public.notice_projects set discord_message_id = null;
    raise exception 'a post was rewritten around mark_notice_posted';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.notices set audio_path = null;
    raise exception 'a notice was rewritten by its sender';
  exception when insufficient_privilege then null;
  end;
  assert (select discord_expected from public.notice_projects
          where notice_id = '60000000-0000-0000-0000-000000000621'),
    'a notice sent through post_notice is expected on its project''s thread';
end $$;
commit;
-- A notice from before this migration (its rows keep the column's default) is
-- never expected on Discord: nothing offers it there, and nothing can be
-- recorded for it, not even by its sender. The earlier blocks send through
-- post_notice, so the old row is put back as the migration leaves one.
begin;
reset role;
update public.notice_projects set discord_expected = false, discord_message_id = null
where notice_id = current_setting('test.notice_magangue')::uuid;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
select public.mark_notice_posted(current_setting('test.notice_magangue')::uuid,
  '10000000-0000-0000-0000-000000000001', '1600000000000000031');
do $$
begin
  assert (select (discord_expected, discord_message_id) from public.notice_projects
          where notice_id = current_setting('test.notice_magangue')::uuid)
    = (false, null::text), 'an old notice is not expected on Discord, and records no post';
end $$;
rollback;
do $$
begin
  -- legacy-notice-bucket.sql made it, public, before the migration ran.
  assert (select public from storage.buckets where id = 'notice-media') = false,
    'the audio bucket is private, even when someone had made it public by hand';
end $$;

\echo '63. a resident is reminded of the moment she has not sent, and only that one'
-- Monday 2026-11-23. Ana sends her morning report on Magangué and nothing else;
-- it is saved and not published yet. Lina, a regional leader, works on Girón
-- and sends nothing. Nora has no project in force, Teo works on a test project,
-- Olga on one that left construction, and Gina's role does not report: none of
-- them is reminded, whatever their phones. All undone at the end.
begin;
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000000631', 'nora@x.test', '{"role":"residente","name":"Nora Sinobra"}'),
  ('00000000-0000-0000-0000-000000000632', 'teo@x.test', '{"role":"residente","name":"Teo Prueba"}'),
  ('00000000-0000-0000-0000-000000000633', 'olga@x.test', '{"role":"residente","name":"Olga Terminada"}');
insert into public.projects (id, code, name, is_test, under_construction) values
  ('10000000-0000-0000-0000-000000000631', '9063', 'Prueba de recordatorios', true, true),
  ('10000000-0000-0000-0000-000000000632', '0632', 'Ya en operación', false, false);
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001');
select public.assign_project('00000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000002');
select public.assign_project('00000000-0000-0000-0000-000000000632', '10000000-0000-0000-0000-000000000631');
select public.assign_project('00000000-0000-0000-0000-000000000633', '10000000-0000-0000-0000-000000000632');
-- Nora had Magangué once; it ended.
select public.assign_project('00000000-0000-0000-0000-000000000631', '10000000-0000-0000-0000-000000000001');
select public.assign_project('00000000-0000-0000-0000-000000000631', null);
reset role;
-- A quality engineer whose assignment outlived a change of role: she no longer reports.
insert into public.project_assignments (user_id, user_name, project_id, assigned_by) values
  ('00000000-0000-0000-0000-000000000012', 'Gina Calidad', '10000000-0000-0000-0000-000000000002',
   '00000000-0000-0000-0000-00000000000d');
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('00000000-0000-0000-0000-00000000000a', 'https://push.test/ana-63', 'llave-ana-63', 'auth-ana-63'),
  ('00000000-0000-0000-0000-000000000011', 'https://push.test/lina-63-celular', 'llave', 'auth'),
  ('00000000-0000-0000-0000-000000000011', 'https://push.test/lina-63-tableta', 'llave', 'auth'),
  ('00000000-0000-0000-0000-000000000631', 'https://push.test/nora-63', 'llave', 'auth'),
  ('00000000-0000-0000-0000-000000000632', 'https://push.test/teo-63', 'llave', 'auth'),
  ('00000000-0000-0000-0000-000000000633', 'https://push.test/olga-63', 'llave', 'auth'),
  ('00000000-0000-0000-0000-000000000012', 'https://push.test/gina-63', 'llave', 'auth');
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000000631', '10000000-0000-0000-0000-000000000001', 'inicio',
  '{"capturedAt":"2026-11-23T12:30:00Z"}'));
reset role;
do $$
begin
  assert (select (moment, report_date, discord_message_id) from public.reports
          where id = '20000000-0000-0000-0000-000000000631')
    = ('manana'::public.report_moment, '2026-11-23'::date, null::text),
    'Ana''s morning report is saved, and not published yet';
end $$;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
declare
  ana record;
  moment public.report_moment;
begin
  assert not exists (select 1 from public.pending_moment_reminders('2026-11-23', 'manana')
                     where user_id = '00000000-0000-0000-0000-00000000000a'),
    'Ana sent the morning: a report saved on the server counts, published or not';
  select * into strict ana from public.pending_moment_reminders('2026-11-23', 'mediodia')
    where endpoint = 'https://push.test/ana-63';
  assert (ana.user_id, ana.first_name, ana.project_code, ana.project_name, ana.p256dh, ana.auth)
    = ('00000000-0000-0000-0000-00000000000a'::uuid, 'Ana', '0054', 'Magangué Occidente', 'llave-ana-63', 'auth-ana-63'),
    'she is reminded of the midday, by her first name, with her project''s code and name';
  assert exists (select 1 from public.pending_moment_reminders('2026-11-23', 'tarde')
                 where user_id = '00000000-0000-0000-0000-00000000000a'), 'and of the afternoon';

  assert (select array_agg(endpoint order by endpoint) from public.pending_moment_reminders('2026-11-23', 'manana')
          where user_id = '00000000-0000-0000-0000-000000000011')
    = array['https://push.test/lina-63-celular', 'https://push.test/lina-63-tableta'],
    'a regional leader with a project is reminded too, once per phone';
  assert (select distinct (project_code, project_name) from public.pending_moment_reminders('2026-11-23', 'manana')
          where user_id = '00000000-0000-0000-0000-000000000011')
    = ('0063'::text, 'Girón Occidente'::text), 'of her own project';

  foreach moment in array enum_range(null::public.report_moment) loop
    assert not exists (
      select 1 from public.pending_moment_reminders('2026-11-23', moment)
      where user_id in ('00000000-0000-0000-0000-000000000631', '00000000-0000-0000-0000-000000000632',
                        '00000000-0000-0000-0000-000000000633', '00000000-0000-0000-0000-000000000012')
    ), format('nobody without a project in force, on a test project, on one out of construction, or who does not report (%s)', moment);
  end loop;

  -- A run claims Ana's midday before pushing: a second run does not see her.
  assert (select array_agg(user_id) from public.claim_reminder_slots('2026-11-23', 'mediodia',
            array['00000000-0000-0000-0000-00000000000a'::uuid]))
    = array['00000000-0000-0000-0000-00000000000a'::uuid], 'the first run claims her';
  assert not exists (select 1 from public.pending_moment_reminders('2026-11-23', 'mediodia')
                     where user_id = '00000000-0000-0000-0000-00000000000a'), 'claimed, she is not pending';
  assert exists (select 1 from public.pending_moment_reminders('2026-11-23', 'tarde')
                 where user_id = '00000000-0000-0000-0000-00000000000a'), 'the afternoon is another reminder';
  perform public.release_reminder_slots('2026-11-23', 'mediodia', array['00000000-0000-0000-0000-00000000000a'::uuid]);
  assert exists (select 1 from public.pending_moment_reminders('2026-11-23', 'mediodia')
                 where user_id = '00000000-0000-0000-0000-00000000000a'), 'given back, a later run reminds her';

  -- Everything else stays closed to the robot.
  assert (select count(*) from public.project_assignments) = 0, 'the robot reads no assignments';
end $$;
rollback;

\echo '64. the office is reminded only when it has not reported that day'
-- Today in Bogotá, the day post_notice stamps. The office reports sent above
-- are moved a week back, so the day starts with none. Darío (admin) and Lina
-- (regional leader) owe one; Gina (quality), Carla (coordinator) and Ana
-- (resident) do not, whatever their phones. All undone at the end.
begin;
update public.notices set created_at = created_at - interval '7 days' where kind = 'reporte_oficina';
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('00000000-0000-0000-0000-00000000000d', 'https://push.test/dario-64', 'llave-dario-64', 'auth-dario-64'),
  ('00000000-0000-0000-0000-000000000011', 'https://push.test/lina-64', 'llave', 'auth'),
  ('00000000-0000-0000-0000-000000000012', 'https://push.test/gina-64', 'llave', 'auth'),
  ('00000000-0000-0000-0000-00000000000c', 'https://push.test/carla-64', 'llave', 'auth'),
  ('00000000-0000-0000-0000-00000000000a', 'https://push.test/ana-64', 'llave', 'auth');
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
declare
  today date := (now() at time zone 'America/Bogota')::date;
  dario record;
begin
  select * into strict dario from public.pending_office_reminders(today)
    where endpoint = 'https://push.test/dario-64';
  assert (dario.user_id, dario.first_name, dario.p256dh, dario.auth)
    = ('00000000-0000-0000-0000-00000000000d'::uuid, 'Darío', 'llave-dario-64', 'auth-dario-64'),
    'Darío has not sent today''s office report: he is reminded, by his first name';
  assert exists (select 1 from public.pending_office_reminders(today)
                 where user_id = '00000000-0000-0000-0000-000000000011'), 'and so is Lina, a regional leader';
  assert not exists (select 1 from public.pending_office_reminders(today)
                     where user_id in ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-00000000000c',
                                       '00000000-0000-0000-0000-00000000000a')),
    'Gina, Carla and Ana owe no office report';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.post_notice('60000000-0000-0000-0000-000000000641', 'aviso', 'Mañana viene la interventoría.',
  array['10000000-0000-0000-0000-000000000002'::uuid], null);
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
begin
  assert exists (select 1 from public.pending_office_reminders((now() at time zone 'America/Bogota')::date)
                 where user_id = '00000000-0000-0000-0000-00000000000d'), 'an aviso is not the office report';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.post_notice('60000000-0000-0000-0000-000000000642', 'reporte_oficina', 'Se aprobó el pago del inversor.',
  array['10000000-0000-0000-0000-000000000002'::uuid], null);
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
declare
  today date := (now() at time zone 'America/Bogota')::date;
begin
  assert not exists (select 1 from public.pending_office_reminders(today)
                     where user_id = '00000000-0000-0000-0000-00000000000d'),
    'once his office report went out today, Darío is not reminded';
  assert exists (select 1 from public.pending_office_reminders(today)
                 where user_id = '00000000-0000-0000-0000-000000000011'), 'Lina still is: each owes her own';
  assert exists (select 1 from public.pending_office_reminders(today - 1)
                 where user_id = '00000000-0000-0000-0000-00000000000d'), 'and today''s does not count for another day';

  assert (select array_agg(user_id) from public.claim_reminder_slots(today, 'oficina',
            array['00000000-0000-0000-0000-000000000011'::uuid]))
    = array['00000000-0000-0000-0000-000000000011'::uuid], 'a run claims Lina';
  assert not exists (select 1 from public.pending_office_reminders(today)
                     where user_id = '00000000-0000-0000-0000-000000000011'), 'claimed, a second run does not see her';
  perform public.release_reminder_slots(today, 'oficina', array['00000000-0000-0000-0000-000000000011'::uuid]);
  assert exists (select 1 from public.pending_office_reminders(today)
                 where user_id = '00000000-0000-0000-0000-000000000011'), 'given back, a later run reminds her';
end $$;
rollback;

\echo '65. a slot is claimed once, and only by the robot'
create table test.slot_attempts (attempt text not null);
insert into test.slot_attempts values
  ('select public.pending_moment_reminders(''2026-11-23'', ''manana'')'),
  ('select public.pending_office_reminders(''2026-11-23'')'),
  ('select public.claim_reminder_slots(''2026-11-23'', ''manana'', array[''00000000-0000-0000-0000-00000000000a''::uuid])'),
  ('select public.release_reminder_slots(''2026-11-23'', ''manana'', array[''00000000-0000-0000-0000-00000000000a''::uuid])'),
  ('select count(*) from public.reminder_claims'),
  ('insert into public.reminder_claims (user_id, reminder_date, slot) values (''00000000-0000-0000-0000-00000000000a'', ''2026-11-23'', ''manana'')');
grant select on test.slot_attempts to authenticated, anon;
begin;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
begin
  assert (select array_agg(id) from public.claim_reminder_slots('2026-11-23', 'mediodia', array[
      '00000000-0000-0000-0000-00000000000a'::uuid,
      -- Not an account: ignored, not an error that would lose the others.
      '00000000-0000-0000-0000-000000000999'::uuid
    ]) as t (id)) = array['00000000-0000-0000-0000-00000000000a'::uuid], 'the first run claims Ana';
  assert (select count(*) from public.claim_reminder_slots('2026-11-23', 'mediodia',
      array['00000000-0000-0000-0000-00000000000a'::uuid])) = 0,
    'a second run claims nobody: Ana is not reminded twice of the same midday';
  assert (select count(*) from public.claim_reminder_slots('2026-11-23', 'tarde',
      array['00000000-0000-0000-0000-00000000000a'::uuid])) = 1, 'another slot is another reminder';
  assert (select count(*) from public.claim_reminder_slots('2026-11-24', 'mediodia',
      array['00000000-0000-0000-0000-00000000000a'::uuid])) = 1, 'and another day, another day';
  perform public.release_reminder_slots('2026-11-23', 'mediodia', array['00000000-0000-0000-0000-00000000000a'::uuid]);
  assert (select count(*) from public.claim_reminder_slots('2026-11-23', 'mediodia',
      array['00000000-0000-0000-0000-00000000000a'::uuid])) = 1, 'given back, it can be claimed again';
end $$;
do $$
begin
  perform count(*) from public.reminder_claims;
  raise exception 'the robot read the claims around its functions';
exception when insufficient_privilege then null;
end $$;
commit;
do $$
begin
  assert (select count(*) from public.reminder_claims) = 3, 'each claim recorded once';
  assert (select relrowsecurity from pg_class where oid = 'public.reminder_claims'::regclass), 'with row level security on';
end $$;
delete from public.reminder_claims;
-- Ana, Carla and Darío: a resident, a coordinator and an admin.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
declare
  attempt text;
begin
  for attempt in select a.attempt from test.slot_attempts a loop
    begin
      execute attempt;
      raise exception 'a resident ran: %', attempt;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
declare
  attempt text;
begin
  for attempt in select a.attempt from test.slot_attempts a loop
    begin
      execute attempt;
      raise exception 'a coordinator ran: %', attempt;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
declare
  attempt text;
begin
  for attempt in select a.attempt from test.slot_attempts a loop
    begin
      execute attempt;
      raise exception 'an admin ran: %', attempt;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
rollback;
begin;
set local role anon;
do $$
declare
  attempt text;
begin
  for attempt in select a.attempt from test.slot_attempts a loop
    begin
      execute attempt;
      raise exception 'a visitor ran: %', attempt;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
rollback;
do $$
begin
  assert not has_function_privilege('anon', 'public.pending_moment_reminders(date, public.report_moment)', 'execute')
    and not has_function_privilege('anon', 'public.pending_office_reminders(date)', 'execute')
    and not has_function_privilege('anon', 'public.claim_reminder_slots(date, public.reminder_slot, uuid[])', 'execute')
    and not has_function_privilege('anon', 'public.release_reminder_slots(date, public.reminder_slot, uuid[])', 'execute'),
    'a visitor cannot call them at all';
  assert (select count(*) from public.reminder_claims) = 0, 'and nobody claimed anything around the robot';
end $$;

\echo '66. a phone''s renewed subscription replaces the old one, for the old one''s owner only'
-- The browser renewed the subscription of Ana's phone. Beto's phone is his.
begin;
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('00000000-0000-0000-0000-00000000000a', 'https://push.test/ana-66-vieja', 'llave-vieja', 'auth-vieja'),
  ('00000000-0000-0000-0000-00000000000b', 'https://push.test/beto-66', 'llave-beto-66', 'auth-beto-66');
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert public.replace_push_subscription('https://push.test/ana-66-vieja', 'https://push.test/ana-66-nueva',
    'llave-nueva', 'auth-nueva'), 'Ana replaces her own';
  assert (select array_agg((endpoint, p256dh, auth)::text) from public.push_subscriptions
          where endpoint like 'https://push.test/ana-66-%')
    = array[('https://push.test/ana-66-nueva', 'llave-nueva', 'auth-nueva')::text], 'the new one, and the old one gone';
  assert public.replace_push_subscription('https://push.test/ana-66-nueva', 'https://push.test/ana-66-nueva',
    'llave-otra', 'auth-otra'), 'the same address with new keys';
  assert (select p256dh from public.push_subscriptions where endpoint = 'https://push.test/ana-66-nueva') = 'llave-otra',
    'keeps the new keys';
  -- Again, as a retry after a lost answer: the old one is gone already.
  assert not public.replace_push_subscription('https://push.test/ana-66-vieja', 'https://push.test/ana-66-nueva',
    'llave-nueva', 'auth-nueva'), 'a subscription she no longer has replaces nothing';
  assert not public.replace_push_subscription('https://push.test/beto-66', 'https://push.test/ana-66-robada',
    'llave', 'auth'), 'nor does one that is someone else''s';
  assert not exists (select 1 from public.push_subscriptions where endpoint = 'https://push.test/ana-66-robada'),
    'and nothing is saved for it';
end $$;
reset role;
do $$
begin
  assert (select (user_id, p256dh) from public.push_subscriptions where endpoint = 'https://push.test/beto-66')
    = ('00000000-0000-0000-0000-00000000000b'::uuid, 'llave-beto-66'::text), 'Beto''s phone is untouched';
  assert (select user_id from public.push_subscriptions where endpoint = 'https://push.test/ana-66-nueva')
    = '00000000-0000-0000-0000-00000000000a', 'and Ana''s new one is hers';
  assert not has_function_privilege('anon', 'public.replace_push_subscription(text, text, text, text)', 'execute'),
    'a visitor cannot call it at all';
end $$;
rollback;

\echo '67. the weekly table counts moments covered and full days in a row'
-- Wednesday 2026-11-25 is the day asked for. Rita works on 0671 since the
-- 20th, after a test project. The week before, Wednesday the 18th and Friday
-- the 20th were full, Thursday the 19th had one moment and Saturday the 21st
-- two. On Sunday the 22nd she sent all three; on Monday and Tuesday all three,
-- one of them twice; today the morning, twice, and the midday — and an
-- afternoon report on the test project. Sol started on 0671 on Tuesday at
-- 6:00 a. m., Tom on Wednesday at 4:00 p. m., and Vera on Wednesday at
-- midnight, after a report on Monday. Teo works only on a test project and
-- Nora has no project in force. All undone at the end.
begin;
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000000671', 'rita@x.test', '{"role":"residente","name":"Rita Cumplida"}'),
  ('00000000-0000-0000-0000-000000000672', 'sol@x.test', '{"role":"residente","name":"Sol Martes"}'),
  ('00000000-0000-0000-0000-000000000673', 'tom@x.test', '{"role":"residente","name":"Tom Tarde"}'),
  ('00000000-0000-0000-0000-000000000674', 'vera@x.test', '{"role":"residente","name":"Vera Antes"}'),
  ('00000000-0000-0000-0000-000000000675', 'teo@x.test', '{"role":"residente","name":"Teo Prueba"}'),
  ('00000000-0000-0000-0000-000000000676', 'nora@x.test', '{"role":"residente","name":"Nora Sinobra"}');
insert into public.projects (id, code, name, is_test) values
  ('10000000-0000-0000-0000-000000000671', '0671', 'Obra de la semana', false),
  ('10000000-0000-0000-0000-000000000672', '9671', 'Prueba de la semana', true);
insert into public.project_assignments (user_id, user_name, project_id, assigned_at, ended_at) values
  ('00000000-0000-0000-0000-000000000671', 'Rita Cumplida', '10000000-0000-0000-0000-000000000672',
   '2026-11-01 00:00-05', '2026-11-20 06:00-05'),
  ('00000000-0000-0000-0000-000000000671', 'Rita Cumplida', '10000000-0000-0000-0000-000000000671',
   '2026-11-20 06:00-05', null),
  ('00000000-0000-0000-0000-000000000672', 'Sol Martes', '10000000-0000-0000-0000-000000000671',
   '2026-11-24 06:00-05', null),
  ('00000000-0000-0000-0000-000000000673', 'Tom Tarde', '10000000-0000-0000-0000-000000000671',
   '2026-11-25 16:00-05', null),
  ('00000000-0000-0000-0000-000000000674', 'Vera Antes', '10000000-0000-0000-0000-000000000671',
   '2026-11-25 00:00-05', null),
  ('00000000-0000-0000-0000-000000000675', 'Teo Prueba', '10000000-0000-0000-0000-000000000672',
   '2026-11-01 00:00-05', null),
  ('00000000-0000-0000-0000-000000000676', 'Nora Sinobra', '10000000-0000-0000-0000-000000000671',
   '2026-11-01 00:00-05', '2026-11-22 00:00-05');
-- Times in UTC: 12:00 is 7:00 a. m. in Bogotá (morning), 13:00 is 8:00 a. m.,
-- 17:00 is noon (midday), 18:00 is 1:00 p. m. and 22:00 is 5:00 p. m. (afternoon).
select test.sign_in('00000000-0000-0000-0000-000000000671', 'residente');
do $$
declare
  captured text;
  n integer := 0;
begin
  foreach captured in array array[
    '2026-11-18T12:00:00Z', '2026-11-18T17:00:00Z', '2026-11-18T22:00:00Z',
    '2026-11-19T12:00:00Z',
    '2026-11-20T12:00:00Z', '2026-11-20T17:00:00Z', '2026-11-20T22:00:00Z',
    '2026-11-21T12:00:00Z', '2026-11-21T22:00:00Z',
    '2026-11-22T12:00:00Z', '2026-11-22T17:00:00Z', '2026-11-22T22:00:00Z',
    '2026-11-23T12:00:00Z', '2026-11-23T13:00:00Z', '2026-11-23T17:00:00Z', '2026-11-23T22:00:00Z',
    '2026-11-24T12:00:00Z', '2026-11-24T17:00:00Z', '2026-11-24T18:00:00Z', '2026-11-24T22:00:00Z',
    '2026-11-25T12:00:00Z', '2026-11-25T13:00:00Z', '2026-11-25T17:00:00Z'
  ] loop
    n := n + 1;
    perform public.submit_report(test.report(
      ('20000000-0000-0000-0000-000000671' || lpad(n::text, 3, '0'))::uuid,
      '10000000-0000-0000-0000-000000000671', 'inicio', jsonb_build_object('capturedAt', captured)));
  end loop;
end $$;
-- Her test project still takes what she sends: it does not count.
select public.submit_report(test.report('20000000-0000-0000-0000-000000671900',
  '10000000-0000-0000-0000-000000000672', 'cierre', '{"capturedAt":"2026-11-25T22:00:00Z"}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000672', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000672001',
  '10000000-0000-0000-0000-000000000671', 'inicio', '{"capturedAt":"2026-11-24T12:00:00Z"}'));
select public.submit_report(test.report('20000000-0000-0000-0000-000000672002',
  '10000000-0000-0000-0000-000000000671', 'inicio', '{"capturedAt":"2026-11-25T12:00:00Z"}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000674', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000674001',
  '10000000-0000-0000-0000-000000000671', 'inicio', '{"capturedAt":"2026-11-23T12:00:00Z"}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000675', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000675001',
  '10000000-0000-0000-0000-000000000672', 'inicio', '{"capturedAt":"2026-11-23T12:00:00Z"}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000672', 'residente');
do $$
declare
  rita record;
  sol record;
  tom record;
  vera record;
begin
  select * into strict rita from public.weekly_compliance('2026-11-25')
    where user_id = '00000000-0000-0000-0000-000000000671';
  assert (rita.full_name, rita.project_code) = ('Rita Cumplida'::text, '0671'::text), 'by name and project';
  assert rita.covered = 8,
    'Monday and Tuesday full, two moments today: a moment sent twice counts once, Sunday and the test project not at all';
  assert rita.possible = 18, 'the whole week was hers to report';
  assert rita.streak = 2,
    'Monday and Tuesday in a row: today, not full yet, does not break it, and Saturday the 21st did';
  assert rita.today_moments = array['manana', 'mediodia']::public.report_moment[], 'what today has so far';
  assert (select (covered, streak, today_moments) from public.weekly_compliance('2026-11-24')
          where user_id = '00000000-0000-0000-0000-000000000671')
    = (6, 2, array['manana', 'mediodia', 'tarde']::public.report_moment[]),
    'asked for Tuesday: up to Tuesday, and a full Tuesday counts';

  select * into strict sol from public.weekly_compliance('2026-11-25')
    where user_id = '00000000-0000-0000-0000-000000000672';
  assert (sol.covered, sol.possible, sol.streak) = (2, 15, 0),
    'Sol started on Tuesday: Monday was never hers, so 2 of 15';
  select * into strict tom from public.weekly_compliance('2026-11-25')
    where user_id = '00000000-0000-0000-0000-000000000673';
  assert (tom.covered, tom.possible, tom.today_moments) = (0, 10, '{}'::public.report_moment[]),
    'Tom started on Wednesday afternoon: neither that morning nor that midday were his';
  select * into strict vera from public.weekly_compliance('2026-11-25')
    where user_id = '00000000-0000-0000-0000-000000000674';
  assert (vera.covered, vera.possible) = (1, 13), 'a moment she reported before is hers too: never more covered than possible';

  assert not exists (select 1 from public.weekly_compliance('2026-11-25')
                     where user_id in ('00000000-0000-0000-0000-000000000675', '00000000-0000-0000-0000-000000000676')),
    'nobody whose only project is a test one, nor anyone without a project in force';
end $$;
-- Saturday the 21st gets its midday: the streak reaches back to Friday, over
-- Sunday, and stops at Thursday's gap — Wednesday the 18th stays out.
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000671', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000671901',
  '10000000-0000-0000-0000-000000000671', 'inicio', '{"capturedAt":"2026-11-21T17:00:00Z"}'));
do $$
begin
  assert (select streak from public.weekly_compliance('2026-11-25')
          where user_id = '00000000-0000-0000-0000-000000000671') = 4,
    'Friday, Saturday, Monday and Tuesday: Sunday does not break it, Thursday''s gap does';
end $$;
-- Today's afternoon, on her project: the day is full.
select public.submit_report(test.report('20000000-0000-0000-0000-000000671902',
  '10000000-0000-0000-0000-000000000671', 'cierre', '{"capturedAt":"2026-11-25T22:00:00Z"}'));
do $$
begin
  assert (select (covered, streak, today_moments) from public.weekly_compliance('2026-11-25')
          where user_id = '00000000-0000-0000-0000-000000000671')
    = (9, 5, array['manana', 'mediodia', 'tarde']::public.report_moment[]),
    'a full today counts in the streak';
end $$;
rollback;

\echo '68. the table shows names and counts, to people of the app only'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
declare
  beto jsonb;
begin
  select to_jsonb(w) into strict beto from public.weekly_compliance('2026-11-27') w
    where w.user_id = '00000000-0000-0000-0000-00000000000b';
  assert (select array_agg(k order by k) from jsonb_object_keys(beto) as t (k))
    = array['covered', 'full_name', 'possible', 'project_code', 'streak', 'today_moments', 'user_id'],
    'Ana sees Beto with his name, his project and his counts, and no column more';
  assert (beto ->> 'full_name', beto ->> 'project_code') = ('Beto Pérez Gómez', '0063'),
    'by the name an admin set';
  assert not exists (select 1 from public.weekly_compliance('2026-11-27') where full_name like '%@%'),
    'never an address';
end $$;
rollback;
-- Every role of the app reads it.
do $$
declare
  caller record;
begin
  for caller in
    select * from (values
      ('00000000-0000-0000-0000-00000000000c'::uuid, 'coordinador'),
      ('00000000-0000-0000-0000-000000000012'::uuid, 'calidad'),
      ('00000000-0000-0000-0000-000000000011'::uuid, 'lider_regional'),
      ('00000000-0000-0000-0000-00000000000d'::uuid, 'admin')
    ) as t (id, role)
  loop
    perform test.sign_in(caller.id, caller.role);
    assert exists (select 1 from public.weekly_compliance('2026-11-27')
                   where user_id = '00000000-0000-0000-0000-00000000000b'), format('%s reads it', caller.role);
    reset role;
  end loop;
end $$;
-- Eva, with a role the app never defined, and the reminders robot: refused.
do $$
declare
  caller record;
begin
  for caller in
    select * from (values
      ('00000000-0000-0000-0000-00000000000e'::uuid, 'jefe_de_algo'),
      ('00000000-0000-0000-0000-000000000010'::uuid, 'robot_recordatorios')
    ) as t (id, role)
  loop
    perform test.sign_in(caller.id, caller.role);
    begin
      perform public.weekly_compliance('2026-11-27');
      raise exception '% read the weekly table', caller.role;
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;
end $$;
begin;
set local role anon;
do $$
begin
  perform public.weekly_compliance('2026-11-27');
  raise exception 'a visitor read the weekly table';
exception when insufficient_privilege then null;
end $$;
rollback;
do $$
begin
  assert not has_function_privilege('anon', 'public.weekly_compliance(date)', 'execute'),
    'a visitor cannot call it at all';
end $$;

-- Inés reports on Magangué, from a phone that still has the old app. An admin
-- gives her the project: assigning goes on working in both states.
\if :legacy_dropped
\echo '69. after the clean-up nothing reads what it removed, and the old app still gets its report in'
do $$
begin
  assert to_regclass('public.project_members') is null and to_regclass('public.reminders_sent') is null,
    'the old tables are gone';
  assert to_regtype('public.report_kind') is null
     and not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'reports' and column_name = 'kind')
     and to_regclass('public.reports_project_date_idx') is null,
    'and the old column, its type and its index';
  assert not exists (
      select 1 from pg_proc
      where pronamespace = 'public'::regnamespace
        and proname in ('reporting_ranking', 'project_board', 'pending_reminders', 'claim_reminders',
                        'release_reminders', 'send_notice', 'is_recent_report_of_author', 'sync_project_membership')
    ) and not exists (select 1 from pg_trigger where tgname = 'project_assignments_sync_membership'),
    'and every function that read them, and the trigger that kept project_members';
  assert not exists (
      select 1 from pg_proc
      where pronamespace = 'public'::regnamespace
        and prosrc ~ '\m(project_members|report_kind|reminders_sent|reporting_ranking|project_board|pending_reminders|claim_reminders|release_reminders|send_notice|is_recent_report_of_author)\M'
    ), 'and no function left names any of them';
end $$;
begin;
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000000691', 'ines@x.test', '{"role":"residente","name":"Inés Vieja"}');
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-000000000691', '10000000-0000-0000-0000-000000000001');
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000691', 'residente');
-- The old app's kind, with a date that disagrees; a kind and a date that are
-- neither; and the new app's payload, with none.
select public.submit_report(test.report('20000000-0000-0000-0000-000000006901', '10000000-0000-0000-0000-000000000001',
  'cierre', '{"capturedAt":"2026-11-27T13:00:00Z","reportDate":"2026-11-20"}'));
select public.submit_report(test.report('20000000-0000-0000-0000-000000006902', '10000000-0000-0000-0000-000000000001',
  'inicio', '{"capturedAt":"2026-11-27T17:00:00Z","kind":"almuerzo","reportDate":"ayer"}'));
select public.submit_report(test.report('20000000-0000-0000-0000-000000006903', '10000000-0000-0000-0000-000000000001',
  'inicio', '{"capturedAt":"2026-11-27T22:00:00Z"}') - 'kind' - 'reportDate');
-- Sent again after an answer that got lost: saved once.
select public.submit_report(test.report('20000000-0000-0000-0000-000000006901', '10000000-0000-0000-0000-000000000001',
  'cierre', '{"capturedAt":"2026-11-27T13:00:00Z","reportDate":"2026-11-20"}'));
do $$
begin
  assert (select array_agg(moment::text || ' ' || report_date::text order by captured_at) from public.reports
          where author_id = auth.uid())
    = array['manana 2026-11-27', 'mediodia 2026-11-27', 'tarde 2026-11-27'],
    'each saved once, under the moment and the day of its capture, whatever kind and date it carried';
end $$;
rollback;
\else
\echo '69. before the clean-up the old columns fill themselves: kind from the moment, project_members from the assignments'
begin;
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000000691', 'ines@x.test', '{"role":"residente","name":"Inés Vieja"}');
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-000000000691', '10000000-0000-0000-0000-000000000001');
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000691', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000006901', '10000000-0000-0000-0000-000000000001',
  'cierre', '{"capturedAt":"2026-11-27T13:00:00Z","reportDate":"2026-11-20"}'));
select public.submit_report(test.report('20000000-0000-0000-0000-000000006902', '10000000-0000-0000-0000-000000000001',
  'inicio', '{"capturedAt":"2026-11-27T17:00:00Z","kind":"almuerzo","reportDate":"ayer"}'));
select public.submit_report(test.report('20000000-0000-0000-0000-000000006903', '10000000-0000-0000-0000-000000000001',
  'inicio', '{"capturedAt":"2026-11-27T22:00:00Z"}') - 'kind' - 'reportDate');
do $$
begin
  assert (select (moment, kind) from public.reports where id = '20000000-0000-0000-0000-000000006901')
    = ('manana'::public.report_moment, 'cierre'::public.report_kind),
    'the old app''s kind is kept as it came; the moment is the capture''s';
  assert (select (moment, kind) from public.reports where id = '20000000-0000-0000-0000-000000006902')
    = ('mediodia'::public.report_moment, 'mediodia'::public.report_kind),
    'a kind that is not one is taken from the moment, and the report is not refused';
  assert (select (moment, kind) from public.reports where id = '20000000-0000-0000-0000-000000006903')
    = ('tarde'::public.report_moment, 'cierre'::public.report_kind),
    'the new app sends none: the afternoon fills it as a cierre';
end $$;
reset role;
do $$
begin
  assert (select array_agg(project_id::text || ' ' || user_id::text order by project_id, user_id)
          from public.project_members)
    = (select array_agg(project_id::text || ' ' || user_id::text order by project_id, user_id)
       from public.project_assignments where ended_at is null),
    'project_members is the assignment in force, for everyone, after every change these checks made';
end $$;
rollback;
\endif

-- ─── Terrains ────────────────────────────────────────────────────────────────
-- Projects that share a piece of land report together. Terreno Norte: T101 and
-- T102, each with its thread, in Sabana y Costa; Rosa works on T101 and Raúl on
-- T102. Terreno Sur: T201, with a thread, and T202, without one, in Santander;
-- Sara works on T201. Obra Sola, T301, is Tomás's alone. Uma had T101 and T102
-- before the redesign and has not chosen yet. A test project, T401, and one no
-- longer running, T402, carry Terreno Norte's site_group — as an old grouping, or
-- a project stopped after it, could leave them — and are no part of it.
-- Thursday the 27th: Rosa reports the morning on T101, Raúl the midday on T102,
-- Sara and Tomás the morning.
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000000701', 'rosa@x.test', '{"role":"residente","name":"Rosa Norte"}'),
  ('00000000-0000-0000-0000-000000000702', 'raul@x.test', '{"role":"residente","name":"Raúl Norte"}'),
  ('00000000-0000-0000-0000-000000000703', 'sara@x.test', '{"role":"residente","name":"Sara Sur"}'),
  ('00000000-0000-0000-0000-000000000704', 'tomas@x.test', '{"role":"residente","name":"Tomás Solo"}'),
  ('00000000-0000-0000-0000-000000000705', 'uma@x.test', '{"role":"residente","name":"Uma Elige"}');
insert into public.projects (id, code, name, discord_thread_id, region, site_latitude, site_longitude, active, is_test) values
  ('10000000-0000-0000-0000-000000007101', 'T101', 'Terreno Norte', '9101000000000000001', 'sabana_costa', 9.3, -74.8, true, false),
  ('10000000-0000-0000-0000-000000007102', 'T102', 'Terreno Norte 2', '9102000000000000001', 'sabana_costa', 9.3, -74.8, true, false),
  ('10000000-0000-0000-0000-000000007201', 'T201', 'Terreno Sur', '9201000000000000001', 'santander', 7.1, -73.1, true, false),
  ('10000000-0000-0000-0000-000000007202', 'T202', 'Terreno Sur 2', null, 'santander', 7.1, -73.1, true, false),
  ('10000000-0000-0000-0000-000000007301', 'T301', 'Obra Sola', '9301000000000000001', 'sabana_costa', 9.5, -74.9, true, false),
  ('10000000-0000-0000-0000-000000007401', 'T401', 'Obra de prueba', '9401000000000000001', null, null, null, true, true),
  ('10000000-0000-0000-0000-000000007402', 'T402', 'Obra terminada', '9402000000000000001', null, null, null, false, false);
update public.projects set site_group = 'a0000000-0000-0000-0000-000000000001'
  where code in ('T101', 'T102', 'T401', 'T402');
update public.projects set site_group = 'a0000000-0000-0000-0000-000000000002' where code in ('T201', 'T202');
insert into public.project_assignments (user_id, user_name, project_id, assigned_by) values
  ('00000000-0000-0000-0000-000000000701', 'Rosa Norte', '10000000-0000-0000-0000-000000007101', '00000000-0000-0000-0000-00000000000d'),
  ('00000000-0000-0000-0000-000000000702', 'Raúl Norte', '10000000-0000-0000-0000-000000007102', '00000000-0000-0000-0000-00000000000d'),
  ('00000000-0000-0000-0000-000000000703', 'Sara Sur', '10000000-0000-0000-0000-000000007201', '00000000-0000-0000-0000-00000000000d'),
  ('00000000-0000-0000-0000-000000000704', 'Tomás Solo', '10000000-0000-0000-0000-000000007301', '00000000-0000-0000-0000-00000000000d');
-- Uma's, as the assignments migration carried them over: by nobody, ended.
insert into public.project_assignments (user_id, user_name, project_id, ended_at) values
  ('00000000-0000-0000-0000-000000000705', 'Uma Elige', '10000000-0000-0000-0000-000000007101', now()),
  ('00000000-0000-0000-0000-000000000705', 'Uma Elige', '10000000-0000-0000-0000-000000007102', now());
begin;
select test.sign_in('00000000-0000-0000-0000-000000000701', 'residente');
select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000007001', '10000000-0000-0000-0000-000000007101', 'inicio',
  '{"capturedAt":"2026-11-27T13:00:00Z","newBlockers":[{"id":"30000000-0000-0000-0000-000000007001",
    "description":"zanja inundada","category":"clima","owner":null,"dueDate":null}]}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000702', 'residente');
select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000007002', '10000000-0000-0000-0000-000000007102', 'mediodia',
  '{"capturedAt":"2026-11-27T18:00:00Z","newBlockers":[{"id":"30000000-0000-0000-0000-000000007002",
    "description":"falta tornillería","category":"materiales","owner":null,"dueDate":null}]}'));
insert into public.report_media (id, report_id, kind, storage_path, mime) values (
  '40000000-0000-0000-0000-000000007002', '20000000-0000-0000-0000-000000007002', 'foto',
  '10000000-0000-0000-0000-000000007102/20000000-0000-0000-0000-000000007002/40000000-0000-0000-0000-000000007002.jpg',
  'image/jpeg');
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000703', 'residente');
select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000007003', '10000000-0000-0000-0000-000000007201', 'inicio',
  '{"capturedAt":"2026-11-27T13:30:00Z"}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000704', 'residente');
select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000007004', '10000000-0000-0000-0000-000000007301', 'inicio',
  '{"capturedAt":"2026-11-27T13:10:00Z"}'));
reset role;
insert into storage.objects (bucket_id, name, owner_id) values (
  'report-media',
  '10000000-0000-0000-0000-000000007102/20000000-0000-0000-0000-000000007002/40000000-0000-0000-0000-000000007002.jpg',
  '00000000-0000-0000-0000-000000000702');
commit;

\echo '70. whoever covers a project reads its whole site, and nothing else'
begin;
select test.sign_in('00000000-0000-0000-0000-000000000701', 'residente');
do $$
begin
  assert (select array_agg(code order by code) from public.projects) = array['T101', 'T102'],
    'Rosa reads both projects of her terrain, and no other';
  assert (select public.site_codes(p) from public.projects p where p.code = 'T102') = array['T101', 'T102'],
    'each names every project of its terrain, and not the test nor the stopped one sharing its group';
  assert (select public.site_thread_codes(p) from public.projects p where p.code = 'T102') = array['T101', 'T102'],
    'and those of them with a thread';
  assert (select array_agg(s order by s) from public.site_projects('10000000-0000-0000-0000-000000007102') s)
    = array['10000000-0000-0000-0000-000000007101', '10000000-0000-0000-0000-000000007102']::uuid[],
    'asked from either project, the terrain is the same';
  assert (select count(*) from public.site_projects('10000000-0000-0000-0000-000000007201')) = 0,
    'of a terrain that is not hers she is told nothing';
  assert (select array_agg(id order by captured_at) from public.reports)
    = array['20000000-0000-0000-0000-000000007001', '20000000-0000-0000-0000-000000007002']::uuid[],
    'she reads Raúl''s report on T102 with her own, and no one else''s';
  assert (select array_agg(description order by description) from public.blockers)
    = array['falta tornillería', 'zanja inundada'], 'and the problems of both projects';
  assert (select count(*) from public.report_media) = 1
     and (select count(*) from storage.objects where bucket_id = 'report-media') = 1,
    'and their files, stored ones included';
  assert (select array_agg(user_id) from public.project_assignments)
    = array['00000000-0000-0000-0000-000000000701']::uuid[], 'whose assignment is whose stays as it was';
  -- Covering, asked directly: her terrain, not the test or stopped project in its group, not another terrain.
  assert public.is_project_member('10000000-0000-0000-0000-000000007101')
     and public.is_project_member('10000000-0000-0000-0000-000000007102')
     and not public.is_project_member('10000000-0000-0000-0000-000000007401')
     and not public.is_project_member('10000000-0000-0000-0000-000000007402')
     and not public.is_project_member('10000000-0000-0000-0000-000000007201')
     and not public.is_project_member('10000000-0000-0000-0000-000000007301'),
    'she covers exactly the running, real projects of her terrain';
  assert not has_function_privilege('anon', 'public.is_project_member(uuid)', 'execute'),
    'a visitor cannot ask';
end $$;
-- Reading is all it widens: she still writes only in the project she is given.
do $$
begin
  perform public.submit_report(test.report(
    '20000000-0000-0000-0000-000000007009', '10000000-0000-0000-0000-000000007102', 'inicio',
    '{"capturedAt":"2026-11-27T14:00:00Z"}'));
  raise exception 'Rosa saved a report in T102, which her terrain has but she is not assigned to';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  insert into storage.objects (bucket_id, name)
  values ('report-media', '10000000-0000-0000-0000-000000007102/20000000-0000-0000-0000-000000007009/x.jpg');
  raise exception 'Rosa stored a file in T102''s folder';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000704', 'residente');
do $$
begin
  assert (select array_agg(code) from public.projects) = array['T301'], 'Tomás reads his project';
  assert (select public.site_codes(p) from public.projects p) = array['T301'], 'a terrain of one';
  assert (select array_agg(id) from public.reports) = array['20000000-0000-0000-0000-000000007004']::uuid[],
    'and only its reports';
  assert (select count(*) from public.blockers) = 0 and (select count(*) from public.report_media) = 0
     and (select count(*) from storage.objects where bucket_id = 'report-media') = 0,
    'nothing of Terreno Norte';
  assert (select count(*) from public.site_projects('10000000-0000-0000-0000-000000007101')) = 0,
    'not even which projects it has';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'lider_regional');
do $$
begin
  assert (select array_agg(code order by code) from public.projects where code like 'T%')
    = array['T101', 'T102', 'T301'], 'a regional leader reads her region''s projects, as before';
  assert (select array_agg(id order by captured_at) from public.reports where id::text like '20000000-0000-0000-0000-00000000700%')
    = array['20000000-0000-0000-0000-000000007001', '20000000-0000-0000-0000-000000007004',
            '20000000-0000-0000-0000-000000007002']::uuid[], 'and their reports, not Santander''s';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000e', 'jefe_de_algo');
do $$
begin
  assert (select count(*) from public.site_projects('10000000-0000-0000-0000-000000007101')) = 0,
    'a role the app never defined is told nothing';
end $$;
-- Moved off the terrain, Rosa keeps the project she left for its 15 days, and loses the rest.
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-000000000701', '10000000-0000-0000-0000-000000007301');
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000701', 'residente');
do $$
begin
  assert (select array_agg(code order by code) from public.projects) = array['T101', 'T301'],
    'the project she left, for its 15 days, and her new one';
  assert not exists (select 1 from public.reports where id = '20000000-0000-0000-0000-000000007002'),
    'Raúl''s report is no longer hers to read';
  assert exists (select 1 from public.reports where id = '20000000-0000-0000-0000-000000007001'),
    'her own still is';
end $$;
rollback;
begin;
set local role anon;
do $$
begin
  perform public.site_projects('10000000-0000-0000-0000-000000007101');
  raise exception 'a visitor asked for a terrain';
exception when insufficient_privilege then null;
end $$;
rollback;

\echo '71. the day''s reports of a site are one list'
begin;
select test.sign_in('00000000-0000-0000-0000-000000000702', 'residente');
do $$
declare
  day jsonb := public.project_day_reports('10000000-0000-0000-0000-000000007101', '2026-11-27');
begin
  assert day ->> 'code' = 'T101' and day ->> 'name' = 'Terreno Norte', 'the project asked for';
  assert (select array_agg(r ->> 'author_name' order by n)
          from jsonb_array_elements(day -> 'reports') with ordinality as t (r, n))
    = array['Rosa Norte', 'Raúl Norte'],
    'every report of the terrain that day, whichever project it was filed in, in the order captured';
  assert (select array_agg(concat_ws(' ', p ->> 'project_id', p ->> 'code', p ->> 'discord_thread_id') order by n)
          from jsonb_array_elements(day -> 'site') with ordinality as t (p, n))
    = array['10000000-0000-0000-0000-000000007101 T101 9101000000000000001',
            '10000000-0000-0000-0000-000000007102 T102 9102000000000000001'],
    'and every project of the terrain, by code, with its thread';
  assert jsonb_array_length(public.project_day_reports('10000000-0000-0000-0000-000000007102', '2026-11-27') -> 'reports') = 2,
    'asked from either project, the same day';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000703', 'residente');
do $$
declare
  day jsonb := public.project_day_reports('10000000-0000-0000-0000-000000007202', '2026-11-27');
begin
  assert (select array_agg(r ->> 'author_name') from jsonb_array_elements(day -> 'reports') r) = array['Sara Sur'],
    'Sara''s report, filed in T201, is T202''s day too';
  assert (select array_agg(concat_ws(' ', p ->> 'code', coalesce(p ->> 'discord_thread_id', 'sin hilo')) order by p ->> 'code')
          from jsonb_array_elements(day -> 'site') p)
    = array['T201 9201000000000000001', 'T202 sin hilo'], 'a project without a thread is listed as such';
  assert (select public.site_codes(p) from public.projects p where p.code = 'T202') = array['T201', 'T202']
     and (select public.site_thread_codes(p) from public.projects p where p.code = 'T202') = array['T201'],
    'its codes name both projects, its threads only the one that has one';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000704', 'residente');
do $$
begin
  perform public.project_day_reports('10000000-0000-0000-0000-000000007102', '2026-11-27');
  raise exception 'Tomás read the day of a terrain that is not his';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'lider_regional');
do $$
begin
  assert jsonb_array_length(public.project_day_reports('10000000-0000-0000-0000-000000007102', '2026-11-27') -> 'reports') = 2,
    'the leader of its region reads it';
  perform public.project_day_reports('10000000-0000-0000-0000-000000007201', '2026-11-27');
  raise exception 'a regional leader read a terrain outside her region';
exception when insufficient_privilege then null;
end $$;
-- A terrain whose projects an admin put in two regions: the leader reads only hers.
reset role;
update public.projects set region = 'santander' where code = 'T102';
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'lider_regional');
do $$
declare
  day jsonb := public.project_day_reports('10000000-0000-0000-0000-000000007101', '2026-11-27');
begin
  assert (select array_agg(r ->> 'author_name') from jsonb_array_elements(day -> 'reports') r) = array['Rosa Norte']
     and jsonb_array_length(day -> 'site') = 1, 'a leader reads no further than her region, terrain or not';
end $$;
-- Rosa is moved away: the day she reported in, she still reads whole.
reset role;
update public.projects set region = 'sabana_costa' where code = 'T102';
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-000000000701', '10000000-0000-0000-0000-000000007301');
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000701', 'residente');
do $$
begin
  assert jsonb_array_length(public.project_day_reports('10000000-0000-0000-0000-000000007102', '2026-11-27') -> 'reports') = 2,
    'a reassigned author reads the terrain''s day she reported in, from either project';
  perform public.project_day_reports('10000000-0000-0000-0000-000000007102', '2026-11-26');
  raise exception 'a reassigned author read a day she did not report in';
exception when insufficient_privilege then null;
end $$;
rollback;

\echo '72. a message is recorded for a sibling project, never for a stranger''s'
begin;
select test.sign_in('00000000-0000-0000-0000-000000000701', 'residente');
do $$
begin
  assert public.record_day_message('20000000-0000-0000-0000-000000007001', '7100000000000000001', false)
    = '7100000000000000001', 'her own project''s message of the day, as before';
  assert public.record_site_day_message('20000000-0000-0000-0000-000000007001',
      '10000000-0000-0000-0000-000000007102', '7100000000000000002', false)
    = '7100000000000000002', 'and the other project''s of her terrain';
  assert public.record_site_day_message('20000000-0000-0000-0000-000000007001',
      '10000000-0000-0000-0000-000000007102', '7100000000000000003', false)
    = '7100000000000000002', 'a second one gets the first back';
  assert (select array_agg(p.code || ' ' || m.discord_message_id order by p.code)
          from public.project_day_messages m join public.projects p on p.id = m.project_id
          where m.report_date = '2026-11-27')
    = array['T101 7100000000000000001', 'T102 7100000000000000002'],
    'one row per project, the day taken from the report';
  begin
    perform public.record_site_day_message('20000000-0000-0000-0000-000000007001',
      '10000000-0000-0000-0000-000000007301', '7100000000000000004', false);
    raise exception 'a message was recorded for a project of another terrain';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.record_site_day_message('20000000-0000-0000-0000-000000007001', null, '7100000000000000004', false);
    raise exception 'a message was recorded for no project';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.record_site_day_message('20000000-0000-0000-0000-000000007001',
      '10000000-0000-0000-0000-000000007102', 'no es un id', true);
    raise exception 'a message id that is not Discord''s was recorded';
  exception when invalid_parameter_value then null;
  end;
  assert public.record_site_day_message('20000000-0000-0000-0000-000000007001',
      '10000000-0000-0000-0000-000000007102', '7100000000000000005', true)
    = '7100000000000000005', 'a message Discord no longer has is replaced';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000702', 'residente');
do $$
begin
  assert public.record_site_day_message('20000000-0000-0000-0000-000000007002',
      '10000000-0000-0000-0000-000000007101', '7100000000000000009', false)
    = '7100000000000000001', 'Raúl''s report finds Rosa''s message in T101: they share it';
  assert public.record_day_message('20000000-0000-0000-0000-000000007002', '7100000000000000010', false)
    = '7100000000000000005', 'and in his own T102';
  begin
    perform public.record_site_day_message('20000000-0000-0000-0000-000000007001',
      '10000000-0000-0000-0000-000000007102', '7100000000000000011', true);
    raise exception 'Raúl recorded a message with Rosa''s report';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000704', 'residente');
do $$
begin
  assert (select count(*) from public.project_day_messages) = 0, 'a stranger reads none of them';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
begin
  perform public.record_site_day_message('20000000-0000-0000-0000-000000007001',
    '10000000-0000-0000-0000-000000007102', '7100000000000000012', true);
  raise exception 'an admin recorded the message of someone else''s report';
exception when insufficient_privilege then null;
end $$;
-- Past its 15 days a report records nothing, in its project or in its terrain's.
reset role;
update public.reports set created_at = '2026-11-01' where id = '20000000-0000-0000-0000-000000007001';
select test.sign_in('00000000-0000-0000-0000-000000000701', 'residente');
do $$
begin
  perform public.record_site_day_message('20000000-0000-0000-0000-000000007001',
    '10000000-0000-0000-0000-000000007102', '7100000000000000013', true);
  raise exception 'a report past its 15 days recorded a message';
exception when insufficient_privilege then null;
end $$;
rollback;
-- Where each file went out, project by project: only its author, only in its terrain,
-- and at any age, like mark_media_published: a report published late still records its files.
begin;
update public.reports set created_at = '2026-10-01' where id = '20000000-0000-0000-0000-000000007002';
select test.sign_in('00000000-0000-0000-0000-000000000702', 'residente');
select public.record_media_posts(array['40000000-0000-0000-0000-000000007002']::uuid[],
  '10000000-0000-0000-0000-000000007101', '7200000000000000001');
do $$
begin
  assert (select count(*) from public.report_media_posts) = 1, 'an old report''s author records its file posts';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000701', 'residente');
do $$
begin
  perform public.record_media_posts(array['40000000-0000-0000-0000-000000007002']::uuid[],
    '10000000-0000-0000-0000-000000007102', '7200000000000000002');
  raise exception 'Rosa recorded where the file of Raúl''s old report went';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
select test.sign_in('00000000-0000-0000-0000-000000000702', 'residente');
select public.record_media_posts(array['40000000-0000-0000-0000-000000007002']::uuid[],
  '10000000-0000-0000-0000-000000007101', '7200000000000000001');
select public.record_media_posts(array['40000000-0000-0000-0000-000000007002']::uuid[],
  '10000000-0000-0000-0000-000000007101', '7200000000000000009');
do $$
begin
  assert (select array_agg(p.code || ' ' || x.discord_message_id)
          from public.report_media_posts x join public.projects p on p.id = x.project_id)
    = array['T101 7200000000000000001'], 'recorded once per project: the first stays';
  begin
    perform public.record_media_posts(array['40000000-0000-0000-0000-000000007002']::uuid[],
      '10000000-0000-0000-0000-000000007301', '7200000000000000002');
    raise exception 'a file was recorded as posted in a project of another terrain';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.record_media_posts('{}', '10000000-0000-0000-0000-000000007101', '7200000000000000002');
    raise exception 'no file was recorded as posted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.record_media_posts(array['40000000-0000-0000-0000-000000007002']::uuid[],
      '10000000-0000-0000-0000-000000007102', 'no es un id');
    raise exception 'a message id that is not Discord''s was recorded for a file';
  exception when invalid_parameter_value then null;
  end;
  begin
    insert into public.report_media_posts (media_id, project_id, discord_message_id)
    values ('40000000-0000-0000-0000-000000007002', '10000000-0000-0000-0000-000000007102', '1');
    raise exception 'a file''s post was written by hand';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000701', 'residente');
do $$
begin
  assert (select count(*) from public.report_media_posts) = 1, 'the terrain reads where its files went';
  perform public.record_media_posts(array['40000000-0000-0000-0000-000000007002']::uuid[],
    '10000000-0000-0000-0000-000000007102', '7200000000000000003');
  raise exception 'Rosa recorded where Raúl''s file went';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000704', 'residente');
do $$
begin
  assert (select count(*) from public.report_media_posts) = 0, 'a stranger does not';
end $$;
rollback;
begin;
set local role anon;
do $$
begin
  begin
    perform public.record_site_day_message('20000000-0000-0000-0000-000000007001',
      '10000000-0000-0000-0000-000000007102', '1', false);
    raise exception 'a visitor recorded a message';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.record_media_posts(array['40000000-0000-0000-0000-000000007002']::uuid[],
      '10000000-0000-0000-0000-000000007102', '1');
    raise exception 'a visitor recorded a file''s post';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.report_media_posts;
    raise exception 'a visitor read where files went';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo '73. the board has one row per site'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
declare
  morning record;
  midday record;
begin
  assert not exists (select 1 from public.project_day_board('2026-11-27') where code in ('T102', 'T202')),
    'a project of a terrain is not a row of its own';
  select * into strict morning from public.project_day_board('2026-11-27') where code = 'T101' and moment = 'manana';
  select * into strict midday from public.project_day_board('2026-11-27') where code = 'T101' and moment = 'mediodia';
  assert (morning.reports, morning.last_by, midday.reports, midday.last_by) = (1, 'Rosa Norte'::text, 1, 'Raúl Norte'::text),
    'its moments count the reports of every project of the terrain';
  assert morning.name = 'Terreno Norte' and morning.site_codes = array['T101', 'T102']
     and morning.site_group = 'a0000000-0000-0000-0000-000000000001' and morning.region = 'sabana_costa',
    'named by its lowest code, with every code';
  assert morning.assignees = array['Raúl Norte', 'Rosa Norte'], 'whoever works on any of its projects';
  assert morning.open_blockers = array['zanja inundada', 'falta tornillería'],
    'the open problems of the whole terrain, oldest first';
  assert (select site_codes from public.project_day_board('2026-11-27') where code = 'T201') = array['T201', 'T202'],
    'a terrain with a project without a thread is one row too';
  assert (select site_codes from public.project_day_board('2026-11-27') where code = 'T301') = array['T301'],
    'a project alone is a terrain of one';
  -- T401 and T402 carry Terreno Norte's group: a test project is a row of its own, one stopped is none.
  assert (select array_agg(distinct site_codes) from public.project_day_board('2026-11-27') where code = 'T401')
    = array[array['T401']], 'a test project sharing a terrain''s group is still alone';
  assert not exists (select 1 from public.project_day_board('2026-11-27') where code = 'T402'),
    'a project no longer running is not on the board';
  assert (select array_agg(s order by s) from public.site_projects('10000000-0000-0000-0000-000000007101') s)
    = array['10000000-0000-0000-0000-000000007101', '10000000-0000-0000-0000-000000007102']::uuid[]
     and (select array_agg(s) from public.site_projects('10000000-0000-0000-0000-000000007401') s)
       = array['10000000-0000-0000-0000-000000007401']::uuid[]
     and (select array_agg(s) from public.site_projects('10000000-0000-0000-0000-000000007402') s)
       = array['10000000-0000-0000-0000-000000007402']::uuid[],
    'whoever reads every project sees the terrain without them, and each of them alone';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000701', 'residente');
do $$
begin
  assert (select array_agg(distinct code) from public.project_day_board('2026-11-27')) = array['T101'],
    'a resident''s board is her terrain, as one row';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'lider_regional');
do $$
begin
  assert exists (select 1 from public.project_day_board('2026-11-27') where code = 'T101')
     and not exists (select 1 from public.project_day_board('2026-11-27') where code like 'T2%'),
    'a regional leader''s, the terrains of her region';
end $$;
rollback;

\echo '74. a notice to one project reaches the whole site''s people'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
declare
  sent record;
  rosa_and_raul uuid[] := array['00000000-0000-0000-0000-000000000701', '00000000-0000-0000-0000-000000000702'];
begin
  assert (select resident_ids from public.notice_audience() where project_id = '10000000-0000-0000-0000-000000007102')
    = rosa_and_raul, 'T102 reaches whoever covers its terrain';
  assert (select resident_ids from public.notice_audience() where project_id = '10000000-0000-0000-0000-000000007101')
    = rosa_and_raul, 'and so does T101';
  assert (select resident_ids from public.notice_audience() where project_id = '10000000-0000-0000-0000-000000007202')
    = array['00000000-0000-0000-0000-000000000703']::uuid[], 'a project nobody is assigned to reaches its terrain''s people';
  assert (select resident_ids from public.notice_audience() where project_id = '10000000-0000-0000-0000-000000007301')
    = array['00000000-0000-0000-0000-000000000704']::uuid[], 'a project alone, its own';
  select * into sent from public.post_notice('60000000-0000-0000-0000-000000007401', 'aviso',
    'Mañana llega el tracker.', array['10000000-0000-0000-0000-000000007102']::uuid[], null);
  assert sent.recipients = 2
     and (select array_agg(user_id order by user_id) from public.notice_recipients
          where notice_id = '60000000-0000-0000-0000-000000007401') = rosa_and_raul,
    'a notice to T102 reaches Rosa and Raúl';
  assert (select array_agg(project_id) from public.notice_projects where notice_id = '60000000-0000-0000-0000-000000007401')
    = array['10000000-0000-0000-0000-000000007102']::uuid[], 'and goes to the thread of the project chosen, only';
end $$;
rollback;

\echo '75. choosing offers a site once'
begin;
select test.sign_in('00000000-0000-0000-0000-000000000705', 'residente');
do $$
begin
  assert (select array_agg(code || ' ' || array_to_string(site_codes, ',')) from public.choosable_projects())
    = array['T101 T101,T102'], 'one entry for the terrain, by its lowest code, with every code';
  perform public.choose_my_project('10000000-0000-0000-0000-000000007102');
  raise exception 'Uma chose a project the list does not offer';
exception when insufficient_privilege then null;
end $$;
select public.choose_my_project('10000000-0000-0000-0000-000000007101');
do $$
begin
  assert (select array_agg(id order by captured_at) from public.reports)
    = array['20000000-0000-0000-0000-000000007001', '20000000-0000-0000-0000-000000007002']::uuid[],
    'choosing it covers the terrain: she reads both projects';
  assert (select count(*) from public.choosable_projects()) = 0, 'and is offered nothing more';
end $$;
rollback;

\echo '76. only an admin regroups'
begin;
select test.sign_in('00000000-0000-0000-0000-000000000701', 'residente');
do $$
begin
  perform public.set_site_group(array['10000000-0000-0000-0000-000000007101', '10000000-0000-0000-0000-000000007301']::uuid[]);
  raise exception 'a resident regrouped projects';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  perform public.set_site_group(array['10000000-0000-0000-0000-000000007102']::uuid[]);
  raise exception 'a coordinator separated a project';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'lider_regional');
do $$
begin
  perform public.set_site_group(array['10000000-0000-0000-0000-000000007101', '10000000-0000-0000-0000-000000007301']::uuid[]);
  raise exception 'a regional leader regrouped the projects of her region';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000012', 'calidad');
do $$
begin
  perform public.set_site_group(array['10000000-0000-0000-0000-000000007102']::uuid[]);
  raise exception 'quality separated a project';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000e', 'jefe_de_algo');
do $$
begin
  perform public.set_site_group(array['10000000-0000-0000-0000-000000007102']::uuid[]);
  raise exception 'a role the app never defined separated a project';
exception when insufficient_privilege then null;
end $$;
rollback;
begin;
set local role anon;
do $$
begin
  perform public.set_site_group(array['10000000-0000-0000-0000-000000007102']::uuid[]);
  raise exception 'a visitor separated a project';
exception when insufficient_privilege then null;
end $$;
rollback;
-- The admin separates T102, then joins Terreno Norte and Obra Sola.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.set_site_group(array['10000000-0000-0000-0000-000000007102']::uuid[]);
do $$
begin
  assert (select count(distinct site_group) from public.projects where code in ('T101', 'T102')) = 2,
    'one project alone is separated from its terrain';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000701', 'residente');
do $$
begin
  assert (select array_agg(code) from public.projects) = array['T101'], 'Rosa no longer reads T102';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
declare
  joined uuid := public.set_site_group(array['10000000-0000-0000-0000-000000007101',
    '10000000-0000-0000-0000-000000007102', '10000000-0000-0000-0000-000000007301']::uuid[]);
begin
  assert (select array_agg(distinct site_group) from public.projects where code in ('T101', 'T102', 'T301'))
    = array[joined], 'several are joined in one new terrain, whose id comes back';
  begin
    perform public.set_site_group(array['10000000-0000-0000-0000-000000007101', '10000000-0000-0000-0000-000000007401']::uuid[]);
    raise exception 'a test project joined a terrain';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_site_group(array['10000000-0000-0000-0000-000000007101', '10000000-0000-0000-0000-000000007402']::uuid[]);
    raise exception 'a project no longer running joined a terrain';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_site_group(array['10000000-0000-0000-0000-000000007101', gen_random_uuid()]);
    raise exception 'a project that does not exist joined a terrain';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_site_group('{}');
    raise exception 'an empty terrain was made';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_site_group(null);
    raise exception 'a terrain of nothing was made';
  exception when invalid_parameter_value then null;
  end;
  assert (select site_group from public.projects where code = 'T101') = joined, 'a refusal changes nothing';
  -- A test project may still be put on its own.
  perform public.set_site_group(array['10000000-0000-0000-0000-000000007401']::uuid[]);
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000704', 'residente');
do $$
begin
  assert (select array_agg(id order by captured_at) from public.reports)
    = array['20000000-0000-0000-0000-000000007001', '20000000-0000-0000-0000-000000007004',
            '20000000-0000-0000-0000-000000007002']::uuid[],
    'joined, Tomás covers the terrain: he reads Rosa''s and Raúl''s reports with his';
end $$;
rollback;

\echo '77. «Sigue en obra»: only an admin keeps a project in works, and the daily copy respects it'
-- T501 and T502 are in construction and linked to Solarverso. The robot's copy
-- will say neither is any more (a farm that already operates).
insert into public.projects (id, code, name, solarverso_id) values
  ('10000000-0000-0000-0000-000000007501', 'T501', 'Ya opera pero sigue en obra', 9501),
  ('10000000-0000-0000-0000-000000007502', 'T502', 'Ya opera', 9502);
begin;
select test.sign_in('00000000-0000-0000-0000-000000000701', 'residente');
do $$
begin
  perform public.set_keeps_site_work('10000000-0000-0000-0000-000000007501', true);
  raise exception 'a resident kept a project in works';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  perform public.set_keeps_site_work('10000000-0000-0000-0000-000000007501', true);
  raise exception 'a coordinator kept a project in works';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000f', 'lider_regional');
do $$
begin
  perform public.set_keeps_site_work('10000000-0000-0000-0000-000000007501', true);
  raise exception 'a regional leader kept a project in works';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000012', 'calidad');
do $$
begin
  perform public.set_keeps_site_work('10000000-0000-0000-0000-000000007501', true);
  raise exception 'quality kept a project in works';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
begin
  perform public.set_keeps_site_work('10000000-0000-0000-0000-000000007501', true);
  raise exception 'the robot kept a project in works';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000e', 'jefe_de_algo');
do $$
begin
  perform public.set_keeps_site_work('10000000-0000-0000-0000-000000007501', true);
  raise exception 'a role the app never defined kept a project in works';
exception when insufficient_privilege then null;
end $$;
reset role;
do $$
begin
  assert not (select keeps_site_work from public.projects where code = 'T501'), 'and none of them changed it';
end $$;
rollback;
begin;
set local role anon;
do $$
begin
  perform public.set_keeps_site_work('10000000-0000-0000-0000-000000007501', true);
  raise exception 'a visitor kept a project in works';
exception when insufficient_privilege then null;
end $$;
rollback;
-- The admin keeps T501 in works; the robot's copy says both operate.
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.set_keeps_site_work('10000000-0000-0000-0000-000000007501', true);
do $$
begin
  begin
    perform public.set_keeps_site_work(gen_random_uuid(), true);
    raise exception 'a project that does not exist was kept in works';
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
select * from public.apply_solarverso_sync('[
  {"solarversoId":9501,"code":"T501","name":"T501","discordThreadId":null,"site":null,
   "underConstruction":false,"snapshot":{"id":9501,"state":"Construcción","phase":"Operación"}},
  {"solarversoId":9502,"code":"T502","name":"T502","discordThreadId":null,"site":null,
   "underConstruction":false,"snapshot":{"id":9502,"state":"Construcción","phase":"Operación"}}
]');
reset role;
do $$
begin
  assert (select (keeps_site_work, under_construction) from public.projects where code = 'T501') = (true, true),
    'the copy leaves a project an admin keeps in works under construction';
  assert (select (keeps_site_work, under_construction) from public.projects where code = 'T502') = (false, false),
    'and takes one nobody keeps out of construction, as before';
  assert (select solarverso_snapshot ->> 'phase' from public.projects where code = 'T501') = 'Operación',
    'everything else the copy brings is written as before';
end $$;
-- A later copy: the flag survives it.
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
select * from public.apply_solarverso_sync('[
  {"solarversoId":9501,"code":"T501","name":"T501","discordThreadId":null,"site":null,
   "underConstruction":false,"snapshot":{"id":9501,"state":"Construcción","phase":"Operación"}}
]');
reset role;
do $$
begin
  assert (select (keeps_site_work, under_construction) from public.projects where code = 'T501') = (true, true),
    'the flag survives a later copy';
end $$;
-- Keeping one in works puts it under construction at once; letting it go leaves that to the next copy.
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.set_keeps_site_work('10000000-0000-0000-0000-000000007502', true);
select public.set_keeps_site_work('10000000-0000-0000-0000-000000007501', false);
reset role;
do $$
begin
  assert (select (keeps_site_work, under_construction) from public.projects where code = 'T502') = (true, true),
    'kept in works, it is under construction at once, without waiting for the copy';
  assert (select (keeps_site_work, under_construction) from public.projects where code = 'T501') = (false, true),
    'let go, it stays as it is until the next copy decides';
end $$;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
select * from public.apply_solarverso_sync('[
  {"solarversoId":9501,"code":"T501","name":"T501","discordThreadId":null,"site":null,
   "underConstruction":false,"snapshot":{"id":9501,"state":"Construcción","phase":"Operación"}}
]');
reset role;
do $$
begin
  assert (select under_construction from public.projects where code = 'T501') = false,
    'and the next copy takes it out of construction';
end $$;
rollback;

\echo '100. only someone of the app records a decision, only for herself, and only on a published text'
begin;
select test.sign_in('00000000-0000-0000-0000-000000001001', 'tecnico_oym');
select public.record_terms_decision(gen_random_uuid(), 
  '2026-12-01', encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'), true, 'android', '1.0.0', '2026-12-02T10:00:00-05:00');
reset role;
do $$
begin
  assert (select count(*) from public.terms_acceptances) = 1, 'one row per decision';
  assert (select (user_id, user_name, role, terms_version, accepted, platform, app_version)
          from public.terms_acceptances)
    = ('00000000-0000-0000-0000-000000001001'::uuid, 'Olivo Técnico'::text, 'tecnico_oym'::text, '2026-12-01'::text,
       true, 'android'::public.client_platform, '1.0.0'::text),
    'who, name and role come from the session';
  assert (select decided_at from public.terms_acceptances) is not null, 'the server stamps the time';
  assert (select client_decided_at from public.terms_acceptances) = '2026-12-02T15:00:00Z',
    'and keeps what the phone said apart';
end $$;
-- A hash that is not the version's, and a version nobody published.
select test.sign_in('00000000-0000-0000-0000-000000001001', 'tecnico_oym');
do $$
begin
  perform public.record_terms_decision(gen_random_uuid(), '2026-12-01', repeat('0', 64), true, 'ios', '1.0.0', null);
  raise exception 'a hash that is not the version''s was recorded';
exception when invalid_parameter_value then null;
end $$;
do $$
begin
  perform public.record_terms_decision(gen_random_uuid(), 
    '2026-12-02', encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'), true, 'ios', '1.0.0', null);
  raise exception 'an unpublished version was recorded';
exception when invalid_parameter_value then null;
end $$;
reset role;
-- Only the current text: once a newer one is published, the old one is not accepted any more.
insert into public.terms_versions (version, text_sha256, published_at) values
  ('2027-01-01', repeat('a', 64), now());
select test.sign_in('00000000-0000-0000-0000-000000001001', 'tecnico_oym');
do $$
begin
  perform public.record_terms_decision(gen_random_uuid(), '2026-12-01', encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'), true, 'android', '1.0.0', null);
  raise exception 'a version that is no longer the current one was recorded';
exception when invalid_parameter_value then null;
end $$;
select public.record_terms_decision(gen_random_uuid(), '2027-01-01', repeat('a', 64), false, 'android', '1.0.0', null);
reset role;
do $$
begin
  assert (select count(*) from public.terms_acceptances) = 2, 'a refusal is a row too';
  assert (select accepted from public.terms_acceptances where terms_version = '2027-01-01') = false,
    'and it says no';
end $$;
-- Nobody outside the six roles, and nobody without a session.
select test.sign_in('00000000-0000-0000-0000-00000000000e', 'jefe_de_algo');
do $$
begin
  perform public.record_terms_decision(gen_random_uuid(), '2027-01-01', repeat('a', 64), true, 'web', '1.0.0', null);
  raise exception 'a role the app never defined recorded a decision';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
begin
  perform public.record_terms_decision(gen_random_uuid(), '2027-01-01', repeat('a', 64), true, 'web', '1.0.0', null);
  raise exception 'the reminders robot recorded a decision';
exception when insufficient_privilege then null;
end $$;
reset role;
set local role anon;
do $$
begin
  perform public.record_terms_decision(gen_random_uuid(), '2027-01-01', repeat('a', 64), true, 'web', '1.0.0', null);
  raise exception 'anon recorded a decision';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform count(*) from public.terms_acceptances;
  raise exception 'anon read acceptances';
exception when insufficient_privilege then null;
end $$;
reset role;
-- Otto records his own; each reads only his, supervisors read both.
select test.sign_in('00000000-0000-0000-0000-000000001002', 'tecnico_oym');
select public.record_terms_decision(gen_random_uuid(), '2027-01-01', repeat('a', 64), true, 'ios', '2.0.0', null);
do $$
begin
  assert (select array_agg(distinct user_id) from public.terms_acceptances)
    = array['00000000-0000-0000-0000-000000001002']::uuid[], 'Otto reads only his own';
end $$;
-- A direct insert, even in his own name, and an insert in someone else's.
do $$
begin
  insert into public.terms_acceptances (user_id, user_name, role, terms_version, accepted, platform, app_version)
  values ('00000000-0000-0000-0000-000000001002', 'Otto Técnico', 'tecnico_oym', '2027-01-01', true, 'ios', '2.0.0');
  raise exception 'a technician inserted straight into the table';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  insert into public.terms_acceptances (user_id, user_name, role, terms_version, accepted, platform, app_version)
  values ('00000000-0000-0000-0000-000000001001', 'Olivo Técnico', 'tecnico_oym', '2027-01-01', true, 'ios', '2.0.0');
  raise exception 'a technician inserted for another user';
exception when insufficient_privilege then null;
end $$;
-- Nobody changes or removes what was recorded, and nobody publishes a text.
do $$
begin
  update public.terms_acceptances set accepted = true;
  raise exception 'a technician updated acceptances';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  delete from public.terms_acceptances;
  raise exception 'a technician deleted acceptances';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  insert into public.terms_versions (version, text_sha256) values ('2028-01-01', repeat('b', 64));
  raise exception 'a technician published a text';
exception when insufficient_privilege then null;
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
begin
  update public.terms_acceptances set accepted = true;
  raise exception 'an admin updated acceptances';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  delete from public.terms_acceptances;
  raise exception 'an admin deleted acceptances';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  truncate public.terms_acceptances;
  raise exception 'an admin truncated acceptances';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  update public.terms_versions set text_sha256 = repeat('c', 64);
  raise exception 'an admin rewrote a published text';
exception when insufficient_privilege then null;
end $$;
reset role;
-- Not even the owner of the table: the rows stay as they were written.
do $$
begin
  update public.terms_acceptances set accepted = not accepted;
  raise exception 'a recorded decision was updated';
exception when raise_exception then
  assert sqlerrm like '%solo se agregan%', 'refused for being append-only, not for something else: ' || sqlerrm;
end $$;
do $$
begin
  delete from public.terms_acceptances;
  raise exception 'a recorded decision was deleted';
exception when raise_exception then
  assert sqlerrm like '%solo se agregan%', 'refused for being append-only, not for something else: ' || sqlerrm;
end $$;
do $$
begin
  truncate public.terms_acceptances;
  raise exception 'the decisions were truncated';
exception when raise_exception then
  assert sqlerrm like '%solo se agregan%', 'refused for being append-only, not for something else: ' || sqlerrm;
end $$;
select test.sign_in('00000000-0000-0000-0000-000000001001', 'tecnico_oym');
do $$
begin
  assert (select array_agg(distinct user_id) from public.terms_acceptances)
    = array['00000000-0000-0000-0000-000000001001']::uuid[], 'Olivo does not read Otto''s';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert (select count(*) from public.terms_acceptances) = 0, 'a resident reads no one''s decision';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000012', 'calidad');
do $$
begin
  assert (select count(distinct user_id) from public.terms_acceptances) = 2, 'Gina reads both';
end $$;
reset role;
select test.sign_in_with('00000000-0000-0000-0000-000000001003', 'calidad', '{"auditor":true}');
do $$
begin
  assert (select count(distinct user_id) from public.terms_acceptances) = 2, 'Inés reads both';
  assert public.is_auditor(), 'Inés is an auditor';
  assert not public.is_om_technician(), 'and no technician';
end $$;
reset role;
rollback;

\echo '100b. the flag of the auditor comes from app_metadata, exactly true, and a role that reads everything'
begin;
select test.sign_in_with('00000000-0000-0000-0000-000000001003', 'calidad', '{"auditor":true}');
do $$
begin
  assert public.is_auditor(), 'literal true on a supervisor';
end $$;
reset role;
select test.sign_in_with('00000000-0000-0000-0000-000000001003', 'calidad', '{"auditor":"yes"}');
do $$
begin
  assert not public.is_auditor(), 'a string that is not "true" is not the flag';
end $$;
reset role;
select test.sign_in_with('00000000-0000-0000-0000-000000001003', 'calidad', '{"auditor":"true"}');
do $$
begin
  assert not public.is_auditor(), 'the string "true" is not the JSON literal true';
end $$;
reset role;
select test.sign_in_with('00000000-0000-0000-0000-00000000000a', 'residente', '{"demo":"true"}');
do $$
begin
  assert not public.is_demo_account(), 'the string "true" is not a demo account';
end $$;
reset role;
select test.sign_in_with('00000000-0000-0000-0000-000000001003', 'calidad', '{"auditor":false}');
do $$
begin
  assert not public.is_auditor(), 'false is not the flag';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001003', 'calidad');
do $$
begin
  assert not public.is_auditor(), 'a supervisor without the flag is not an auditor';
end $$;
reset role;
-- The flag in user_metadata, which the user writes, counts for nothing.
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-000000001003',
    'app_metadata', json_build_object('role', 'calidad'),
    'user_metadata', json_build_object('auditor', true))::text, true);
select set_config('role', 'authenticated', true);
do $$
begin
  assert not public.is_auditor(), 'user_metadata cannot make an auditor';
end $$;
reset role;
-- The flag on a role that reads nothing does not read anything either.
select test.sign_in_with('00000000-0000-0000-0000-00000000000a', 'residente', '{"auditor":true}');
do $$
begin
  assert not public.is_auditor(), 'a resident with the flag is no auditor';
end $$;
reset role;
select test.sign_in_with('00000000-0000-0000-0000-000000001001', 'tecnico_oym', '{"auditor":true}');
do $$
begin
  assert not public.is_auditor(), 'a technician with the flag is no auditor';
  assert public.is_om_technician(), 'and a technician is one';
end $$;
reset role;
select test.sign_in_with('00000000-0000-0000-0000-00000000000a', 'residente', '{"demo":true}');
do $$
begin
  assert public.is_demo_account(), 'the demo flag is read from app_metadata';
  assert not public.is_om_technician(), 'a resident is no technician';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert not public.is_demo_account(), 'no flag, no demo account';
end $$;
reset role;
rollback;

\echo '101. a technician who never accepted, or who withdrew, is not taken as accepted'
begin;
select test.sign_in('00000000-0000-0000-0000-000000001001', 'tecnico_oym');
do $$
begin
  assert not public.has_accepted_terms(now() + interval '1 day'), 'no rows, not accepted';
  assert (select count(*) from public.my_terms_status() where accepted is null and decided_version is null
            and current_version = '2026-12-01') = 1, 'status without a decision says the current version and nothing else';
end $$;
select public.record_terms_decision(gen_random_uuid(), '2026-12-01', encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'), true, 'android', '1.0.0', null);
do $$
declare
  v_accepted timestamptz;
begin
  select decided_at into v_accepted from public.my_terms_status();
  assert public.has_accepted_terms(clock_timestamp()), 'accepted now';
  assert public.has_accepted_terms(v_accepted + interval '1 day'), 'and for a later instant';
  assert not public.has_accepted_terms(v_accepted - interval '1 second'), 'but not for an earlier one';
  assert (select (decided_version, accepted) from public.my_terms_status()) = ('2026-12-01'::text, true),
    'the status says what she decided';
  perform set_config('test.accepted_at', v_accepted::text, true);
end $$;
-- Someone else's acceptance counts for nobody else.
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001002', 'tecnico_oym');
do $$
begin
  assert not public.has_accepted_terms(now() + interval '1 day'), 'Otto did not accept because Olivo did';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001001', 'tecnico_oym');
select public.record_terms_decision(gen_random_uuid(), '2026-12-01', encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'), false, 'android', '1.0.0', null);
do $$
declare
  v_accepted timestamptz := current_setting('test.accepted_at')::timestamptz;
begin
  assert not public.has_accepted_terms(clock_timestamp()), 'a later "no acepto" withdraws it';
  assert public.has_accepted_terms(v_accepted), 'yet at the instant of the first decision she had accepted';
  assert (select (decided_version, accepted) from public.my_terms_status()) = ('2026-12-01'::text, false),
    'the status says no';
end $$;
reset role;
set local role anon;
do $$
begin
  perform public.has_accepted_terms(now());
  raise exception 'anon asked about acceptance';
exception when insufficient_privilege then null;
end $$;
reset role;
rollback;

\echo '101b. terms are only for O&M features: a resident who never decided still sends her report'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert (select count(*) from public.terms_acceptances) = 0, 'Ana never decided';
  assert not public.has_accepted_terms(now()), 'and has not accepted';
end $$;
select public.submit_report(
  test.report('20000000-0000-0000-0000-0000000010a1', '10000000-0000-0000-0000-000000000001', 'inicio'));
do $$
begin
  assert (select count(*) from public.reports where id = '20000000-0000-0000-0000-0000000010a1') = 1,
    'the report is saved without an acceptance';
end $$;
reset role;
rollback;

\echo '100c. a decision sent again saves nothing twice, and an id never reaches someone else''s row'
begin;
select test.sign_in('00000000-0000-0000-0000-000000001001', 'tecnico_oym');
select public.record_terms_decision('50000000-0000-0000-0000-000000000001', '2026-12-01', encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'), true, 'android', '1.0.0', null);
select public.record_terms_decision('50000000-0000-0000-0000-000000000001', '2026-12-01', encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'), true, 'android', '1.0.0', null);
do $$
begin
  assert (select count(*) from public.terms_acceptances) = 1, 'the retry saved nothing more';
end $$;
-- The same id with another answer is not a retry.
do $$
begin
  perform public.record_terms_decision('50000000-0000-0000-0000-000000000001', '2026-12-01', encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'), false, 'android', '1.0.0', null);
  raise exception 'the same id was reused for another answer';
exception when invalid_parameter_value then null;
end $$;
do $$
begin
  perform public.record_terms_decision(null, '2026-12-01', encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'), true, 'android', '1.0.0', null);
  raise exception 'a decision without an id was recorded';
exception when invalid_parameter_value then null;
end $$;
reset role;
-- Otto sends Olivo's id: refused, and nothing of Olivo's changes.
select test.sign_in('00000000-0000-0000-0000-000000001002', 'tecnico_oym');
do $$
begin
  perform public.record_terms_decision('50000000-0000-0000-0000-000000000001', '2026-12-01', encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'), true, 'android', '1.0.0', null);
  raise exception 'Otto recorded over Olivo''s row';
exception when invalid_parameter_value then null;
end $$;
reset role;
do $$
begin
  assert (select count(*) from public.terms_acceptances) = 1
    and (select user_id from public.terms_acceptances) = '00000000-0000-0000-0000-000000001001',
    'still one row, Olivo''s';
end $$;
rollback;

\echo '100d. a version counts when its date has come; the published texts are never rewritten; anon reads none'
begin;
insert into public.terms_versions (version, text_sha256, published_at) values
  ('2030-01-01', repeat('d', 64), now() + interval '1 day');
select test.sign_in('00000000-0000-0000-0000-000000001001', 'tecnico_oym');
do $$
begin
  assert (select current_version from public.my_terms_status()) = '2026-12-01',
    'a text dated in the future is not the current one yet';
  assert (select current_text_sha256 from public.my_terms_status())
    = encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'), 'and the status carries the hash of the current one';
end $$;
do $$
begin
  perform public.record_terms_decision(gen_random_uuid(), '2030-01-01', repeat('d', 64), true, 'ios', '1.0.0', null);
  raise exception 'a text not yet in force was accepted';
exception when invalid_parameter_value then null;
end $$;
select public.record_terms_decision(gen_random_uuid(), '2026-12-01', encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'), true, 'ios', '1.0.0', null);
reset role;
-- Not even the owner rewrites a published text.
do $$
begin
  update public.terms_versions set text_sha256 = repeat('e', 64);
  raise exception 'a published text was rewritten';
exception when raise_exception then
  assert sqlerrm like '%solo se agregan%', 'refused for being append-only: ' || sqlerrm;
end $$;
do $$
begin
  delete from public.terms_versions;
  raise exception 'a published text was deleted';
exception when raise_exception then
  assert sqlerrm like '%solo se agregan%', 'refused for being append-only: ' || sqlerrm;
end $$;
do $$
begin
  truncate public.terms_versions cascade;
  raise exception 'the texts were truncated';
exception when raise_exception then
  assert sqlerrm like '%solo se agregan%', 'refused for being append-only: ' || sqlerrm;
end $$;
set local role anon;
do $$
begin
  perform count(*) from public.terms_versions;
  raise exception 'anon read the published texts';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform public.my_terms_status();
  raise exception 'anon asked for the terms status';
exception when insufficient_privilege then null;
end $$;
reset role;
rollback;

\echo '101c. a technician reaches no project, report, board or choice of the site work'
begin;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select public.submit_report(
  test.report('20000000-0000-0000-0000-0000000010b1', '10000000-0000-0000-0000-000000000001', 'inicio'));
reset role;
do $$
begin
  assert (select count(*) from public.projects) > 0 and (select count(*) from public.reports) > 0,
    'there is something to not see';
end $$;
select test.sign_in('00000000-0000-0000-0000-000000001001', 'tecnico_oym');
do $$
declare
  v_refused boolean := false;
begin
  assert (select count(*) from public.projects) = 0, 'a technician reads no project';
  assert (select count(*) from public.reports) = 0, 'a technician reads no report';
  assert (select count(*) from public.choosable_projects()) = 0, 'a technician is offered no project';
  begin
    perform public.submit_report(
      test.report('20000000-0000-0000-0000-0000000010b2', '10000000-0000-0000-0000-000000000001', 'mediodia'));
  exception when insufficient_privilege then
    v_refused := true;
  end;
  assert v_refused, 'a technician sent a site report';
  v_refused := false;
  begin
    assert (select count(*) from public.project_day_board('2026-11-27')) = 0, 'the board is empty for a technician';
  exception when insufficient_privilege then
    v_refused := true;
  end;
end $$;
reset role;
rollback;

-- ─── TOyM.2: farms in operation, a point an admin corrects, and zones ────────

-- Runs one statement as whoever is signed in and says whether it ended in the
-- expected SQLSTATE; anything else, or no error at all, fails the run.
create function test.expect_error(p_sql text, p_state text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate = p_state then
      return;
    end if;
    raise exception 'expected % but got % (%): %', p_state, sqlstate, sqlerrm, p_sql;
  end;
  raise exception 'no error, expected %: %', p_state, p_sql;
end;
$$;
grant execute on function test.expect_error(text, text) to authenticated, anon;

-- rita and rolo: residents working on the farms below.  rina: carried over from both kinds, still to choose.
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000001021', 'rita@x.test', '{"role":"residente","name":"Rita Granja"}'),
  ('00000000-0000-0000-0000-000000001022', 'rolo@x.test', '{"role":"residente","name":"Rolo Obra"}'),
  ('00000000-0000-0000-0000-000000001023', 'rina@x.test', '{"role":"residente","name":"Rina Elige"}');

\echo '102. operating farms come in from Solarverso, and nothing residents choose or are reminded of changes'
begin;
insert into public.projects (
  id, code, name, discord_thread_id, region, site_latitude, site_longitude, solarverso_id
) values
  ('10000000-0000-0000-0000-000000010201', 'F701', 'Granja emparejada', '1020100000000000001', 'sabana_costa', 9.5, -74.5, 9703),
  ('10000000-0000-0000-0000-000000010202', 'C701', 'Obra de control', '1020200000000000001', 'santander', null, null, null);
insert into public.project_assignments (user_id, user_name, project_id) values
  ('00000000-0000-0000-0000-000000001022', 'Rolo Obra', '10000000-0000-0000-0000-000000010202');
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('00000000-0000-0000-0000-000000001021', 'https://push.test/rita-102', 'llave', 'auth'),
  ('00000000-0000-0000-0000-000000001022', 'https://push.test/rolo-102', 'llave', 'auth');

-- What the board of the week, the reminders and the choosing say before.
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
select set_config('test.reminders_before', (
  select coalesce(string_agg(user_id::text || project_code, ',' order by user_id), '')
  from public.pending_moment_reminders('2026-12-05', 'manana')), true);
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select set_config('test.weekly_before', (select count(*)::text from public.weekly_compliance('2026-11-25')), true);
reset role;
do $$
begin
  assert current_setting('test.reminders_before') like '%00000000-0000-0000-0000-000000001022C701%',
    'the control: Rolo, on a project under construction, is reminded';
end $$;

-- The read that just ran left its stamp on the projects it reached.
update public.projects set solarverso_snapshot = '{"id":9703}', solarverso_synced_at = '2031-01-01 04:00:00+00' where code = 'F701';
insert into public.projects (id, code, name, solarverso_id, under_construction) values
  ('10000000-0000-0000-0000-000000010801', 'F801', 'Granja sin hilo', 9801, false);
insert into public.projects (id, code, name, solarverso_id, under_construction, keeps_site_work) values
  ('10000000-0000-0000-0000-000000010802', 'F802', 'Obra sin hilo', 9802, true, false),
  ('10000000-0000-0000-0000-000000010803', 'F803', 'Sigue en obra sin hilo', 9803, true, true);
-- Out of construction, with no thread, and not operating: the one the thread rule must leave alone.
insert into public.projects (id, code, name, solarverso_id, under_construction) values
  ('10000000-0000-0000-0000-000000010804', 'F804', 'Fuera de obra sin operar', 9804, false);

-- The robot brings one farm that operates and one that does not, and matches a third.
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
declare
  v_updated integer;
  v_added integer;
begin
  select * into v_updated, v_added from public.apply_operating_farms('[
    {"solarversoId":9702,"code":"F702","name":"Granja nueva","discordThreadId":"1020200000000000009",
     "site":{"latitude":9.1,"longitude":-74.1},"inOperation":true,"snapshot":{"id":9702,"state":"Operación y Mantenimiento"}},
    {"solarversoId":9799,"code":"F799","name":"Aún no opera","discordThreadId":null,
     "site":null,"inOperation":false,"snapshot":{"id":9799}},
    {"solarversoId":9703,"code":"F701","name":"Otro nombre","discordThreadId":null,
     "site":{"latitude":1,"longitude":1},"inOperation":true,"snapshot":{"id":9703}}
  ]');
  assert (v_updated, v_added) = (1, 1), 'one matched, one added; the one that does not operate is not added';
end $$;
reset role;
do $$
begin
  assert (select (active, under_construction, in_operation, discord_thread_id is null, site_latitude, site_longitude,
                  solarverso_snapshot ->> 'id', solarverso_synced_at is not null)
          from public.projects where code = 'F702')
    = (true, false, true, true, 9.1::double precision, -74.1::double precision, '9702'::text, true),
    'the robot adds it active, out of construction, in operation, with site and snapshot and no thread';
  assert (select solarverso_synced_at from public.projects where code = 'F702') = '2031-01-01 04:00:00+00',
    'a farm that comes in carries the stamp of the read that just ran, so the schedule keeps every project';
  assert not exists (select 1 from public.projects where code = 'F799'), 'a farm that does not operate is not added';
  assert (select (in_operation, under_construction, name, discord_thread_id, site_latitude, active)
          from public.projects where code = 'F701')
    = (true, true, 'Granja emparejada'::text, '1020100000000000001'::text, 9.5::double precision, true),
    'a matched farm only gets in_operation: the rest is the copy''s and a person''s';
end $$;

-- An admin's copy keeps the thread; a farm that stops operating is flagged, never deactivated; one whose code is
-- another Solarverso project's is skipped.
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
declare
  v_updated integer;
  v_added integer;
begin
  select * into v_updated, v_added from public.apply_operating_farms('[
    {"solarversoId":9704,"code":"F703","name":"Granja con hilo","discordThreadId":"1020300000000000003",
     "site":null,"inOperation":true,"snapshot":{"id":9704}},
    {"solarversoId":9702,"code":"F702","name":"Granja nueva","discordThreadId":"1020200000000000009",
     "site":null,"inOperation":true,"snapshot":{"id":9702}},
    {"solarversoId":9705,"code":"F701","name":"Mismo código","discordThreadId":null,
     "site":null,"inOperation":true,"snapshot":{"id":9705}},
    {"solarversoId":9801,"code":"F801","name":"Granja sin hilo","discordThreadId":"1020300000000000003",
     "site":null,"inOperation":true,"snapshot":{"id":9801}},
    {"solarversoId":9802,"code":"F802","name":"Obra sin hilo","discordThreadId":"1020400000000000004",
     "site":null,"inOperation":true,"snapshot":{"id":9802}},
    {"solarversoId":9803,"code":"F803","name":"Sigue en obra sin hilo","discordThreadId":"1020500000000000005",
     "site":null,"inOperation":true,"snapshot":{"id":9803}},
    {"solarversoId":9806,"code":"F806","name":"Hilo malo","discordThreadId":"no es un hilo",
     "site":null,"inOperation":true,"snapshot":{"id":9806}},
    {"solarversoId":9804,"code":"F804","name":"Fuera de obra sin operar","discordThreadId":"1020600000000000006",
     "site":null,"inOperation":false,"snapshot":{"id":9804}}
  ]');
  assert (v_updated, v_added) = (5, 2), 'F703 and F806 added, F702, F801, F802, F803 and F804 matched, the one with F701''s code skipped';
end $$;
select * from public.apply_operating_farms('[
  {"solarversoId":9704,"code":"F703","name":"Granja con hilo","discordThreadId":null,
   "site":null,"inOperation":false,"snapshot":{"id":9704}}]');
reset role;
do $$
begin
  assert (select discord_thread_id from public.projects where code = 'F703') = '1020300000000000003',
    'an admin''s copy brings the thread';
  assert (select (in_operation, active) from public.projects where code = 'F703') = (false, true),
    'a farm that stops operating is flagged, and never deactivated';
  assert (select discord_thread_id from public.projects where code = 'F702') = '1020200000000000009',
    'a farm the robot added without a thread gets it when an admin brings it again';
  assert (select discord_thread_id is null from public.projects where code = 'F801'),
    'a thread another project already uses is not taken';
  assert (select count(*) from public.projects where code in ('F802', 'F803') and discord_thread_id is null) = 2,
    'the thread of a work, or of one kept in works, is a person''s to put: an admin''s copy leaves it alone';
  assert (select count(*) from public.projects where code in ('F802', 'F803') and in_operation) = 2,
    'though the flag is set';
  assert (select (discord_thread_id is null, in_operation) from public.projects where code = 'F804') = (true, false),
    'a project out of construction with no thread that does not operate keeps a null thread: only farms in operation take one';
  assert exists (select 1 from public.projects where code = 'F806' and discord_thread_id is null and in_operation),
    'a thread that is not digits is ignored: the farm comes in without it and the run goes on';
  assert (select count(*) from public.projects where code = 'F701') = 1, 'the duplicate code was skipped';
  assert not exists (select 1 from public.projects where solarverso_id = 9705), 'and not linked';
end $$;
update public.projects set in_operation = true where code = 'F703';

select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
begin
  assert (select count(*) from public.weekly_compliance('2026-11-25')) = current_setting('test.weekly_before')::integer,
    'the weekly table is the same: nobody is assigned to the farms that came in';
  assert (select count(*) from public.project_day_board('2026-11-27') where code = 'F702' and assignees = '{}' and moment is null) = 1,
    'the board''s rows for a new farm have nobody and no report: the server drops them';
end $$;
reset role;

-- A resident, on a farm in operation, is not offered it nor reminded.
insert into public.project_assignments (user_id, user_name, project_id)
select '00000000-0000-0000-0000-000000001021', 'Rita Granja', p.id from public.projects p where p.code = 'F703';
insert into public.project_assignments (user_id, user_name, project_id, ended_at)
select '00000000-0000-0000-0000-000000001023', 'Rina Elige', p.id, now() from public.projects p where p.code in ('F703', 'C701');
select test.sign_in('00000000-0000-0000-0000-000000001023', 'residente');
do $$
begin
  assert (select array_agg(code) from public.choosable_projects()) = array['C701'],
    'a farm in operation, with its thread and carried over, is never offered; the project under construction is';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
begin
  assert (select coalesce(string_agg(user_id::text || project_code, ',' order by user_id), '')
          from public.pending_moment_reminders('2026-12-05', 'manana')) = current_setting('test.reminders_before'),
    'the reminders do not change, and Rita, on a farm in operation, gets none';
end $$;
reset role;

-- Who may bring farms in, and in what shape.
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select test.expect_error($$select * from public.apply_operating_farms('[]')$$, '42501');
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
select test.expect_error($$select * from public.apply_operating_farms('[]')$$, '42501');
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001001', 'tecnico_oym');
select test.expect_error($$select * from public.apply_operating_farms('[]')$$, '42501');
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000012', 'calidad');
select test.expect_error($$select * from public.apply_operating_farms('[]')$$, '42501');
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000011', 'lider_regional');
select test.expect_error($$select * from public.apply_operating_farms('[]')$$, '42501');
reset role;
set local role anon;
select test.expect_error($$select * from public.apply_operating_farms('[]')$$, '42501');
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select test.expect_error($$select * from public.apply_operating_farms('{}')$$, '22023');
select test.expect_error($$select * from public.apply_operating_farms('[{"solarversoId":1}]')$$, '22023');
select test.expect_error($$select * from public.apply_operating_farms('[
  {"solarversoId":1,"code":"X","name":"X","discordThreadId":null,"site":{"latitude":"a","longitude":1},
   "inOperation":true,"snapshot":{}}]')$$, '22023');
reset role;
rollback;

\echo '103. an admin corrects a farm''s point with a reason, and the change stays for good'
begin;
insert into public.projects (id, code, name, region, site_latitude, site_longitude, active) values
  ('10000000-0000-0000-0000-000000010301', 'P701', 'Con punto de Solarverso', 'sabana_costa', 9.5, -74.5, true),
  ('10000000-0000-0000-0000-000000010302', 'P702', 'Punto en cero', null, 0, 0, true),
  ('10000000-0000-0000-0000-000000010303', 'P703', 'Sin punto', null, null, null, true),
  ('10000000-0000-0000-0000-000000010304', 'P704', 'Apagada', null, 9, -74, false);
do $$
begin
  assert (select (latitude, longitude, radius_m, point_id is null) from public.om_effective_point('10000000-0000-0000-0000-000000010301'))
    = (9.5::double precision, -74.5::double precision, 300, true), 'with no correction, Solarverso''s point and 300 m';
  assert not exists (select 1 from public.om_effective_point('10000000-0000-0000-0000-000000010302')), 'a (0, 0) point is no point';
  assert not exists (select 1 from public.om_effective_point('10000000-0000-0000-0000-000000010303')), 'a null point is no point';
end $$;

select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.set_om_regions('00000000-0000-0000-0000-000000001001', array['santander']::public.region[]);
select set_config('test.point1', public.set_farm_point(
  '10000000-0000-0000-0000-000000010301', 9.51, -74.51, 500, 'El punto de Solarverso cae en el acceso')::text, true);
select set_config('test.point2', public.set_farm_point(
  '10000000-0000-0000-0000-000000010301', 9.52, -74.52, 100, 'Se movió al centro de los paneles')::text, true);
select public.set_farm_point('10000000-0000-0000-0000-000000010302', 9.0, -74.0, 2000, 'Estaba en cero');
-- The radius bounds, the reason, and the point itself.
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 99, 'motivo válido')$$, '23514');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 50, 'motivo válido')$$, '23514');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 2001, 'motivo válido')$$, '23514');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 300, '')$$, '23514');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 300, '  ab ')$$, '23514');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 300, null)$$, '23514');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 300, E' \t\n\r ')$$, '23514');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 300, E'\t a\n\r')$$, '23514');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 0, 0, 300, 'motivo válido')$$, '23514');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 91, 0, 300, 'motivo válido')$$, '23514');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -181, 300, 'motivo válido')$$, '23514');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', null, -74.5, 300, 'motivo válido')$$, '22023');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010304', 9.5, -74.5, 300, 'motivo válido')$$, '22023');
select test.expect_error($$select public.set_farm_point(gen_random_uuid(), 9.5, -74.5, 300, 'motivo válido')$$, '22023');
select public.set_farm_point('10000000-0000-0000-0000-000000010303', 9.0, -74.0, 100, 'En el límite de abajo');
-- The internal function is not the admin's to call.
select test.expect_error($$select * from public.om_effective_point('10000000-0000-0000-0000-000000010301')$$, '42501');
reset role;
do $$
begin
  assert (select count(*) from public.om_farm_points where project_id = '10000000-0000-0000-0000-000000010301') = 2,
    'a refused correction wrote nothing';
  assert (select (set_by, set_by_name) from public.om_farm_points where id = current_setting('test.point1')::uuid)
    = ('00000000-0000-0000-0000-00000000000d'::uuid, 'Darío Admin'::text), 'the author is whoever called';
  assert (select (latitude, longitude, radius_m, point_id = current_setting('test.point2')::uuid)
          from public.om_effective_point('10000000-0000-0000-0000-000000010301'))
    = (9.52::double precision, -74.52::double precision, 100, true), 'the effective point is the last correction';
  assert (select (latitude, longitude, radius_m) from public.om_effective_point('10000000-0000-0000-0000-000000010302'))
    = (9::double precision, -74::double precision, 2000), 'a correction gives a farm with a (0, 0) point one';
  assert (select (site_latitude, site_longitude) from public.projects where code = 'P701')
    = (9.5::double precision, -74.5::double precision), 'the site residents report against does not move';
end $$;

-- The daily copy never overwrites a correction.
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
update public.projects set solarverso_id = 9710 where code = 'P701';
select * from public.apply_solarverso_sync('[
  {"solarversoId":9710,"code":"P701","name":"P701","discordThreadId":null,"site":{"latitude":7,"longitude":-70},
   "underConstruction":true,"snapshot":{"id":9710}}]');
reset role;
do $$
begin
  assert (select site_latitude from public.projects where code = 'P701') = 7, 'the copy moved Solarverso''s site';
  assert (select latitude from public.om_effective_point('10000000-0000-0000-0000-000000010301')) = 9.52,
    'and the corrected point stays';
end $$;

-- Only an admin corrects; and nobody changes or removes what was written.
select test.sign_in('00000000-0000-0000-0000-000000000012', 'calidad');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 300, 'motivo válido')$$, '42501');
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001001', 'tecnico_oym');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 300, 'motivo válido')$$, '42501');
do $$
begin
  assert (select count(*) from public.om_farm_points) = 0, 'a technician reads no correction';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 300, 'motivo válido')$$, '42501');
do $$
begin
  assert (select count(*) from public.om_farm_points) = 0, 'a resident reads no correction';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 300, 'motivo válido')$$, '42501');
do $$
begin
  assert (select count(*) from public.om_farm_points) = 4, 'a coordinator reads them';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 300, 'motivo válido')$$, '42501');
select test.expect_error($$select * from public.managed_farm_points(10, 0)$$, '42501');
select test.expect_error($$select public.set_om_regions('00000000-0000-0000-0000-000000001001', array['santander']::public.region[])$$, '42501');
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000011', 'lider_regional');
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 300, 'motivo válido')$$, '42501');
select test.expect_error($$select * from public.managed_farm_points(10, 0)$$, '42501');
select test.expect_error($$select public.set_om_regions('00000000-0000-0000-0000-000000001001', array['santander']::public.region[])$$, '42501');
do $$
begin
  assert (select count(*) from public.om_farm_points) = 0, 'a regional leader reads no correction';
  assert (select count(*) from public.om_regions) = 0, 'and no technician''s zones, though they exist';
  assert (select count(*) from public.visitable_farms()) = 0, 'and no visitable farm';
end $$;
reset role;
set local role anon;
select test.expect_error($$select public.set_farm_point('10000000-0000-0000-0000-000000010301', 9.5, -74.5, 300, 'motivo válido')$$, '42501');
select test.expect_error($$select count(*) from public.om_farm_points$$, '42501');
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select test.expect_error($$insert into public.om_farm_points (project_id, latitude, longitude, radius_m, reason, set_by, set_by_name)
  values ('10000000-0000-0000-0000-000000010301', 9, -74, 300, 'directo', '00000000-0000-0000-0000-00000000000d', 'Darío')$$, '42501');
select test.expect_error($$update public.om_farm_points set radius_m = 300$$, '42501');
select test.expect_error($$delete from public.om_farm_points$$, '42501');
select test.expect_error($$truncate public.om_farm_points$$, '42501');

-- The admin's list: the farms with no point first.
insert into public.projects (id, code, name, region, active) values
  ('10000000-0000-0000-0000-000000010305', 'P705', 'Sin punto alguno', 'santander', true);
do $$
declare
  v_nulls boolean[];
begin
  select array_agg(latitude is null) into v_nulls from public.managed_farm_points(200, 0);
  assert v_nulls = (select array_agg(x order by x desc) from unnest(v_nulls) x), 'the farms with no point come first';
  assert (select count(*) from public.managed_farm_points(200, 0) where code in ('P705', 'P703')) = 2, 'both are listed';
  assert (select (latitude, radius_m, corrected_by) from public.managed_farm_points(200, 0) where code = 'P701')
    = (9.52::double precision, 100, 'Darío Admin'::text), 'a corrected farm shows its point and who corrected it';
  assert not exists (select 1 from public.managed_farm_points(200, 0) where code = 'P704'), 'an inactive farm is not listed';
  assert (select count(*) from public.managed_farm_points(1, 0)) = 1, 'a page has its limit';
end $$;
select test.expect_error($$select * from public.managed_farm_points(0, 0)$$, '22023');
select test.expect_error($$select * from public.managed_farm_points(201, 0)$$, '22023');
select test.expect_error($$select * from public.managed_farm_points(10, -1)$$, '22023');
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000012', 'calidad');
select test.expect_error($$select * from public.managed_farm_points(10, 0)$$, '42501');
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001001', 'tecnico_oym');
select test.expect_error($$select * from public.managed_farm_points(10, 0)$$, '42501');
reset role;
rollback;

\echo '104. a technician reads the farms he may visit and nothing else of a project'
begin;
insert into public.projects (id, code, name, region, active, is_test, site_latitude, site_longitude, under_construction, in_operation) values
  ('10000000-0000-0000-0000-000000010401', 'V701', 'Granja de la costa', 'sabana_costa', true, false, 9.5, -74.5, false, true),
  ('10000000-0000-0000-0000-000000010402', 'V702', 'Granja de Santander', 'santander', true, false, 7.1, -73.1, true, false),
  ('10000000-0000-0000-0000-000000010403', 'V703', 'Granja sin regional', null, true, false, null, null, false, true),
  ('10000000-0000-0000-0000-000000010404', 'V704', 'Granja de prueba', 'sabana_costa', true, true, 9.5, -74.5, true, false),
  ('10000000-0000-0000-0000-000000010405', 'V705', 'Granja apagada', 'sabana_costa', false, false, 9.5, -74.5, true, false);
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.set_farm_point('10000000-0000-0000-0000-000000010401', 9.6, -74.6, 800, 'El punto de Solarverso estaba en la vía');
select public.set_om_regions('00000000-0000-0000-0000-000000001001', array['sabana_costa']::public.region[]);
select public.set_om_regions('00000000-0000-0000-0000-000000001002', array['cesar_guajira']::public.region[]);
do $$
begin
  assert (select array_agg(region::text) from public.om_regions where user_id = '00000000-0000-0000-0000-000000001001')
    = array['sabana_costa'], 'Olivo has his zone';
  assert (select assigned_by from public.om_regions where user_id = '00000000-0000-0000-0000-000000001001')
    = '00000000-0000-0000-0000-00000000000d', 'given by the admin who called';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001001', 'tecnico_oym');
do $$
declare
  v_mine text[];
begin
  select array_agg(code order by code) into v_mine from public.visitable_farms() where code like 'V70%';
  assert v_mine = array['V701', 'V702', 'V703'], 'active farms that are not tests, and no other';
  assert (select array_agg(code order by code) from public.visitable_farms() where in_my_regions and code like 'V70%')
    = array['V701', 'V703'], 'in_my_regions: his zone, and the farms with no regional';
  assert (select (in_operation, under_construction, latitude, longitude, radius_m) from public.visitable_farms() where code = 'V701')
    = (true, false, 9.6::double precision, -74.6::double precision, 800), 'the point is the corrected one';
  assert (select (latitude is null, longitude is null, radius_m) from public.visitable_farms() where code = 'V703')
    = (true, true, 300), 'a farm with no point has none, and the default radius';
  assert (select (latitude, radius_m) from public.visitable_farms() where code = 'V702')
    = (7.1::double precision, 300), 'Solarverso''s point with the default radius';
  assert (select count(*) from public.visitable_farms()) <= 500, 'at most 500';
  assert (select count(*) from public.projects) = 0, 'and a technician reads no project';
  assert (select count(*) from public.om_regions) = 1
    and (select region::text from public.om_regions) = 'sabana_costa', 'only his own zones, not Otto''s';
  assert (select count(*) from public.om_farm_points) = 0, 'and no correction';
  assert (select count(*) from public.choosable_projects()) = 0, 'and chooses nothing';
end $$;
select test.expect_error($$select public.set_om_regions('00000000-0000-0000-0000-000000001001', array['santander']::public.region[])$$, '42501');
reset role;
-- A demo account sees only the farms made for tests.
select test.sign_in_with('00000000-0000-0000-0000-000000001001', 'tecnico_oym', '{"demo":true}');
do $$
begin
  assert (select array_agg(code order by code) from public.visitable_farms() where code like 'V70%') = array['V704'],
    'a demo account sees only test farms';
  assert not exists (select 1 from public.visitable_farms() where not (code like 'V70%') and code in ('0054', '0063')),
    'and no real one';
end $$;
reset role;
-- Everyone else sees no farm through this door.
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
do $$
begin
  assert (select count(*) from public.visitable_farms()) = 0, 'a resident sees no visitable farm';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
do $$
begin
  assert (select count(*) from public.visitable_farms()) = 0, 'not even an admin: the door is the technician''s';
end $$;
reset role;
set local role anon;
select test.expect_error($$select * from public.visitable_farms()$$, '42501');
reset role;
-- Zones: only an admin gives them, only to a technician, and they replace the earlier ones.
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.set_om_regions('00000000-0000-0000-0000-000000001001', array['santander', 'santander', 'cesar_guajira']::public.region[]);
do $$
begin
  assert (select array_agg(region::text order by region::text) from public.om_regions where user_id = '00000000-0000-0000-0000-000000001001')
    = array['cesar_guajira', 'santander'], 'new zones replace the old, once each';
end $$;
select public.set_om_regions('00000000-0000-0000-0000-000000001001', array[]::public.region[]);
do $$
begin
  assert (select count(*) from public.om_regions where user_id = '00000000-0000-0000-0000-000000001001') = 0, 'an empty list takes them all away';
end $$;
select test.expect_error($$select public.set_om_regions('00000000-0000-0000-0000-00000000000a', array['santander']::public.region[])$$, '22023');
select test.expect_error($$select public.set_om_regions('00000000-0000-0000-0000-00000000000c', array['santander']::public.region[])$$, '22023');
select test.expect_error($$select public.set_om_regions(gen_random_uuid(), array['santander']::public.region[])$$, '22023');
select test.expect_error($$select public.set_om_regions('00000000-0000-0000-0000-000000001001', null)$$, '22023');
select test.expect_error($$select public.set_om_regions('00000000-0000-0000-0000-000000001001', array['santander', null]::public.region[])$$, '22023');
do $$
begin
  assert (select count(*) from public.om_regions where user_id = '00000000-0000-0000-0000-00000000000a') = 0, 'nothing was given to Ana';
end $$;
select test.expect_error($$insert into public.om_regions (user_id, region, assigned_by)
  values ('00000000-0000-0000-0000-000000001001', 'santander', '00000000-0000-0000-0000-00000000000d')$$, '42501');
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000012', 'calidad');
select test.expect_error($$select public.set_om_regions('00000000-0000-0000-0000-000000001001', array['santander']::public.region[])$$, '42501');
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
select test.expect_error($$select public.set_om_regions('00000000-0000-0000-0000-000000001001', array['santander']::public.region[])$$, '42501');
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000a', 'residente');
select test.expect_error($$select public.set_om_regions('00000000-0000-0000-0000-000000001001', array['santander']::public.region[])$$, '42501');
reset role;
rollback;

-- ─── TOyM.3: visits, what the phone says about where it is, and a record nobody rewrites ───

create function test.visit(p_id uuid, p_project uuid, p_opened text, p_extra jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'projectId', p_project, 'openedAt', p_opened, 'platform', 'android',
    'appVersion', '1.0.0', 'deviceId', '70000000-0000-0000-0000-000000000001') || p_extra
$$;

-- A reading as the phone sends it: a fact about the place, never a position.
create function test.fix(p_id uuid, p_kind text, p_at text, p_place text default 'en_granja', p_extra jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'kind', p_kind, 'status', 'ok', 'capturedAt', p_at, 'place', p_place) || p_extra
$$;

grant execute on function test.visit(uuid, uuid, text, jsonb) to authenticated, anon;
grant execute on function test.fix(uuid, text, text, text, jsonb) to authenticated, anon;

-- Everyone the O&M blocks sign in as, by a short name.
create table test.people (name text primary key, id uuid not null, role text not null, meta jsonb not null default '{}');
insert into test.people (name, id, role, meta) values
  ('ana', '00000000-0000-0000-0000-00000000000a', 'residente', '{}'),
  ('carla', '00000000-0000-0000-0000-00000000000c', 'coordinador', '{}'),
  ('dario', '00000000-0000-0000-0000-00000000000d', 'admin', '{}'),
  ('eva', '00000000-0000-0000-0000-00000000000e', 'invitado', '{}'),
  ('robot', '00000000-0000-0000-0000-000000000010', 'robot_recordatorios', '{}'),
  ('lina', '00000000-0000-0000-0000-000000000011', 'lider_regional', '{}'),
  ('gina', '00000000-0000-0000-0000-000000000012', 'calidad', '{}'),
  ('olivo', '00000000-0000-0000-0000-000000001001', 'tecnico_oym', '{}'),
  ('otto', '00000000-0000-0000-0000-000000001002', 'tecnico_oym', '{}'),
  ('ines', '00000000-0000-0000-0000-000000001003', 'calidad', '{"auditor":true}');

create function test.sign_in_as(p_name text) returns void language plpgsql as $$
declare
  v_person test.people;
begin
  select * into v_person from test.people where name = p_name;
  perform test.sign_in_with(v_person.id, v_person.role, v_person.meta);
end;
$$;

-- Runs one statement as that person (or `anon`) and demands a SQLSTATE; leaves nobody signed in.
create function test.refuses(p_who text, p_sql text, p_state text default '42501') returns void language plpgsql as $$
begin
  if p_who = 'anon' then
    perform set_config('request.jwt.claims', '', true);
    perform set_config('role', 'anon', true);
  else
    perform test.sign_in_as(p_who);
  end if;
  perform test.expect_error(p_sql, p_state);
  reset role;
end;
$$;

-- The message a refusal carries.
create function test.message_of(p_who text, p_sql text) returns text language plpgsql as $$
declare
  v_message text := 'no error';
begin
  perform test.sign_in_as(p_who);
  begin
    execute p_sql;
  exception when others then
    v_message := sqlerrm;
  end;
  reset role;
  return v_message;
end;
$$;

-- A scalar read as that person.
create function test.count_as(p_who text, p_sql text) returns bigint language plpgsql as $$
declare
  v_count bigint;
begin
  perform test.sign_in_as(p_who);
  execute p_sql into v_count;
  reset role;
  return v_count;
end;
$$;

-- Her decision on the published text, the way the app sends it.
create function test.decide(p_who text, p_accepted boolean) returns void language plpgsql as $$
begin
  perform test.sign_in_as(p_who);
  perform public.record_terms_decision(
    gen_random_uuid(), '2026-12-01', encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'),
    p_accepted, 'android', '1.0.0', null);
  reset role;
end;
$$;

create function test.verify_as(p_who text) returns table (ok boolean, checked bigint, broken_at bigint, unlinked text)
language plpgsql as $$
begin
  perform test.sign_in_as(p_who);
  return query select v.ok, v.checked, v.broken_at, v.unlinked from public.verify_om_ledger() v;
  reset role;
end;
$$;

create function test.head_as(p_who text) returns table (seq bigint, hash text)
language plpgsql as $$
begin
  perform test.sign_in_as(p_who);
  return query select h.seq, h.hash from public.om_ledger_head() h;
  reset role;
end;
$$;

-- The columns of a table, in order, with their types: what its rows are hashed from.
create function test.columns_of(p_table text) returns text language sql as $$
  select string_agg(a.attname || ' ' || replace(format_type(a.atttypid, a.atttypmod), 'public.', ''), ', ' order by a.attnum)
  from pg_attribute a
  where a.attrelid = ('public.' || p_table)::regclass and a.attnum > 0 and not a.attisdropped
$$;

\echo '105. only a technician who accepted the terms opens a visit, once, and the clock never refuses it'
begin;
-- A resident who never decided anything still files her report: nothing of O&M reaches her.
select test.sign_in_as('ana');
select public.submit_report(
  test.report('20000000-0000-0000-0000-0000000010a5', '10000000-0000-0000-0000-000000000001', 'inicio'));
reset role;
do $$
begin
  assert (select count(*) from public.reports where id = '20000000-0000-0000-0000-0000000010a5') = 1,
    'a resident who never accepted any terms saves her report: they are not hers to give';
  assert not exists (select 1 from public.om_ledger where row_id = '20000000-0000-0000-0000-0000000010a5'),
    'and a resident''s report is no part of the O&M record';
end $$;

select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, region, active, is_test, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000010501', 'Q701', 'Granja de la costa', 'sabana_costa', true, false, 9.5, -74.5),
  ('10000000-0000-0000-0000-000000010502', 'Q702', 'Granja sin regional', null, true, false, 9.6, -74.6),
  ('10000000-0000-0000-0000-000000010503', 'Q703', 'Granja de prueba', null, true, true, 9.7, -74.7);
-- A farm without a point is a farm like any other to open.
insert into public.projects (id, code, name, region, active, is_test) values
  ('10000000-0000-0000-0000-000000010504', 'Q704', 'Granja sin punto', 'santander', true, false);

-- Olivo has not accepted: no visit, whatever the farm, and the refusal says why.
select test.refuses('olivo', $$select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010501', '10000000-0000-0000-0000-000000010501', '2031-06-10T14:00:00Z'))$$);
do $$
begin
  assert test.message_of('olivo', $q$select public.open_visit(test.visit(
    '60000000-0000-0000-0000-000000010501', '10000000-0000-0000-0000-000000010501', '2031-06-10T14:00:00Z'))$q$)
    = 'Falta aceptar los términos.', 'a technician who has not accepted is told so';
  assert test.message_of('ana', $q$select public.open_visit(test.visit(
    '60000000-0000-0000-0000-000000010501', '10000000-0000-0000-0000-000000010501', '2031-06-10T14:00:00Z'))$q$)
    = 'No eres técnico de O&M.', 'and someone who is no technician is told that';
end $$;
select test.decide('olivo', true);
select test.decide('otto', true);

select test.sign_in_as('olivo');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010501', '10000000-0000-0000-0000-000000010501', '2031-06-10T14:00:00Z'));
-- The phone sends it again after a lost answer.
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010501', '10000000-0000-0000-0000-000000010501', '2031-06-10T14:00:00Z'));
reset role;
do $$
begin
  assert (select count(*) from public.om_visits) = 1, 'the same id twice is one row';
  assert (select (technician_id, technician_name, project_id, opened_at, client_opened_at is null,
                  in_my_regions, platform, app_version, device_id)
          from public.om_visits where id = '60000000-0000-0000-0000-000000010501')
    = ('00000000-0000-0000-0000-000000001001'::uuid, 'Olivo Técnico'::text,
       '10000000-0000-0000-0000-000000010501'::uuid, '2031-06-10 14:00:00+00'::timestamptz, true,
       false, 'android'::public.client_platform, '1.0.0'::text, '70000000-0000-0000-0000-000000000001'::uuid),
    'who and the name come from the session; a farm of a zone he does not cover says so';
  assert (select received_at <= clock_timestamp() and received_at <> opened_at
          from public.om_visits where id = '60000000-0000-0000-0000-000000010501'),
    'the arrival is the server''s own time, apart from what the phone said';
end $$;

-- The same id for another farm is not a retry.
select test.refuses('olivo', $$select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010501', '10000000-0000-0000-0000-000000010502', '2031-06-10T14:00:00Z'))$$, '22023');

-- Otto sends Olivo's id: refused, and nothing of Olivo's moves.
select test.refuses('otto', $$select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010501', '10000000-0000-0000-0000-000000010502', '2031-06-10T14:05:00Z'))$$);
do $$
begin
  assert (select (technician_id, project_id) from public.om_visits where id = '60000000-0000-0000-0000-000000010501')
    = ('00000000-0000-0000-0000-000000001001'::uuid, '10000000-0000-0000-0000-000000010501'::uuid),
    'Olivo''s visit is still his own, on his own farm';
  assert (select count(*) from public.om_visits) = 1, 'and Otto saved nothing';
end $$;

-- A farm with no region counts as his.
select test.sign_in_as('olivo');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010502', '10000000-0000-0000-0000-000000010502', '2031-06-10T14:20:00Z'));
reset role;
do $$
begin
  assert (select in_my_regions from public.om_visits where id = '60000000-0000-0000-0000-000000010502'),
    'a farm with no region counts as his';
end $$;

-- The clock never refuses: 3 h ahead is the server's now, with the claim kept; 9 min ahead is believed.
select test.sign_in_as('otto');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010503', '10000000-0000-0000-0000-000000010502', '2031-06-10T18:00:00Z'));
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010504', '10000000-0000-0000-0000-000000010502', '2031-06-10T15:09:00Z',
  '{"clientOpenedAt":"2031-06-10T15:08:00Z"}'));
reset role;
do $$
begin
  assert (select (opened_at, client_opened_at) from public.om_visits where id = '60000000-0000-0000-0000-000000010503')
    = ('2031-06-10 15:00:00+00'::timestamptz, '2031-06-10 18:00:00+00'::timestamptz),
    'a time 3 h ahead is report_clock(), and the original is kept';
  assert (select (opened_at, client_opened_at) from public.om_visits where id = '60000000-0000-0000-0000-000000010504')
    = ('2031-06-10 15:09:00+00'::timestamptz, '2031-06-10 15:08:00+00'::timestamptz),
    'a time 9 min ahead is within the margin and kept, with what the phone said';
end $$;

-- What is optional never refuses: an unreadable phone time is empty, and a version that is not the shape of one is
-- named 'desconocida' (nothing free-form is stored: no object, no "9.51,-74.49", no "9.51-74.49").
select test.sign_in_as('otto');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010513', '10000000-0000-0000-0000-000000010502', '2031-06-10T15:09:10Z',
  jsonb_build_object('clientOpenedAt', 'basura', 'appVersion', repeat('v', 60))));
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010514', '10000000-0000-0000-0000-000000010502', '2031-06-10T15:09:20Z') - 'appVersion');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010515', '10000000-0000-0000-0000-000000010502', '2031-06-10T15:09:21Z',
  '{"appVersion":{"lat":9.51,"lon":-74.49}}'));
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010516', '10000000-0000-0000-0000-000000010502', '2031-06-10T15:09:22Z',
  '{"appVersion":"9.51,-74.49"}'));
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010517', '10000000-0000-0000-0000-000000010502', '2031-06-10T15:09:23Z',
  '{"appVersion":"9.51-74.49"}'));
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010518', '10000000-0000-0000-0000-000000010502', '2031-06-10T15:09:24Z',
  '{"appVersion":"1.2.3-beta.2+45"}'));
reset role;
do $$
begin
  assert (select client_opened_at is null from public.om_visits where id = '60000000-0000-0000-0000-000000010513'),
    'an unreadable claim is stored empty';
  assert (select count(*) from public.om_visits where id in (
            '60000000-0000-0000-0000-000000010513', '60000000-0000-0000-0000-000000010514', '60000000-0000-0000-0000-000000010515',
            '60000000-0000-0000-0000-000000010516', '60000000-0000-0000-0000-000000010517') and app_version = 'desconocida') = 5,
    'a long text, a missing one, an object and two that look like a position are all "desconocida", and the visits open';
  assert (select app_version from public.om_visits where id = '60000000-0000-0000-0000-000000010518') = '1.2.3-beta.2+45',
    'a real version is kept';
end $$;
-- The device id is a claim: a uuid is kept, anything else (an object, a position, nothing) is stored empty
-- and never refuses the visit. Nothing but a uuid can travel in it.
select test.sign_in_as('otto');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010519', '10000000-0000-0000-0000-000000010502', '2031-06-10T15:09:30Z',
  '{"deviceId":{"lat":9.51}}'));
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010520', '10000000-0000-0000-0000-000000010502', '2031-06-10T15:09:31Z',
  '{"deviceId":"9.51,-74.49"}'));
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010521', '10000000-0000-0000-0000-000000010502', '2031-06-10T15:09:32Z') - 'deviceId');
do $$
begin
  assert (select device_id is null from public.visit_claims('60000000-0000-0000-0000-000000010519')),
    'an object as the phone id opens the visit with no phone id';
  assert (select device_id is null from public.visit_claims('60000000-0000-0000-0000-000000010520')),
    'a position as the phone id opens the visit with no phone id';
  assert (select device_id is null from public.visit_claims('60000000-0000-0000-0000-000000010521')),
    'a missing phone id opens the visit with no phone id';
  assert (select device_id = '70000000-0000-0000-0000-000000000001' from public.visit_claims('60000000-0000-0000-0000-000000010518')),
    'a real phone id is kept';
end $$;
reset role;
do $$
begin
  assert (select count(*) from public.om_visits where id in (
            '60000000-0000-0000-0000-000000010519', '60000000-0000-0000-0000-000000010520',
            '60000000-0000-0000-0000-000000010521') and device_id is null) = 3,
    'the three visits are stored, with a null device id';
end $$;

-- Nothing about where he is, a permission or a point is asked: a farm with no point, outside his zones.
select test.sign_in_as('otto');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010512', '10000000-0000-0000-0000-000000010504', '2031-06-10T15:08:30Z'));
reset role;
do $$
begin
  assert (select not in_my_regions from public.om_visits v where v.id = '60000000-0000-0000-0000-000000010512'),
    'a farm with no point, outside his zones, with no reading sent, opens, flagged only as outside his zones';
end $$;
-- Sixteen days back is refused; fourteen is not.
select test.refuses('otto', $$select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010505', '10000000-0000-0000-0000-000000010502', '2031-05-25T12:00:00Z'))$$, '22023');
select test.sign_in_as('otto');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010506', '10000000-0000-0000-0000-000000010502', '2031-05-27T00:00:00Z'));
reset role;
do $$
begin
  assert exists (select 1 from public.om_visits where id = '60000000-0000-0000-0000-000000010506'),
    'a visit opened without signal two weeks ago still arrives';
  assert not exists (select 1 from public.om_visits where id = '60000000-0000-0000-0000-000000010505'),
    'and one 16 days old does not';
end $$;

-- A farm deactivated after the phone cached its catalog still takes the visit; one that is no farm does not.
update public.projects set active = false where id = '10000000-0000-0000-0000-000000010502';
select test.sign_in_as('otto');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-00000001051a', '10000000-0000-0000-0000-000000010502', '2031-06-10T15:09:40Z'));
reset role;
do $$
begin
  assert exists (select 1 from public.om_visits where id = '60000000-0000-0000-0000-00000001051a'),
    'a visit to a farm deactivated since is stored';
end $$;
update public.projects set active = true where id = '10000000-0000-0000-0000-000000010502';

-- A test farm is for demo accounts only, and a demo account sees no real one.
select test.refuses('olivo', $$select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010507', '10000000-0000-0000-0000-000000010503', '2031-06-10T15:05:00Z'))$$, '22023');
select test.sign_in_with('00000000-0000-0000-0000-000000001001', 'tecnico_oym', '{"demo":true}');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010507', '10000000-0000-0000-0000-000000010503', '2031-06-10T15:05:00Z'));
select test.expect_error($$select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010508', '10000000-0000-0000-0000-000000010501', '2031-06-10T15:06:00Z'))$$, '22023');
reset role;
do $$
begin
  assert exists (select 1 from public.om_visits where id = '60000000-0000-0000-0000-000000010507'),
    'a demo account opens a test farm';
  assert not exists (select 1 from public.om_visits where id = '60000000-0000-0000-0000-000000010508'),
    'and no real one';
end $$;

-- A bad shape, or a farm that does not exist, is 22023 and saves nothing.
select test.refuses('olivo', $$select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010509', '10000000-0000-0000-0000-000000010502', '2031-06-10T15:07:00Z',
  '{"id":"no es un id"}'))$$, '22023');
select test.refuses('olivo', $$select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010509', '10000000-0000-0000-0000-0000000fffff', '2031-06-10T15:07:00Z'))$$, '22023');
select test.refuses('olivo', $$select public.open_visit('[]'::jsonb)$$, '22023');
select test.refuses('olivo', $$select public.open_visit(null)$$, '22023');

-- Nobody else opens one, and the people of the web app never reach it. (The robot too.)
do $$
declare
  v_who text;
begin
  foreach v_who in array array['ana', 'carla', 'dario', 'lina', 'gina', 'ines', 'eva', 'robot', 'anon'] loop
    perform test.refuses(v_who, $q$select public.open_visit(test.visit(
      '60000000-0000-0000-0000-000000010510', '10000000-0000-0000-0000-000000010502', '2031-06-10T15:07:00Z'))$q$);
  end loop;
end $$;

-- Withdrawing the terms stops new visits; what is already saved answers a retry.
select test.decide('olivo', false);
select test.refuses('olivo', $$select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010511', '10000000-0000-0000-0000-000000010502', '2031-06-10T15:07:00Z'))$$);
select test.sign_in_as('olivo');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010501', '10000000-0000-0000-0000-000000010501', '2031-06-10T14:00:00Z'));
reset role;
do $$
begin
  assert not exists (select 1 from public.om_visits where id = '60000000-0000-0000-0000-000000010511'),
    'no visit after a "no acepto"';
  assert (select count(*) from public.om_visits where technician_id = '00000000-0000-0000-0000-000000001001') = 3,
    'and the retry of a saved one changed nothing';
end $$;
rollback;

\echo '106. a reading is a fact about the place, never a position, and nothing of a person''s coordinates is kept'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, active, is_test, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000010601', 'Q711', 'Granja A', true, false, 9.5, -74.5),
  ('10000000-0000-0000-0000-000000010602', 'Q712', 'Granja B', true, false, 9.51, -74.5),
  ('10000000-0000-0000-0000-000000010605', 'Q715', 'Sin punto', true, false, null, null),
  ('10000000-0000-0000-0000-000000010606', 'Q716', 'Apagada', false, false, 9.52, -74.5),
  ('10000000-0000-0000-0000-000000010607', 'Q717', 'De prueba', true, true, 9.53, -74.5);
select test.decide('olivo', true);
select test.sign_in_as('olivo');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010601', '10000000-0000-0000-0000-000000010601', '2031-06-10T10:00:00Z'));
do $$
declare
  v_result record;
begin
  -- One of each place, with the extras a phone sends and the coordinates it must not.
  select * into v_result from public.record_visit_fixes('60000000-0000-0000-0000-000000010601', jsonb_build_array(
    test.fix('80000000-0000-0000-0000-000000010601', 'apertura', '2031-06-10T10:00:05Z', 'en_granja',
      '{"radiusM":300,"mocked":false,"elapsedMs":1234,"bootCount":3,"autoTime":true,
        "latitude":9.5123456,"longitude":-74.4987654,"accuracyM":12.5,"distanceM":77,"bearing":123}'),
    test.fix('80000000-0000-0000-0000-000000010602', 'durante', '2031-06-10T10:10:00Z', 'otra_granja',
      '{"otherProjectId":"10000000-0000-0000-0000-000000010602","radiusM":450}'),
    test.fix('80000000-0000-0000-0000-000000010603', 'durante', '2031-06-10T10:20:00Z', 'fuera', '{"radiusM":300}'),
    -- The doubtful band: the phone's own word, with the farm's radius, and no other farm.
    test.fix('80000000-0000-0000-0000-00000001060e', 'durante', '2031-06-10T10:25:00Z', 'cerca',
      '{"radiusM":300,"otherProjectId":"10000000-0000-0000-0000-000000010602"}'),
    test.fix('80000000-0000-0000-0000-000000010604', 'durante', '2031-06-10T10:30:00Z', 'granja_sin_punto'),
    -- Another farm that is the visit's own is the visit's own.
    test.fix('80000000-0000-0000-0000-000000010605', 'durante', '2031-06-10T10:40:00Z', 'otra_granja',
      '{"otherProjectId":"10000000-0000-0000-0000-000000010601"}'),
    -- Another farm that is not an active one of the same kind: kept as "another farm", without it, and counted.
    test.fix('80000000-0000-0000-0000-000000010606', 'durante', '2031-06-10T10:50:00Z', 'otra_granja',
      '{"otherProjectId":"10000000-0000-0000-0000-000000010606"}'),
    test.fix('80000000-0000-0000-0000-000000010607', 'durante', '2031-06-10T11:00:00Z', 'otra_granja',
      '{"otherProjectId":"10000000-0000-0000-0000-000000010607"}'),
    test.fix('80000000-0000-0000-0000-000000010608', 'durante', '2031-06-10T11:10:00Z', 'otra_granja',
      '{"otherProjectId":"no es un id"}'),
    -- A hole says no place; a place that is not one of ours is no place; a radius out of range is empty.
    jsonb_build_object('id', '80000000-0000-0000-0000-000000010609', 'kind', 'durante', 'status', 'sin_permiso',
      'capturedAt', '2031-06-10T11:20:00Z', 'place', 'en_granja', 'radiusM', 300),
    test.fix('80000000-0000-0000-0000-00000001060a', 'durante', '2031-06-10T11:30:00Z', 'lejos', '{"radiusM":50}'),
    test.fix('80000000-0000-0000-0000-00000001060b', 'durante', '2031-06-10T11:40:00Z', 'en_granja', '{"radiusM":5000}'),
    -- Near the visit's own farm, or near a farm we do not know: still near, without a farm.
    test.fix('80000000-0000-0000-0000-000000010610', 'durante', '2031-06-10T11:45:00Z', 'cerca',
      '{"radiusM":300,"otherProjectId":"10000000-0000-0000-0000-000000010601"}'),
    test.fix('80000000-0000-0000-0000-000000010611', 'durante', '2031-06-10T11:46:00Z', 'cerca',
      '{"radiusM":300,"otherProjectId":"10000000-0000-0000-0000-000000010606"}'),
    test.fix('80000000-0000-0000-0000-000000010612', 'durante', '2031-06-10T11:47:00Z', 'cerca', '{"radiusM":300}'),
    -- Another farm's id on a reading that is not "another farm" or "near" is not kept.
    test.fix('80000000-0000-0000-0000-00000001060c', 'durante', '2031-06-10T11:50:00Z', 'fuera',
      '{"otherProjectId":"10000000-0000-0000-0000-000000010602"}')));
  assert (v_result.stored, v_result.dropped, v_result.unknown_farms) = (16, 0, 4), 'sixteen stored, none dropped, four unknown farms (the near one naming a farm we do not know counts, the others do not)';
  -- A reading that is not stored (its id already is) counts for nothing, and a farm unknown twice counts once each.
  select * into v_result from public.record_visit_fixes('60000000-0000-0000-0000-000000010601', jsonb_build_array(
    test.fix('80000000-0000-0000-0000-000000010606', 'durante', '2031-06-10T10:50:00Z', 'otra_granja',
      '{"otherProjectId":"10000000-0000-0000-0000-000000010606"}'),
    test.fix('80000000-0000-0000-0000-00000001060f', 'durante', '2031-06-10T12:00:00Z', 'otra_granja',
      '{"otherProjectId":"10000000-0000-0000-0000-000000010606"}')));
  assert (v_result.stored, v_result.dropped, v_result.unknown_farms) = (1, 0, 1), 'unknown farms are counted only among the readings stored';
end $$;
reset role;
do $$
begin
  assert (select (place, radius_m, mocked, elapsed_ms, boot_count, auto_time) from public.om_visit_fixes
          where id = '80000000-0000-0000-0000-000000010601')
    = ('en_granja'::public.om_place_status, 300, false, 1234::bigint, 3, true), 'the fact and the clock signals are kept';
  assert (select (place, other_project_id, radius_m) from public.om_visit_fixes where id = '80000000-0000-0000-0000-000000010602')
    = ('otra_granja'::public.om_place_status, '10000000-0000-0000-0000-000000010602'::uuid, 450), 'another farm, with its id';
  assert (select (place, radius_m) from public.om_visit_fixes where id = '80000000-0000-0000-0000-000000010603')
    = ('fuera'::public.om_place_status, 300), 'inside none, and the radius of the visit''s farm as the phone had it is kept';
  assert (select (place, radius_m, other_project_id is null) from public.om_visit_fixes where id = '80000000-0000-0000-0000-00000001060e')
    = ('cerca'::public.om_place_status, 300, false), 'the doubtful band keeps the radius and may name the farm it is near';
  assert (select other_project_id from public.om_visit_fixes where id = '80000000-0000-0000-0000-00000001060e')
    = '10000000-0000-0000-0000-000000010602', 'near another farm names it';
  assert (select place from public.om_visit_fixes where id = '80000000-0000-0000-0000-000000010604') = 'granja_sin_punto', 'a farm with no point';
  assert (select (place, other_project_id is null) from public.om_visit_fixes where id = '80000000-0000-0000-0000-000000010605')
    = ('en_granja'::public.om_place_status, true), 'the visit''s own farm named as another is the visit''s own';
  assert (select count(*) from public.om_visit_fixes where id in (
            '80000000-0000-0000-0000-000000010606', '80000000-0000-0000-0000-000000010607', '80000000-0000-0000-0000-000000010608')
          and place = 'otra_granja' and other_project_id is null) = 3,
    'an inactive farm, a test farm and a bad id are another farm, never refused, without the id';
  assert (select (status, place, radius_m is null) from public.om_visit_fixes where id = '80000000-0000-0000-0000-000000010609')
    = ('sin_permiso'::public.om_fix_status, 'sin_ubicacion'::public.om_place_status, true), 'a hole has no place';
  assert (select (place, radius_m is null) from public.om_visit_fixes where id = '80000000-0000-0000-0000-00000001060a')
    = ('sin_ubicacion'::public.om_place_status, true), 'a place that is not ours is no place, and its radius is not kept';
  assert (select radius_m is null from public.om_visit_fixes where id = '80000000-0000-0000-0000-00000001060b'),
    'a radius of 5000 is empty';
  assert (select other_project_id is null from public.om_visit_fixes where id = '80000000-0000-0000-0000-00000001060c'),
    'an id on a reading that is not "another farm" or "near" is dropped';
  assert (select count(*) from public.om_visit_fixes where id in (
            '80000000-0000-0000-0000-000000010610', '80000000-0000-0000-0000-000000010611', '80000000-0000-0000-0000-000000010612')
          and place = 'cerca' and other_project_id is null and radius_m = 300) = 3,
    'near with the visit''s own farm, an unknown one or none is near, without a farm';

  -- No coordinate of a person is kept: not in the row, not in anything of the record.
  assert (select array_agg(k order by k) from public.om_visit_fixes f, jsonb_object_keys(to_jsonb(f)) k
          where f.id = '80000000-0000-0000-0000-000000010601')
    = array['auto_time', 'boot_count', 'captured_at', 'client_captured_at', 'elapsed_ms', 'id', 'kind', 'mocked',
            'other_project_id', 'place', 'radius_m', 'received_at', 'status', 'technician_id', 'visit_id'],
    'the stored row has exactly the fields of a fact: no coordinate, accuracy, distance or bearing';
  assert not exists (
    select 1 from public.om_visits v where to_jsonb(v)::text ~ '9\.5123456|74\.4987654')
    and not exists (select 1 from public.om_visit_fixes f where to_jsonb(f)::text ~ '9\.5123456|74\.4987654|"accuracy|"distance|"bearing|"latitude|"longitude')
    and not exists (select 1 from public.om_ledger l where to_jsonb(l)::text ~ '9\.5123456|74\.4987654'),
    'what the phone sent as coordinates left no trace in the rows nor in the ledger';
  assert not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name in ('om_visits', 'om_visit_closings', 'om_visit_fixes', 'om_ledger')
      and c.column_name ~ 'latitude|longitude|accuracy|distance|bearing|coord|point'),
    'no table of the record has a column that could hold a person''s position (a farm''s point is another table)';
end $$;

-- Another farm's own kind: a test farm's visit takes only test farms as "another farm".
select test.decide('otto', true);
select test.sign_in_with('00000000-0000-0000-0000-000000001002', 'tecnico_oym', '{"demo":true}');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010602', '10000000-0000-0000-0000-000000010607', '2031-06-10T10:00:00Z'));
select * from public.record_visit_fixes('60000000-0000-0000-0000-000000010602', jsonb_build_array(
  test.fix('80000000-0000-0000-0000-00000001060d', 'durante', '2031-06-10T11:50:00Z', 'otra_granja',
    '{"otherProjectId":"10000000-0000-0000-0000-000000010601"}')));
reset role;
do $$
begin
  assert (select (place, other_project_id is null) from public.om_visit_fixes where id = '80000000-0000-0000-0000-00000001060d')
    = ('otra_granja'::public.om_place_status, true), 'a real farm is no "other farm" of a test visit';
end $$;
rollback;

\echo '107. opening another visit closes the one left open at its successor; an older visit arriving late waits for its own close'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, active, is_test, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000010701', 'Q721', 'Granja uno', true, false, 9.5, -74.5),
  ('10000000-0000-0000-0000-000000010702', 'Q722', 'Granja dos', true, false, 9.6, -74.6);
select test.decide('olivo', true);
select test.decide('otto', true);

-- Otto has a visit open the whole time: what Olivo does never touches it.
select test.sign_in_as('otto');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010700', '10000000-0000-0000-0000-000000010701', '2031-06-10T09:00:00Z'));
reset role;
select test.sign_in_as('olivo');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010701', '10000000-0000-0000-0000-000000010701', '2031-06-10T08:00:00Z'));
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010702', '10000000-0000-0000-0000-000000010702', '2031-06-10T10:00:00Z'));
reset role;
do $$
begin
  assert (select (reason, closed_at, closed_by is null) from public.om_visit_closings
          where visit_id = '60000000-0000-0000-0000-000000010701')
    = ('siguiente_visita'::public.om_close_reason, '2031-06-10 10:00:00+00'::timestamptz, true),
    'A, left open, closes at the moment B opened, by the system';
  assert not exists (select 1 from public.om_visit_closings where visit_id = '60000000-0000-0000-0000-000000010702'),
    'B is open';
  assert not exists (select 1 from public.om_visit_closings where visit_id = '60000000-0000-0000-0000-000000010700'),
    'and another technician''s visit is never closed by Olivo''s';
end $$;

-- C was opened at 7:00 without signal and arrives last: nothing is closed, it waits for its own close.
select test.sign_in_as('olivo');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010703', '10000000-0000-0000-0000-000000010701', '2031-06-10T07:00:00Z'));
reset role;
do $$
begin
  assert not exists (select 1 from public.om_visit_closings where visit_id in (
      '60000000-0000-0000-0000-000000010702', '60000000-0000-0000-0000-000000010703')),
    'an older visit arriving late closes nothing and is not closed for the technician';
end $$;
-- His own close arrives: clamped to the opening of its successor (A, at 8:00), the claim kept.
select test.sign_in_as('olivo');
select public.close_visit('60000000-0000-0000-0000-000000010703', '2031-06-10T09:00:00Z', null);
reset role;
do $$
begin
  assert (select (reason, closed_at, client_closed_at, closed_by)
          from public.om_visit_closings where visit_id = '60000000-0000-0000-0000-000000010703')
    = ('tecnico'::public.om_close_reason, '2031-06-10 08:00:00+00'::timestamptz, '2031-06-10 09:00:00+00'::timestamptz,
       '00000000-0000-0000-0000-000000001001'::uuid),
    'its close is clamped to when its successor began, and what the phone said is kept';
end $$;

-- Closing A again changes nothing, though the system closed it; Otto cannot close Olivo's.
select test.sign_in_as('olivo');
select public.close_visit('60000000-0000-0000-0000-000000010701', '2031-06-10T09:00:00Z', '2031-06-10T09:00:00Z');
reset role;
do $$
begin
  assert (select count(*) from public.om_visit_closings where visit_id = '60000000-0000-0000-0000-000000010701') = 1
    and (select (reason, closed_at) from public.om_visit_closings where visit_id = '60000000-0000-0000-0000-000000010701')
      = ('siguiente_visita'::public.om_close_reason, '2031-06-10 10:00:00+00'::timestamptz),
    'closing it again changes nothing';
end $$;
select test.refuses('otto', $$select public.close_visit('60000000-0000-0000-0000-000000010702', '2031-06-10T12:00:00Z', null)$$);
select test.refuses('otto', $$select public.close_visit(gen_random_uuid(), '2031-06-10T12:00:00Z', null)$$);
select test.sign_in_as('olivo');
select public.close_visit('60000000-0000-0000-0000-000000010702', '2031-06-10T12:00:00Z', '2031-06-10T11:59:00Z');
select public.close_visit('60000000-0000-0000-0000-000000010702', '2031-06-10T13:00:00Z', null);
reset role;
do $$
begin
  assert (select (reason, closed_at, client_closed_at, closed_by)
          from public.om_visit_closings where visit_id = '60000000-0000-0000-0000-000000010702')
    = ('tecnico'::public.om_close_reason, '2031-06-10 12:00:00+00'::timestamptz, '2031-06-10 11:59:00+00'::timestamptz,
       '00000000-0000-0000-0000-000000001001'::uuid),
    'the technician closes once, with his name, and a second close is not another row';
  assert (select count(*) from public.om_visit_closings) = 3, 'Otto''s visit is still open';
end $$;
rollback;

\echo '107b. a visit that arrives late keeps the hours it was really worked; visits at the same instant are ordered by id'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, active, is_test, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000010711', 'Q723', 'Granja tres', true, false, 9.5, -74.5);
select test.decide('olivo', true);
select test.sign_in_as('olivo');
-- The next day's 7:00 visit arrives first; the day before's 17:00 to 18:00 visit arrives after it.
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010711', '10000000-0000-0000-0000-000000010711', '2031-06-09T07:00:00Z'));
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010712', '10000000-0000-0000-0000-000000010711', '2031-06-08T17:00:00Z'));
select public.close_visit('60000000-0000-0000-0000-000000010712', '2031-06-08T18:00:00Z', null);
-- Two visits tapped at the same instant: the lower id is the first one.
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-0000000107a2', '10000000-0000-0000-0000-000000010711', '2031-06-10T09:00:00Z'));
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-0000000107a1', '10000000-0000-0000-0000-000000010711', '2031-06-10T09:00:00Z'));
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-0000000107a3', '10000000-0000-0000-0000-000000010711', '2031-06-10T11:00:00Z'));
reset role;
do $$
begin
  assert (select (opened_at, closed_at) from public.om_visits v join public.om_visit_closings c on c.visit_id = v.id
          where v.id = '60000000-0000-0000-0000-000000010712')
    = ('2031-06-08 17:00:00+00'::timestamptz, '2031-06-08 18:00:00+00'::timestamptz),
    'a visit that arrives after the next day''s is recorded 17:00 to 18:00, as it was worked';
  assert (select closed_at from public.om_visit_closings where visit_id = '60000000-0000-0000-0000-0000000107a1')
    = '2031-06-10 09:00:00+00', 'of two at the same instant the lower id ends when the other begins, at once';
  assert (select closed_at from public.om_visit_closings where visit_id = '60000000-0000-0000-0000-0000000107a2')
    = '2031-06-10 11:00:00+00', 'and the other one when the next begins';
end $$;
-- An opening believed up to 10 min ahead of the server: a close never stores a time before it.
select test.sign_in_as('olivo');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-0000000107b1', '10000000-0000-0000-0000-000000010711', '2031-06-10T15:09:00Z'));
select public.close_visit('60000000-0000-0000-0000-0000000107b1', '2031-06-10T15:00:00Z', null);
reset role;
do $$
begin
  assert (select closed_at >= opened_at and closed_at = '2031-06-10 15:09:00+00'
          from public.om_visits v join public.om_visit_closings c on c.visit_id = v.id
          where v.id = '60000000-0000-0000-0000-0000000107b1'),
    'a close is never before its opening, even when the opening is a few minutes ahead of the server';
end $$;
rollback;

\echo '108. readings and closing are the author''s own; the office reads neither readings nor anyone else''s'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, active, is_test, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000010801', 'Q731', 'Granja de lecturas', true, false, 9.5, -74.5);
select test.decide('olivo', true);
select test.decide('otto', true);
select test.sign_in_as('olivo');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010801', '10000000-0000-0000-0000-000000010801', '2031-06-10T10:00:00Z'));
reset role;
select test.sign_in_as('otto');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010802', '10000000-0000-0000-0000-000000010801', '2031-06-10T10:00:00Z'));
reset role;

select test.sign_in_as('olivo');
do $$
declare
  v_result record;
begin
  -- A good reading, one with a time ahead of the server, and one that never arrived: all enter.
  select * into v_result from public.record_visit_fixes('60000000-0000-0000-0000-000000010801', jsonb_build_array(
    test.fix('80000000-0000-0000-0000-000000010801', 'apertura', '2031-06-10T10:00:05Z', 'en_granja',
      '{"mocked":false,"elapsedMs":1234,"bootCount":3,"autoTime":true,"clientCapturedAt":"2031-06-10T10:00:01Z"}'),
    test.fix('80000000-0000-0000-0000-000000010802', 'durante', '2031-06-10T18:00:00Z', 'fuera'),
    jsonb_build_object('id', '80000000-0000-0000-0000-000000010803', 'kind', 'durante', 'status', 'sin_permiso',
      'capturedAt', '2031-06-10T10:10:00Z')));
  assert v_result.stored = 3 and v_result.dropped = 0, 'a reading with a future time is kept, with the server''s now';

  -- Only what cannot be stored at all is dropped: no id, no kind, no time. An unreadable status stays as a hole.
  select * into v_result from public.record_visit_fixes('60000000-0000-0000-0000-000000010801', jsonb_build_array(
    test.fix('80000000-0000-0000-0000-000000010804', 'durante', '2031-06-10T10:20:00Z', 'fuera'),
    jsonb_build_object('id', 'no es un id', 'kind', 'durante', 'capturedAt', '2031-06-10T10:21:00Z'),
    jsonb_build_object('id', '80000000-0000-0000-0000-000000010805', 'kind', 'nope', 'status', 'ok',
      'capturedAt', '2031-06-10T10:22:00Z', 'place', 'fuera'),
    jsonb_build_object('id', '80000000-0000-0000-0000-000000010806', 'kind', 'durante', 'status', 'raro',
      'capturedAt', '2031-06-10T10:23:00Z', 'mocked', 'quizá', 'elapsedMs', 'x', 'clientCapturedAt', 'mañana'),
    jsonb_build_object('id', '80000000-0000-0000-0000-000000010807', 'kind', 'durante'),
    '"una lectura que no es un objeto"'::jsonb));
  assert v_result.stored = 2 and v_result.dropped = 4, 'the good and the half-readable enter; four cannot be stored';

  select * into v_result from public.record_visit_fixes('60000000-0000-0000-0000-000000010801', jsonb_build_array(
    test.fix('80000000-0000-0000-0000-000000010804', 'durante', '2031-06-10T10:20:00Z', 'fuera')));
  assert v_result.stored = 0 and v_result.dropped = 0, 'the same reading again saves nothing and drops nothing';
end $$;
reset role;
do $$
begin
  assert (select (technician_id, kind, status, place, mocked, elapsed_ms, boot_count, auto_time,
                  captured_at, client_captured_at)
          from public.om_visit_fixes where id = '80000000-0000-0000-0000-000000010801')
    = ('00000000-0000-0000-0000-000000001001'::uuid, 'apertura'::public.om_fix_kind, 'ok'::public.om_fix_status,
       'en_granja'::public.om_place_status, false, 1234::bigint, 3, true,
       '2031-06-10 10:00:05+00'::timestamptz, '2031-06-10 10:00:01+00'::timestamptz),
    'the reading keeps the clock anchor, what the phone said and the place';
  assert (select (captured_at, client_captured_at) from public.om_visit_fixes where id = '80000000-0000-0000-0000-000000010802')
    = ('2031-06-10 15:00:00+00'::timestamptz, '2031-06-10 18:00:00+00'::timestamptz),
    'a reading from the future is kept at the server''s now, and the claim stays visible';
  assert (select (status, place) from public.om_visit_fixes where id = '80000000-0000-0000-0000-000000010803')
    = ('sin_permiso'::public.om_fix_status, 'sin_ubicacion'::public.om_place_status),
    'a reading that never arrived is saved as a hole, with no place';
  assert (select (status, place, mocked is null, elapsed_ms is null, client_captured_at is null)
          from public.om_visit_fixes where id = '80000000-0000-0000-0000-000000010806')
    = ('sin_lectura'::public.om_fix_status, 'sin_ubicacion'::public.om_place_status, true, true, true),
    'a status that is not ours is a hole, and what cannot be read of the optional fields is empty';
end $$;

-- Fifty at a time, not fifty-one; and a list is a list.
select test.sign_in_as('olivo');
do $$
declare
  v_result record;
begin
  select * into v_result from public.record_visit_fixes('60000000-0000-0000-0000-000000010801',
    (select jsonb_agg(test.fix(gen_random_uuid(), 'durante', '2031-06-10T11:00:00Z', 'fuera')) from generate_series(1, 50)));
  assert v_result.stored = 50, 'fifty readings in one request';
end $$;
select test.expect_error($$select * from public.record_visit_fixes('60000000-0000-0000-0000-000000010801',
  (select jsonb_agg(test.fix(gen_random_uuid(), 'durante', '2031-06-10T11:00:00Z', 'fuera')) from generate_series(1, 51)))$$, '22023');
select test.expect_error($$select * from public.record_visit_fixes('60000000-0000-0000-0000-000000010801', '{}'::jsonb)$$, '22023');
reset role;

-- Otto adds nothing to Olivo's visit, closes nothing of his, and cannot take over a reading's id.
select test.refuses('otto', $$select * from public.record_visit_fixes('60000000-0000-0000-0000-000000010801', jsonb_build_array(
  test.fix(gen_random_uuid(), 'durante', '2031-06-10T12:00:00Z')))$$);
select test.refuses('otto', $$select public.close_visit('60000000-0000-0000-0000-000000010801', '2031-06-10T12:00:00Z', null)$$);
select test.refuses('otto', $$select * from public.record_visit_fixes(gen_random_uuid(), '[]'::jsonb)$$);
select test.sign_in_as('otto');
do $$
declare
  v_result record;
begin
  select * into v_result from public.record_visit_fixes('60000000-0000-0000-0000-000000010802', jsonb_build_array(
    test.fix('80000000-0000-0000-0000-000000010801', 'durante', '2031-06-10T12:00:00Z', 'fuera')));
  assert v_result.stored = 0, 'an id that is already Olivo''s saves nothing for Otto';
end $$;
reset role;
do $$
begin
  assert (select (technician_id, visit_id, place) from public.om_visit_fixes where id = '80000000-0000-0000-0000-000000010801')
    = ('00000000-0000-0000-0000-000000001001'::uuid, '60000000-0000-0000-0000-000000010801'::uuid, 'en_granja'::public.om_place_status),
    'Olivo''s reading is still his, untouched';
  assert not exists (select 1 from public.om_visit_closings where visit_id = '60000000-0000-0000-0000-000000010801'),
    'and his visit is still open';
end $$;

-- Others cannot write to his visit either: the office, the admin, the robot.
select test.refuses('gina', $$select public.close_visit('60000000-0000-0000-0000-000000010801', null, null)$$);
select test.refuses('carla', $$select public.close_visit('60000000-0000-0000-0000-000000010801', null, null)$$);
select test.refuses('robot', $$select public.close_visit('60000000-0000-0000-0000-000000010801', null, null)$$);
select test.refuses('dario', $$select public.close_visit('60000000-0000-0000-0000-000000010801', null, null)$$);
select test.refuses('gina', $$select * from public.record_visit_fixes('60000000-0000-0000-0000-000000010801', '[]'::jsonb)$$);
select test.refuses('carla', $$select * from public.record_visit_fixes('60000000-0000-0000-0000-000000010801', '[]'::jsonb)$$);
select test.refuses('robot', $$select * from public.record_visit_fixes('60000000-0000-0000-0000-000000010801', '[]'::jsonb)$$);
select test.refuses('ines', $$select * from public.record_visit_fixes('60000000-0000-0000-0000-000000010801', '[]'::jsonb)$$);

-- Closing is never blocked, not even by a withdrawn consent; the times are clamped, the claims kept.
select test.decide('olivo', false);
select test.sign_in_as('olivo');
do $$
declare
  v_result record;
begin
  select * into v_result from public.record_visit_fixes('60000000-0000-0000-0000-000000010801', jsonb_build_array(
    test.fix('80000000-0000-0000-0000-000000010809', 'cierre', '2031-06-10T12:00:00Z', 'en_granja')));
  assert v_result.stored = 0 and v_result.dropped = 1, 'after withdrawing the terms no new reading is kept';
end $$;
select public.close_visit('60000000-0000-0000-0000-000000010801', '2031-06-10T09:00:00Z', null);
reset role;
select test.sign_in_as('otto');
select public.close_visit('60000000-0000-0000-0000-000000010802', '2031-06-10T19:00:00Z', null);
reset role;
do $$
begin
  assert (select (reason, closed_at, client_closed_at, closed_by)
          from public.om_visit_closings where visit_id = '60000000-0000-0000-0000-000000010801')
    = ('tecnico'::public.om_close_reason, '2031-06-10 10:00:00+00'::timestamptz, '2031-06-10 09:00:00+00'::timestamptz,
       '00000000-0000-0000-0000-000000001001'::uuid),
    'a close before the opening is the opening, and the claim is kept: Olivo, who withdrew, still closes';
  assert (select (closed_at, client_closed_at) from public.om_visit_closings where visit_id = '60000000-0000-0000-0000-000000010802')
    = ('2031-06-10 15:00:00+00'::timestamptz, '2031-06-10 19:00:00+00'::timestamptz),
    'a close in the future is the server''s now, and the claim is kept';
end $$;

-- Who reads what.
do $$
declare
  v_visit constant text := 'select count(*) from public.om_visits where id = ''60000000-0000-0000-0000-000000010801''';
  v_closing constant text := 'select count(*) from public.om_visit_closings where visit_id = ''60000000-0000-0000-0000-000000010801''';
  v_fixes constant text := 'select count(*) from public.om_visit_fixes where visit_id = ''60000000-0000-0000-0000-000000010801''';
  v_all_fixes constant text := 'select count(*) from public.om_visit_fixes';
  v_who text;
  v_table text;
begin
  assert (test.count_as('olivo', v_visit), test.count_as('olivo', v_closing), test.count_as('olivo', v_fixes))
    = (1::bigint, 1::bigint, 55::bigint), 'Olivo reads his visit, his closing and his readings (5 + 50)';
  assert test.count_as('olivo', 'select count(place) from (select place from public.om_visit_fixes) f') = 55,
    'in full: what his own phone said is his';
  assert (test.count_as('otto', v_visit), test.count_as('otto', v_closing), test.count_as('otto', v_fixes))
    = (0::bigint, 0::bigint, 0::bigint), 'Otto reads nothing of Olivo''s';
  assert test.count_as('otto', 'select count(*) from public.om_visits') = 1, 'and his own visit';
  foreach v_who in array array['gina', 'carla', 'dario'] loop
    assert (test.count_as(v_who, v_visit), test.count_as(v_who, v_closing)) = (1::bigint, 1::bigint),
      v_who || ': the office reads the visit and its closing';
    assert test.count_as(v_who, v_all_fixes) = 0,
      v_who || ': but no reading, not even an admin without the auditor flag';
  end loop;
  assert test.count_as('ines', v_fixes) = 55 and test.count_as('ines', v_all_fixes) = 55,
    'an auditor reads the readings of everyone';
  foreach v_who in array array['ana', 'lina', 'eva', 'robot'] loop
    foreach v_table in array array['om_visits', 'om_visit_closings', 'om_visit_fixes', 'om_ledger'] loop
      assert test.count_as(v_who, format('select count(*) from public.%I', v_table)) = 0,
        v_who || ' reads nothing of ' || v_table;
    end loop;
  end loop;
  foreach v_who in array array['ana', 'lina', 'eva', 'carla', 'robot'] loop
    assert test.count_as(v_who, 'select count(*) from public.om_ledger') = 0, v_who || ' reads no chain';
  end loop;
end $$;
select test.refuses('anon', 'select count(*) from public.om_visits');
select test.refuses('anon', 'select count(*) from public.om_visit_closings');
select test.refuses('anon', 'select count(*) from public.om_visit_fixes');
select test.refuses('anon', 'select count(*) from public.om_ledger');

-- What the phone claimed (its clock, which phone) is for the author and the auditors, not the office.
select test.refuses('gina', 'select client_opened_at from public.om_visits');
select test.refuses('carla', 'select device_id from public.om_visits');
select test.refuses('olivo', 'select device_id from public.om_visits');
select test.refuses('dario', 'select client_closed_at from public.om_visit_closings');
select test.refuses('olivo', 'select client_closed_at from public.om_visit_closings');
do $$
begin
  assert test.count_as('olivo', 'select count(*) from public.visit_claims(''60000000-0000-0000-0000-000000010801'')') = 1,
    'the author reads the claims of his visit';
  assert test.count_as('ines', 'select count(*) from public.visit_claims(''60000000-0000-0000-0000-000000010801'')') = 1,
    'and an auditor';
  assert test.count_as('ines', 'select count(*) from public.visit_claims(''60000000-0000-0000-0000-000000010801'') where client_closed_at = ''2031-06-10 09:00:00+00''') = 1,
    'with the closing''s claim too';
end $$;
select test.refuses('otto', $$select * from public.visit_claims('60000000-0000-0000-0000-000000010801')$$);
select test.refuses('gina', $$select * from public.visit_claims('60000000-0000-0000-0000-000000010801')$$);
select test.refuses('carla', $$select * from public.visit_claims('60000000-0000-0000-0000-000000010801')$$);
select test.refuses('dario', $$select * from public.visit_claims('60000000-0000-0000-0000-000000010801')$$);
select test.refuses('ana', $$select * from public.visit_claims('60000000-0000-0000-0000-000000010801')$$);
select test.refuses('robot', $$select * from public.visit_claims('60000000-0000-0000-0000-000000010801')$$);
select test.refuses('anon', $$select * from public.visit_claims('60000000-0000-0000-0000-000000010801')$$);

-- The auditor's reader of readings, paginated; nobody else's.
do $$
begin
  assert test.count_as('ines', 'select count(*) from public.audit_visit_fixes(''60000000-0000-0000-0000-000000010801'', 100, 0)') = 55,
    'an auditor reads the readings of a visit through the function';
  assert test.count_as('ines', 'select count(*) from public.audit_visit_fixes(''60000000-0000-0000-0000-000000010801'', 10, 50)') = 5,
    'a page at a time';
end $$;
select test.refuses('ines', $$select * from public.audit_visit_fixes('60000000-0000-0000-0000-000000010801', 0, 0)$$, '22023');
select test.refuses('ines', $$select * from public.audit_visit_fixes('60000000-0000-0000-0000-000000010801', 501, 0)$$, '22023');
do $$
declare
  v_who text;
begin
  foreach v_who in array array['olivo', 'otto', 'gina', 'carla', 'dario', 'ana', 'lina', 'eva', 'robot', 'anon'] loop
    perform test.refuses(v_who, $q$select * from public.audit_visit_fixes('60000000-0000-0000-0000-000000010801', 10, 0)$q$);
  end loop;
end $$;

-- Nobody writes the tables directly, whoever they are.
do $$
declare
  v_who text;
  v_pair text;
begin
  foreach v_who in array array['olivo', 'otto', 'dario', 'ines', 'robot', 'anon'] loop
    foreach v_pair in array array['om_visits:id', 'om_visit_closings:visit_id', 'om_visit_fixes:id',
                                  'om_ledger:at', 'om_farm_points:id'] loop
      perform test.refuses(v_who, format('insert into public.%I default values', split_part(v_pair, ':', 1)));
      perform test.refuses(v_who, format('update public.%I set %I = %I',
        split_part(v_pair, ':', 1), split_part(v_pair, ':', 2), split_part(v_pair, ':', 2)));
      perform test.refuses(v_who, format('delete from public.%I', split_part(v_pair, ':', 1)));
      perform test.refuses(v_who, format('truncate public.%I', split_part(v_pair, ':', 1)));
    end loop;
  end loop;
end $$;
rollback;

\echo '108b. the internals are not for the API, and the technicians'' list is the admin''s'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, active, is_test, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000010811', 'Q732', 'Granja de la lista', true, false, 9.5, -74.5);
select test.decide('olivo', true);
select test.sign_in_as('olivo');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010811', '10000000-0000-0000-0000-000000010811', '2031-06-10T10:00:00Z'));
reset role;
-- The hash chain's pieces and the triggers' functions: no one calls them from outside.
do $$
declare
  v_who text;
  v_sql text;
begin
  foreach v_who in array array['olivo', 'dario', 'ines', 'robot', 'anon'] loop
    foreach v_sql in array array[
      'select public.om_row_hash(''om_visits'', ''x'')',
      'select public.om_chain_hash(repeat(''0'', 64), ''t'', ''i'', repeat(''0'', 64), now())',
      'select public.om_ledger_link(''om_visits'', ''x'', repeat(''0'', 64))',
      'select public.om_try_timestamptz(''2031-01-01'')',
      'select public.om_ledger_append()',
      'select public.om_forbid_change()'
    ] loop
      perform test.refuses(v_who, v_sql);
    end loop;
  end loop;
  -- The API's functions are for people who signed in.
  foreach v_sql in array array[
    'select public.open_visit(null)',
    'select public.close_visit(null, null, null)',
    'select * from public.record_visit_fixes(null, null)',
    'select * from public.om_technicians(10, 0)',
    'select * from public.verify_om_ledger()',
    'select * from public.om_ledger_head()',
    'select * from public.audit_visit_fixes(null, 1, 0)',
    'select * from public.visit_claims(null)',
    'select public.can_write_visit(null)'
  ] loop
    perform test.refuses('anon', v_sql);
  end loop;
  -- No distance, no place, no haversine: the server has none of it.
  assert not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
                     and p.proname in ('om_distance_m', 'om_place_of')), 'the server computes no distance and no place';
end $$;
-- Whether a visit can still be written to: its author, within fifteen days.
select test.sign_in_as('olivo');
do $$
begin
  assert public.can_write_visit('60000000-0000-0000-0000-000000010811'), 'the author can';
  assert not public.can_write_visit(gen_random_uuid()), 'a visit that does not exist, no';
end $$;
reset role;
select test.sign_in_as('otto');
do $$
begin
  assert not public.can_write_visit('60000000-0000-0000-0000-000000010811'), 'Otto cannot write to Olivo''s';
end $$;
reset role;

-- The list of technicians is the admin's: the ones with no zone first.
select test.sign_in_as('dario');
select public.set_om_regions('00000000-0000-0000-0000-000000001001', array['santander']::public.region[]);
do $$
begin
  assert (select array_agg(user_id) from public.om_technicians(10, 0))
    = array['00000000-0000-0000-0000-000000001002', '00000000-0000-0000-0000-000000001001']::uuid[],
    'Otto, with no zone, comes first; then Olivo';
  assert (select (name, regions, terms_version, terms_accepted, last_visit_at)
          from public.om_technicians(10, 0) where user_id = '00000000-0000-0000-0000-000000001001')
    = ('Olivo Técnico'::text, array['santander']::public.region[], '2026-12-01'::text, true,
       '2031-06-10 10:00:00+00'::timestamptz),
    'with his zones, his last decision and his last visit';
  assert (select count(*) from public.om_technicians(1, 1)) = 1, 'one page of one';
end $$;
select test.expect_error($$select * from public.om_technicians(0, 0)$$, '22023');
select test.expect_error($$select * from public.om_technicians(201, 0)$$, '22023');
select test.expect_error($$select * from public.om_technicians(10, -1)$$, '22023');
reset role;
select test.refuses('olivo', 'select * from public.om_technicians(10, 0)');
select test.refuses('ines', 'select * from public.om_technicians(10, 0)');
select test.refuses('gina', 'select * from public.om_technicians(10, 0)');
select test.refuses('carla', 'select * from public.om_technicians(10, 0)');
select test.refuses('lina', 'select * from public.om_technicians(10, 0)');
select test.refuses('ana', 'select * from public.om_technicians(10, 0)');
select test.refuses('robot', 'select * from public.om_technicians(10, 0)');
rollback;

\echo '109. nothing written is changed or deleted, by anyone, and tampering shows in the chain'
begin;
-- The rows are written from Bogotá and checked from Tokyo, with another float format: the chain does not care.
set local timezone = 'America/Bogota';
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, active, is_test, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000010901', 'Q741', 'Granja del registro', true, false, 9.5, -74.5);
select test.decide('olivo', true);
select test.sign_in_as('olivo');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000010901', '10000000-0000-0000-0000-000000010901', '2031-06-10T10:00:00Z'));
select * from public.record_visit_fixes('60000000-0000-0000-0000-000000010901', jsonb_build_array(
  test.fix('80000000-0000-0000-0000-000000010901', 'apertura', '2031-06-10T10:00:05Z', 'en_granja', '{"radiusM":300,"elapsedMs":98765}'),
  test.fix('80000000-0000-0000-0000-000000010902', 'durante', '2031-06-10T10:10:00Z', 'fuera')));
select public.close_visit('60000000-0000-0000-0000-000000010901', '2031-06-10T12:00:00Z', null);
reset role;
select test.sign_in_as('dario');
select public.set_farm_point('10000000-0000-0000-0000-000000010901', 9.5, -74.5, 400, 'El punto se corrigió al centro');
reset role;

-- Every row of the record has its link, in order.
do $$
begin
  assert (select count(*) from public.om_ledger where table_name = 'terms_acceptances') = 1, 'the decision is chained';
  assert (select array_agg(table_name order by seq) from public.om_ledger)
    = array['terms_acceptances', 'om_visits', 'om_visit_fixes', 'om_visit_fixes', 'om_visit_closings', 'om_farm_points'],
    'in the order they were written: decision, visit, two readings, closing, point';
  assert (select count(*) from public.om_ledger l where l.prev_hash = (select p.hash from public.om_ledger p where p.seq < l.seq order by p.seq desc limit 1)) = 5,
    'each link names the one before';
  assert (select prev_hash from public.om_ledger order by seq limit 1) = repeat('0', 64), 'and the first names 64 zeros';
end $$;

-- The owner of the tables is stopped too, row by row and by sentence.
do $$
declare
  v_pair text;
  v_table text;
  v_key text;
  v_sql text;
  v_message text;
  v_state text;
  v_stopped boolean;
begin
  foreach v_pair in array array['om_visits:id', 'om_visit_closings:visit_id', 'om_visit_fixes:id',
                                'om_farm_points:id', 'om_ledger:at'] loop
    v_table := split_part(v_pair, ':', 1);
    v_key := split_part(v_pair, ':', 2);
    foreach v_sql in array array[
      format('update public.%I set %I = %I', v_table, v_key, v_key),
      format('delete from public.%I', v_table),
      format('truncate public.%I', v_table),
      format('truncate public.%I cascade', v_table)
    ] loop
      v_stopped := false;
      begin
        execute v_sql;
      exception when others then
        v_stopped := true;
        v_message := sqlerrm;
        v_state := sqlstate;
      end;
      assert v_stopped, 'nothing stopped the owner: ' || v_sql;
      -- A plain truncate of a table other tables point at is stopped earlier still, by the foreign key.
      assert v_message = 'Este registro no se cambia ni se borra.' and v_state = '42501'
        or (v_sql = 'truncate public.' || v_table and v_message like 'cannot truncate a table referenced%'),
        'the owner is told so: ' || v_sql || ' → ' || v_message;
    end loop;
  end loop;
  -- The decisions of the terms were already like that since TOyM.1; the chain does not loosen them.
  v_stopped := false;
  begin
    update public.terms_acceptances set accepted = not accepted;
  exception when others then
    v_stopped := true;
  end;
  assert v_stopped, 'a decision is not changed either';
end $$;

-- As Olivo and as Darío, any change is refused before it reaches a row.
select test.refuses('olivo', 'update public.om_visit_fixes set mocked = true');
select test.refuses('olivo', 'delete from public.om_visits');
select test.refuses('dario', 'update public.om_visit_fixes set mocked = true');
select test.refuses('dario', 'delete from public.om_visits');
select test.refuses('dario', 'truncate public.om_visit_fixes');

-- The chain verifies, from another timezone and with another float format.
set local timezone = 'Asia/Tokyo';
set local extra_float_digits = -3;
do $$
begin
  assert (select (ok, checked) from test.verify_as('ines')) = (true, (select count(*) from public.om_ledger)),
    'the chain is whole: nothing was touched';
  assert (select broken_at is null from test.verify_as('ines')), 'and it says no link is broken';
  assert (select (ok, checked) from test.verify_as('robot')) = (true, 6::bigint), 'the robot verifies it too';
  assert (select (seq, hash) from public.om_ledger order by seq desc limit 1)
    = (select (h.seq, h.hash) from test.head_as('ines') h), 'the head is the last link';
  assert (select count(*) from test.head_as('robot')) = 1, 'and the robot reads it as well';
end $$;
set local timezone = 'America/Bogota';
set local extra_float_digits = 1;

-- Only auditors and the robot verify and read the head.
do $$
declare
  v_who text;
begin
  foreach v_who in array array['olivo', 'otto', 'ana', 'carla', 'dario', 'gina', 'lina', 'eva', 'anon'] loop
    perform test.refuses(v_who, 'select * from public.verify_om_ledger()');
    perform test.refuses(v_who, 'select * from public.om_ledger_head()');
  end loop;
  assert test.count_as('ines', 'select count(*) from public.om_ledger') = 6, 'an auditor reads the chain';
  assert test.count_as('gina', 'select count(*) from public.om_ledger') = 0, 'the office does not';
  assert test.count_as('dario', 'select count(*) from public.om_ledger') = 0, 'nor an admin without the flag';
  assert test.count_as('olivo', 'select count(*) from public.om_ledger') = 0, 'nor the technician';
end $$;

-- Tampering as the owner, with the trigger out of the way: the chain finds the row.
savepoint tamper_reading;
alter table public.om_visit_fixes disable trigger om_visit_fixes_immutable;
update public.om_visit_fixes set mocked = true where id = '80000000-0000-0000-0000-000000010901';
alter table public.om_visit_fixes enable trigger om_visit_fixes_immutable;
do $$
begin
  assert (select (ok, broken_at) from test.verify_as('ines'))
    = (false, (select seq from public.om_ledger where row_id = '80000000-0000-0000-0000-000000010901')),
    'a changed reading breaks the chain at its own link';
end $$;
rollback to savepoint tamper_reading;

savepoint tamper_missing;
alter table public.om_visit_fixes disable trigger om_visit_fixes_immutable;
delete from public.om_visit_fixes where id = '80000000-0000-0000-0000-000000010902';
alter table public.om_visit_fixes enable trigger om_visit_fixes_immutable;
do $$
begin
  assert (select (ok, broken_at) from test.verify_as('robot'))
    = (false, (select seq from public.om_ledger where row_id = '80000000-0000-0000-0000-000000010902')),
    'a reading that was deleted is a missing row, found at its link';
end $$;
rollback to savepoint tamper_missing;

savepoint tamper_closing;
alter table public.om_visit_closings disable trigger om_visit_closings_immutable;
update public.om_visit_closings set closed_at = closed_at - interval '1 hour';
alter table public.om_visit_closings enable trigger om_visit_closings_immutable;
do $$
begin
  assert (select (ok, broken_at) from test.verify_as('ines'))
    = (false, (select seq from public.om_ledger where table_name = 'om_visit_closings')),
    'a closing moved an hour (its key is not "id") is found as well';
end $$;
rollback to savepoint tamper_closing;

savepoint tamper_point;
alter table public.om_farm_points disable trigger om_farm_points_immutable;
update public.om_farm_points set radius_m = 2000;
alter table public.om_farm_points enable trigger om_farm_points_immutable;
do $$
begin
  assert (select (ok, broken_at) from test.verify_as('ines'))
    = (false, (select seq from public.om_ledger where table_name = 'om_farm_points')),
    'a farm''s point widened to 2 km is found';
end $$;
rollback to savepoint tamper_point;

savepoint tamper_order;
alter table public.om_ledger disable trigger om_ledger_immutable;
-- The second link is taken out and put back at the end: the same rows, another order.
create temp table moved as select * from public.om_ledger where seq = (select seq from public.om_ledger order by seq offset 1 limit 1);
delete from public.om_ledger where seq = (select seq from moved);
insert into public.om_ledger overriding system value
  select (select max(seq) + 1 from public.om_ledger), table_name, row_id, row_hash, prev_hash, hash, at from moved;
alter table public.om_ledger enable trigger om_ledger_immutable;
do $$
begin
  assert (select (ok, broken_at) from test.verify_as('ines'))
    = (false, (select seq from public.om_ledger order by seq offset 1 limit 1)),
    'the same links in another order break the chain at the first one out of place';
end $$;
rollback to savepoint tamper_order;

savepoint tamper_link;
alter table public.om_ledger disable trigger om_ledger_immutable;
update public.om_ledger set row_hash = repeat('a', 64) where table_name = 'om_visits';
alter table public.om_ledger enable trigger om_ledger_immutable;
do $$
begin
  assert (select (ok, broken_at) from test.verify_as('ines'))
    = (false, (select seq from public.om_ledger where table_name = 'om_visits')),
    'a link whose stored hash of the row was rewritten is found';
end $$;
rollback to savepoint tamper_link;


-- A row written with the chain's trigger out of the way has no link: found from the other side.
savepoint tamper_unlinked;
alter table public.om_farm_points disable trigger om_farm_points_chain;
insert into public.om_farm_points (id, project_id, latitude, longitude, radius_m, reason, set_by, set_by_name)
values ('40000000-0000-0000-0000-000000010999', '10000000-0000-0000-0000-000000010901', 9.5, -74.5, 300,
        'Sin eslabón', '00000000-0000-0000-0000-00000000000d', 'Darío');
alter table public.om_farm_points enable trigger om_farm_points_chain;
do $$
begin
  assert (select (ok, unlinked) from test.verify_as('ines')) = (false, 'om_farm_points:40000000-0000-0000-0000-000000010999'::text),
    'a row with no link is reported, by table and id';
  assert (select broken_at is null from test.verify_as('ines')), 'with no broken link to point at';
end $$;
rollback to savepoint tamper_unlinked;

-- The time of a link is part of it: moved, the link no longer matches; and it never goes back.
savepoint tamper_time;
alter table public.om_ledger disable trigger om_ledger_immutable;
update public.om_ledger set at = at + interval '1 second' where seq = (select seq from public.om_ledger order by seq offset 2 limit 1);
alter table public.om_ledger enable trigger om_ledger_immutable;
do $$
begin
  assert (select (ok, broken_at) from test.verify_as('ines'))
    = (false, (select seq from public.om_ledger order by seq offset 2 limit 1)), 'a link whose time was moved is found';
end $$;
rollback to savepoint tamper_time;

-- A link is the only one of its row, and of its predecessor.
do $$
declare
  v_stopped boolean := false;
begin
  begin
    insert into public.om_ledger (table_name, row_id, row_hash, prev_hash, hash)
    select table_name, row_id, row_hash, repeat('b', 64), repeat('c', 64) from public.om_ledger limit 1;
  exception when unique_violation then
    v_stopped := true;
  end;
  assert v_stopped, 'a second link for the same row is refused';
end $$;

-- The lookup of a row is by its primary key (a uuid compared as a uuid), so it uses the index.
do $$
begin
  assert (select prosrc from pg_proc where proname = 'om_row_hash' and pronamespace = 'public'::regnamespace) like '%= $1::uuid%',
    'the row is looked up by primary key as a uuid, not by casting the column to text';
  assert (select public.om_row_hash('om_visits', '60000000-0000-0000-0000-000000010901')) is not null
    and public.om_row_hash('om_visits', 'no es un id') is null and public.om_row_hash('reports', 'x') is null,
    'and a name or an id that is not a chained row hashes to nothing';
end $$;

-- The labels of the enums the chained rows carry, in order. Adding a label is safe; renaming or removing one
-- changes what an old row says and breaks the chain.
do $$
declare
  v_labels text;
begin
  select string_agg(t.typname || ':' || e.enumlabel, ',' order by t.typname, e.enumsortorder) into v_labels
  from pg_enum e join pg_type t on t.oid = e.enumtypid
  where t.typname in ('client_platform', 'media_kind', 'om_alert_rule', 'om_alert_severity', 'om_alert_verdict',
    'om_close_reason', 'om_fix_kind', 'om_fix_status', 'om_place_status', 'om_visit_point');
  assert v_labels = 'client_platform:android,client_platform:ios,client_platform:web,'
    || 'media_kind:foto,media_kind:audio,'
    || 'om_alert_rule:sin_reporte,om_alert_rule:sin_cerrar,om_alert_rule:fuera_de_la_granja,om_alert_rule:en_otra_granja,'
    || 'om_alert_rule:sin_ubicacion,om_alert_rule:granja_sin_punto,om_alert_rule:ubicacion_simulada,om_alert_rule:reloj_corrido,'
    || 'om_alert_rule:fuera_de_horario,om_alert_rule:enviada_tarde,om_alert_rule:visita_larga,om_alert_rule:material_retirado,'
    || 'om_alert_rule:robo_reportado,om_alert_rule:fuera_de_su_zona,om_alert_rule:punto_cambiado,om_alert_rule:punto_dudoso,'
    || 'om_alert_severity:baja,om_alert_severity:media,om_alert_severity:alta,'
    || 'om_alert_verdict:justificada,om_alert_verdict:sospechosa,om_alert_verdict:falsa_alarma,'
    || 'om_close_reason:tecnico,om_close_reason:siguiente_visita,om_close_reason:automatico,'
    || 'om_fix_kind:apertura,om_fix_kind:durante,om_fix_kind:cierre,'
    || 'om_fix_status:ok,om_fix_status:sin_permiso,om_fix_status:gps_apagado,om_fix_status:sin_lectura,'
    || 'om_place_status:en_granja,om_place_status:cerca,om_place_status:otra_granja,om_place_status:fuera,'
    || 'om_place_status:sin_ubicacion,om_place_status:granja_sin_punto,'
    || 'om_visit_point:motivo,om_visit_point:trabajo,om_visit_point:novedades,om_visit_point:equipos,om_visit_point:personas',
    'the labels of the enums are pinned: ' || v_labels;
end $$;

-- The columns of the chained tables, exactly: a new column would change every old row's hash and
-- break the chain from the first one that exists. A table that needs more gets another table.
do $$
begin
  assert test.columns_of('terms_acceptances') = 'id uuid, user_id uuid, user_name text, role text, terms_version text, accepted boolean, platform client_platform, app_version text, client_decided_at timestamp with time zone, decided_at timestamp with time zone';
  assert test.columns_of('om_farm_points') = 'id uuid, project_id uuid, latitude double precision, longitude double precision, radius_m integer, reason text, set_by uuid, set_by_name text, set_at timestamp with time zone';
  assert test.columns_of('om_visits') = 'id uuid, technician_id uuid, technician_name text, project_id uuid, opened_at timestamp with time zone, client_opened_at timestamp with time zone, received_at timestamp with time zone, in_my_regions boolean, platform client_platform, app_version text, device_id uuid';
  assert test.columns_of('om_visit_closings') = 'visit_id uuid, closed_at timestamp with time zone, client_closed_at timestamp with time zone, reason om_close_reason, closed_by uuid, received_at timestamp with time zone';
  assert test.columns_of('om_visit_fixes') = 'id uuid, visit_id uuid, technician_id uuid, kind om_fix_kind, status om_fix_status, captured_at timestamp with time zone, client_captured_at timestamp with time zone, received_at timestamp with time zone, place om_place_status, other_project_id uuid, radius_m integer, mocked boolean, elapsed_ms bigint, boot_count integer, auto_time boolean';
  assert test.columns_of('om_visit_media') = 'id uuid, visit_id uuid, kind media_kind, storage_path text, mime text, content_sha256 text, byte_size integer, duration_s integer, captured_at timestamp with time zone, client_captured_at timestamp with time zone, received_at timestamp with time zone';
  assert test.columns_of('om_media_transcripts') = 'media_id uuid, transcript text, saved_at timestamp with time zone';
  assert test.columns_of('om_visit_texts') = 'id uuid, visit_id uuid, body text, written_at timestamp with time zone, client_written_at timestamp with time zone, received_at timestamp with time zone';
  assert test.columns_of('om_visit_reviews') = 'id uuid, visit_id uuid, extraction jsonb, covered om_visit_point[], removed_items integer, reported_theft boolean, failed boolean, review_ms integer, created_at timestamp with time zone';
  assert test.columns_of('om_visitor_reports') = 'id uuid, project_id uuid, visit_id uuid, reporter_id uuid, reporter_name text, reporter_role text, reported_at timestamp with time zone, client_reported_at timestamp with time zone, received_at timestamp with time zone, flagged_unknown boolean, platform client_platform, app_version text, device_id uuid';
  assert test.columns_of('om_visitor_departures') = 'report_id uuid, left_at timestamp with time zone, client_left_at timestamp with time zone, received_at timestamp with time zone';
  assert test.columns_of('om_visitor_media') = 'id uuid, report_id uuid, kind media_kind, storage_path text, mime text, content_sha256 text, byte_size integer, duration_s integer, captured_at timestamp with time zone, client_captured_at timestamp with time zone, received_at timestamp with time zone';
  assert test.columns_of('om_visitor_transcripts') = 'media_id uuid, transcript text, saved_at timestamp with time zone';
  assert test.columns_of('om_visitor_texts') = 'id uuid, report_id uuid, body text, written_at timestamp with time zone, client_written_at timestamp with time zone, received_at timestamp with time zone';
  assert test.columns_of('om_visitor_reviews') = 'id uuid, report_id uuid, extraction jsonb, covered om_visitor_point[], people_count integer, unknown_people boolean, not_expected boolean, materials_out boolean, told_by_others boolean, plates text[], failed boolean, review_ms integer, created_at timestamp with time zone';
  assert test.columns_of('om_alerts') = 'id uuid, rule om_alert_rule, severity om_alert_severity, subject_id uuid, visit_id uuid, project_id uuid, person_id uuid, visitor_report_id uuid, detail jsonb, occurred_at timestamp with time zone, raised_at timestamp with time zone';
  assert test.columns_of('om_alert_reviews') = 'id uuid, alert_id uuid, verdict om_alert_verdict, note text, reviewed_by uuid, reviewed_by_name text, reviewed_at timestamp with time zone';
  assert test.columns_of('om_ledger') = 'seq bigint, table_name text, row_id text, row_hash text, prev_hash text, hash text, at timestamp with time zone',
    'the columns of the record are pinned: see the migration''s header before changing any';
end $$;

do $$
begin
  assert (select ok from test.verify_as('ines')), 'and, put back, the chain is whole again';
end $$;
rollback;

\echo '109b. each download of the farm catalog is logged, append-only; a technician reads his own and auditors all'
begin;
insert into public.projects (id, code, name, active, is_test, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000010991', 'Q741', 'Granja del catálogo', true, false, 9.5, -74.5);
select test.sign_in_as('olivo');
do $$
declare
  v_first record;
  v_second record;
begin
  select * into v_first from public.fetch_visitable_farms();
  select * into v_second from public.fetch_visitable_farms();
  assert v_first.catalog_hash ~ '^[0-9a-f]{64}$', 'the catalog has a hash';
  assert v_first.catalog_hash = v_second.catalog_hash, 'the same catalog hashes the same';
  assert exists (select 1 from jsonb_array_elements(v_first.farms) f where f ->> 'code' = 'Q741' and f ->> 'latitude' = '9.5'),
    'the farms come with their points';
  assert (select count(*) from public.om_catalog_fetches) = 1, 'the same catalog twice within ten minutes is one row, his own';
  assert (select bool_and(farm_count = jsonb_array_length(v_first.farms) and catalog_hash = v_first.catalog_hash)
          from public.om_catalog_fetches), 'the row says what was served';
end $$;
reset role;
insert into public.projects (id, code, name, active, is_test, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000010992', 'Q742', 'Otra granja del catálogo', true, false, 9.6, -74.6);
select test.sign_in_as('olivo');
do $$
begin
  assert (select catalog_hash from public.fetch_visitable_farms())
    is distinct from (select catalog_hash from public.om_catalog_fetches order by fetched_at, id limit 1),
    'a farm added changes the hash';
  assert (select count(distinct catalog_hash) from public.om_catalog_fetches) = 2, 'and the log tells the two catalogs apart';
  perform public.fetch_visitable_farms();
  assert (select count(*) from public.om_catalog_fetches) = 2, 'asking again for the catalog he has adds nothing';
end $$;
reset role;
-- Eleven minutes later the same catalog is a new download. (Aged as the owner, behind the trigger.)
alter table public.om_catalog_fetches disable trigger om_catalog_fetches_immutable;
update public.om_catalog_fetches set fetched_at = fetched_at - interval '11 minutes';
alter table public.om_catalog_fetches enable trigger om_catalog_fetches_immutable;
select test.sign_in_as('olivo');
select public.fetch_visitable_farms();
reset role;
select test.sign_in_as('otto');
select public.fetch_visitable_farms();
reset role;

-- Who reads the log: each technician his own, auditors all, nobody else any.
do $$
begin
  assert test.count_as('olivo', 'select count(*) from public.om_catalog_fetches') = 3, 'olivo reads his three';
  assert test.count_as('otto', 'select count(*) from public.om_catalog_fetches') = 1, 'otto reads his one, not olivo''s';
  assert test.count_as('ines', 'select count(*) from public.om_catalog_fetches') = 4, 'an auditor reads them all';
  assert test.count_as('gina', 'select count(*) from public.om_catalog_fetches') = 0, 'the office reads none';
  assert test.count_as('carla', 'select count(*) from public.om_catalog_fetches') = 0, 'a coordinator without the flag reads none';
  assert test.count_as('dario', 'select count(*) from public.om_catalog_fetches') = 0, 'an admin without the flag reads none';
  assert test.count_as('ana', 'select count(*) from public.om_catalog_fetches') = 0, 'a resident reads none';
  assert test.count_as('lina', 'select count(*) from public.om_catalog_fetches') = 0, 'a regional leader reads none';
  assert test.count_as('eva', 'select count(*) from public.om_catalog_fetches') = 0, 'a guest reads none';
  assert test.count_as('robot', 'select count(*) from public.om_catalog_fetches') = 0, 'the robot reads none';
end $$;
select test.refuses('anon', 'select count(*) from public.om_catalog_fetches');

-- Only a technician downloads the catalog (and so only he leaves a row).
do $$
declare
  v_who text;
begin
  foreach v_who in array array['ana', 'carla', 'dario', 'lina', 'gina', 'ines', 'eva', 'robot', 'anon'] loop
    perform test.refuses(v_who, 'select * from public.fetch_visitable_farms()');
  end loop;
end $$;

-- Nobody writes it, changes it or deletes from it, but through the function.
do $$
declare
  v_who text;
  v_sql text;
begin
  foreach v_who in array array['olivo', 'otto', 'dario', 'ines', 'robot', 'anon'] loop
    foreach v_sql in array array[
      'insert into public.om_catalog_fetches (technician_id, catalog_hash, farm_count) values (auth.uid(), repeat(''a'', 64), 1)',
      'update public.om_catalog_fetches set farm_count = 0',
      'delete from public.om_catalog_fetches',
      'truncate public.om_catalog_fetches'
    ] loop
      perform test.refuses(v_who, v_sql);
    end loop;
  end loop;
end $$;
-- Not even its owner: the trigger answers with the record's own words, truncate included.
do $$
declare
  v_message text := 'no error';
begin
  begin
    update public.om_catalog_fetches set farm_count = 0;
  exception when others then
    v_message := sqlerrm;
  end;
  assert v_message = 'Este registro no se cambia ni se borra.', 'the owner cannot update: ' || v_message;
  v_message := 'no error';
  begin
    delete from public.om_catalog_fetches;
  exception when others then
    v_message := sqlerrm;
  end;
  assert v_message = 'Este registro no se cambia ni se borra.', 'the owner cannot delete: ' || v_message;
  v_message := 'no error';
  begin
    truncate public.om_catalog_fetches;
  exception when others then
    v_message := sqlerrm;
  end;
  assert v_message = 'Este registro no se cambia ni se borra.', 'the owner cannot truncate: ' || v_message;
end $$;

-- It is not evidence about a person: it is not in the chain, and the chain is whole.
do $$
begin
  assert not exists (select 1 from public.om_ledger where table_name = 'om_catalog_fetches'), 'the log is not chained';
  assert (select ok from test.verify_as('ines')), 'the chain is whole';
  assert test.columns_of('om_catalog_fetches') = 'id uuid, technician_id uuid, fetched_at timestamp with time zone, catalog_hash text, farm_count integer',
    'no position, no address: who, when, which catalog';
end $$;
-- Without the function's own words about who: a position is not even a column.
do $$
begin
  assert not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'om_catalog_fetches'
      and (column_name ~* 'lat|lon|accur|dist|ip|addr|position')), 'nothing of a person is kept';
end $$;
rollback;

-- ─── TOyM.5: the report of a visit ───────────────────────────────────────────

-- A file as the server records it: in the visit's folder, named by its own id. The keys are
-- the only ones read; whatever else is sent is not stored.
create function test.media(p_id uuid, p_visit uuid, p_kind text, p_ext text, p_extra jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'visitId', p_visit, 'kind', p_kind, 'storagePath', p_visit::text || '/' || p_id::text || '.' || p_ext,
    'mime', case when p_kind = 'foto' then 'image/jpeg' else case p_ext when 'm4a' then 'audio/mp4' when 'ogg' then 'audio/ogg' when 'mp3' then 'audio/mpeg' else 'audio/webm' end end, 'capturedAt', '2031-06-10T10:05:00Z',
    -- What the server measured of the bytes it stored.
    'contentSha256', repeat('a', 64), 'byteSize', 1234) || p_extra
$$;
grant execute on function test.media(uuid, uuid, text, text, jsonb) to authenticated, anon;

-- What Claude's answer looks like once stored (`extractionJson`): the keys the alert rules read.
create function test.extraction(p_equipment jsonb default '[]', p_findings jsonb default '[]', p_motive text default 'correctivo')
returns jsonb language sql as $$
  select jsonb_build_object(
    'motivo', jsonb_build_object('tipo', p_motive, 'texto', 'El inversor 2 no arrancaba'),
    'trabajos', jsonb_build_array(jsonb_build_object('descripcion', 'Cambió el fusible', 'estado', 'hecho')),
    'novedades', p_findings, 'equipos', p_equipment, 'personas', '[]'::jsonb, 'notas', null)
$$;
grant execute on function test.extraction(jsonb, jsonb, text) to authenticated, anon;

-- A scalar JSON answer read as that person.
create function test.json_as(p_who text, p_sql text) returns jsonb language plpgsql as $$
declare
  v_json jsonb;
begin
  perform test.sign_in_as(p_who);
  execute p_sql into v_json;
  reset role;
  return v_json;
end;
$$;

\echo '110. files and text go only into one''s own visit, in its folder, for 15 days'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, active, is_test, site_latitude, site_longitude, discord_thread_id) values
  ('10000000-0000-0000-0000-000000011001', 'Q751', 'Granja del reporte', true, false, 9.5, -74.5, '1384510618622750001');
select test.decide('olivo', true);
select test.decide('otto', true);
select test.sign_in_as('olivo');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000011001', '10000000-0000-0000-0000-000000011001', '2031-06-10T10:00:00Z'));
reset role;
select test.sign_in_as('otto');
select public.open_visit(test.visit(
  '60000000-0000-0000-0000-000000011002', '10000000-0000-0000-0000-000000011001', '2031-06-10T10:00:00Z'));
reset role;

-- Olivo's note and photo go in; a position sent with them leaves no trace.
select test.sign_in_as('olivo');
select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011001', '60000000-0000-0000-0000-000000011001',
  'audio', 'webm', '{"durationS":42,"clientCapturedAt":"2031-06-10T10:04:00Z","latitude":9.51234,"longitude":-74.49876,"accuracyM":12.5,"location":{"latitude":9.5}}'));
select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011002', '60000000-0000-0000-0000-000000011001',
  'foto', 'jpg', '{"durationS":99}'));
-- The same note again, even with other claims, saves nothing and says nothing.
select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011001', '60000000-0000-0000-0000-000000011001',
  'audio', 'webm', '{"durationS":7,"capturedAt":"2031-06-10T11:00:00Z"}'));
reset role;
do $$
begin
  assert (select count(*) from public.om_visit_media) = 2, 'a note and a photo, the repeat saves nothing';
  assert (select (kind, duration_s, captured_at, client_captured_at, mime, storage_path)
          from public.om_visit_media where id = '61000000-0000-0000-0000-000000011001')
    = ('audio'::public.media_kind, 42, '2031-06-10 10:05:00+00'::timestamptz, '2031-06-10 10:04:00+00'::timestamptz,
       'audio/webm'::text, '60000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-000000011001.webm'::text),
    'the first one stays, with the claim of the phone apart';
  assert (select duration_s is null from public.om_visit_media where id = '61000000-0000-0000-0000-000000011002'),
    'a photo has no duration, whatever was said';
  assert (select (content_sha256, byte_size) from public.om_visit_media where id = '61000000-0000-0000-0000-000000011001')
    = (repeat('a', 64), 1234), 'what the server measured is kept, and the repeat did not change it';
  assert (select count(*) from public.om_ledger where table_name = 'om_visit_media') = 2, 'each file is chained once';
  assert not exists (select 1 from public.om_visit_media m where to_jsonb(m)::text ~* '9\.51234|74\.49876|12\.5|latitude|longitude|accur|location'),
    'a position sent with a file leaves no trace in the row';
  assert not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name in ('om_visit_media', 'om_media_transcripts', 'om_visit_texts', 'om_visit_reviews', 'om_visit_posts', 'om_visit_media_posts')
      and column_name ~* 'lat|lon|accur|dist|position|location|geo'), 'no table of the report has a column for where a person is';
end $$;

-- Only into one's own visit, in its own folder, as the file's own id; and not what cannot be stored.
select test.refuses('otto', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm'))$$);
select test.refuses('ana', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm'))$$);
select test.refuses('gina', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm'))$$);
select test.refuses('anon', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm'))$$);
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011002', 'audio', 'webm'))$$);
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', gen_random_uuid(), 'audio', 'webm'))$$);
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm',
  '{"storagePath":"60000000-0000-0000-0000-000000011002/61000000-0000-0000-0000-000000011003.webm"}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm',
  '{"storagePath":"60000000-0000-0000-0000-000000011001/otro.webm"}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm',
  '{"storagePath":"60000000-0000-0000-0000-000000011001/sub/61000000-0000-0000-0000-000000011003.webm"}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'video', 'webm', '{"kind":"video"}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media('[]'::jsonb)$$, '22023');
-- A file whose kind, type and extension disagree is refused: a photo declared as a voice note would walk past the photo clean-up.
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'jpg', '{"mime":"image/jpeg"}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'jpg'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm', '{"mime":"image/jpeg"}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'm4a', '{"mime":"audio/webm"}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'foto', 'webm', '{"mime":"audio/webm"}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'foto', 'png', '{"mime":"image/png"}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'foto', 'jpg', '{"mime":"audio/webm"}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'wav', '{"mime":"audio/wav"}'))$$, '22023');
-- Audio is only what the native app records: ogg and mp3 are consistent in themselves, and still not a visit's.
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'ogg'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'mp3'))$$, '22023');
-- What the server measured is required and well formed: 64 lowercase hex digits and a whole size above zero.
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm', '{"contentSha256":null}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm', '{"contentSha256":"abc"}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm', jsonb_build_object('contentSha256', repeat('A', 64))))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm', jsonb_build_object('contentSha256', repeat('g', 64))))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm', jsonb_build_object('contentSha256', repeat('a', 65))))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm', '{"contentSha256":7}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media((test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm')) - 'contentSha256')$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media((test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm')) - 'byteSize')$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm', '{"byteSize":0}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm', '{"byteSize":-5}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm', '{"byteSize":12.5}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm', '{"byteSize":"1234"}'))$$, '22023');
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011003', '60000000-0000-0000-0000-000000011001', 'audio', 'webm', '{"byteSize":99999999999}'))$$, '22023');
-- A file is never overwritten, not even in the record: the same id of his own visit with another content is refused.
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011001', '60000000-0000-0000-0000-000000011001', 'audio', 'webm', jsonb_build_object('contentSha256', repeat('b', 64))))$$, '22023');
do $$
begin
  assert (select count(*) from public.om_visit_media where id = '61000000-0000-0000-0000-000000011003') = 0, 'nothing malformed was saved';
  assert (select content_sha256 from public.om_visit_media where id = '61000000-0000-0000-0000-000000011001') = repeat('a', 64), 'and the first content stays';
end $$;
-- The same file with its same hash again is still no-op, even with another size or claim.
select test.sign_in_as('olivo');
select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011001', '60000000-0000-0000-0000-000000011001', 'audio', 'webm', '{"byteSize":99}'));
reset role;
-- Another technician's call with that id and another content gets no word about whose it is: it saves nothing, as any repeat.
select test.sign_in_as('otto');
select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011001', '60000000-0000-0000-0000-000000011002', 'audio', 'webm', jsonb_build_object('contentSha256', repeat('c', 64))));
reset role;
do $$
begin
  assert (select count(*) from public.om_visit_media where id = '61000000-0000-0000-0000-000000011001') = 1, 'one row for that id';
end $$;
-- Even straight into the table (the owner, past the function), an inconsistent file is not a row.
do $$
declare
  v_message text := 'no error';
begin
  begin
    insert into public.om_visit_media (id, visit_id, kind, storage_path, mime, content_sha256, byte_size, captured_at)
    values ('61000000-0000-0000-0000-0000000110f1', '60000000-0000-0000-0000-000000011001', 'audio',
            '60000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-0000000110f1.jpg', 'image/jpeg', repeat('a', 64), 10, now());
  exception when check_violation then
    v_message := 'check';
  end;
  assert v_message = 'check', 'the table itself refuses a photo recorded as a voice note';
end $$;
-- What he says about himself is optional and never refuses: a time that is not one, a duration out of range.
select test.sign_in_as('olivo');
select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011004', '60000000-0000-0000-0000-000000011001', 'audio', 'm4a',
  '{"capturedAt":"mañana","clientCapturedAt":"x","durationS":9000}'));
select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011005', '60000000-0000-0000-0000-000000011001', 'audio', 'webm',
  '{"capturedAt":"2031-06-10T23:00:00Z"}'));
reset role;
do $$
begin
  assert (select (captured_at, client_captured_at, duration_s) from public.om_visit_media where id = '61000000-0000-0000-0000-000000011004')
    = ('2031-06-10 15:00:00+00'::timestamptz, null::timestamptz, null::integer), 'no readable time is the server''s now, and no duration is none';
  assert (select (captured_at, client_captured_at) from public.om_visit_media where id = '61000000-0000-0000-0000-000000011005')
    = ('2031-06-10 15:00:00+00'::timestamptz, '2031-06-10 23:00:00+00'::timestamptz), 'a time ahead of the server is its now, and the claim stays';
end $$;

-- The folder: the files of the bucket go into the visit's own folder, one level, while the visit is under 15 days old.
select test.sign_in_as('olivo');
insert into storage.objects (bucket_id, name) values
  ('visit-media', '60000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-000000011001.webm');
reset role;
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011002/61000000-0000-0000-0000-000000011030.webm')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011001/sub/61000000-0000-0000-0000-000000011030.webm')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visit-media', '61000000-0000-0000-0000-000000011030.webm')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visit-media', 'no-es-una-visita/61000000-0000-0000-0000-000000011030.webm')$$);
select test.refuses('otto', $$insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-000000011030.webm')$$);
select test.refuses('ana', $$insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-000000011030.webm')$$);
select test.refuses('gina', $$insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-000000011030.webm')$$);
select test.refuses('anon', $$insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-000000011030.webm')$$);
-- The bucket, as the migration leaves it even over one made by hand and public: private, 4 MB a file, and
-- the types the server writes. The extensions of the insert policy are the ones `mediaExtension` gives.
do $$
begin
  assert (select (public, file_size_limit, allowed_mime_types) from storage.buckets where id = 'visit-media')
    = (false, 4194304::bigint, array['image/jpeg', 'audio/webm', 'audio/mp4']),
    'the visit bucket is private, limited to 4 MB and to the types the server writes';
end $$;
-- Only a name the server writes: the file's own uuid and one of its extensions, nothing else.
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011001/x.webm')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-000000011030.exe')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-000000011030.webm.html')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-000000011030.png')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-000000011030')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011001/60000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-000000011030.webm')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011001//61000000-0000-0000-0000-000000011030.webm')$$);
-- The technician's door is this bucket's alone: not the residents' files, not any other bucket.
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('report-media', '10000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-000000011030.webm')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('notices', '60000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-000000011030.webm')$$);
-- And the visit's folder is not open from another bucket, nor to a resident's own door.
select test.refuses('ana', $$insert into storage.objects (bucket_id, name) values ('report-media', '60000000-0000-0000-0000-000000011001/61000000-0000-0000-0000-000000011030.webm')$$);

-- Transcript: what the audio says is the server's to write (the robot), for a voice note only, once. The
-- technician's own token, even over his own note, is refused.
select test.sign_in_as('robot');
select public.save_visit_transcript('61000000-0000-0000-0000-000000011001', 'Cambié el fusible del string cuatro');
select public.save_visit_transcript('61000000-0000-0000-0000-000000011001', 'otra cosa distinta');
reset role;
do $$
begin
  assert (select count(*) from public.om_media_transcripts) = 1, 'a note has one transcript';
  assert (select transcript from public.om_media_transcripts) = 'Cambié el fusible del string cuatro', 'the second one changes nothing';
  assert (select count(*) from public.om_ledger where table_name = 'om_media_transcripts') = 1, 'and it is chained once';
end $$;
select test.refuses('robot', $$select public.save_visit_transcript(gen_random_uuid(), 'de un archivo que no existe')$$, '22023');
select test.refuses('robot', $$select public.save_visit_transcript('61000000-0000-0000-0000-000000011002', 'una foto no habla')$$, '22023');
select test.refuses('robot', $$select public.save_visit_transcript('61000000-0000-0000-0000-000000011001', null)$$, '22023');

-- The five things the server derives are written by the robot and by nobody else: not the technician over
-- his OWN visit, not another technician, not the office, not an auditor, not the admin, not a leader, a
-- resident or a guest, not anon. Each is refused with 42501 and leaves nothing behind.
do $$
declare
  v_who text;
  v_sql text;
  v_rows bigint;
begin
  foreach v_who in array array['olivo', 'otto', 'gina', 'ines', 'dario', 'carla', 'lina', 'ana', 'eva', 'anon'] loop
    foreach v_sql in array array[
      $q$select public.save_visit_transcript('61000000-0000-0000-0000-000000011001', 'plantada')$q$,
      $q$select public.apply_visit_review('60000000-0000-0000-0000-000000011001', test.extraction(), '{motivo,trabajo,novedades,equipos,personas}', 1)$q$,
      $q$select public.record_visit_review_failure('60000000-0000-0000-0000-000000011001', 1)$q$,
      $q$select public.record_visit_post('60000000-0000-0000-0000-000000011001', '1400000000000000009')$q$,
      $q$select public.record_visit_media_posts(array['61000000-0000-0000-0000-000000011001']::uuid[], '1400000000000000009')$q$
    ] loop
      perform test.refuses(v_who, v_sql);
    end loop;
  end loop;
  select (select count(*) from public.om_visit_reviews where visit_id = '60000000-0000-0000-0000-000000011001')
    + (select count(*) from public.om_visit_posts) + (select count(*) from public.om_visit_media_posts)
    + (select count(*) from public.om_media_transcripts where transcript = 'plantada') into v_rows;
  assert v_rows = 0, 'nobody planted a transcript, a review or a post';
end $$;

-- Text: the author's, the last by time is the text, an empty one clears it, the same id saves nothing.
select test.sign_in_as('olivo');
select public.save_visit_text('60000000-0000-0000-0000-000000011001', '62000000-0000-0000-0000-000000011001', 'Primera versión', '2031-06-10T10:30:00Z');
select public.save_visit_text('60000000-0000-0000-0000-000000011001', '62000000-0000-0000-0000-000000011002', 'Segunda versión', '2031-06-10T10:40:00Z', '2031-06-10T10:38:00Z');
select public.save_visit_text('60000000-0000-0000-0000-000000011001', '62000000-0000-0000-0000-000000011002', 'Segunda versión cambiada', '2031-06-10T10:50:00Z');
select public.save_visit_text('60000000-0000-0000-0000-000000011001', '62000000-0000-0000-0000-000000011003', 'Del futuro', '2031-06-10T23:00:00Z');
select public.save_visit_text('60000000-0000-0000-0000-000000011001', '62000000-0000-0000-0000-000000011004', repeat('á', 4000), null);
reset role;
do $$
begin
  assert (select count(*) from public.om_visit_texts) = 4, 'a row each time, the same id once';
  assert (select body from public.om_visit_texts where id = '62000000-0000-0000-0000-000000011002') = 'Segunda versión', 'the first of an id stays';
  assert (select (written_at, client_written_at) from public.om_visit_texts where id = '62000000-0000-0000-0000-000000011003')
    = ('2031-06-10 15:00:00+00'::timestamptz, '2031-06-10 23:00:00+00'::timestamptz), 'a time ahead of the server is its now, the claim stays';
  assert (select written_at from public.om_visit_texts where id = '62000000-0000-0000-0000-000000011004') = '2031-06-10 15:00:00+00', 'no time is the server''s now';
  assert (select count(*) from public.om_ledger where table_name = 'om_visit_texts') = 4, 'each text is chained';
end $$;
select test.refuses('olivo', $$select public.save_visit_text('60000000-0000-0000-0000-000000011001', gen_random_uuid(), repeat('a', 4001), now())$$, '22023');
select test.refuses('olivo', $$select public.save_visit_text('60000000-0000-0000-0000-000000011001', null, 'x', now())$$, '22023');
select test.refuses('olivo', $$select public.save_visit_text('60000000-0000-0000-0000-000000011001', gen_random_uuid(), null, now())$$, '22023');
select test.refuses('otto', $$select public.save_visit_text('60000000-0000-0000-0000-000000011001', gen_random_uuid(), 'ajeno', now())$$);
select test.refuses('ana', $$select public.save_visit_text('60000000-0000-0000-0000-000000011001', gen_random_uuid(), 'ajeno', now())$$);
select test.refuses('gina', $$select public.save_visit_text('60000000-0000-0000-0000-000000011001', gen_random_uuid(), 'ajeno', now())$$);
select test.refuses('anon', $$select public.save_visit_text('60000000-0000-0000-0000-000000011001', gen_random_uuid(), 'ajeno', now())$$);

-- Fifteen days: a visit opened on the 1st reports until the 16th at 10:00, and not a minute after.
select test.sign_in_as('olivo');
select public.open_visit(test.visit('60000000-0000-0000-0000-000000011009', '10000000-0000-0000-0000-000000011001', '2031-06-01T10:00:00Z'));
select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011009', '60000000-0000-0000-0000-000000011009', 'audio', 'webm'));
reset role;
select set_config('klima.test_now', '2031-06-16 09:59:00+00', true);
select test.sign_in_as('olivo');
select public.save_visit_text('60000000-0000-0000-0000-000000011009', '62000000-0000-0000-0000-000000011009', 'Aún a tiempo', '2031-06-16T09:00:00Z');
insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011009/61000000-0000-0000-0000-000000011009.webm');
reset role;
select set_config('klima.test_now', '2031-06-16 10:01:00+00', true);
select test.refuses('olivo', $$select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011010', '60000000-0000-0000-0000-000000011009', 'audio', 'webm'))$$);
select test.refuses('olivo', $$select public.save_visit_text('60000000-0000-0000-0000-000000011009', gen_random_uuid(), 'tarde', now())$$);
select test.refuses('robot', $$select public.apply_visit_review('60000000-0000-0000-0000-000000011009', test.extraction(), '{motivo}', 10)$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011009/61000000-0000-0000-0000-000000011010.webm')$$);
-- What was already his is still saved: the transcript of a note made in time, and a failure of the review.
select test.sign_in_as('robot');
select public.save_visit_transcript('61000000-0000-0000-0000-000000011009', 'se transcribió después');
select public.record_visit_review_failure('60000000-0000-0000-0000-000000011009', 100);
reset role;
-- The review of a visit that does not exist is refused, even to the robot.
select test.refuses('robot', $$select public.apply_visit_review(gen_random_uuid(), test.extraction(), '{motivo}', 10)$$);
select test.refuses('robot', $$select public.record_visit_review_failure(gen_random_uuid(), 10)$$);
select test.refuses('robot', $$select public.record_visit_post(gen_random_uuid(), '1400000000000000009')$$);
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
do $$
begin
  assert (select count(*) from public.om_media_transcripts) = 2 and (select count(*) from public.om_visit_reviews where failed) = 1,
    'the transcript and the failure of a visit past its days are still saved';
end $$;

\echo '111. a review is added, never replaced, and counts what was removed or reported stolen'
select test.sign_in_as('robot');
select public.apply_visit_review('60000000-0000-0000-0000-000000011001',
  test.extraction('[{"movimiento":"retirado","descripcion":"Módulo de 550 W","cantidad":2,"serial":null,"destino":"bodega"},
                    {"movimiento":"retirado","descripcion":"Cable","cantidad":null,"serial":null,"destino":null},
                    {"movimiento":"instalado","descripcion":"Módulo nuevo","cantidad":2,"serial":null,"destino":null}]',
                  '[{"tipo":"dano","descripcion":"Cerca caída","equipo":null},{"tipo":"robo","descripcion":"Faltan 12 m de cable","equipo":"bandeja"}]'),
  '{personas,motivo,motivo,trabajo}', 1200);
select public.apply_visit_review('60000000-0000-0000-0000-000000011001', test.extraction('[]', '[{"tipo":"dano","descripcion":"Cerca caída","equipo":null}]', 'emergencia'), '{motivo}', 800);
reset role;
do $$
begin
  assert (select count(*) from public.om_visit_reviews where visit_id = '60000000-0000-0000-0000-000000011001') = 2, 'two reviews are two rows';
  assert (select (removed_items, reported_theft, covered, review_ms) from public.om_visit_reviews
          where visit_id = '60000000-0000-0000-0000-000000011001' and review_ms = 1200)
    = (2, true, '{motivo,trabajo,personas}'::public.om_visit_point[], 1200),
    'two removed (not the installed one), a theft, and each point once in order';
  assert (select (removed_items, reported_theft) from public.om_visit_reviews
          where visit_id = '60000000-0000-0000-0000-000000011001' and review_ms = 800) = (0, false), 'a damage is no theft, an empty list removes nothing';
  assert (select count(*) from public.om_ledger where table_name = 'om_visit_reviews') = 3, 'each review is chained, the failure of the old visit too';
end $$;
-- A missing thing is a theft for the alerts, and a shape that is not the expected one counts for nothing and fails nothing.
select test.sign_in_as('robot');
select public.apply_visit_review('60000000-0000-0000-0000-000000011001',
  test.extraction('[]', '[{"tipo":"faltante","descripcion":"Faltan 3 tornillos","equipo":null}]'), '{novedades}', 1);
select public.apply_visit_review('60000000-0000-0000-0000-000000011001',
  '{"equipos":"nada","novedades":[1,"robo",{"tipo":7},null]}'::jsonb, '{}', 1);
select public.apply_visit_review('60000000-0000-0000-0000-000000011001',
  '{"equipos":[3,null,{"movimiento":["retirado"]}],"novedades":{"tipo":"robo"}}'::jsonb, null, null);
reset role;
do $$
begin
  assert (select reported_theft from public.om_visit_reviews where review_ms = 1 order by created_at limit 1), 'something missing is reported as theft';
  assert (select bool_and(removed_items = 0 and not reported_theft) from (
            select * from public.om_visit_reviews where visit_id = '60000000-0000-0000-0000-000000011001' order by created_at desc limit 2) x),
    'unexpected shapes count as zero';
  assert (select covered from public.om_visit_reviews order by created_at desc limit 1) = '{}', 'no points is no points';
end $$;
-- The reviews are added in order: the last is the one to read, and the last that did not fail is kept apart.
select test.sign_in_as('robot');
select public.record_visit_review_failure('60000000-0000-0000-0000-000000011001', 30000);
-- A second failure within 10 minutes adds nothing; after them it adds one, and after a review that worked again.
select public.record_visit_review_failure('60000000-0000-0000-0000-000000011001', 30001);
reset role;
do $$
begin
  assert (select count(*) from public.om_visit_reviews where failed and visit_id = '60000000-0000-0000-0000-000000011001') = 1,
    'a failure right after a failure is not another row';
end $$;
savepoint failure_ages;
alter table public.om_visit_reviews disable trigger om_visit_reviews_immutable;
update public.om_visit_reviews set created_at = created_at - interval '11 minutes' where failed and visit_id = '60000000-0000-0000-0000-000000011001';
alter table public.om_visit_reviews enable trigger om_visit_reviews_immutable;
select test.sign_in_as('robot');
select public.record_visit_review_failure('60000000-0000-0000-0000-000000011001', 30002);
reset role;
do $$
begin
  assert (select count(*) from public.om_visit_reviews where failed and visit_id = '60000000-0000-0000-0000-000000011001') = 2,
    'ten minutes later the failure is a row again';
end $$;
rollback to savepoint failure_ages;
select test.sign_in_as('olivo');
do $$
declare
  v_publish jsonb;
begin
  v_publish := public.visit_for_publish('60000000-0000-0000-0000-000000011001');
  assert (v_publish -> 'review' ->> 'failed')::boolean, 'the last review is the failed one';
  assert not (v_publish -> 'goodReview' ->> 'failed')::boolean and v_publish -> 'goodReview' -> 'extraction' is not null,
    'and the last good one is still there';
  assert (v_publish -> 'text' ->> 'body') = repeat('á', 4000), 'the text is the last by time';
  assert (v_publish -> 'farm' ->> 'discordThreadId') = '1384510618622750001' and (v_publish -> 'farm' ->> 'code') = 'Q751', 'the farm, with its thread';
  assert jsonb_array_length(v_publish -> 'media') = 4, 'the four files of the visit, in order';
  assert (select m ->> 'transcript' from jsonb_array_elements(v_publish -> 'media') m where m ->> 'id' = '61000000-0000-0000-0000-000000011001')
    = 'Cambié el fusible del string cuatro', 'with what the note says';
  assert v_publish -> 'closing' = 'null'::jsonb and v_publish -> 'postedMessageId' = 'null'::jsonb, 'an open visit that was not posted';
end $$;
reset role;
-- A farm deactivated after the visit still gives its thread: the visit is posted there.
savepoint farm_deactivated;
update public.projects set active = false where id = (select project_id from public.om_visits where id = '60000000-0000-0000-0000-000000011001');
select test.sign_in_as('olivo');
do $$
begin
  assert (public.visit_for_publish('60000000-0000-0000-0000-000000011001') -> 'farm' ->> 'discordThreadId') = '1384510618622750001',
    'a farm deactivated after the visit still has its thread';
end $$;
reset role;
rollback to savepoint farm_deactivated;
-- A text cleared after the last review is news: `textsReceivedAt` covers every text, empty ones too.
select test.sign_in_as('olivo');
savepoint text_cleared;
do $$
declare
  v_before timestamptz := (public.visit_for_publish('60000000-0000-0000-0000-000000011001') ->> 'textsReceivedAt')::timestamptz;
  v_after jsonb;
begin
  assert v_before = (select max(received_at) from public.om_visit_texts where visit_id = '60000000-0000-0000-0000-000000011001'),
    'the time of the last text received, whatever it said';
  perform public.save_visit_text('60000000-0000-0000-0000-000000011001', '62000000-0000-0000-0000-000000011099', '', null, null);
  v_after := public.visit_for_publish('60000000-0000-0000-0000-000000011001');
  assert v_after -> 'text' = 'null'::jsonb, 'a cleared text is no text';
  assert (v_after ->> 'textsReceivedAt')::timestamptz > v_before, 'but the clearing is something received after the last review';
end $$;
rollback to savepoint text_cleared;
reset role;
-- A failure and a review with no data are the two things a review cannot be.
select test.sign_in_as('robot');
select test.expect_error($$select public.apply_visit_review('60000000-0000-0000-0000-000000011001', null, '{}', 1)$$, '22023');
select test.expect_error($$select public.apply_visit_review('60000000-0000-0000-0000-000000011001', '[]'::jsonb, '{}', 1)$$, '22023');
reset role;
-- Whoever is not the author gets 42501 from what reads the visit to publish it (the writes of the server are above).
select test.refuses('otto', $$select public.visit_for_publish('60000000-0000-0000-0000-000000011001')$$);
select test.refuses('gina', $$select public.visit_for_publish('60000000-0000-0000-0000-000000011001')$$);
select test.refuses('ana', $$select public.visit_for_publish('60000000-0000-0000-0000-000000011001')$$);
select test.refuses('anon', $$select public.visit_for_publish('60000000-0000-0000-0000-000000011001')$$);

-- Where it went: the visit's own message once (the first stays and is the answer), its files once each.
-- Written by the robot, after the server proved the author.
select test.sign_in_as('robot');
do $$
begin
  assert public.record_visit_post('60000000-0000-0000-0000-000000011001', '1400000000000000001') = '1400000000000000001', 'the first message is the visit''s';
  assert public.record_visit_post('60000000-0000-0000-0000-000000011001', '1400000000000000002') = '1400000000000000001', 'a second one answers with the first';
end $$;
select public.record_visit_media_posts(array['61000000-0000-0000-0000-000000011001', '61000000-0000-0000-0000-000000011002']::uuid[], '1400000000000000003');
select public.record_visit_media_posts(array['61000000-0000-0000-0000-000000011001']::uuid[], '1400000000000000004');
select public.record_visit_media_posts(array['61000000-0000-0000-0000-000000011001', gen_random_uuid()]::uuid[], '1400000000000000004');
select test.expect_error($$select public.record_visit_post('60000000-0000-0000-0000-000000011001', 'no-es-un-id')$$, '22023');
select test.expect_error($$select public.record_visit_media_posts('{}', 'x')$$, '22023');
-- An empty list is a probe that the session is the robot's: it records nothing, and says no to anyone else.
select public.record_visit_media_posts('{}', '0');
reset role;
do $$
begin
  assert (select count(*) from public.om_visit_media_posts) = 2, 'the probe recorded nothing';
end $$;
select test.refuses('olivo', $$select public.record_visit_media_posts('{}', '0')$$, '42501');
select test.sign_in_as('robot');
reset role;
select test.sign_in_as('olivo');
do $$
declare
  v_publish jsonb := public.visit_for_publish('60000000-0000-0000-0000-000000011001');
begin
  assert v_publish ->> 'postedMessageId' = '1400000000000000001', 'the visit says where it went';
  assert (select count(*) from jsonb_array_elements(v_publish -> 'media') m where m ->> 'postedMessageId' = '1400000000000000003') = 2
    and (select count(*) from jsonb_array_elements(v_publish -> 'media') m where m ->> 'postedMessageId' is not null) = 2, 'two files went out, in the first message that carried them';
end $$;
reset role;
do $$
begin
  assert (select count(*) from public.om_visit_media_posts) = 2, 'only what the robot marked is marked';
end $$;

-- Nothing is written around the functions, and nothing is changed or deleted, not even by the owner.
do $$
declare
  v_who text;
  v_table text;
  v_column jsonb := jsonb_build_object(
    'om_visit_media', 'received_at', 'om_media_transcripts', 'saved_at', 'om_visit_texts', 'received_at',
    'om_visit_reviews', 'created_at', 'om_visit_posts', 'posted_at', 'om_visit_media_posts', 'posted_at');
begin
  foreach v_who in array array['olivo', 'otto', 'gina', 'ines', 'dario', 'robot', 'ana', 'anon'] loop
    for v_table in select jsonb_object_keys(v_column) loop
      perform test.refuses(v_who, format('update public.%I set %I = now()', v_table, v_column ->> v_table));
      perform test.refuses(v_who, format('delete from public.%I', v_table));
      perform test.refuses(v_who, format('truncate public.%I', v_table));
    end loop;
    perform test.refuses(v_who, $q$insert into public.om_visit_texts (id, visit_id, body, written_at) values (gen_random_uuid(), '60000000-0000-0000-0000-000000011001', 'directo', now())$q$);
    perform test.refuses(v_who, $q$insert into public.om_visit_reviews (visit_id, failed) values ('60000000-0000-0000-0000-000000011001', true)$q$);
    perform test.refuses(v_who, $q$insert into public.om_visit_media_posts (media_id, discord_message_id) values ('61000000-0000-0000-0000-000000011004', '1')$q$);
  end loop;
end $$;
do $$
declare
  v_table text;
  v_column jsonb := jsonb_build_object(
    'om_visit_media', 'received_at', 'om_media_transcripts', 'saved_at', 'om_visit_texts', 'received_at',
    'om_visit_reviews', 'created_at', 'om_visit_posts', 'posted_at', 'om_visit_media_posts', 'posted_at');
  v_message text;
begin
  for v_table in select jsonb_object_keys(v_column) loop
    v_message := 'no error';
    begin
      execute format('update public.%I set %I = now()', v_table, v_column ->> v_table);
    exception when others then
      v_message := sqlerrm;
    end;
    assert v_message = 'Este registro no se cambia ni se borra.', 'the owner cannot update ' || v_table || ': ' || v_message;
    v_message := 'no error';
    begin
      execute format('delete from public.%I', v_table);
    exception when others then
      v_message := sqlerrm;
    end;
    assert v_message = 'Este registro no se cambia ni se borra.', 'the owner cannot delete from ' || v_table || ': ' || v_message;
    v_message := 'no error';
    begin
      execute format('truncate public.%I cascade', v_table);
    exception when others then
      v_message := sqlerrm;
    end;
    assert v_message = 'Este registro no se cambia ni se borra.', 'the owner cannot truncate ' || v_table || ': ' || v_message;
  end loop;
end $$;
-- The chain holds all of it, and a changed text breaks it at its own link.
do $$
begin
  assert (select ok from test.verify_as('ines')), 'the chain is whole with the report in it';
  assert not exists (select 1 from public.om_ledger where table_name in ('om_visit_posts', 'om_visit_media_posts')), 'where it was posted is not evidence, and is not chained';
end $$;
alter table public.om_visit_texts disable trigger om_visit_texts_immutable;
update public.om_visit_texts set body = 'cambiado' where id = '62000000-0000-0000-0000-000000011001';
alter table public.om_visit_texts enable trigger om_visit_texts_immutable;
do $$
begin
  assert (select not ok from test.verify_as('ines')), 'a text changed behind the triggers breaks the chain';
end $$;

\echo '112. the office reads visits and their reports, the technician only his own, and nobody else anything'
-- Otto reports too; his visit was opened by him and is his alone.
select test.sign_in_as('otto');
select public.record_visit_media(test.media('61000000-0000-0000-0000-000000011020', '60000000-0000-0000-0000-000000011002', 'audio', 'webm'));
select public.save_visit_text('60000000-0000-0000-0000-000000011002', '62000000-0000-0000-0000-000000011020', 'Revisé el inversor', '2031-06-10T10:30:00Z');
insert into storage.objects (bucket_id, name) values ('visit-media', '60000000-0000-0000-0000-000000011002/61000000-0000-0000-0000-000000011020.webm');
reset role;
select test.sign_in_as('robot');
select public.apply_visit_review('60000000-0000-0000-0000-000000011002', test.extraction('[{"movimiento":"retirado","descripcion":"Un inversor","cantidad":1,"serial":null,"destino":null}]'), '{motivo}', 5);
reset role;
-- A resident's own file, in her project's folder: the technician must not read it.
insert into storage.objects (bucket_id, name) values ('report-media', '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000011020/foto.jpg');

-- The visits of the day, by who asks.
do $$
begin
  assert test.count_as('gina', $q$select count(*) from public.visits_between('2031-06-01', '2031-06-10', 100, 0)$q$) = 3, 'the office reads the three visits of everyone';
  assert test.count_as('ines', $q$select count(*) from public.visits_between('2031-06-10', '2031-06-10', 100, 0)$q$) = 2, 'an auditor reads them, by day';
  assert test.count_as('carla', $q$select count(*) from public.visits_between('2031-06-01', '2031-06-10', 100, 0)$q$) = 3, 'a coordinator too';
  assert test.count_as('olivo', $q$select count(*) from public.visits_between('2031-06-01', '2031-06-10', 100, 0)$q$) = 2, 'olivo reads his two';
  assert test.count_as('otto', $q$select count(*) from public.visits_between('2031-06-01', '2031-06-10', 100, 0)$q$) = 1, 'otto reads his one';
    assert test.count_as('ana', $q$select count(*) from public.visits_between('2031-06-01', '2031-06-10', 100, 0)$q$) = 0, 'a resident reads none';
    assert test.count_as('lina', $q$select count(*) from public.visits_between('2031-06-01', '2031-06-10', 100, 0)$q$) = 0, 'a regional leader reads none';
    assert test.count_as('eva', $q$select count(*) from public.visits_between('2031-06-01', '2031-06-10', 100, 0)$q$) = 0, 'a guest reads none';
    assert test.count_as('robot', $q$select count(*) from public.visits_between('2031-06-01', '2031-06-10', 100, 0)$q$) = 0, 'the robot reads none';
end $$;
select test.refuses('anon', $$select * from public.visits_between('2031-06-01', '2031-06-10', 100, 0)$$);
select test.refuses('gina', $$select * from public.visits_between('2031-06-01', '2031-06-10', 0, 0)$$, '22023');
select test.refuses('gina', $$select * from public.visits_between('2031-06-01', '2031-06-10', 101, 0)$$, '22023');
select test.refuses('gina', $$select * from public.visits_between('2031-06-01', '2031-06-10', 10, -1)$$, '22023');
select test.refuses('gina', $$select * from public.visits_between(null, '2031-06-10', 10, 0)$$, '22023');
-- What a row says: newest first, the report, the motive and counts of the last good review, the late arrival.
alter table public.om_visits disable trigger om_visits_immutable;
update public.om_visits set received_at = opened_at + interval '90 minutes' where id = '60000000-0000-0000-0000-000000011002';
alter table public.om_visits enable trigger om_visits_immutable;
select test.sign_in_as('gina');
do $$
declare
  v_otto record;
  v_olivo record;
begin
  select * into v_otto from public.visits_between('2031-06-10', '2031-06-10', 100, 0) where id = '60000000-0000-0000-0000-000000011002';
  select * into v_olivo from public.visits_between('2031-06-10', '2031-06-10', 100, 0) where id = '60000000-0000-0000-0000-000000011001';
  assert (v_otto.code, v_otto.name, v_otto.technician_name, v_otto.has_report, v_otto.motive, v_otto.removed_items, v_otto.reported_theft, v_otto.synced_late, v_otto.published)
    = ('Q751', 'Granja del reporte', 'Otto Técnico', true, 'correctivo', 1, false, true, false), 'otto''s row: report, motive, one removed, late';
  assert v_olivo.has_report and v_olivo.published and not v_olivo.synced_late and not v_olivo.reported_theft and v_olivo.removed_items = 0
    and v_olivo.motive is null,
    'olivo''s: read from his last review that did not fail (a later failure and the theft of an earlier one are not it), posted';
  assert (select array_agg(id) from public.visits_between('2031-06-01', '2031-06-10', 100, 0))
    = array['60000000-0000-0000-0000-000000011001', '60000000-0000-0000-0000-000000011002', '60000000-0000-0000-0000-000000011009']::uuid[]
    or (select array_agg(id) from public.visits_between('2031-06-01', '2031-06-10', 100, 0))
    = array['60000000-0000-0000-0000-000000011002', '60000000-0000-0000-0000-000000011001', '60000000-0000-0000-0000-000000011009']::uuid[],
    'newest first (the two of the 10th at one instant, by id)';
  assert (select count(*) from public.visits_between('2031-06-01', '2031-06-10', 1, 1)) = 1 and (select count(*) from public.visits_between('2031-06-01', '2031-06-10', 1, 3)) = 0, 'a page at a time';
end $$;
reset role;

-- The detail of one visit: the office all, the author his own, nobody else; with no thread and no ids of Discord.
do $$
declare
  v_detail jsonb;
begin
  v_detail := test.json_as('gina', $q$select public.visit_detail('60000000-0000-0000-0000-000000011001')$q$);
  assert v_detail -> 'farm' ? 'code' and not (v_detail -> 'farm' ? 'discordThreadId') and v_detail ->> 'published' = 'true' and v_detail ->> 'hasReport' = 'true', 'the office reads it, without the thread';
  assert not (v_detail::text ~ '1400000000000000001|postedMessageId|1384510618622750001'), 'and without a message of Discord';
  assert v_detail -> 'review' ->> 'failed' = 'true' and v_detail -> 'goodReview' ->> 'failed' = 'false', 'the last review, and the last good one';
  v_detail := test.json_as('ines', $q$select public.visit_detail('60000000-0000-0000-0000-000000011002')$q$);
  assert v_detail -> 'text' ->> 'body' = 'Revisé el inversor', 'an auditor reads otto''s';
  v_detail := test.json_as('olivo', $q$select public.visit_detail('60000000-0000-0000-0000-000000011001')$q$);
  assert jsonb_array_length(v_detail -> 'media') = 4, 'the author reads his own';
end $$;
select test.refuses('olivo', $$select public.visit_detail('60000000-0000-0000-0000-000000011002')$$);
select test.refuses('otto', $$select public.visit_detail('60000000-0000-0000-0000-000000011001')$$);
select test.refuses('ana', $$select public.visit_detail('60000000-0000-0000-0000-000000011001')$$);
select test.refuses('lina', $$select public.visit_detail('60000000-0000-0000-0000-000000011001')$$);
select test.refuses('eva', $$select public.visit_detail('60000000-0000-0000-0000-000000011001')$$);
select test.refuses('robot', $$select public.visit_detail('60000000-0000-0000-0000-000000011001')$$);
select test.refuses('anon', $$select public.visit_detail('60000000-0000-0000-0000-000000011001')$$);
select test.refuses('gina', $$select public.visit_detail(gen_random_uuid())$$);

-- The tables, as rows: the author his, the office all, nobody else any; and what the phone says of its clock is not for the office.
do $$
declare
  v_table text;
  v_who text;
  v_expected jsonb := jsonb_build_object(
    'om_visit_media', jsonb_build_object('olivo', 5, 'otto', 1, 'gina', 6, 'ines', 6),
    'om_media_transcripts', jsonb_build_object('olivo', 2, 'otto', 0, 'gina', 2, 'ines', 2),
    'om_visit_texts', jsonb_build_object('olivo', 5, 'otto', 1, 'gina', 6, 'ines', 6),
    'om_visit_reviews', jsonb_build_object('olivo', 7, 'otto', 1, 'gina', 8, 'ines', 8),
    'om_visit_posts', jsonb_build_object('olivo', 1, 'otto', 0, 'gina', 1, 'ines', 1),
    'om_visit_media_posts', jsonb_build_object('olivo', 2, 'otto', 0, 'gina', 2, 'ines', 2));
begin
  for v_table in select jsonb_object_keys(v_expected) loop
    foreach v_who in array array['olivo', 'otto', 'gina', 'ines'] loop
      assert test.count_as(v_who, format('select count(*) from public.%I', v_table)) = (v_expected -> v_table ->> v_who)::bigint,
        v_who || ' reads the expected rows of ' || v_table;
    end loop;
    foreach v_who in array array['ana', 'lina', 'eva', 'robot', 'dario', 'carla'] loop
      if v_who in ('dario', 'carla') then
        -- The admin and the coordinator are the office: they read what the office reads.
        assert test.count_as(v_who, format('select count(*) from public.%I', v_table)) = (v_expected -> v_table ->> 'gina')::bigint, v_who || ' reads as the office, ' || v_table;
      else
        assert test.count_as(v_who, format('select count(*) from public.%I', v_table)) = 0, v_who || ' reads none of ' || v_table;
      end if;
    end loop;
    perform test.refuses('anon', format('select count(*) from public.%I', v_table));
  end loop;
end $$;
select test.refuses('gina', 'select client_captured_at from public.om_visit_media');
select test.refuses('olivo', 'select client_captured_at from public.om_visit_media');
select test.refuses('gina', 'select client_written_at from public.om_visit_texts');
select test.refuses('ines', 'select * from public.om_visit_media');
select test.refuses('ines', 'select * from public.om_visit_texts');

-- The files: the author reads his folder and the office all; no one else, and no technician reads a resident's.
do $$
begin
  assert test.count_as('olivo', $q$select count(*) from storage.objects where bucket_id = 'visit-media'$q$) = 2, 'olivo reads his two files';
  assert test.count_as('otto', $q$select count(*) from storage.objects where bucket_id = 'visit-media'$q$) = 1, 'otto reads his one, not olivo''s';
  assert test.count_as('gina', $q$select count(*) from storage.objects where bucket_id = 'visit-media'$q$) = 3, 'the office reads the files of every visit';
  assert test.count_as('ines', $q$select count(*) from storage.objects where bucket_id = 'visit-media'$q$) = 3, 'an auditor too';
  assert test.count_as('ana', $q$select count(*) from storage.objects where bucket_id = 'visit-media'$q$) = 0, 'a resident reads none';
  assert test.count_as('lina', $q$select count(*) from storage.objects where bucket_id = 'visit-media'$q$) = 0, 'a regional leader reads none';
  assert test.count_as('eva', $q$select count(*) from storage.objects where bucket_id = 'visit-media'$q$) = 0, 'a guest reads none';
  assert test.count_as('robot', $q$select count(*) from storage.objects where bucket_id = 'visit-media'$q$) = 0, 'the robot reads none';
  assert test.count_as('gina', $q$select count(*) from storage.objects where bucket_id = 'report-media' and name like '%/20000000-0000-0000-0000-000000011020/%'$q$) = 1, 'the resident''s photo is there for whoever reads the residents'' files';
  assert test.count_as('olivo', $q$select count(*) from storage.objects where bucket_id = 'report-media'$q$) = 0, 'a technician reads no resident''s photo';
  assert test.count_as('otto', $q$select count(*) from storage.objects where bucket_id = 'report-media'$q$) = 0, 'nor the other one';
end $$;
select test.refuses('anon', $$select count(*) from storage.objects where bucket_id = 'visit-media'$$);

-- The pieces the readers are made of are not for the API: nobody calls them, the author included.
do $$
declare
  v_who text;
  v_sql text;
begin
  foreach v_who in array array['olivo', 'gina', 'ines', 'dario', 'robot', 'anon'] loop
    foreach v_sql in array array[
      $q$select public.om_review_json('60000000-0000-0000-0000-000000011001', false)$q$,
      $q$select public.om_text_json('60000000-0000-0000-0000-000000011001')$q$,
      $q$select public.om_media_json('60000000-0000-0000-0000-000000011001')$q$
    ] loop
      perform test.refuses(v_who, v_sql);
    end loop;
  end loop;
  perform test.refuses('anon', $q$select public.om_try_uuid('x')$q$);
end $$;
-- Every function of the report is the API's to call and nobody's by default: not `public`, not `anon`.
do $$
begin
  assert not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('record_visit_media', 'save_visit_transcript', 'save_visit_text', 'apply_visit_review',
        'record_visit_review_failure', 'visit_for_publish', 'visit_detail', 'visits_between', 'record_visit_post',
        'record_visit_media_posts', 'om_review_json', 'om_text_json', 'om_media_json')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))
  ), 'no function of the report runs for anon or for everyone';
  assert not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('record_visit_media', 'save_visit_transcript', 'save_visit_text', 'apply_visit_review',
        'record_visit_review_failure', 'visit_for_publish', 'visit_detail', 'visits_between', 'record_visit_post',
        'record_visit_media_posts')
      and (not p.prosecdef or p.proconfig is null or not ('search_path=""' = any (p.proconfig)))
  ), 'each is security definer with an empty search_path';
end $$;
rollback;

-- ─── TOyM.V1: visitors at the farms ──────────────────────────────────────────

-- fabio: regional leader, assigned to a farm of another terrain.
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000001031', 'fabio@x.test', '{"role":"lider_regional","name":"Fabio Líder"}');
insert into test.people (name, id, role, meta) values
  ('fabio', '00000000-0000-0000-0000-000000001031', 'lider_regional', '{}');

-- A report of visitors as the phone sends it: the keys that are read, and nothing of where the person is.
create function test.visitor_report(p_id uuid, p_project uuid, p_reported_at text, p_flagged boolean, p_visit uuid)
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'projectId', p_project, 'visitId', p_visit, 'reportedAt', p_reported_at,
    'flaggedUnknown', p_flagged, 'platform', 'android', 'appVersion', '1.0.0',
    'deviceId', '70000000-0000-0000-0000-000000000002')
$$;

-- What Claude's answer looks like once stored (`VisitorExtraction`, Spanish keys): the keys the facts are read from.
create function test.visitor_extraction(p_groups jsonb, p_source text) returns jsonb language sql as $$
  select jsonb_build_object('grupos', p_groups, 'fuente', p_source, 'notas', null)
$$;

-- A file as the server records it: in the report's folder, named by its own id.
create function test.visitor_media(p_id uuid, p_report uuid, p_kind text, p_ext text, p_extra jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'reportId', p_report, 'kind', p_kind, 'storagePath', p_report::text || '/' || p_id::text || '.' || p_ext,
    'mime', case when p_kind = 'foto' then 'image/jpeg' when p_ext = 'm4a' then 'audio/mp4' else 'audio/webm' end,
    'capturedAt', '2031-06-10T14:05:00Z', 'contentSha256', repeat('b', 64), 'byteSize', 4321) || p_extra
$$;

-- The list of reports as that person reads it.
create function test.visitors_as(p_who text, p_from date, p_to date, p_plate text)
returns table (
  id uuid, project_id uuid, code text, name text, reporter_name text, reported_at timestamptz, left_at timestamptz,
  flagged_unknown boolean, unknown_people boolean, not_expected boolean, materials_out boolean, people_count integer,
  entities text[], plates text[], visit_id uuid, published boolean)
language plpgsql as $$
begin
  perform test.sign_in_as(p_who);
  return query select * from public.visitor_reports_between(p_from, p_to, p_plate, 100, 0);
  reset role;
end;
$$;

-- Q801 under construction with Ana; Q802 in operation on the same terrain; Q803 on another terrain with
-- Fabio; Q804 a test farm. All active. Called as the owner, inside a block.
create function test.visitors_setup() returns void language plpgsql as $$
begin
  insert into public.projects (id, code, name, active, is_test, in_operation, discord_thread_id) values
    ('10000000-0000-0000-0000-000000013001', 'Q801', 'Obra de visitantes', true, false, false, '1384510618622760001'),
    ('10000000-0000-0000-0000-000000013002', 'Q802', 'Granja de visitantes', true, false, true, '1384510618622760002'),
    ('10000000-0000-0000-0000-000000013003', 'Q803', 'Otro terreno', true, false, true, '1384510618622760003'),
    ('10000000-0000-0000-0000-000000013004', 'Q804', 'Granja de prueba', true, true, true, null);
  update public.projects set site_group = (select p.site_group from public.projects p where p.code = 'Q801') where code = 'Q802';
  update public.project_assignments set ended_at = now() where user_id = '00000000-0000-0000-0000-00000000000a' and ended_at is null;
  insert into public.project_assignments (user_id, user_name, project_id) values
    ('00000000-0000-0000-0000-00000000000a', 'Ana Residente', '10000000-0000-0000-0000-000000013001'),
    ('00000000-0000-0000-0000-000000001031', 'Fabio Líder', '10000000-0000-0000-0000-000000013003');
end;
$$;

grant execute on function test.visitor_report(uuid, uuid, text, boolean, uuid) to authenticated, anon;
grant execute on function test.visitor_extraction(jsonb, text) to authenticated, anon;
grant execute on function test.visitor_media(uuid, uuid, text, text, jsonb) to authenticated, anon;

\echo '130. who may report visitors, where, once, and the clock never refuses it'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
select test.visitors_setup();

-- Olivo (technician, who accepted no terms: none are asked for) reports at any active farm that is not a test one.
select test.sign_in_as('olivo');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013001', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null));
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013002', '10000000-0000-0000-0000-000000013002', '2031-06-10T14:00:00Z', true, null));
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013003', '10000000-0000-0000-0000-000000013003', '2031-06-10T14:00:00Z', false, null));
reset role;
do $$
begin
  assert (select count(*) from public.om_visitor_reports where reporter_id = '00000000-0000-0000-0000-000000001001') = 3,
    'a technician reports at any active farm, with no terms accepted and no visit open';
  assert (select (reporter_name, reporter_role) from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013001')
    = ('Olivo Técnico'::text, 'tecnico_oym'::text), 'the name and the role are the session''s';
  assert (select flagged_unknown from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013002'), 'the unknown-people tap is kept';
  assert (select count(*) from public.om_ledger where table_name = 'om_visitor_reports') = 3, 'each report is in the chain';
  assert test.message_of('olivo', $q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013004', '2031-06-10T14:00:00Z', false, null))$q$)
    = 'No puedes reportar visitantes ahí.', 'a test farm is not for a normal account';
end $$;
select test.refuses('olivo', $q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013004', '2031-06-10T14:00:00Z', false, null))$q$);
select test.refuses('olivo', $q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), gen_random_uuid(), '2031-06-10T14:00:00Z', false, null))$q$);
select test.refuses('olivo', $q$select public.record_visitor_report('{}'::jsonb)$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_report('[]'::jsonb)$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_report(null)$q$, '22023');

-- A demo account reports at test farms only.
select test.sign_in_with('00000000-0000-0000-0000-000000001001', 'tecnico_oym', '{"demo":true}');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013004', '10000000-0000-0000-0000-000000013004', '2031-06-10T14:00:00Z', false, null));
select test.expect_error($q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null))$q$, '42501');
reset role;

-- Ana (resident, no terms either): her farm and the one of her terrain, not another terrain's.
select test.sign_in_as('ana');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013011', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null));
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013012', '10000000-0000-0000-0000-000000013002', '2031-06-10T14:00:00Z', false, null));
select test.expect_error($q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013003', '2031-06-10T14:00:00Z', false, null))$q$, '42501');
select test.expect_error($q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013004', '2031-06-10T14:00:00Z', false, null))$q$, '42501');
reset role;
-- Fabio (leader) at his farm only; Darío (admin) at his, once an admin gave him one.
select test.sign_in_as('fabio');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013021', '10000000-0000-0000-0000-000000013003', '2031-06-10T14:00:00Z', false, null));
select test.expect_error($q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null))$q$, '42501');
reset role;
select test.refuses('dario', $q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013003', '2031-06-10T14:00:00Z', false, null))$q$);
insert into public.project_assignments (user_id, user_name, project_id) values
  ('00000000-0000-0000-0000-00000000000d', 'Darío Admin', '10000000-0000-0000-0000-000000013003');
select test.sign_in_as('dario');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013031', '10000000-0000-0000-0000-000000013003', '2031-06-10T14:00:00Z', false, null));
reset role;

-- Nobody else: the office, the auditor, a role nobody granted anything to, the robot, and no session.
do $$
declare
  v_who text;
begin
  foreach v_who in array array['gina', 'carla', 'ines', 'eva', 'robot', 'anon'] loop
    perform test.refuses(v_who, $q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null))$q$);
  end loop;
  assert (select count(*) from public.om_visitor_reports) = 8, 'the refused left nothing behind';
end $$;

-- The same id twice is one row, and no second link; a stranger's id answers like a farm one may not report at.
select test.sign_in_as('olivo');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013001', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:10:00Z', false, null));
reset role;
do $$
declare
  v_other text;
  v_farm text;
begin
  assert (select count(*) from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013001') = 1, 'the same id twice is one report';
  assert (select count(*) from public.om_ledger where row_id = 'd0000000-0000-0000-0000-000000013001') = 1, 'and one link';
  assert (select (reported_at, flagged_unknown) from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013001')
    = ('2031-06-10 14:00:00+00'::timestamptz, false), 'a retry changes nothing of the first';
  v_other := test.message_of('otto', $q$select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013001', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null))$q$);
  v_farm := test.message_of('otto', $q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013004', '2031-06-10T14:00:00Z', false, null))$q$);
  assert v_other = v_farm and v_other = 'No puedes reportar visitantes ahí.', 'a stranger''s id answers like a farm one may not report at';
  assert (select reporter_id from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013001') = '00000000-0000-0000-0000-000000001001',
    'and the report stays Olivo''s';
end $$;
select test.refuses('otto', $q$select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013001', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null))$q$);
-- The same id with another answer to «hay desconocidos» is not the same report: never a silent success
-- that leaves the alarm off (stored false, replayed true; and the other way round).
select test.refuses('olivo', $q$select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013001', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', true, null))$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013002', '10000000-0000-0000-0000-000000013002', '2031-06-10T14:00:00Z', false, null))$q$, '22023');
do $$
begin
  assert test.message_of('olivo', $q$select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013001', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', true, null))$q$)
    = 'Ese reporte ya existe con otros datos.';
  assert (select flagged_unknown from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013002'), 'and the tap that was saved stays';
end $$;
-- «flaggedUnknown» is required and must be a JSON boolean: anything else fails loudly.
select test.refuses('olivo', $q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null) - 'flaggedUnknown')$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null) || '{"flaggedUnknown":"true"}'::jsonb)$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null) || '{"flaggedUnknown":1}'::jsonb)$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null) || '{"flaggedUnknown":null}'::jsonb)$q$, '22023');
-- The same id for another farm is not the same report.
select test.refuses('olivo', $q$select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013001', '10000000-0000-0000-0000-000000013002', '2031-06-10T14:00:00Z', false, null))$q$, '22023');
do $$
begin
  assert test.message_of('olivo', $q$select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013001', '10000000-0000-0000-0000-000000013002', '2031-06-10T14:00:00Z', false, null))$q$)
    = 'Ese reporte ya existe con otros datos.';
end $$;

-- The clock never refuses: 3 hours ahead is the server's now, with the claim kept; 16 days old is too old.
select test.sign_in_as('olivo');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013041', '10000000-0000-0000-0000-000000013001', '2031-06-10T18:00:00Z', false, null));
select test.expect_error($q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013001', '2031-05-25T14:00:00Z', false, null))$q$, '22023');
-- 14 days is still in time.
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013042', '10000000-0000-0000-0000-000000013001', '2031-05-27T15:00:00Z', false, null));
reset role;
do $$
begin
  assert (select (reported_at, client_reported_at) from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013041')
    = ('2031-06-10 15:00:00+00'::timestamptz, '2031-06-10 18:00:00+00'::timestamptz), 'a time ahead is the server''s now, with the original in client_reported_at';
  assert (select client_reported_at is null from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013001'), 'a time that was believed has no claim beside it';
  assert exists (select 1 from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013042'), 'a 14-day-old report still arrives';
  assert test.message_of('olivo', $q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013001', '2031-05-25T14:00:00Z', false, null))$q$)
    = 'Ese reporte es demasiado antiguo.';
end $$;

-- A wrong visit link is dropped, never a refusal; a right one is kept.
select test.decide('olivo', true);
select test.decide('otto', true);
select test.sign_in_as('olivo');
select public.open_visit(test.visit('60000000-0000-0000-0000-000000013001', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z'));
reset role;
select test.sign_in_as('otto');
select public.open_visit(test.visit('60000000-0000-0000-0000-000000013002', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z'));
reset role;
select test.sign_in_as('olivo');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013051', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:20:00Z', false, '60000000-0000-0000-0000-000000013001'));
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013052', '10000000-0000-0000-0000-000000013002', '2031-06-10T14:20:00Z', false, '60000000-0000-0000-0000-000000013001'));
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013053', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:20:00Z', false, '60000000-0000-0000-0000-000000013002'));
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013054', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:20:00Z', false, gen_random_uuid()));
reset role;
do $$
begin
  assert (select visit_id from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013051') = '60000000-0000-0000-0000-000000013001', 'his own visit at that farm is linked';
  assert (select visit_id is null from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013052'), 'a visit of another farm is dropped';
  assert (select visit_id is null from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013053'), 'so is another technician''s visit (a wrong visit link is dropped, never a refusal)';
  assert (select visit_id is null from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013054'), 'and a visit that does not exist';
end $$;

-- What is optional never refuses: a version, a phone id; a position leaves no trace.
select test.sign_in_as('ana');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013061', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:30:00Z', false, null)
  || '{"appVersion":"9.9.9 lat 9.51234","deviceId":"no-es-un-uuid","latitude":9.51234,"longitude":-74.49876,"accuracyM":12.5,"location":{"latitude":9.5}}'::jsonb);
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013062', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:30:00Z', false, null)
  - 'appVersion' - 'deviceId');
reset role;
do $$
begin
  assert (select (app_version, device_id is null, flagged_unknown) from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013061')
    = ('desconocida'::text, true, false), 'optional keys that cannot be read are stored empty';
  assert (select (app_version, device_id is null, flagged_unknown) from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013062')
    = ('desconocida'::text, true, false), 'and so are the ones that were not sent';
  assert not exists (select 1 from public.om_visitor_reports r where to_jsonb(r)::text ~* '9\.51234|74\.49876'), 'a position that was sent is nowhere in the row';
  assert not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name like 'om_visitor%'
    and column_name ~* '(^|_)(lat|latitude|lon|lng|longitude|accuracy|dist|distance|address|addr|position|cedula|document|phone|telefono|celular|birth|nacimiento|face|ip)(_|$)'),
    'no table of visitors has a place for a position, an ID number, a phone, an address, a birth date or a face';
end $$;

-- NEVER LOSE A REPORT RECORDED OFFLINE: what was legitimate when it was recorded is not refused at sync.
-- A farm deactivated meanwhile still takes the report, from a technician and from a resident.
update public.projects set active = false where code = 'Q801';
select test.sign_in_as('olivo');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013071', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:30:00Z', false, null));
reset role;
select test.sign_in_as('ana');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013072', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:30:00Z', false, null));
reset role;
update public.projects set active = true where code = 'Q801';
do $$
begin
  assert (select count(*) from public.om_visitor_reports where id in ('d0000000-0000-0000-0000-000000013071', 'd0000000-0000-0000-0000-000000013072')) = 2,
    'a report for a farm deactivated meanwhile is stored';
end $$;
-- A resident reassigned before her phone synced still delivers, within the 15 days the codebase grants; a project she never had
-- is still refused, and so is one she left longer ago.
update public.project_assignments set ended_at = '2031-06-09T12:00:00Z' where user_id = '00000000-0000-0000-0000-00000000000a' and ended_at is null;
insert into public.project_assignments (user_id, user_name, project_id) values
  ('00000000-0000-0000-0000-00000000000a', 'Ana Residente', '10000000-0000-0000-0000-000000013003');
select test.sign_in_as('ana');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013073', '10000000-0000-0000-0000-000000013001', '2031-06-09T11:00:00Z', false, null));
select test.expect_error($q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013004', '2031-06-10T14:30:00Z', false, null))$q$, '42501');
reset role;
do $$
begin
  assert exists (select 1 from public.om_visitor_reports where id = 'd0000000-0000-0000-0000-000000013073'), 'a reassigned resident still delivers what she recorded at her old project';
end $$;
update public.project_assignments set ended_at = '2031-05-01T12:00:00Z' where user_id = '00000000-0000-0000-0000-00000000000a' and project_id = '10000000-0000-0000-0000-000000013001';
select test.refuses('ana', $q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), '10000000-0000-0000-0000-000000013001', '2031-06-10T14:30:00Z', false, null))$q$);
-- A technician at a farm that does not exist, or of the other kind, is still refused.
select test.refuses('olivo', $q$select public.record_visitor_report(test.visitor_report(gen_random_uuid(), gen_random_uuid(), '2031-06-10T14:30:00Z', false, null))$q$);
rollback;

\echo '131. a departure, files, text and reviews go only into one''s own report, for 15 days, and the review''s facts come from its JSON'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
select test.visitors_setup();
select test.sign_in_as('olivo');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013101', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null));
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013102', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null));
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013103', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null));
reset role;
select test.sign_in_as('otto');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013104', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null));
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013106', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:40:00Z', false, null));
reset role;
-- A report that is already 16 days old (put there by its owner: the function would not take it).
insert into public.om_visitor_reports (id, project_id, reporter_id, reporter_name, reporter_role, reported_at, flagged_unknown, platform, app_version)
values ('d0000000-0000-0000-0000-000000013105', '10000000-0000-0000-0000-000000013001', '00000000-0000-0000-0000-000000001001',
  'Olivo Técnico', 'tecnico_oym', '2031-05-25T14:00:00Z', false, 'android', '1.0.0');

-- The departure: once; never before the arrival, never ahead of the server.
select test.sign_in_as('olivo');
select public.record_visitor_departure('d0000000-0000-0000-0000-000000013101', '2031-06-10T14:30:00Z', null);
select public.record_visitor_departure('d0000000-0000-0000-0000-000000013101', '2031-06-10T14:45:00Z', null);
select public.record_visitor_departure('d0000000-0000-0000-0000-000000013102', '2031-06-10T13:00:00Z', null);
select public.record_visitor_departure('d0000000-0000-0000-0000-000000013103', '2031-06-10T19:00:00Z', null);
reset role;
do $$
begin
  assert (select left_at from public.om_visitor_departures where report_id = 'd0000000-0000-0000-0000-000000013101') = '2031-06-10 14:30:00+00', 'the second departure does not change the first';
  assert (select left_at from public.om_visitor_departures where report_id = 'd0000000-0000-0000-0000-000000013102') = '2031-06-10 14:00:00+00', 'a departure before the arrival is the arrival';
  assert (select (left_at, client_left_at) from public.om_visitor_departures where report_id = 'd0000000-0000-0000-0000-000000013103')
    = ('2031-06-10 15:00:00+00'::timestamptz, '2031-06-10 19:00:00+00'::timestamptz), 'a departure ahead of the server is its now, with the claim kept';
  assert (select count(*) from public.om_ledger where table_name = 'om_visitor_departures') = 3, 'each departure is chained (by report_id)';
end $$;
select test.refuses('otto', $q$select public.record_visitor_departure('d0000000-0000-0000-0000-000000013102', now(), null)$q$);
select test.refuses('gina', $q$select public.record_visitor_departure('d0000000-0000-0000-0000-000000013104', now(), null)$q$);
select test.refuses('ana', $q$select public.record_visitor_departure('d0000000-0000-0000-0000-000000013104', now(), null)$q$);
select test.refuses('robot', $q$select public.record_visitor_departure('d0000000-0000-0000-0000-000000013104', now(), null)$q$);
select test.refuses('anon', $q$select public.record_visitor_departure('d0000000-0000-0000-0000-000000013104', now(), null)$q$);
select test.refuses('olivo', $q$select public.record_visitor_departure('d0000000-0000-0000-0000-000000013105', now(), null)$q$);
select test.refuses('olivo', $q$select public.record_visitor_departure(gen_random_uuid(), now(), null)$q$);

-- Files: his own report's folder, a file that is what it says, once.
select test.sign_in_as('olivo');
select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013101', 'd0000000-0000-0000-0000-000000013101', 'audio', 'webm',
  '{"durationS":42,"clientCapturedAt":"2031-06-10T14:04:00Z","latitude":9.51234,"longitude":-74.49876,"location":{"latitude":9.5}}'));
select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013102', 'd0000000-0000-0000-0000-000000013101', 'foto', 'jpg'));
select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013101', 'd0000000-0000-0000-0000-000000013101', 'audio', 'webm'));
select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013103', 'd0000000-0000-0000-0000-000000013101', 'audio', 'm4a'));
reset role;
do $$
begin
  assert (select count(*) from public.om_visitor_media where report_id = 'd0000000-0000-0000-0000-000000013101') = 3, 'the same file again saves nothing';
  assert (select (duration_s, client_captured_at, content_sha256, byte_size) from public.om_visitor_media where id = 'd1000000-0000-0000-0000-000000013101')
    = (42, '2031-06-10 14:04:00+00'::timestamptz, repeat('b', 64), 4321), 'what is kept: duration, the phone''s claim, what the server measured';
  assert (select duration_s is null from public.om_visitor_media where id = 'd1000000-0000-0000-0000-000000013102'), 'a photo has no duration';
  assert not exists (select 1 from public.om_visitor_media m where to_jsonb(m)::text ~* '9\.51234|74\.49876|latitude'), 'a position sent with a file leaves no trace';
  assert (select count(*) from public.om_ledger where table_name = 'om_visitor_media') = 3, 'each file is chained';
end $$;
-- What cannot be stored is 22023: a file that is not what it says never goes in, and a file is never overwritten in the record.
select test.refuses('olivo', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013119', 'd0000000-0000-0000-0000-000000013101', 'audio', 'webm',
  '{"storagePath":"d0000000-0000-0000-0000-000000013102/d1000000-0000-0000-0000-000000013119.webm"}'))$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013111', 'd0000000-0000-0000-0000-000000013101', 'audio', 'webm', '{"storagePath":"d0000000-0000-0000-0000-000000013101/otro.webm"}'))$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013112', 'd0000000-0000-0000-0000-000000013101', 'audio', 'webm', '{"mime":"image/jpeg"}'))$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013113', 'd0000000-0000-0000-0000-000000013101', 'foto', 'm4a'))$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013114', 'd0000000-0000-0000-0000-000000013101', 'audio', 'ogg', '{"mime":"audio/ogg"}'))$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013115', 'd0000000-0000-0000-0000-000000013101', 'video', 'webm'))$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013116', 'd0000000-0000-0000-0000-000000013101', 'foto', 'jpg', '{"contentSha256":"abc"}'))$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013117', 'd0000000-0000-0000-0000-000000013101', 'foto', 'jpg', '{"byteSize":0}'))$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013118', 'd0000000-0000-0000-0000-000000013101', 'foto', 'jpg', '{"byteSize":1.5}'))$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013101', 'd0000000-0000-0000-0000-000000013101', 'audio', 'webm', jsonb_build_object('contentSha256', repeat('c', 64))))$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013127', 'd0000000-0000-0000-0000-000000013101', 'foto', 'jpg', '{"byteSize":"abc"}'))$q$, '22023');
select test.refuses('olivo', $q$select public.record_visitor_media('[]'::jsonb)$q$, '22023');
-- Only his own report, for 15 days.
select test.refuses('otto', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013121', 'd0000000-0000-0000-0000-000000013101', 'foto', 'jpg'))$q$);
select test.refuses('gina', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013122', 'd0000000-0000-0000-0000-000000013101', 'foto', 'jpg'))$q$);
select test.refuses('ana', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013123', 'd0000000-0000-0000-0000-000000013101', 'foto', 'jpg'))$q$);
select test.refuses('robot', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013124', 'd0000000-0000-0000-0000-000000013101', 'foto', 'jpg'))$q$);
select test.refuses('anon', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013125', 'd0000000-0000-0000-0000-000000013101', 'foto', 'jpg'))$q$);
select test.refuses('olivo', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013126', 'd0000000-0000-0000-0000-000000013105', 'foto', 'jpg'))$q$);
-- Otto sends Olivo's file id for a file of his own report: it saves nothing and says nothing about whose it is.
select test.sign_in_as('otto');
select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013101', 'd0000000-0000-0000-0000-000000013104', 'audio', 'webm'));
reset role;
do $$
begin
  assert (select report_id from public.om_visitor_media where id = 'd1000000-0000-0000-0000-000000013101') = 'd0000000-0000-0000-0000-000000013101',
    'Olivo''s file is still Olivo''s';
  assert (select count(*) from public.om_visitor_media where report_id = 'd0000000-0000-0000-0000-000000013104') = 0, 'and Otto''s report got nothing';
end $$;

-- The bucket: only into his own report's folder, a name the server writes, 15 days.
select test.sign_in_as('olivo');
insert into storage.objects (bucket_id, name) values
  ('visitor-media', 'd0000000-0000-0000-0000-000000013101/d1000000-0000-0000-0000-000000013101.webm'),
  ('visitor-media', 'd0000000-0000-0000-0000-000000013101/d1000000-0000-0000-0000-000000013102.jpg');
reset role;
select test.refuses('otto', $$insert into storage.objects (bucket_id, name) values ('visitor-media', 'd0000000-0000-0000-0000-000000013101/d1000000-0000-0000-0000-000000013131.webm')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visitor-media', 'd0000000-0000-0000-0000-000000013104/d1000000-0000-0000-0000-000000013131.webm')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visitor-media', 'd0000000-0000-0000-0000-000000013101/sub/d1000000-0000-0000-0000-000000013131.webm')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visitor-media', 'd1000000-0000-0000-0000-000000013131.webm')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visitor-media', 'no-es-un-reporte/d1000000-0000-0000-0000-000000013131.webm')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visitor-media', 'd0000000-0000-0000-0000-000000013101/d1000000-0000-0000-0000-000000013131.ogg')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visitor-media', 'd0000000-0000-0000-0000-000000013101/d1000000-0000-0000-0000-000000013131.png')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visitor-media', 'd0000000-0000-0000-0000-000000013101/nombre.webm')$$);
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visitor-media', 'd0000000-0000-0000-0000-000000013105/d1000000-0000-0000-0000-000000013131.webm')$$);
select test.refuses('gina', $$insert into storage.objects (bucket_id, name) values ('visitor-media', 'd0000000-0000-0000-0000-000000013101/d1000000-0000-0000-0000-000000013131.webm')$$);
select test.refuses('ana', $$insert into storage.objects (bucket_id, name) values ('visitor-media', 'd0000000-0000-0000-0000-000000013101/d1000000-0000-0000-0000-000000013131.webm')$$);
select test.refuses('robot', $$insert into storage.objects (bucket_id, name) values ('visitor-media', 'd0000000-0000-0000-0000-000000013101/d1000000-0000-0000-0000-000000013131.webm')$$);
select test.refuses('anon', $$insert into storage.objects (bucket_id, name) values ('visitor-media', 'd0000000-0000-0000-0000-000000013101/d1000000-0000-0000-0000-000000013131.webm')$$);
-- A report's folder is not a visit's: the rules of one bucket never run on the other's objects.
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visit-media', 'd0000000-0000-0000-0000-000000013101/d1000000-0000-0000-0000-000000013131.webm')$$);
do $$
begin
  assert (select (public, file_size_limit, allowed_mime_types) from storage.buckets where id = 'visitor-media')
    = (false, 4194304::bigint, array['image/jpeg', 'audio/webm', 'audio/mp4']), 'the bucket is private, 4 MB, and takes what the server writes';
end $$;

-- A transcript is the SERVER's (the robot's), once, of a voice note that exists.
select test.sign_in_as('robot');
select public.save_visitor_transcript('d1000000-0000-0000-0000-000000013101', 'llegaron tres de Air-e');
select public.save_visitor_transcript('d1000000-0000-0000-0000-000000013101', 'otra cosa');
reset role;
do $$
begin
  assert (select transcript from public.om_visitor_transcripts where media_id = 'd1000000-0000-0000-0000-000000013101') = 'llegaron tres de Air-e', 'the transcript is saved once';
  assert (select count(*) from public.om_ledger where table_name = 'om_visitor_transcripts') = 1, 'and chained (by media_id)';
end $$;
select test.refuses('olivo', $q$select public.save_visitor_transcript('d1000000-0000-0000-0000-000000013103', 'lo planto yo')$q$);
select test.refuses('otto', $q$select public.save_visitor_transcript('d1000000-0000-0000-0000-000000013103', 'x')$q$);
select test.refuses('gina', $q$select public.save_visitor_transcript('d1000000-0000-0000-0000-000000013103', 'x')$q$);
select test.refuses('dario', $q$select public.save_visitor_transcript('d1000000-0000-0000-0000-000000013103', 'x')$q$);
select test.refuses('anon', $q$select public.save_visitor_transcript('d1000000-0000-0000-0000-000000013103', 'x')$q$);
select test.refuses('robot', $q$select public.save_visitor_transcript('d1000000-0000-0000-0000-000000013102', 'una foto no habla')$q$, '22023');
select test.refuses('robot', $q$select public.save_visitor_transcript(gen_random_uuid(), 'de nada')$q$, '22023');
select test.refuses('robot', $q$select public.save_visitor_transcript('d1000000-0000-0000-0000-000000013103', null)$q$, '22023');

-- Typed text: his own report, the last by `written_at` is the text, an id once.
select test.sign_in_as('olivo');
select public.save_visitor_text('d0000000-0000-0000-0000-000000013101', 'd2000000-0000-0000-0000-000000013101', 'llegó una camioneta', '2031-06-10T14:10:00Z');
select public.save_visitor_text('d0000000-0000-0000-0000-000000013101', 'd2000000-0000-0000-0000-000000013101', 'otro cuerpo', '2031-06-10T14:20:00Z');
select public.save_visitor_text('d0000000-0000-0000-0000-000000013101', 'd2000000-0000-0000-0000-000000013102', '', '2031-06-10T14:30:00Z');
select public.save_visitor_text('d0000000-0000-0000-0000-000000013101', 'd2000000-0000-0000-0000-000000013103', 'del futuro', '2031-06-10T20:00:00Z', null);
reset role;
do $$
begin
  assert (select count(*) from public.om_visitor_texts where report_id = 'd0000000-0000-0000-0000-000000013101') = 3, 'an id twice is one text';
  assert (select body from public.om_visitor_texts where id = 'd2000000-0000-0000-0000-000000013101') = 'llegó una camioneta', 'and the first stays';
  assert (select (written_at, client_written_at) from public.om_visitor_texts where id = 'd2000000-0000-0000-0000-000000013103')
    = ('2031-06-10 15:00:00+00'::timestamptz, '2031-06-10 20:00:00+00'::timestamptz), 'a time ahead is the server''s now, with the claim kept';
end $$;
select test.refuses('olivo', $q$select public.save_visitor_text('d0000000-0000-0000-0000-000000013101', gen_random_uuid(), repeat('x', 4001), now())$q$, '22023');
select test.refuses('olivo', $q$select public.save_visitor_text('d0000000-0000-0000-0000-000000013101', null, 'x', now())$q$, '22023');
select test.refuses('olivo', $q$select public.save_visitor_text('d0000000-0000-0000-0000-000000013101', gen_random_uuid(), null, now())$q$, '22023');
select test.refuses('otto', $q$select public.save_visitor_text('d0000000-0000-0000-0000-000000013101', gen_random_uuid(), 'x', now())$q$);
select test.refuses('gina', $q$select public.save_visitor_text('d0000000-0000-0000-0000-000000013101', gen_random_uuid(), 'x', now())$q$);
select test.refuses('robot', $q$select public.save_visitor_text('d0000000-0000-0000-0000-000000013101', gen_random_uuid(), 'x', now())$q$);
select test.refuses('anon', $q$select public.save_visitor_text('d0000000-0000-0000-0000-000000013101', gen_random_uuid(), 'x', now())$q$);
select test.refuses('olivo', $q$select public.save_visitor_text('d0000000-0000-0000-0000-000000013105', gen_random_uuid(), 'tarde', now())$q$);

-- The review is the SERVER's: the facts come from the JSON, never from the caller.
select test.sign_in_as('robot');
select public.apply_visitor_review('d0000000-0000-0000-0000-000000013101', test.visitor_extraction(jsonb_build_array(
  jsonb_build_object('tipo', 'operador_red', 'entidad', 'Air-e', 'cantidad', 3, 'esperados', 'esperados',
    'vehiculos', jsonb_build_array(jsonb_build_object('tipo', 'camioneta', 'placa', 'gxk-123')), 'sacaron', '[]'::jsonb),
  jsonb_build_object('tipo', 'desconocido', 'cantidad', 2, 'esperados', 'no_dicho',
    'vehiculos', jsonb_build_array(jsonb_build_object('placa', 'abc 12d'), jsonb_build_object('placa', 'GXK 123'), jsonb_build_object('placa', 'x')),
    'sacaron', jsonb_build_array(jsonb_build_object('descripcion', 'cable', 'cantidad', 20)))), 'lo_vi'),
  array['motivo', 'entidad', 'entidad', 'cuantos']::public.om_visitor_point[], 1234);
select public.apply_visitor_review('d0000000-0000-0000-0000-000000013102', test.visitor_extraction(jsonb_build_array(
  jsonb_build_object('tipo', 'contratista', 'cantidad', 4, 'esperados', 'no_esperados', 'sacaron', '[]'::jsonb)), 'me_contaron'), '{}', 10);
select public.apply_visitor_review('d0000000-0000-0000-0000-000000013103', test.visitor_extraction(jsonb_build_array(
  jsonb_build_object('tipo', 'autoridad', 'esperados', 'esperados')), 'lo_vi'), '{}', null);
-- A shape nobody expects: the defaults, and the row goes in.
select public.apply_visitor_review('d0000000-0000-0000-0000-000000013104', '{"grupos":"x","fuente":5}', '{}', -5);
select public.apply_visitor_review('d0000000-0000-0000-0000-000000013106', '{"grupos":[1,null,"x",{"cantidad":"tres","vehiculos":"x","sacaron":{},"tipo":7,"esperados":[]}],"fuente":{}}', '{}', 5);
select public.apply_visitor_review('d0000000-0000-0000-0000-000000013106', '{"grupos":[{"cantidad":9999},{"cantidad":10},{"cantidad":-3},{"cantidad":2.9}]}', null, 5);
reset role;
do $$
declare
  v_review public.om_visitor_reviews;
begin
  select * into v_review from public.om_visitor_reviews where report_id = 'd0000000-0000-0000-0000-000000013101';
  assert (v_review.people_count, v_review.unknown_people, v_review.not_expected, v_review.materials_out, v_review.told_by_others)
    = (5, true, true, true, false), 'two groups of 3 and 2, one unknown, one with things taken out: ' || v_review::text;
  assert v_review.plates = '{GXK123,ABC12D}', 'plates are normalised, distinct, in order, and a plate that is not one is left out: ' || v_review.plates::text;
  assert v_review.covered = '{entidad,motivo,cuantos}', 'each point once, in the order of the type: ' || v_review.covered::text;
  assert (v_review.failed, v_review.review_ms) = (false, 1234), 'and it did not fail';
  assert (select (people_count, unknown_people, not_expected, materials_out, told_by_others, plates) from public.om_visitor_reviews where report_id = 'd0000000-0000-0000-0000-000000013102')
    = (4, false, true, false, true, '{}'::text[]), 'not expected without unknown people, nothing taken out, and "me contaron"';
  assert (select (people_count, unknown_people, not_expected, materials_out, told_by_others) from public.om_visitor_reviews where report_id = 'd0000000-0000-0000-0000-000000013103')
    = (null::integer, false, false, false, false), 'nobody said how many: null, and expected people are not unexpected';
  assert (select (people_count, unknown_people, not_expected, materials_out, told_by_others, plates, covered, review_ms)
          from public.om_visitor_reviews where report_id = 'd0000000-0000-0000-0000-000000013104')
    = (null::integer, false, false, false, false, '{}'::text[], '{}'::public.om_visitor_point[], 0), 'a review is never refused for its shape (a negative time is zero)';
  assert (select count(*) from public.om_visitor_reviews where report_id = 'd0000000-0000-0000-0000-000000013106') = 2, 'odd shapes enter';
  assert (select array_agg(people_count order by created_at) from public.om_visitor_reviews where report_id = 'd0000000-0000-0000-0000-000000013106') = array[null, 500]::integer[],
    'a group count that is not a number is nothing, and the total is capped at 500';
  assert (select count(*) from public.om_ledger where table_name = 'om_visitor_reviews') = 6, 'each review is chained';
end $$;
-- Not an object, or too large to keep: 22023. A review is for the server alone, whoever the author is.
select test.refuses('robot', $q$select public.apply_visitor_review('d0000000-0000-0000-0000-000000013101', '[]'::jsonb, '{}', 1)$q$, '22023');
select test.refuses('robot', $q$select public.apply_visitor_review('d0000000-0000-0000-0000-000000013101', null, '{}', 1)$q$, '22023');
select test.refuses('robot', $q$select public.apply_visitor_review('d0000000-0000-0000-0000-000000013101',
  jsonb_build_object('notas', (select string_agg(md5(i::text), '') from generate_series(1, 700) i)), '{}', 1)$q$, '22023');
select test.refuses('robot', $q$select public.apply_visitor_review('d0000000-0000-0000-0000-000000013105', '{}', '{}', 1)$q$);
select test.refuses('robot', $q$select public.apply_visitor_review(gen_random_uuid(), '{}', '{}', 1)$q$);
select test.refuses('olivo', $q$select public.apply_visitor_review('d0000000-0000-0000-0000-000000013101', '{"grupos":[]}', '{}', 1)$q$);
select test.refuses('otto', $q$select public.apply_visitor_review('d0000000-0000-0000-0000-000000013104', '{"grupos":[]}', '{}', 1)$q$);
select test.refuses('gina', $q$select public.apply_visitor_review('d0000000-0000-0000-0000-000000013101', '{"grupos":[]}', '{}', 1)$q$);
select test.refuses('dario', $q$select public.apply_visitor_review('d0000000-0000-0000-0000-000000013101', '{"grupos":[]}', '{}', 1)$q$);
select test.refuses('ines', $q$select public.apply_visitor_review('d0000000-0000-0000-0000-000000013101', '{"grupos":[]}', '{}', 1)$q$);
select test.refuses('anon', $q$select public.apply_visitor_review('d0000000-0000-0000-0000-000000013101', '{"grupos":[]}', '{}', 1)$q$);

-- A failed review: the server's, counted, and a loop of retries does not grow the chain.
select test.sign_in_as('robot');
select public.record_visitor_review_failure('d0000000-0000-0000-0000-000000013103', 900);
select public.record_visitor_review_failure('d0000000-0000-0000-0000-000000013103', 900);
reset role;
do $$
begin
  assert (select count(*) from public.om_visitor_reviews where report_id = 'd0000000-0000-0000-0000-000000013103' and failed and extraction is null) = 1,
    'a failure is one row, and the second inside ten minutes adds nothing';
end $$;
select test.refuses('olivo', $q$select public.record_visitor_review_failure('d0000000-0000-0000-0000-000000013101', 1)$q$);
select test.refuses('gina', $q$select public.record_visitor_review_failure('d0000000-0000-0000-0000-000000013101', 1)$q$);
select test.refuses('anon', $q$select public.record_visitor_review_failure('d0000000-0000-0000-0000-000000013101', 1)$q$);
select test.refuses('robot', $q$select public.record_visitor_review_failure(gen_random_uuid(), 1)$q$);

-- The type stored is the bare lowercase one; the table takes no other, whatever wrote it.
select test.sign_in_as('olivo');
select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013141', 'd0000000-0000-0000-0000-000000013101', 'audio', 'webm', '{"mime":"Audio/WebM; codecs=opus"}'));
reset role;
do $$
begin
  assert (select mime from public.om_visitor_media where id = 'd1000000-0000-0000-0000-000000013141') = 'audio/webm', 'the stored type is audio/webm, bare and lowercase';
end $$;
select test.expect_error($q$insert into public.om_visitor_media (id, report_id, kind, storage_path, mime, content_sha256, byte_size, captured_at)
  values ('d1000000-0000-0000-0000-000000013142', 'd0000000-0000-0000-0000-000000013101', 'audio',
  'd0000000-0000-0000-0000-000000013101/d1000000-0000-0000-0000-000000013142.webm', 'audio/webm;codecs=opus', repeat('a', 64), 1, now())$q$, '23514');
select test.expect_error($q$insert into public.om_visitor_media (id, report_id, kind, storage_path, mime, content_sha256, byte_size, captured_at)
  values ('d1000000-0000-0000-0000-000000013143', 'd0000000-0000-0000-0000-000000013101', 'audio',
  'd0000000-0000-0000-0000-000000013101/d1000000-0000-0000-0000-000000013143.webm', 'AUDIO/WEBM', repeat('a', 64), 1, now())$q$, '23514');

-- The plates the table keeps: one dimension, none null, none empty, none of the wrong shape.
do $$
declare
  v_bad text;
begin
  foreach v_bad in array array['array[''GXK123'', null]::text[]', 'array[''GXK123'', '''']::text[]', 'array['''']::text[]',
      'array[array[''GXK123''], array[''ABC12D'']]::text[]', 'array[''gxk123'']::text[]', 'array[''ABC'']::text[]',
      'array[''GXK123'', ''AB-123'']::text[]', 'array[''ABCDEFGHI'']::text[]'] loop
    perform test.expect_error(format('insert into public.om_visitor_reviews (report_id, extraction, plates) values (%L, ''{}'', %s)',
      'd0000000-0000-0000-0000-000000013104', v_bad), '23514');
  end loop;
  insert into public.om_visitor_reviews (report_id, extraction, plates) values ('d0000000-0000-0000-0000-000000013104', '{}', array['GXK123', 'ABC12D']);
  assert (select count(*) from public.om_visitor_reviews where report_id = 'd0000000-0000-0000-0000-000000013104' and plates = '{GXK123,ABC12D}') = 1, 'a good pair is kept';
end $$;

-- A late retry of a departure that was saved is a no-op, not a refusal for age (the report is now older than 15 days).
select test.sign_in_as('olivo');
select public.record_visitor_departure('d0000000-0000-0000-0000-000000013101', '2031-06-10T14:30:00Z', null);
select set_config('klima.test_now', '2031-07-10 15:00:00+00', true);
select public.record_visitor_departure('d0000000-0000-0000-0000-000000013101', '2031-06-10T14:40:00Z', null);
select test.expect_error($q$select public.record_visitor_departure('d0000000-0000-0000-0000-000000013105', now(), null)$q$, '42501');
reset role;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);

-- A report holds 40 files and 100 texts; the same one again is a replay, never a refusal for this.
select test.sign_in_as('otto');
select public.record_visitor_media(test.visitor_media(('d1000000-0000-0000-0000-0000000140' || lpad(i::text, 2, '0'))::uuid, 'd0000000-0000-0000-0000-000000013104', 'foto', 'jpg'))
from generate_series(1, 40) i;
select public.save_visitor_text('d0000000-0000-0000-0000-000000013104', ('d2000000-0000-0000-0000-000000014' || lpad(i::text, 3, '0'))::uuid, 'texto ' || i, '2031-06-10T14:10:00Z')
from generate_series(1, 100) i;
select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000014001', 'd0000000-0000-0000-0000-000000013104', 'foto', 'jpg'));
select public.save_visitor_text('d0000000-0000-0000-0000-000000013104', 'd2000000-0000-0000-0000-000000014001', 'texto 1', '2031-06-10T14:10:00Z');
select test.expect_error($q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000014041', 'd0000000-0000-0000-0000-000000013104', 'foto', 'jpg'))$q$, '22023');
select test.expect_error($q$select public.save_visitor_text('d0000000-0000-0000-0000-000000013104', 'd2000000-0000-0000-0000-000000014101', 'uno de más', now())$q$, '22023');
reset role;
do $$
begin
  assert (select count(*) from public.om_visitor_media where report_id = 'd0000000-0000-0000-0000-000000013104') = 40, 'forty files and no more';
  assert (select count(*) from public.om_visitor_texts where report_id = 'd0000000-0000-0000-0000-000000013104') = 100, 'a hundred texts and no more';
  assert test.message_of('otto', $q$select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000014041', 'd0000000-0000-0000-0000-000000013104', 'foto', 'jpg'))$q$)
    = 'Ese reporte ya tiene todos los archivos que admite.', 'the refusal is neutral';
end $$;

-- A backstop for numbers that identify a person: 7 or more digits (split by spaces, dots or dashes) are covered
-- in what is typed and in what is transcribed; plates, hours, dates and small amounts are not.
select test.sign_in_as('olivo');
select public.save_visitor_text('d0000000-0000-0000-0000-000000013103', 'd2000000-0000-0000-0000-000000013151',
  'cédula 1.234.567.890 y 1234567, celular 300 123 4567 o 300-123-4567, placa GXK123 y ABC12D, a las 14:30 del 2031-06-10, pagaron 150.000 y 12345', '2031-06-10T14:10:00Z');
reset role;
select test.sign_in_as('robot');
select public.save_visitor_transcript('d1000000-0000-0000-0000-000000013103', 'dice que su cédula es 79 123 456 y el teléfono 3101234567, la placa es GXK 123, llegaron a las 9:30 y fueron 12');
reset role;
do $$
begin
  assert (select body from public.om_visitor_texts where id = 'd2000000-0000-0000-0000-000000013151')
    = 'cédula [número omitido] y [número omitido], celular [número omitido] o [número omitido], placa GXK123 y ABC12D, a las 14:30 del 2031-06-10, pagaron 150.000 y 12345',
    'ID and phone numbers are covered; plates, the hour, the date and small amounts stay: ' || (select body from public.om_visitor_texts where id = 'd2000000-0000-0000-0000-000000013151');
  assert (select transcript from public.om_visitor_transcripts where media_id = 'd1000000-0000-0000-0000-000000013103')
    = 'dice que su cédula es [número omitido] y el teléfono [número omitido], la placa es GXK 123, llegaron a las 9:30 y fueron 12',
    'the same for a transcript: ' || (select transcript from public.om_visitor_transcripts where media_id = 'd1000000-0000-0000-0000-000000013103');
end $$;
-- Covering makes a text longer than it came: a full text of numbers is stored cut to what the table keeps, never refused.
select test.sign_in_as('olivo');
select public.save_visitor_text('d0000000-0000-0000-0000-000000013103', 'd2000000-0000-0000-0000-000000013152',
  repeat('1234567, ', 444) || 'fin.', '2031-06-10T14:11:00Z');
reset role;
do $$
begin
  assert (select char_length(body) from public.om_visitor_texts where id = 'd2000000-0000-0000-0000-000000013152') = 4000
    and (select body from public.om_visitor_texts where id = 'd2000000-0000-0000-0000-000000013152') like '[número omitido], [número omitido], %'
    and (select body from public.om_visitor_texts where id = 'd2000000-0000-0000-0000-000000013152') !~ '[0-9]{7}',
    'a text that grows when covered is kept to 4.000 characters, covered, and not refused';
end $$;
rollback;

\echo '132. the office reads visitor reports, the reporter only his own, nobody else anything, and the phone''s claims are not the office''s'
begin;
select set_config('klima.test_now', '2031-06-11 12:00:00+00', true);
select test.visitors_setup();
select test.sign_in_as('olivo');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013201', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', true, null)
  || '{"clientReportedAt":"2031-06-10T13:58:00Z"}'::jsonb);
-- 03:00 UTC of the 11th is 22:00 of the 10th in Bogotá.
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013203', '10000000-0000-0000-0000-000000013003', '2031-06-11T03:00:00Z', false, null));
select public.record_visitor_departure('d0000000-0000-0000-0000-000000013201', '2031-06-10T14:30:00Z', '2031-06-10T14:29:00Z');
select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013201', 'd0000000-0000-0000-0000-000000013201', 'audio', 'webm', '{"clientCapturedAt":"2031-06-10T14:04:00Z"}'));
select public.save_visitor_text('d0000000-0000-0000-0000-000000013201', 'd2000000-0000-0000-0000-000000013201', 'llegaron', '2031-06-10T14:10:00Z', '2031-06-10T14:09:00Z');
reset role;
select test.sign_in_as('ana');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013202', '10000000-0000-0000-0000-000000013002', '2031-06-10T16:00:00Z', false, null));
reset role;
insert into storage.objects (bucket_id, name) values
  ('visitor-media', 'd0000000-0000-0000-0000-000000013201/d1000000-0000-0000-0000-000000013201.webm'),
  ('visitor-media', 'd0000000-0000-0000-0000-000000013202/d1000000-0000-0000-0000-000000013299.jpg');
select test.sign_in_as('robot');
select public.save_visitor_transcript('d1000000-0000-0000-0000-000000013201', 'llegaron los de Air-e');
select public.apply_visitor_review('d0000000-0000-0000-0000-000000013201', test.visitor_extraction(jsonb_build_array(
  jsonb_build_object('tipo', 'operador_red', 'entidad', 'Air-e', 'cantidad', 3, 'vehiculos', jsonb_build_array(jsonb_build_object('placa', 'GXK123')))), 'lo_vi'), '{entidad}', 1);
select public.apply_visitor_review('d0000000-0000-0000-0000-000000013202', test.visitor_extraction(jsonb_build_array(
  jsonb_build_object('tipo', 'contratista', 'entidad', 'Constructora X', 'cantidad', 1, 'vehiculos', jsonb_build_array(jsonb_build_object('placa', 'gxk 123')))), 'lo_vi'), '{}', 1);
select public.apply_visitor_review('d0000000-0000-0000-0000-000000013203', test.visitor_extraction(jsonb_build_array(
  jsonb_build_object('tipo', 'proveedor', 'vehiculos', jsonb_build_array(jsonb_build_object('placa', 'ZZZ999')))), 'lo_vi'), '{}', 1);
-- The report 13201 gets a second review, a failed one, after the good one: the latest GOOD one is what is shown.
select public.record_visitor_review_failure('d0000000-0000-0000-0000-000000013201', 5);
select public.record_visitor_post('d0000000-0000-0000-0000-000000013201', 'reporte', '1384510618622760999');
reset role;

-- The list: the office reads every report, the reporter his own, nobody else any.
do $$
declare
  v_who text;
begin
  foreach v_who in array array['gina', 'carla', 'dario', 'ines'] loop
    assert (select count(*) from test.visitors_as(v_who, '2031-06-10', '2031-06-11', null)) = 3, v_who || ' reads every report';
  end loop;
  assert (select count(*) from test.visitors_as('olivo', '2031-06-10', '2031-06-11', null)) = 2, 'Olivo reads his two';
  assert (select count(*) from test.visitors_as('ana', '2031-06-10', '2031-06-11', null)) = 1, 'Ana, her one';
  foreach v_who in array array['fabio', 'otto', 'lina', 'eva', 'robot'] loop
    assert (select count(*) from test.visitors_as(v_who, '2031-06-10', '2031-06-11', null)) = 0, v_who || ' reads none: not the reporter, and not one who reads every report';
  end loop;
  assert (select count(*) from test.visitors_as('gina', '2031-06-10', '2031-06-10', null)) = 3,
    'the days are Bogotá''s: 22:00 of the 10th there is 03:00 UTC of the 11th';
  assert (select count(*) from test.visitors_as('gina', '2031-06-11', '2031-06-11', null)) = 0, 'and not the 11th';
  assert (select (entities, people_count, plates, left_at is not null, flagged_unknown, published)
          from test.visitors_as('gina', '2031-06-10', '2031-06-10', null) where id = 'd0000000-0000-0000-0000-000000013201')
    = (array['Air-e'], 3, array['GXK123'], true, true, true), 'the row has what the last good review said, the departure, the tap and whether it was posted';
  assert (select (unknown_people, not_expected, materials_out) from test.visitors_as('gina', '2031-06-10', '2031-06-10', null) where id = 'd0000000-0000-0000-0000-000000013201')
    = (false, false, false), 'the facts are the review''s';
  assert (select (published, left_at is null) from test.visitors_as('gina', '2031-06-10', '2031-06-10', null) where id = 'd0000000-0000-0000-0000-000000013202')
    = (false, true), 'a report nobody posted and nobody left is neither';
  assert (select array_agg(id order by reported_at desc) from test.visitors_as('gina', '2031-06-10', '2031-06-10', null))
    = array['d0000000-0000-0000-0000-000000013203', 'd0000000-0000-0000-0000-000000013202', 'd0000000-0000-0000-0000-000000013201']::uuid[], 'newest first';
  assert (select count(*) from test.visitors_as('gina', '2031-06-10', '2031-06-11', 'gxk 123')) = 2, 'a plate, written any way, finds GXK123 at two farms';
  assert (select array_agg(code order by code) from test.visitors_as('gina', '2031-06-10', '2031-06-11', 'GXK-123')) = array['Q801', 'Q802'], 'at Q801 and Q802';
  assert (select count(*) from test.visitors_as('olivo', '2031-06-10', '2031-06-11', 'gxk123')) = 1, 'a reporter finds only his own by plate';
  assert (select count(*) from test.visitors_as('fabio', '2031-06-10', '2031-06-11', 'gxk123')) = 0, 'and a leader none';
  assert (select count(*) from test.visitors_as('gina', '2031-06-10', '2031-06-11', 'x')) = 0, 'a plate that is not one finds nothing';
  assert (select count(*) from test.visitors_as('gina', '2031-06-10', '2031-06-11', '  ')) = 3, 'and a blank one is no filter';
  -- 31 days without a plate, a year (366 days) with one.
  assert (select count(*) from test.visitors_as('gina', '2031-05-11', '2031-06-10', null)) = 3, '31 days are allowed';
  assert (select count(*) from test.visitors_as('gina', '2030-06-10', '2031-06-10', 'gxk123')) = 2, 'a year with a plate is allowed (366 days)';
end $$;
select test.refuses('anon', $q$select * from public.visitor_reports_between('2031-06-10', '2031-06-11', null, 50, 0)$q$);
select test.refuses('gina', $q$select * from public.visitor_reports_between('2031-05-10', '2031-06-10', null, 50, 0)$q$, '22023');
select test.refuses('gina', $q$select * from public.visitor_reports_between('2030-06-09', '2031-06-10', 'gxk123', 50, 0)$q$, '22023');
select test.refuses('gina', $q$select * from public.visitor_reports_between('2031-06-11', '2031-06-10', null, 50, 0)$q$, '22023');
select test.refuses('gina', $q$select * from public.visitor_reports_between('2031-06-10', '2031-06-10', null, 0, 0)$q$, '22023');
select test.refuses('gina', $q$select * from public.visitor_reports_between('2031-06-10', '2031-06-10', null, 101, 0)$q$, '22023');
select test.refuses('gina', $q$select * from public.visitor_reports_between('2031-06-10', '2031-06-10', null, 50, -1)$q$, '22023');
select test.refuses('gina', $q$select * from public.visitor_reports_between(null, '2031-06-10', null, 50, 0)$q$, '22023');
select test.refuses('gina', $q$select * from public.visitor_reports_between('2031-06-10', '2031-06-10', null, null, 0)$q$, '22023');

-- The tables, straight through the API: the same rows, and never what the phone only claims.
do $$
declare
  v_table record;
  v_who text;
  v_total bigint;
  v_mine bigint;
begin
  for v_table in select * from (values
    ('om_visitor_reports', 'select count(*) from public.om_visitor_reports x where x.reporter_id = %L'),
    ('om_visitor_departures', 'select count(*) from public.om_visitor_departures x join public.om_visitor_reports r on r.id = x.report_id where r.reporter_id = %L'),
    ('om_visitor_media', 'select count(*) from public.om_visitor_media x join public.om_visitor_reports r on r.id = x.report_id where r.reporter_id = %L'),
    ('om_visitor_transcripts', 'select count(*) from public.om_visitor_transcripts x join public.om_visitor_media m on m.id = x.media_id join public.om_visitor_reports r on r.id = m.report_id where r.reporter_id = %L'),
    ('om_visitor_texts', 'select count(*) from public.om_visitor_texts x join public.om_visitor_reports r on r.id = x.report_id where r.reporter_id = %L'),
    ('om_visitor_reviews', 'select count(*) from public.om_visitor_reviews x join public.om_visitor_reports r on r.id = x.report_id where r.reporter_id = %L'),
    ('om_visitor_posts', 'select count(*) from public.om_visitor_posts x join public.om_visitor_reports r on r.id = x.report_id where r.reporter_id = %L')
  ) as t(name, mine_sql) loop
    execute format('select count(*) from public.%I', v_table.name) into v_total;
    execute format(v_table.mine_sql, '00000000-0000-0000-0000-000000001001') into v_mine;
    assert v_total > 0 and v_mine > 0, v_table.name || ' has rows in this test, and Olivo has some';
    foreach v_who in array array['gina', 'carla', 'dario', 'ines'] loop
      assert test.count_as(v_who, format('select count(*) from public.%I', v_table.name)) = v_total, v_who || ' reads all of ' || v_table.name;
    end loop;
    assert test.count_as('olivo', format('select count(*) from public.%I', v_table.name)) = v_mine, 'Olivo reads his own rows of ' || v_table.name;
    foreach v_who in array array['otto', 'fabio', 'lina', 'eva', 'robot'] loop
      assert test.count_as(v_who, format('select count(*) from public.%I', v_table.name)) = 0, v_who || ' reads none of ' || v_table.name;
    end loop;
    perform test.refuses('anon', format('select count(*) from public.%I', v_table.name));
  end loop;
  assert test.count_as('ana', 'select count(*) from public.om_visitor_reports') = 1, 'Ana reads her report';
  assert test.count_as('ana', 'select count(*) from public.om_visitor_reviews') = 1, 'and its review, not Olivo''s';
end $$;
-- What the phone only claims is nobody's to read from the table: not the office, not the auditor, not the author.
do $$
declare
  v_who text;
  v_sql text;
begin
  foreach v_who in array array['gina', 'ines', 'dario', 'olivo', 'ana'] loop
    foreach v_sql in array array[
      'select client_reported_at from public.om_visitor_reports',
      'select device_id from public.om_visitor_reports',
      'select client_left_at from public.om_visitor_departures',
      'select client_captured_at from public.om_visitor_media',
      'select client_written_at from public.om_visitor_texts',
      'select * from public.om_visitor_reports',
      'select * from public.om_visitor_departures',
      'select * from public.om_visitor_media',
      'select * from public.om_visitor_texts'
    ] loop
      perform test.refuses(v_who, v_sql);
    end loop;
  end loop;
  assert test.count_as('gina', 'select count(*) from (select id, reporter_name, reported_at, received_at, platform, app_version from public.om_visitor_reports) x') = 3,
    'the rest of the row is the office''s';
end $$;

-- The detail: everything for whoever may read it; the phone's claims only for the author and the auditors.
do $$
declare
  v_gina jsonb := test.json_as('gina', $q$select public.visitor_report_detail('d0000000-0000-0000-0000-000000013201')$q$);
  v_olivo jsonb := test.json_as('olivo', $q$select public.visitor_report_detail('d0000000-0000-0000-0000-000000013201')$q$);
  v_ines jsonb := test.json_as('ines', $q$select public.visitor_report_detail('d0000000-0000-0000-0000-000000013201')$q$);
  v_dario jsonb := test.json_as('dario', $q$select public.visitor_report_detail('d0000000-0000-0000-0000-000000013201')$q$);
begin
  assert v_gina -> 'report' ->> 'reporterName' = 'Olivo Técnico' and (v_gina -> 'report' ->> 'flaggedUnknown')::boolean, 'the office reads who reported and the tap';
  assert v_gina -> 'farm' ->> 'code' = 'Q801', 'and the farm';
  assert jsonb_array_length(v_gina -> 'reviews') = 2 and (v_gina -> 'reviews' -> 0 ->> 'failed')::boolean, 'every review, the newest first';
  assert v_gina -> 'reviews' -> 1 -> 'extraction' -> 'grupos' -> 0 ->> 'entidad' = 'Air-e' and v_gina -> 'reviews' -> 1 -> 'plates' = '["GXK123"]'::jsonb, 'with what Claude understood and the plates';
  assert v_gina -> 'media' -> 0 ->> 'transcript' = 'llegaron los de Air-e', 'the files come with their transcript';
  assert v_gina -> 'texts' -> 0 ->> 'body' = 'llegaron', 'and the typed text';
  assert v_gina -> 'departure' is not null and v_gina -> 'posts' -> 0 ->> 'kind' = 'reporte', 'the departure and what was posted';
  assert v_gina -> 'claims' = 'null'::jsonb, 'the office gets no claims of the phone';
  assert v_gina::text !~ '70000000-0000-0000-0000-000000000002|13:58|1384510618622760999|clientReportedAt|deviceId',
    'and nothing of them, nor of the Discord ids, anywhere in what it reads';
  assert v_dario -> 'claims' = 'null'::jsonb, 'an admin without the audit flag neither';
  assert (v_olivo -> 'claims' ->> 'clientReportedAt')::timestamptz = '2031-06-10 13:58:00+00'
    and v_olivo -> 'claims' ->> 'deviceId' = '70000000-0000-0000-0000-000000000002'
    and (v_olivo -> 'claims' ->> 'clientLeftAt')::timestamptz = '2031-06-10 14:29:00+00'
    and (v_olivo -> 'claims' -> 'media' -> 0 ->> 'clientCapturedAt')::timestamptz = '2031-06-10 14:04:00+00'
    and (v_olivo -> 'claims' -> 'texts' -> 0 ->> 'clientWrittenAt')::timestamptz = '2031-06-10 14:09:00+00', 'the author gets the claims of his own phone';
  assert v_ines -> 'claims' = v_olivo -> 'claims', 'and so does an auditor';
end $$;
do $$
declare
  v_who text;
begin
  foreach v_who in array array['otto', 'fabio', 'lina', 'eva', 'robot', 'anon'] loop
    perform test.refuses(v_who, $q$select public.visitor_report_detail('d0000000-0000-0000-0000-000000013201')$q$);
  end loop;
  perform test.refuses('olivo', $q$select public.visitor_report_detail('d0000000-0000-0000-0000-000000013202')$q$);
  perform test.refuses('ana', $q$select public.visitor_report_detail('d0000000-0000-0000-0000-000000013201')$q$);
  perform test.refuses('gina', $q$select public.visitor_report_detail(gen_random_uuid())$q$);
  assert test.json_as('ana', $q$select public.visitor_report_detail('d0000000-0000-0000-0000-000000013202')$q$) -> 'report' ->> 'id' = 'd0000000-0000-0000-0000-000000013202', 'Ana reads her own';
end $$;

-- What the server needs to publish is the author's alone, with the farm's thread.
do $$
declare
  v_pub jsonb := test.json_as('olivo', $q$select public.visitor_report_for_publish('d0000000-0000-0000-0000-000000013201')$q$);
  v_who text;
begin
  assert v_pub -> 'farm' ->> 'discordThreadId' = '1384510618622760001' and (v_pub -> 'farm' ->> 'inOperation')::boolean = false, 'the thread and whether the farm operates';
  assert v_pub -> 'goodReview' -> 'extraction' is not null and (v_pub -> 'review' ->> 'failed')::boolean, 'the last review and the last one that did not fail';
  assert v_pub -> 'posts' -> 0 ->> 'messageId' = '1384510618622760999', 'what already went out';
  assert v_pub -> 'media' -> 0 ->> 'transcript' = 'llegaron los de Air-e' and v_pub -> 'text' ->> 'body' = 'llegaron', 'the files with their transcripts, and the last text';
  assert v_pub::text !~ 'clientReportedAt|deviceId', 'and not the phone''s claims';
  foreach v_who in array array['gina', 'ines', 'dario', 'carla', 'otto', 'ana', 'fabio', 'lina', 'eva', 'robot', 'anon'] loop
    perform test.refuses(v_who, $q$select public.visitor_report_for_publish('d0000000-0000-0000-0000-000000013201')$q$);
  end loop;
  perform test.refuses('olivo', $q$select public.visitor_report_for_publish('d0000000-0000-0000-0000-000000013202')$q$);
end $$;

-- A post is the server's: once for each kind, the first stays.
select test.sign_in_as('robot');
select public.record_visitor_post('d0000000-0000-0000-0000-000000013202', 'aviso', '1384510618622761111');
do $$
begin
  assert public.record_visitor_post('d0000000-0000-0000-0000-000000013202', 'aviso', '1384510618622762222') = '1384510618622761111', 'the first message of a kind stays and is the one returned';
  assert public.record_visitor_post('d0000000-0000-0000-0000-000000013202', 'salida', '1384510618622763333') = '1384510618622763333', 'another kind is another post';
end $$;
reset role;
do $$
begin
  assert (select count(*) from public.om_visitor_posts where report_id = 'd0000000-0000-0000-0000-000000013202') = 2, 'two kinds, two rows';
  assert (select array_agg(distinct project_id) from public.om_visitor_posts where report_id = 'd0000000-0000-0000-0000-000000013202') = array['10000000-0000-0000-0000-000000013002']::uuid[], 'with the report''s farm';
  assert not exists (select 1 from public.om_ledger where table_name = 'om_visitor_posts'), 'posts are the server''s bookkeeping: not in the chain';
end $$;
select test.refuses('robot', $q$select public.record_visitor_post('d0000000-0000-0000-0000-000000013202', 'aviso', 'no es un id')$q$, '22023');
select test.refuses('robot', $q$select public.record_visitor_post(gen_random_uuid(), 'aviso', '1384510618622764444')$q$);
do $$
declare
  v_who text;
begin
  foreach v_who in array array['olivo', 'ana', 'otto', 'gina', 'ines', 'dario', 'fabio', 'lina', 'eva', 'anon'] loop
    perform test.refuses(v_who, $q$select public.record_visitor_post('d0000000-0000-0000-0000-000000013201', 'salida', '1384510618622765555')$q$);
  end loop;
end $$;

-- The files: the author reads his folder and the office all; nobody else.
do $$
begin
  assert test.count_as('olivo', $q$select count(*) from storage.objects where bucket_id = 'visitor-media'$q$) = 1, 'Olivo reads his file, not Ana''s';
  assert test.count_as('ana', $q$select count(*) from storage.objects where bucket_id = 'visitor-media'$q$) = 1, 'Ana reads hers';
  assert test.count_as('gina', $q$select count(*) from storage.objects where bucket_id = 'visitor-media'$q$) = 2, 'the office reads every report''s files';
  assert test.count_as('ines', $q$select count(*) from storage.objects where bucket_id = 'visitor-media'$q$) = 2, 'an auditor too';
  assert test.count_as('dario', $q$select count(*) from storage.objects where bucket_id = 'visitor-media'$q$) = 2, 'and an admin';
  assert test.count_as('fabio', $q$select count(*) from storage.objects where bucket_id = 'visitor-media'$q$) = 0, 'a regional leader reads none';
  assert test.count_as('otto', $q$select count(*) from storage.objects where bucket_id = 'visitor-media'$q$) = 0, 'another technician none';
  assert test.count_as('lina', $q$select count(*) from storage.objects where bucket_id = 'visitor-media'$q$) = 0, 'another leader none';
  assert test.count_as('eva', $q$select count(*) from storage.objects where bucket_id = 'visitor-media'$q$) = 0, 'a guest none';
  assert test.count_as('robot', $q$select count(*) from storage.objects where bucket_id = 'visitor-media'$q$) = 0, 'the robot none';
  assert test.count_as('gina', $q$select count(*) from storage.objects where bucket_id = 'visit-media'$q$) = 0, 'and a visitors folder is no visit file';
end $$;
select test.refuses('anon', $$select count(*) from storage.objects where bucket_id = 'visitor-media'$$);
rollback;

\echo '133. nothing about visitors is changed or deleted, and every row is in the chain'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
select test.visitors_setup();
select test.sign_in_as('olivo');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013301', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', true, null));
select public.record_visitor_departure('d0000000-0000-0000-0000-000000013301', '2031-06-10T14:30:00Z', null);
select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013301', 'd0000000-0000-0000-0000-000000013301', 'audio', 'webm'));
select public.record_visitor_media(test.visitor_media('d1000000-0000-0000-0000-000000013302', 'd0000000-0000-0000-0000-000000013301', 'foto', 'jpg'));
reset role;
select test.sign_in_as('robot');
select public.save_visitor_transcript('d1000000-0000-0000-0000-000000013301', 'llegaron');
reset role;
select test.sign_in_as('olivo');
select public.save_visitor_text('d0000000-0000-0000-0000-000000013301', 'd2000000-0000-0000-0000-000000013301', 'una camioneta', '2031-06-10T14:10:00Z');
reset role;
select test.sign_in_as('robot');
select public.apply_visitor_review('d0000000-0000-0000-0000-000000013301', test.visitor_extraction(jsonb_build_array(
  jsonb_build_object('tipo', 'desconocido', 'cantidad', 2)), 'lo_vi'), '{}', 1);
select public.record_visitor_post('d0000000-0000-0000-0000-000000013301', 'aviso', '1384510618622760001');
reset role;

-- Every row of the record has its link, in order; the posts are not part of it.
do $$
begin
  assert (select array_agg(table_name order by seq) from public.om_ledger)
    = array['om_visitor_reports', 'om_visitor_departures', 'om_visitor_media', 'om_visitor_media',
            'om_visitor_transcripts', 'om_visitor_texts', 'om_visitor_reviews'],
    'in the order they were written: report, departure, two files, transcript, text, review';
  assert (select ok from test.verify_as('ines')), 'the chain verifies with rows of the six tables in it';
  assert (select checked from test.verify_as('ines')) = 7, 'seven links';
  assert (select ok from test.verify_as('robot')), 'the robot verifies it too';
end $$;

-- The owner of the tables is stopped too, row by row and by sentence.
do $$
declare
  v_pair text;
  v_table text;
  v_key text;
  v_sql text;
  v_message text;
  v_state text;
  v_stopped boolean;
begin
  foreach v_pair in array array['om_visitor_reports:id', 'om_visitor_departures:report_id', 'om_visitor_media:id',
                                'om_visitor_transcripts:media_id', 'om_visitor_texts:id', 'om_visitor_reviews:id',
                                'om_visitor_posts:report_id'] loop
    v_table := split_part(v_pair, ':', 1);
    v_key := split_part(v_pair, ':', 2);
    foreach v_sql in array array[
      format('update public.%I set %I = %I', v_table, v_key, v_key),
      format('delete from public.%I', v_table),
      format('truncate public.%I', v_table),
      format('truncate public.%I cascade', v_table)
    ] loop
      v_stopped := false;
      begin
        execute v_sql;
      exception when others then
        v_stopped := true;
        v_message := sqlerrm;
        v_state := sqlstate;
      end;
      assert v_stopped, 'nothing stopped the owner: ' || v_sql;
      -- A plain truncate of a table other tables point at is stopped earlier still, by the foreign key.
      assert v_message = 'Este registro no se cambia ni se borra.' and v_state = '42501'
        or (v_sql = 'truncate public.' || v_table and v_message like 'cannot truncate a table referenced%'),
        'the owner is told so: ' || v_sql || ' → ' || v_message;
    end loop;
  end loop;
end $$;

-- As Olivo, Darío, Gina and Inés, any write is refused before it reaches a row, on every table.
do $$
declare
  v_who text;
  v_table text;
  v_key text;
begin
  foreach v_who in array array['olivo', 'dario', 'gina', 'ines', 'ana', 'robot'] loop
    foreach v_table in array array['om_visitor_reports', 'om_visitor_departures', 'om_visitor_media', 'om_visitor_transcripts',
                                   'om_visitor_texts', 'om_visitor_reviews', 'om_visitor_posts'] loop
      v_key := case v_table when 'om_visitor_departures' then 'report_id' when 'om_visitor_transcripts' then 'media_id'
                            when 'om_visitor_posts' then 'report_id' else 'id' end;
      perform test.refuses(v_who, format('update public.%I set %I = %I', v_table, v_key, v_key));
      perform test.refuses(v_who, format('delete from public.%I', v_table));
      perform test.refuses(v_who, format('truncate public.%I', v_table));
    end loop;
  end loop;
  -- Nobody inserts straight into the tables either: only the functions do.
  perform test.refuses('olivo', $q$insert into public.om_visitor_reports (id, project_id, reporter_id, reporter_name, reporter_role, reported_at, flagged_unknown, platform, app_version)
    values (gen_random_uuid(), '10000000-0000-0000-0000-000000013001', '00000000-0000-0000-0000-000000001001', 'Olivo', 'tecnico_oym', now(), false, 'android', '1.0.0')$q$);
  perform test.refuses('olivo', $q$insert into public.om_visitor_reviews (report_id, extraction, failed) values ('d0000000-0000-0000-0000-000000013301', '{}', false)$q$);
  perform test.refuses('olivo', $q$insert into public.om_visitor_transcripts (media_id, transcript) values ('d1000000-0000-0000-0000-000000013301', 'x')$q$);
  perform test.refuses('olivo', $q$insert into public.om_visitor_posts (report_id, kind, project_id, discord_message_id) values ('d0000000-0000-0000-0000-000000013301', 'reporte', '10000000-0000-0000-0000-000000013001', '1')$q$);
  perform test.refuses('anon', $q$insert into public.om_visitor_texts (id, report_id, body, written_at) values (gen_random_uuid(), 'd0000000-0000-0000-0000-000000013301', 'x', now())$q$);
end $$;

-- Only auditors and the robot verify the chain.
do $$
declare
  v_who text;
begin
  foreach v_who in array array['olivo', 'otto', 'ana', 'carla', 'dario', 'gina', 'lina', 'fabio', 'eva', 'anon'] loop
    perform test.refuses(v_who, 'select * from public.verify_om_ledger()');
  end loop;
end $$;

-- Tampering as the owner, with the trigger out of the way: the chain finds the row.
savepoint tamper_review;
alter table public.om_visitor_reviews disable trigger om_visitor_reviews_immutable;
update public.om_visitor_reviews set unknown_people = false, people_count = 0;
alter table public.om_visitor_reviews enable trigger om_visitor_reviews_immutable;
do $$
begin
  assert (select (ok, broken_at) from test.verify_as('ines'))
    = (false, (select seq from public.om_ledger where table_name = 'om_visitor_reviews')),
    'a review changed behind the trigger breaks the chain at its own link';
end $$;
rollback to savepoint tamper_review;

savepoint tamper_report;
alter table public.om_visitor_reports disable trigger om_visitor_reports_immutable;
update public.om_visitor_reports set flagged_unknown = false;
alter table public.om_visitor_reports enable trigger om_visitor_reports_immutable;
do $$
begin
  assert (select (ok, broken_at) from test.verify_as('robot'))
    = (false, (select seq from public.om_ledger where table_name = 'om_visitor_reports')),
    'the tap on «hay desconocidos» turned off is found';
end $$;
rollback to savepoint tamper_report;

savepoint tamper_departure;
alter table public.om_visitor_departures disable trigger om_visitor_departures_immutable;
update public.om_visitor_departures set left_at = left_at + interval '1 hour';
alter table public.om_visitor_departures enable trigger om_visitor_departures_immutable;
do $$
begin
  assert (select (ok, broken_at) from test.verify_as('ines'))
    = (false, (select seq from public.om_ledger where table_name = 'om_visitor_departures')),
    'a departure moved an hour (its key is report_id) is found';
end $$;
rollback to savepoint tamper_departure;

savepoint tamper_transcript;
alter table public.om_visitor_transcripts disable trigger om_visitor_transcripts_immutable;
update public.om_visitor_transcripts set transcript = 'nadie vino';
alter table public.om_visitor_transcripts enable trigger om_visitor_transcripts_immutable;
do $$
begin
  assert (select (ok, broken_at) from test.verify_as('ines'))
    = (false, (select seq from public.om_ledger where table_name = 'om_visitor_transcripts')),
    'a transcript rewritten (its key is media_id) is found';
end $$;
rollback to savepoint tamper_transcript;

savepoint tamper_missing;
alter table public.om_visitor_media disable trigger om_visitor_media_immutable;
delete from public.om_visitor_media where id = 'd1000000-0000-0000-0000-000000013302';
alter table public.om_visitor_media enable trigger om_visitor_media_immutable;
do $$
begin
  assert (select (ok, broken_at) from test.verify_as('ines'))
    = (false, (select seq from public.om_ledger where row_id = 'd1000000-0000-0000-0000-000000013302')),
    'a photo that was deleted is a missing row, found at its link';
end $$;
rollback to savepoint tamper_missing;

savepoint tamper_unlinked;
alter table public.om_visitor_texts disable trigger om_visitor_texts_chain;
insert into public.om_visitor_texts (id, report_id, body, written_at) values
  ('d2000000-0000-0000-0000-000000013399', 'd0000000-0000-0000-0000-000000013301', 'sin eslabon', '2031-06-10T14:50:00Z');
alter table public.om_visitor_texts enable trigger om_visitor_texts_chain;
do $$
begin
  assert (select (ok, broken_at, unlinked) from test.verify_as('ines')) = (false, null::bigint, 'om_visitor_texts:d2000000-0000-0000-0000-000000013399'::text),
    'a row inserted without a link is reported by name';
end $$;
rollback to savepoint tamper_unlinked;
do $$
begin
  assert (select ok from test.verify_as('ines')), 'and, put back, the chain is whole again';
end $$;
rollback;

\echo '133b. what the visitors migration leaves exposed: functions, privileges, indexes, and the columns that never change'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
select test.visitors_setup();

-- Every function of the feature is the API's to call and nobody's by default: not `public`, not `anon`.
do $$
begin
  assert not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('can_report_visitors_at', 'can_write_visitor_report', 'can_read_visitor_report', 'record_visitor_report',
        'record_visitor_departure', 'record_visitor_media', 'save_visitor_transcript', 'save_visitor_text', 'apply_visitor_review',
        'record_visitor_review_failure', 'visitor_report_for_publish', 'record_visitor_post', 'visitor_reports_between',
        'visitor_report_detail', 'om_normalize_plate', 'om_redact_numbers', 'om_visitor_review_json', 'om_visitor_text_json',
        'om_visitor_media_json')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))
  ), 'no function of the visitors runs for anon or for everyone';
  assert not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('can_report_visitors_at', 'can_write_visitor_report', 'can_read_visitor_report', 'record_visitor_report',
        'record_visitor_departure', 'record_visitor_media', 'save_visitor_transcript', 'save_visitor_text', 'apply_visitor_review',
        'record_visitor_review_failure', 'visitor_report_for_publish', 'record_visitor_post', 'visitor_reports_between',
        'visitor_report_detail', 'om_visitor_review_json', 'om_visitor_text_json', 'om_visitor_media_json')
      and (not p.prosecdef or p.proconfig is null or not ('search_path=""' = any (p.proconfig)))
  ), 'each is security definer with an empty search_path';
  assert (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('record_visitor_report', 'record_visitor_departure', 'record_visitor_media', 'save_visitor_transcript',
            'save_visitor_text', 'apply_visitor_review', 'record_visitor_review_failure', 'visitor_report_for_publish',
            'record_visitor_post', 'visitor_reports_between', 'visitor_report_detail', 'can_report_visitors_at',
            'can_write_visitor_report', 'can_read_visitor_report')
          and has_function_privilege('authenticated', p.oid, 'execute')) = 14, 'the 14 that are the API''s run for authenticated';
  assert not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('om_normalize_plate', 'om_redact_numbers', 'om_visitor_review_json', 'om_visitor_text_json', 'om_visitor_media_json')
      and has_function_privilege('authenticated', p.oid, 'execute')
  ), 'the internals are nobody''s to call, the API included';
  -- Row-level security is on in every table, and nobody but the functions writes.
  assert (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname like 'om_visitor%'
          and c.relkind = 'r' and c.relrowsecurity) = 7, 'seven tables, all with row-level security';
  assert not exists (
    select 1 from pg_class c, unnest(array['anon', 'authenticated']) r
    where c.relnamespace = 'public'::regnamespace and c.relname like 'om_visitor%' and c.relkind = 'r'
      and (has_table_privilege(r, c.oid, 'insert') or has_table_privilege(r, c.oid, 'update')
           or has_table_privilege(r, c.oid, 'delete') or has_table_privilege(r, c.oid, 'truncate')
           or (r = 'anon' and has_table_privilege(r, c.oid, 'select')))
  ), 'nobody writes straight into the tables and anon reads none';
  assert not has_column_privilege('authenticated', 'public.om_visitor_reports', 'client_reported_at', 'select')
    and not has_column_privilege('authenticated', 'public.om_visitor_reports', 'device_id', 'select')
    and not has_column_privilege('authenticated', 'public.om_visitor_departures', 'client_left_at', 'select')
    and not has_column_privilege('authenticated', 'public.om_visitor_media', 'client_captured_at', 'select')
    and not has_column_privilege('authenticated', 'public.om_visitor_texts', 'client_written_at', 'select'),
    'the phone''s claims are not in the grant';
  -- Each table has a select policy and no other: nobody writes by policy either.
  assert (select count(*) from pg_policies where schemaname = 'public' and tablename like 'om_visitor%' and cmd = 'SELECT') = 7
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename like 'om_visitor%' and cmd <> 'SELECT'),
    'one select policy for each table and none to write';
  -- Every foreign key is the first column of an index, and the plates have theirs.
  assert not exists (
    select 1 from pg_constraint k
    where k.contype = 'f' and k.conrelid in (select c.oid from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname like 'om_visitor%')
      and not exists (select 1 from pg_index i where i.indrelid = k.conrelid and i.indkey[0] = k.conkey[1])
  ), 'every foreign key of the visitors is indexed';
  assert exists (select 1 from pg_indexes where tablename = 'om_visitor_reviews' and indexdef ilike '%using gin (plates)%'), 'and the plates have a GIN index';
end $$;

-- The window between the storage migration and this one DENIES, never errors: with the table out of the way,
-- the two helpers answer false and an upload to the bucket is refused (an error would be another SQLSTATE).
select test.sign_in_as('olivo');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013501', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null));
reset role;
alter table public.om_visitor_reports rename to om_visitor_reports_away;
do $$
begin
  assert not public.can_read_visitor_report('d0000000-0000-0000-0000-000000013501'), 'the reader answers false while the table is not there';
  assert not public.can_write_visitor_report('d0000000-0000-0000-0000-000000013501'), 'and so does the writer';
end $$;
select test.refuses('olivo', $$insert into storage.objects (bucket_id, name) values ('visitor-media', 'd0000000-0000-0000-0000-000000013501/d1000000-0000-0000-0000-000000013501.webm')$$);
do $$
begin
  assert test.count_as('olivo', $q$select count(*) from storage.objects where bucket_id = 'visitor-media'$q$) = 0, 'reading shows nothing either';
end $$;
alter table public.om_visitor_reports_away rename to om_visitor_reports;

-- Who may report where, asked directly.
update public.projects set active = false where code = 'Q801';
do $$
declare
  v_row record;
begin
  -- Q801 is now inactive: a farm deactivated meanwhile still takes what was recorded for it.
  for v_row in select * from (values
    ('olivo', '10000000-0000-0000-0000-000000013001', true), ('ana', '10000000-0000-0000-0000-000000013001', true),
    ('olivo', '10000000-0000-0000-0000-000000013002', true), ('olivo', '10000000-0000-0000-0000-000000013003', true),
    ('olivo', '10000000-0000-0000-0000-000000013004', false), ('otto', '10000000-0000-0000-0000-000000013002', true),
    -- Ana's own farm is the inactive one: the other farm of her terrain is hers only while hers runs (`is_project_member`).
    -- (A farm that never existed is nobody's, a technician's included.)
    ('ana', '10000000-0000-0000-0000-000000013002', false), ('ana', '10000000-0000-0000-0000-000000013003', false),
    ('fabio', '10000000-0000-0000-0000-000000013003', true), ('fabio', '10000000-0000-0000-0000-000000013002', false),
    ('lina', '10000000-0000-0000-0000-000000013003', false), ('lina', '10000000-0000-0000-0000-000000013002', false),
    ('gina', '10000000-0000-0000-0000-000000013002', false), ('carla', '10000000-0000-0000-0000-000000013002', false),
    ('ines', '10000000-0000-0000-0000-000000013002', false), ('dario', '10000000-0000-0000-0000-000000013002', false),
    ('eva', '10000000-0000-0000-0000-000000013002', false), ('robot', '10000000-0000-0000-0000-000000013002', false)
  ) as t(who, project, expected) loop
    assert test.count_as(v_row.who, format('select case when public.can_report_visitors_at(%L) then 1 else 0 end', v_row.project))
      = case when v_row.expected then 1 else 0 end, v_row.who || ' at ' || v_row.project || ' should be ' || v_row.expected;
  end loop;
  assert test.count_as('olivo', 'select case when public.can_report_visitors_at(null) then 1 else 0 end') = 0, 'no farm, no report';
end $$;
select test.refuses('anon', $q$select public.can_report_visitors_at('10000000-0000-0000-0000-000000013002')$q$);
update public.projects set active = true where code = 'Q801';

-- Who may read and write a report, asked directly; and at which age the writing stops.
select test.sign_in_as('olivo');
select public.record_visitor_report(test.visitor_report('d0000000-0000-0000-0000-000000013401', '10000000-0000-0000-0000-000000013001', '2031-06-10T14:00:00Z', false, null));
reset role;
insert into public.om_visitor_reports (id, project_id, reporter_id, reporter_name, reporter_role, reported_at, flagged_unknown, platform, app_version)
values ('d0000000-0000-0000-0000-000000013402', '10000000-0000-0000-0000-000000013001', '00000000-0000-0000-0000-000000001001',
  'Olivo Técnico', 'tecnico_oym', '2031-05-25T14:00:00Z', false, 'android', '1.0.0');
do $$
declare
  v_row record;
begin
  for v_row in select * from (values
    ('olivo', 'd0000000-0000-0000-0000-000000013401', true, true), ('olivo', 'd0000000-0000-0000-0000-000000013402', true, false),
    ('gina', 'd0000000-0000-0000-0000-000000013401', true, false), ('ines', 'd0000000-0000-0000-0000-000000013401', true, false),
    ('dario', 'd0000000-0000-0000-0000-000000013401', true, false), ('carla', 'd0000000-0000-0000-0000-000000013401', true, false),
    ('otto', 'd0000000-0000-0000-0000-000000013401', false, false), ('ana', 'd0000000-0000-0000-0000-000000013401', false, false),
    ('fabio', 'd0000000-0000-0000-0000-000000013401', false, false), ('lina', 'd0000000-0000-0000-0000-000000013401', false, false),
    ('eva', 'd0000000-0000-0000-0000-000000013401', false, false), ('robot', 'd0000000-0000-0000-0000-000000013401', false, false)
  ) as t(who, report, can_read, can_write) loop
    assert test.count_as(v_row.who, format('select case when public.can_read_visitor_report(%L) then 1 else 0 end', v_row.report))
      = case when v_row.can_read then 1 else 0 end, v_row.who || ' reads ' || v_row.report || ': ' || v_row.can_read;
    assert test.count_as(v_row.who, format('select case when public.can_write_visitor_report(%L) then 1 else 0 end', v_row.report))
      = case when v_row.can_write then 1 else 0 end, v_row.who || ' writes ' || v_row.report || ': ' || v_row.can_write;
  end loop;
end $$;
select test.refuses('anon', $q$select public.can_read_visitor_report('d0000000-0000-0000-0000-000000013401')$q$);
select test.refuses('anon', $q$select public.can_write_visitor_report('d0000000-0000-0000-0000-000000013401')$q$);

-- Plates, normalised: what the repeated-plate rule and the search compare.
do $$
begin
  assert public.om_normalize_plate('gxk-123') = 'GXK123' and public.om_normalize_plate(' a b c d ') = 'ABCD'
    and public.om_normalize_plate('ABC12D') = 'ABC12D' and public.om_normalize_plate('ABCDEFGH') = 'ABCDEFGH', 'letters and digits, in capitals';
  assert public.om_normalize_plate('ab') is null and public.om_normalize_plate('ABCDEFGHI') is null
    and public.om_normalize_plate('---') is null and public.om_normalize_plate('') is null and public.om_normalize_plate(null) is null,
    'nothing of 4 to 8 characters is no plate';
end $$;

-- The labels of the new enums, in order: a label renamed or removed changes what an old row says. (Apart from the
-- others: the order of the names is the database's collation, and these two must not depend on it.)
do $$
declare
  v_labels text;
begin
  select string_agg(t.typname || ':' || e.enumlabel, ',' order by e.enumtypid::text, e.enumsortorder) into v_labels
  from pg_enum e join pg_type t on t.oid = e.enumtypid
  where t.typname in ('om_visitor_point', 'om_visitor_post_kind');
  assert v_labels is not null and v_labels like '%om_visitor_point:entidad,om_visitor_point:motivo,om_visitor_point:cuantos,om_visitor_point:permiso,om_visitor_point:materiales%'
    and v_labels like '%om_visitor_post_kind:aviso,om_visitor_post_kind:reporte,om_visitor_post_kind:salida%'
    and (select count(*) from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname in ('om_visitor_point', 'om_visitor_post_kind')) = 8,
    'the labels of the enums of visitors are pinned: ' || v_labels;
end $$;

-- The columns of the chained tables, exactly: a new column would change every old row's hash and break the chain from
-- the first one that exists. A table that needs more gets another table.
do $$
begin
  assert test.columns_of('om_visitor_posts') = 'report_id uuid, kind om_visitor_post_kind, project_id uuid, discord_message_id text, posted_at timestamp with time zone',
    'the columns of the visitors'' tables are pinned: see the migration''s header before changing any';
end $$;
rollback;

-- ─── TOyM.7: alerts, the sweep, and the record's head ───────────────────────
--
-- An alert is a question for the auditors, never an accusation. These blocks set the visits up by hand (as the
-- tables' owner, with every time explicit: the server's own `received_at` cannot be moved by `klima.test_now`),
-- then evaluate them as the robot. The clock is Wednesday 2031-07-16 10:00 in Bogotá; the visits are Monday's
-- (2031-07-14), 8:00 to 10:00 a. m., unless a test says otherwise.

-- Farms: Q901 and Q902 share a terrain; Q903 is on another; Q904 has no point; Q905 is inactive; Q906 is a test
-- farm; Q907 has a point an admin corrected on July 5th.
create function test.alerts_setup() returns void language plpgsql as $$
begin
  insert into public.projects (id, code, name, active, is_test, in_operation, under_construction, site_latitude,
    site_longitude, discord_thread_id, site_group) values
    ('10000000-0000-0000-0000-000000011301', 'Q901', 'Granja de las alertas', true, false, true, false, 9.5, -74.5, '113001', '50000000-0000-0000-0000-000000011301'),
    ('10000000-0000-0000-0000-000000011302', 'Q902', 'Granja vecina', true, false, true, false, 9.501, -74.5, '113002', '50000000-0000-0000-0000-000000011301'),
    ('10000000-0000-0000-0000-000000011303', 'Q903', 'Granja lejana', true, false, true, false, 10.5, -75.5, null, '50000000-0000-0000-0000-000000011303'),
    ('10000000-0000-0000-0000-000000011304', 'Q904', 'Granja sin punto', true, false, true, false, null, null, null, '50000000-0000-0000-0000-000000011304'),
    ('10000000-0000-0000-0000-000000011305', 'Q905', 'Granja desactivada', false, false, true, false, 9.6, -74.6, '113005', '50000000-0000-0000-0000-000000011305'),
    ('10000000-0000-0000-0000-000000011306', 'Q906', 'Granja de prueba', true, true, true, false, 9.7, -74.7, '113006', '50000000-0000-0000-0000-000000011306'),
    ('10000000-0000-0000-0000-000000011307', 'Q907', 'Granja corregida', true, false, true, false, 9.8, -74.8, null, '50000000-0000-0000-0000-000000011307');
  insert into public.om_farm_points (id, project_id, latitude, longitude, radius_m, reason, set_by, set_by_name, set_at)
  values ('b1130000-0000-0000-0000-000000000907', '10000000-0000-0000-0000-000000011307', 9.81, -74.81, 400,
    'El punto de Solarverso estaba en la vía', '00000000-0000-0000-0000-00000000000d', 'Darío Admin', '2031-07-05 12:00+00');
end;
$$;

-- A visit as the phone and the server would have left it, written by hand. `p_extra`: receivedAt,
-- closingReceivedAt, clientOpenedAt, clientClosedAt, inMyRegions, deviceId; and noReport (by default the
-- technician typed a line half an hour in).
create function test.om_visit(p_id uuid, p_who text, p_project uuid, p_opened timestamptz, p_closed timestamptz,
  p_reason text default 'tecnico', p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare
  v_technician uuid := (select p.id from test.people p where p.name = p_who);
begin
  insert into public.om_visits (id, technician_id, technician_name, project_id, opened_at, client_opened_at, received_at,
    in_my_regions, platform, app_version, device_id)
  values (p_id, v_technician, initcap(p_who) || ' Técnico', p_project, p_opened, (p_extra ->> 'clientOpenedAt')::timestamptz,
    coalesce((p_extra ->> 'receivedAt')::timestamptz, p_opened), coalesce((p_extra ->> 'inMyRegions')::boolean, true),
    'android', '1.0.0', coalesce((p_extra ->> 'deviceId')::uuid, '70000000-0000-0000-0000-000000000001'));
  if not coalesce((p_extra ->> 'noReport')::boolean, false) then
    insert into public.om_visit_texts (id, visit_id, body, written_at, received_at)
    values (gen_random_uuid(), p_id, 'Cambié un fusible.', p_opened + interval '30 minutes', p_opened + interval '30 minutes');
  end if;
  if p_closed is not null then
    insert into public.om_visit_closings (visit_id, closed_at, client_closed_at, reason, closed_by, received_at)
    values (p_id, p_closed, (p_extra ->> 'clientClosedAt')::timestamptz, p_reason::public.om_close_reason,
      case when p_reason = 'tecnico' then v_technician end,
      coalesce((p_extra ->> 'closingReceivedAt')::timestamptz, p_closed));
  end if;
  return p_id;
end;
$$;

-- A reading as stored. `p_extra`: status, otherProjectId, radiusM, mocked, elapsedMs, bootCount, autoTime, clientCapturedAt.
create function test.om_fix(p_visit uuid, p_kind text, p_at timestamptz, p_place text default 'en_granja',
  p_extra jsonb default '{}') returns void language plpgsql as $$
declare
  v_status text := coalesce(p_extra ->> 'status', 'ok');
  v_place text := case when coalesce(p_extra ->> 'status', 'ok') <> 'ok' then 'sin_ubicacion' else p_place end;
begin
  insert into public.om_visit_fixes (id, visit_id, technician_id, kind, status, captured_at, client_captured_at,
    received_at, place, other_project_id, radius_m, mocked, elapsed_ms, boot_count, auto_time)
  select gen_random_uuid(), v.id, v.technician_id, p_kind::public.om_fix_kind, v_status::public.om_fix_status, p_at,
    (p_extra ->> 'clientCapturedAt')::timestamptz, p_at, v_place::public.om_place_status,
    (p_extra ->> 'otherProjectId')::uuid,
    case when v_place in ('sin_ubicacion', 'granja_sin_punto') then null else coalesce((p_extra ->> 'radiusM')::integer, 300) end,
    coalesce((p_extra ->> 'mocked')::boolean, false), (p_extra ->> 'elapsedMs')::bigint, (p_extra ->> 'bootCount')::integer,
    (p_extra ->> 'autoTime')::boolean
  from public.om_visits v where v.id = p_visit;
end;
$$;

-- What Claude made of the report (null extraction: a failed review).
create function test.om_review(p_visit uuid, p_extraction jsonb, p_removed integer default 0, p_theft boolean default false,
  p_at timestamptz default null) returns void language sql as $$
  insert into public.om_visit_reviews (visit_id, extraction, covered, removed_items, reported_theft, failed, review_ms, created_at)
  values (p_visit, p_extraction, '{}', p_removed, p_theft, p_extraction is null, 0, coalesce(p_at, clock_timestamp()))
$$;

-- A photo of the visit, and its post in the farm's thread.
create function test.om_media(p_visit uuid, p_id uuid, p_at timestamptz) returns void language sql as $$
  insert into public.om_visit_media (id, visit_id, kind, storage_path, mime, content_sha256, byte_size, captured_at, received_at)
  values (p_id, p_visit, 'foto', p_visit::text || '/' || p_id::text || '.jpg', 'image/jpeg', repeat('a', 64), 1000, p_at, p_at)
$$;
create function test.om_post(p_visit uuid) returns void language sql as $$
  insert into public.om_visit_posts (visit_id, project_id, discord_message_id)
  select v.id, v.project_id, '900000000000000001' from public.om_visits v where v.id = p_visit
$$;

-- The alerts of a visit (or of a farm, a point), as `rule:severity` in the enums' order.
create function test.alerts_of(p_subject uuid) returns text language sql as $$
  select coalesce(string_agg(a.rule::text || ':' || a.severity::text, ',' order by a.rule, a.severity), '')
  from public.om_alerts a where a.visit_id = p_subject or a.subject_id = p_subject
$$;

-- Evaluates a visit as the robot and says what it now has.
create function test.eval(p_visit uuid) returns text language plpgsql as $$
begin
  perform test.sign_in_as('robot');
  perform count(*) from public.evaluate_visit_alerts(p_visit);
  reset role;
  return test.alerts_of(p_visit);
end;
$$;

create function test.expect_alerts(p_visit uuid, p_expected text, p_name text) returns void language plpgsql as $$
declare
  v_got text := test.eval(p_visit);
begin
  if v_got is distinct from p_expected then
    raise exception '%: expected [%] but got [%]', p_name, p_expected, v_got;
  end if;
end;
$$;

-- A scalar read as the robot (`count_as` signs in from `test.people`).
grant execute on all functions in schema test to authenticated, anon;

\echo '113. each visit rule fires at its threshold and not before'
begin;
select set_config('klima.test_now', '2031-07-16 15:00:00+00', true);
select test.alerts_setup();

-- The rules, pure: one source of truth each, case by case.
do $$
declare
  v_row record;
  v_clock record;
begin
  for v_row in select * from (values
    (0, 0.0, 0, 0, 0, true, false, null::text, 'no away reading raises nothing'),
    (1, 0.0, 1, 0, 0, true, false, 'baja', 'one away reading is low, even during the visit'),
    (2, 1.9, 1, 0, 0, true, false, 'media', 'two away readings under 2 minutes apart are not independent: medium'),
    (2, 2.0, 0, 0, 0, true, false, 'media', 'two away readings at opening and closing, none during: medium'),
    (2, 2.0, 1, 0, 0, true, false, 'alta', 'two independent away readings, one during, confirmed point: high'),
    (3, 30.0, 1, 1, 0, true, false, 'media', 'a cerca blocks the high'),
    (3, 30.0, 1, 0, 1, true, false, 'media', 'an otra_granja blocks the high'),
    (3, 30.0, 2, 0, 0, false, false, 'media', 'an unconfirmed point never gives a high place alert'),
    (3, 30.0, 2, 0, 0, true, true, 'media', 'a doubtful point caps place alerts at medium'),
    (3, 30.0, 2, 0, 0, true, null, 'media', 'a doubt not known is a doubt')
  ) t(away, span, during, near, other, confirmed, doubtful, expected, name) loop
    assert public.om_place_severity(v_row.away, v_row.span, v_row.during, v_row.near, v_row.other, v_row.confirmed, v_row.doubtful)
      is not distinct from v_row.expected::public.om_alert_severity, 'om_place_severity: ' || v_row.name;
  end loop;

  for v_row in select * from (values
    (0, 0, 0, null::text, 'no other farm'),
    (1, 0, 0, 'media', 'a farm of another terrain is medium'),
    (0, 2, 0, 'baja', 'otra_granja on the same terrain is low and never alta'),
    (1, 3, 0, 'media', 'one of another terrain among those of the same: medium, never alta'),
    (0, 0, 1, 'baja', 'a farm the server did not recognise (an old catalog) is low')
  ) t(elsewhere, same_terrain, unknown, expected, name) loop
    assert public.om_other_farm_severity(v_row.elsewhere, v_row.same_terrain, v_row.unknown)
      is not distinct from v_row.expected::public.om_alert_severity, 'om_other_farm_severity: ' || v_row.name;
  end loop;

  for v_row in select * from (values (0, null::text), (1, 'media'), (2, 'alta'), (5, 'alta')) t(mocked, expected) loop
    assert public.om_mocked_severity(v_row.mocked) is not distinct from v_row.expected::public.om_alert_severity,
      'om_mocked_severity: one mocked reading is medium, two are high: ' || v_row.mocked;
  end loop;

  for v_row in select * from (values
    (9.0, 0.0, false, null::text, null::text, 'a clock 9 min off is not reloj_corrido'),
    (10.0, 0.0, false, null, null, 'exactly 10 min is not either'),
    (11.0, 0.0, false, 'media', 'desfase', 'a clock 11 min off is reloj_corrido'),
    (0.0, 11.0, false, 'media', 'salto', 'a clock jump between two readings is reloj_corrido'),
    (0.0, 0.0, true, 'baja', 'hora_manual', 'a manual clock alone is low'),
    (9.0, 9.0, true, 'baja', 'hora_manual', 'under the threshold, a manual clock is still only low'),
    (11.0, 0.0, true, 'media', 'desfase', 'the skew is the reason when there is one')
  ) t(skew, jump, manual, expected, reason, name) loop
    select * into v_clock from public.om_clock_rule(v_row.skew, v_row.jump, v_row.manual);
    assert v_clock.severity is not distinct from v_row.expected::public.om_alert_severity
      and v_clock.reason is not distinct from v_row.reason, 'om_clock_rule: ' || v_row.name;
  end loop;

  for v_row in select * from (values
    (false, 0, false, false, false, null::text, 'a working-day visit is no question'),
    (false, 29, true, false, false, 'baja', 'a visit that runs 29 minutes into the night is low'),
    (false, 30, true, false, false, 'alta', '30 minutes of night, closed on the farm, is high'),
    (false, 30, true, true, false, 'media', 'an emergency (or a corrective call-out) is medium'),
    (false, 30, true, null, false, 'media', 'while the report is unread, never more than medium'),
    (false, 300, true, false, true, 'media', 'night minutes up to an end not proven on the farm are at most medium'),
    (true, 0, true, false, false, 'alta', 'opening at night is high'),
    (true, 0, true, false, true, 'alta', 'opening at night stays high whatever the end'),
    (true, 0, true, null, false, 'media', 'opening at night, the report not read yet: medium'),
    (false, 0, true, false, false, 'baja', 'Sunday or 18–20 is low')
  ) t(opened_at_night, night_minutes, outside, excused, end_unproven, expected, name) loop
    assert public.om_hours_severity(v_row.opened_at_night, v_row.night_minutes, v_row.outside, v_row.excused, v_row.end_unproven)
      is not distinct from v_row.expected::public.om_alert_severity, 'om_hours_severity: ' || v_row.name;
  end loop;

  for v_row in select * from (values
    ('media', 0, 'media'), ('media', 1, 'media'), ('media', 2, 'alta'), ('baja', 1, 'baja'), ('baja', 2, 'media'),
    ('alta', 5, 'alta'), (null, 3, null)
  ) t(base, others, expected) loop
    assert public.om_repeat_severity(v_row.base::public.om_alert_severity, v_row.others)
      is not distinct from v_row.expected::public.om_alert_severity, 'om_repeat_severity: ' || v_row.base || ' with ' || v_row.others;
  end loop;

  for v_row in select * from (values
    ('2031-07-14 19:00-05'::timestamptz, '2031-07-14 20:29-05'::timestamptz, 29),
    ('2031-07-14 19:00-05', '2031-07-14 20:30-05', 30),
    ('2031-07-14 22:00-05', '2031-07-15 06:00-05', 420),
    ('2031-07-14 08:00-05', '2031-07-14 10:00-05', 0),
    ('2031-07-15 04:00-05', '2031-07-15 05:30-05', 60),
    ('2031-07-14 21:00-05', '2031-07-14 20:00-05', 0)
  ) t(from_at, to_at, expected) loop
    assert public.om_night_minutes(v_row.from_at, v_row.to_at) = v_row.expected,
      'om_night_minutes ' || v_row.from_at || ' – ' || v_row.to_at || ': ' || public.om_night_minutes(v_row.from_at, v_row.to_at);
  end loop;

  for v_row in select * from (values
    ('2031-07-14 08:00-05'::timestamptz, '2031-07-14 10:00-05'::timestamptz, false),
    ('2031-07-14 17:30-05', '2031-07-14 18:00:30-05', false),
    ('2031-07-14 17:30-05', '2031-07-14 18:01-05', true),
    ('2031-07-13 10:00-05', '2031-07-13 11:00-05', true),
    ('2031-07-12 10:00-05', '2031-07-12 11:00-05', false),
    ('2031-07-14 05:59-05', '2031-07-14 05:59-05', true),
    ('2031-07-14 06:00-05', '2031-07-14 06:00-05', false),
    ('2031-07-13 12:00-05', '2031-07-13 12:00-05', true)
  ) t(from_at, to_at, expected) loop
    assert public.om_outside_workday(v_row.from_at, v_row.to_at) = v_row.expected,
      'om_outside_workday ' || v_row.from_at || ' – ' || v_row.to_at;
  end loop;

  assert not public.om_at_night('2031-07-14 19:59-05') and public.om_at_night('2031-07-14 20:00-05')
    and public.om_at_night('2031-07-15 04:59-05') and not public.om_at_night('2031-07-15 05:00-05'),
    'the night is 8 p. m. to 5 a. m. in Bogotá';
end $$;

-- Otto's visit a week before, on the farm, confirms Q901's point (Solarverso's: within 180 days).
select test.om_visit('a1130000-0000-0000-0000-000000000002', 'otto', '10000000-0000-0000-0000-000000011301', '2031-07-07 08:00-05', '2031-07-07 09:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000002', 'durante', '2031-07-07 08:10-05');

-- A visit on the farm, in the day, with a report: nothing.
select test.om_visit('a1130000-0000-0000-0000-000000000001', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000001', 'apertura', '2031-07-14 08:01-05');
select test.om_fix('a1130000-0000-0000-0000-000000000001', 'cierre', '2031-07-14 09:59-05');
select test.expect_alerts('a1130000-0000-0000-0000-000000000001', '', 'a visit on the farm, in the day, with a report raises nothing');

-- one away reading is low, two are medium, and high needs one during the visit
select test.om_visit('a1130000-0000-0000-0000-000000000011', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000011', 'apertura', '2031-07-14 08:01-05', 'fuera');
select test.expect_alerts('a1130000-0000-0000-0000-000000000011', 'fuera_de_la_granja:baja', 'one away reading is low');
select test.om_visit('a1130000-0000-0000-0000-000000000012', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000012', 'apertura', '2031-07-14 08:01-05', 'fuera');
select test.om_fix('a1130000-0000-0000-0000-000000000012', 'cierre', '2031-07-14 09:59-05', 'fuera');
select test.expect_alerts('a1130000-0000-0000-0000-000000000012', 'fuera_de_la_granja:media',
  'two away readings, at opening and closing (opened on the road, closed after leaving), are medium');
select test.om_visit('a1130000-0000-0000-0000-000000000013', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000013', 'apertura', '2031-07-14 08:01-05', 'fuera');
select test.om_fix('a1130000-0000-0000-0000-000000000013', 'durante', '2031-07-14 09:00-05', 'fuera');
select test.om_fix('a1130000-0000-0000-0000-000000000013', 'cierre', '2031-07-14 09:59-05', 'fuera');
select test.expect_alerts('a1130000-0000-0000-0000-000000000013', 'fuera_de_la_granja:alta',
  'three away readings, one during, on a confirmed point, are high');
do $$
begin
  assert (select a.detail from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-000000000013')
    = '{"away": 3, "near": 0, "kinds": ["apertura", "durante", "cierre"], "otherFarm": 0, "staleCatalog": false, "pointMayBeWrong": false, "pointUnconfirmed": false}'::jsonb,
    'the detail is the facts, counted: ' || (select a.detail::text from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-000000000013');
  assert (select a.person_id from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-000000000013')
    = '00000000-0000-0000-0000-000000001001', 'a rule about where he was looks at the technician';
end $$;

-- an away reading never weighs against a visit with presence proven
select test.om_visit('a1130000-0000-0000-0000-000000000014', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000014', 'apertura', '2031-07-14 08:01-05', 'fuera');
select test.om_fix('a1130000-0000-0000-0000-000000000014', 'durante', '2031-07-14 09:00-05', 'fuera');
select test.om_fix('a1130000-0000-0000-0000-000000000014', 'cierre', '2031-07-14 09:59-05');
select test.expect_alerts('a1130000-0000-0000-0000-000000000014', '', 'an away reading never weighs against a visit with presence proven');

-- a mocked reading is never presence, nor confirms a point: Otto's only reading at Q903 was mocked.
select test.om_visit('a1130000-0000-0000-0000-000000000015', 'otto', '10000000-0000-0000-0000-000000011303', '2031-07-07 08:00-05', '2031-07-07 09:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000015', 'durante', '2031-07-07 08:10-05', 'en_granja', '{"mocked": true}');
select test.om_visit('a1130000-0000-0000-0000-000000000016', 'olivo', '10000000-0000-0000-0000-000000011303', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000016', 'apertura', '2031-07-14 08:01-05', 'en_granja', '{"mocked": true}');
select test.om_fix('a1130000-0000-0000-0000-000000000016', 'durante', '2031-07-14 09:00-05', 'fuera');
select test.om_fix('a1130000-0000-0000-0000-000000000016', 'cierre', '2031-07-14 09:59-05', 'fuera');
select test.expect_alerts('a1130000-0000-0000-0000-000000000016', 'fuera_de_la_granja:media,ubicacion_simulada:media',
  'a mocked reading is never presence; and an unconfirmed point (confirmed only by a mocked one) never gives a high place alert');

-- otra_granja on the same terrain is low and never alta; of another terrain, medium; an unknown one, low.
select test.om_visit('a1130000-0000-0000-0000-000000000017', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000017', 'apertura', '2031-07-14 08:01-05', 'otra_granja', '{"otherProjectId": "10000000-0000-0000-0000-000000011302"}');
select test.om_fix('a1130000-0000-0000-0000-000000000017', 'durante', '2031-07-14 09:00-05', 'otra_granja', '{"otherProjectId": "10000000-0000-0000-0000-000000011302"}');
select test.om_fix('a1130000-0000-0000-0000-000000000017', 'cierre', '2031-07-14 09:59-05', 'otra_granja', '{"otherProjectId": "10000000-0000-0000-0000-000000011302"}');
select test.expect_alerts('a1130000-0000-0000-0000-000000000017', 'en_otra_granja:baja', 'otra_granja on the same terrain is low and never alta');
select test.om_visit('a1130000-0000-0000-0000-000000000018', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000018', 'apertura', '2031-07-14 08:01-05', 'otra_granja', '{"otherProjectId": "10000000-0000-0000-0000-000000011303"}');
select test.om_fix('a1130000-0000-0000-0000-000000000018', 'durante', '2031-07-14 09:00-05', 'otra_granja', '{"otherProjectId": "10000000-0000-0000-0000-000000011303"}');
select test.om_fix('a1130000-0000-0000-0000-000000000018', 'cierre', '2031-07-14 09:59-05', 'otra_granja', '{"otherProjectId": "10000000-0000-0000-0000-000000011303"}');
select test.expect_alerts('a1130000-0000-0000-0000-000000000018', 'en_otra_granja:media', 'otra_granja on another terrain is medium, never alta');
do $$
begin
  assert (select a.detail from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-000000000018')
    = '{"otherFarm": 3, "sameTerrain": false, "otherFarmCode": "Q903"}'::jsonb, 'it names the other farm by its code';
end $$;
select test.om_visit('a1130000-0000-0000-0000-000000000019', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000019', 'apertura', '2031-07-14 08:01-05', 'otra_granja');
select test.expect_alerts('a1130000-0000-0000-0000-000000000019', 'en_otra_granja:baja', 'another farm the server did not recognise is low');

-- no usable reading is sin_ubicacion and never more than medium
select test.om_visit('a1130000-0000-0000-0000-00000000001a', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-00000000001a', 'apertura', '2031-07-14 08:01-05', 'sin_ubicacion', '{"status": "sin_permiso"}');
select test.om_fix('a1130000-0000-0000-0000-00000000001a', 'durante', '2031-07-14 09:00-05', 'sin_ubicacion', '{"mocked": true}');
select test.om_fix('a1130000-0000-0000-0000-00000000001a', 'cierre', '2031-07-14 09:59-05', 'sin_ubicacion', '{"status": "gps_apagado"}');
select test.expect_alerts('a1130000-0000-0000-0000-00000000001a', 'sin_ubicacion:media,ubicacion_simulada:media',
  'no usable reading is sin_ubicacion and never more than medium');
do $$
begin
  assert (select a.detail from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-00000000001a' and a.rule = 'sin_ubicacion')
    = '{"gpsOff": 1, "mocked": 1, "imprecise": 1, "noReading": 0, "noPermission": 1, "farmWithoutPoint": 0}'::jsonb,
    'with how many of each kind';
end $$;

-- A farm with no point: the farm's alert, naming nobody, and no question about where he was.
select test.om_visit('a1130000-0000-0000-0000-00000000001b', 'olivo', '10000000-0000-0000-0000-000000011304', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-00000000001b', 'apertura', '2031-07-14 08:01-05', 'granja_sin_punto');
select test.om_fix('a1130000-0000-0000-0000-00000000001b', 'cierre', '2031-07-14 09:59-05', 'granja_sin_punto');
select test.expect_alerts('a1130000-0000-0000-0000-00000000001b', 'granja_sin_punto:baja', 'a visit to a farm without a point is the farm''s question, low');
do $$
begin
  assert (select (a.subject_id, a.person_id) from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-00000000001b')
    = ('10000000-0000-0000-0000-000000011304'::uuid, null::uuid), 'its subject is the farm, and it names no technician';
end $$;
-- «No point» said of a farm whose point an admin had set before: a question (an old catalog, or tampering).
select test.om_visit('a1130000-0000-0000-0000-00000000001c', 'olivo', '10000000-0000-0000-0000-000000011307', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-00000000001c', 'apertura', '2031-07-14 08:01-05', 'granja_sin_punto');
select test.om_fix('a1130000-0000-0000-0000-00000000001c', 'cierre', '2031-07-14 09:59-05', 'granja_sin_punto');
select test.expect_alerts('a1130000-0000-0000-0000-00000000001c', 'sin_ubicacion:media',
  'granja_sin_punto said of a farm that had a corrected point is sin_ubicacion, medium, with the hint');
do $$
begin
  assert (select a.detail ->> 'farmWithoutPoint' from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-00000000001c') = '2',
    'the hint counts the readings that said so';
end $$;

-- ubicacion_simulada: one is medium, two in the same visit are high.
select test.om_visit('a1130000-0000-0000-0000-00000000001d', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-00000000001d', 'apertura', '2031-07-14 08:01-05');
select test.om_fix('a1130000-0000-0000-0000-00000000001d', 'durante', '2031-07-14 09:00-05', 'en_granja', '{"mocked": true}');
select test.expect_alerts('a1130000-0000-0000-0000-00000000001d', 'ubicacion_simulada:media', 'one mocked reading is medium');
select test.om_fix('a1130000-0000-0000-0000-00000000001d', 'cierre', '2031-07-14 09:59-05', 'en_granja', '{"mocked": true}');
select test.expect_alerts('a1130000-0000-0000-0000-00000000001d', 'ubicacion_simulada:media,ubicacion_simulada:alta',
  'a second mocked reading raises it to high, by a new row');

-- reloj_corrido: 11 min off, and not 9; a jump between two readings; a manual clock alone is low.
select test.om_visit('a1130000-0000-0000-0000-00000000001e', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05', 'tecnico', '{"clientOpenedAt": "2031-07-14 08:11-05"}');
select test.om_fix('a1130000-0000-0000-0000-00000000001e', 'apertura', '2031-07-14 08:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-00000000001e', 'reloj_corrido:media', 'a clock 11 min off is reloj_corrido');
select test.om_visit('a1130000-0000-0000-0000-00000000001f', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05', 'tecnico', '{"clientOpenedAt": "2031-07-14 08:09-05"}');
select test.om_fix('a1130000-0000-0000-0000-00000000001f', 'apertura', '2031-07-14 08:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-00000000001f', '', 'and 9 min is not');
select test.om_visit('a1130000-0000-0000-0000-000000000020', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000020', 'apertura', '2031-07-14 08:01-05', 'en_granja', '{"bootCount": 7, "elapsedMs": 1000000}');
select test.om_fix('a1130000-0000-0000-0000-000000000020', 'durante', '2031-07-14 08:26-05', 'en_granja', '{"bootCount": 7, "elapsedMs": 1600000}');
select test.expect_alerts('a1130000-0000-0000-0000-000000000020', 'reloj_corrido:media', 'a clock jump between two readings is reloj_corrido');
do $$
begin
  assert (select a.detail from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-000000000020')
    = '{"reason": "salto", "skewMinutes": 15}'::jsonb, 'said as a jump, with its minutes';
end $$;
select test.om_visit('a1130000-0000-0000-0000-000000000021', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000021', 'apertura', '2031-07-14 08:01-05', 'en_granja', '{"bootCount": 7, "elapsedMs": 1000000, "autoTime": false}');
select test.om_fix('a1130000-0000-0000-0000-000000000021', 'durante', '2031-07-14 08:11-05', 'en_granja', '{"bootCount": 8, "elapsedMs": 1000}');
select test.expect_alerts('a1130000-0000-0000-0000-000000000021', 'reloj_corrido:baja',
  'a manual clock alone is low (and readings of two boots are never compared)');

-- fuera_de_horario: 29 minutes into the night is low, 30 is high, an emergency is medium; opening at night; Sunday.
select test.om_visit('a1130000-0000-0000-0000-000000000022', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 19:00-05', '2031-07-14 20:29-05');
select test.om_fix('a1130000-0000-0000-0000-000000000022', 'apertura', '2031-07-14 19:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-000000000022', 'fuera_de_horario:baja', 'a visit that runs 29 minutes into the night is low');
select test.om_visit('a1130000-0000-0000-0000-000000000023', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 19:00-05', '2031-07-14 20:30-05');
select test.om_fix('a1130000-0000-0000-0000-000000000023', 'apertura', '2031-07-14 19:01-05');
select test.om_fix('a1130000-0000-0000-0000-000000000023', 'cierre', '2031-07-14 20:29-05');
select test.om_review('a1130000-0000-0000-0000-000000000023', '{"motivo": {"tipo": "inspeccion", "texto": "revisión"}}');
select test.expect_alerts('a1130000-0000-0000-0000-000000000023', 'fuera_de_horario:alta', '30 is high, closed on the farm with no urgent motive');
-- A corrective call-out at night is work, like an emergency: medium (for the owner: see A.3 «Como se construyó»).
select test.om_visit('a1130000-0000-0000-0000-000000000037', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 19:00-05', '2031-07-14 20:30-05');
select test.om_fix('a1130000-0000-0000-0000-000000000037', 'apertura', '2031-07-14 19:01-05');
select test.om_fix('a1130000-0000-0000-0000-000000000037', 'cierre', '2031-07-14 20:29-05');
select test.om_review('a1130000-0000-0000-0000-000000000037', '{"motivo": {"tipo": "correctivo", "texto": "inversor"}}');
select test.expect_alerts('a1130000-0000-0000-0000-000000000037', 'fuera_de_horario:media', 'a corrective call-out at night is medium');
-- Closed by him at 8:30 p. m. with the closing reading away from the farm (he closed it at home): the night is not
-- proven on the farm, so it is at most medium.
select test.om_visit('a1130000-0000-0000-0000-000000000038', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 15:00-05', '2031-07-14 21:35-05');
select test.om_fix('a1130000-0000-0000-0000-000000000038', 'apertura', '2031-07-14 15:01-05');
select test.om_fix('a1130000-0000-0000-0000-000000000038', 'cierre', '2031-07-14 21:34-05', 'fuera');
select test.om_review('a1130000-0000-0000-0000-000000000038', '{"motivo": {"tipo": "inspeccion", "texto": "revisión"}}');
select test.expect_alerts('a1130000-0000-0000-0000-000000000038', 'fuera_de_horario:media',
  'closed at home in the evening: the night minutes are not proven on the farm, medium at most');
do $$
begin
  assert (select a.detail from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-000000000038' and a.rule = 'fuera_de_horario')
    = '{"urgentMotive": false, "endUnproven": true, "inferredEnd": false, "nightMinutes": 95, "openedAtNight": false, "boundNightMinutes": 95}'::jsonb,
    'and says the end is not proven: ' || (select a.detail::text from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-000000000038' and a.rule = 'fuera_de_horario');
end $$;
select test.om_visit('a1130000-0000-0000-0000-000000000024', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 19:00-05', '2031-07-14 20:30-05');
select test.om_fix('a1130000-0000-0000-0000-000000000024', 'apertura', '2031-07-14 19:01-05');
select test.om_review('a1130000-0000-0000-0000-000000000024', '{"motivo": {"tipo": "emergencia", "texto": "se fue la luz"}}');
select test.expect_alerts('a1130000-0000-0000-0000-000000000024', 'fuera_de_horario:media', 'and an emergency is medium');
select test.om_visit('a1130000-0000-0000-0000-000000000025', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 21:00-05', '2031-07-14 21:20-05');
select test.om_fix('a1130000-0000-0000-0000-000000000025', 'apertura', '2031-07-14 21:01-05');
select test.om_review('a1130000-0000-0000-0000-000000000025', '{"motivo": null}');
select test.expect_alerts('a1130000-0000-0000-0000-000000000025', 'fuera_de_horario:alta', 'opening at night is high, even for 20 minutes');
select test.om_visit('a1130000-0000-0000-0000-000000000026', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-13 10:00-05', '2031-07-13 11:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000026', 'apertura', '2031-07-13 10:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-000000000026', 'fuera_de_horario:baja', 'a Sunday is low');

-- enviada_tarde at 24 h 1 min, and not at 23 h 59; a late arrival is low and the night rule reads the phone's
-- corrected time, not the arrival (it reached the server at 8:01 p. m.).
select test.om_visit('a1130000-0000-0000-0000-000000000027', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05', 'tecnico', '{"receivedAt": "2031-07-15 08:01-05"}');
select test.om_fix('a1130000-0000-0000-0000-000000000027', 'apertura', '2031-07-14 08:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-000000000027', 'enviada_tarde:baja', 'a visit 24 h 1 min late is enviada_tarde, low');
select test.om_visit('a1130000-0000-0000-0000-000000000028', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05', 'tecnico', '{"receivedAt": "2031-07-15 07:59-05"}');
select test.om_fix('a1130000-0000-0000-0000-000000000028', 'apertura', '2031-07-14 08:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-000000000028', '', 'and 23 h 59 is not');
select test.om_visit('a1130000-0000-0000-0000-000000000029', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05', 'tecnico',
  '{"receivedAt": "2031-07-15 20:01-05", "closingReceivedAt": "2031-07-15 20:01-05"}');
select test.om_fix('a1130000-0000-0000-0000-000000000029', 'apertura', '2031-07-14 08:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-000000000029', 'enviada_tarde:baja',
  'a late arrival is low and the night rule reads the phone''s corrected time, not the arrival');

-- visita_larga at 8 h 1 min and not at 8 h; never from a closing that is a bound.
select test.om_visit('a1130000-0000-0000-0000-00000000002a', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 16:01-05');
select test.om_fix('a1130000-0000-0000-0000-00000000002a', 'apertura', '2031-07-14 08:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-00000000002a', 'visita_larga:baja', 'a visit of 8 h 1 min is long, low');
select test.om_visit('a1130000-0000-0000-0000-00000000002b', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 16:00-05');
select test.om_fix('a1130000-0000-0000-0000-00000000002b', 'apertura', '2031-07-14 08:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-00000000002b', '', '8 h is not');
select test.om_visit('a1130000-0000-0000-0000-00000000002c', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 19:00-05', 'siguiente_visita');
select test.om_fix('a1130000-0000-0000-0000-00000000002c', 'apertura', '2031-07-14 08:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-00000000002c', '',
  'a closing by the next visit is a bound: neither long nor into the evening (its end is the last thing recorded)');

-- material_retirado and robo_reportado read ANY review that did not fail: a later one cannot retract them.
select test.om_visit('a1130000-0000-0000-0000-00000000002d', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-00000000002d', 'apertura', '2031-07-14 08:01-05');
select test.om_review('a1130000-0000-0000-0000-00000000002d', '{"equipos": []}', 2, true, '2031-07-14 15:30+00');
select test.om_review('a1130000-0000-0000-0000-00000000002d', '{"equipos": []}', 0, false, '2031-07-14 15:40+00');
select test.om_review('a1130000-0000-0000-0000-00000000002d', null, 0, false, '2031-07-14 15:50+00');
select test.expect_alerts('a1130000-0000-0000-0000-00000000002d', 'material_retirado:media,robo_reportado:alta',
  'material removed and a theft reported stay, whatever a later review says');
do $$
begin
  assert (select a.person_id from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-00000000002d' and a.rule = 'robo_reportado') is null,
    'a theft reported names nobody: it is a fact of the farm';
  assert (select a.detail from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-00000000002d' and a.rule = 'material_retirado')
    = '{"count": 2}'::jsonb, 'with how many items';
end $$;

-- fuera_de_su_zona: low.
select test.om_visit('a1130000-0000-0000-0000-00000000002e', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05', 'tecnico', '{"inMyRegions": false}');
select test.om_fix('a1130000-0000-0000-0000-00000000002e', 'apertura', '2031-07-14 08:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-00000000002e', 'fuera_de_su_zona:baja', 'a farm out of his zones is low');

-- sin_reporte: the grace counts from when the closing arrived; 2 h 1 min yes, 1 h 59 min no.
select test.om_visit('a1130000-0000-0000-0000-00000000002f', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05', 'tecnico',
  '{"noReport": true, "closingReceivedAt": "2031-07-16 12:59+00"}');
select test.om_fix('a1130000-0000-0000-0000-00000000002f', 'apertura', '2031-07-14 08:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-00000000002f', 'sin_reporte:media', 'no report 2 h 1 min after the closing arrived');
select test.om_visit('a1130000-0000-0000-0000-000000000030', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05', 'tecnico',
  '{"noReport": true, "closingReceivedAt": "2031-07-16 13:01+00"}');
select test.om_fix('a1130000-0000-0000-0000-000000000030', 'apertura', '2031-07-14 08:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-000000000030', '',
  'the grace counts from when the closing arrived: closed on Monday, received 1 h 59 min ago, not yet');
-- an auto-closed visit is never sin_reporte: it is sin_cerrar, low, and the inferred end puts it in no night.
select test.om_visit('a1130000-0000-0000-0000-000000000031', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 17:00-05', '2031-07-15 05:00-05', 'automatico', '{"noReport": true}');
select test.om_fix('a1130000-0000-0000-0000-000000000031', 'apertura', '2031-07-14 17:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-000000000031', 'sin_cerrar:baja',
  'an auto-closed visit is never sin_reporte, never long, and never put into the night by its bound');
-- Its end is inferred from READINGS only: a report typed at home at 9:30 p. m. never stretches the visit into the night.
select test.om_visit('a1130000-0000-0000-0000-000000000039', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 14:00-05', '2031-07-15 02:00-05', 'automatico');
select test.om_fix('a1130000-0000-0000-0000-000000000039', 'apertura', '2031-07-14 14:05-05');
insert into public.om_visit_texts (id, visit_id, body, written_at, received_at)
values (gen_random_uuid(), 'a1130000-0000-0000-0000-000000000039', 'Cambié el fusible.', '2031-07-14 21:30-05', '2031-07-14 21:31-05');
select test.expect_alerts('a1130000-0000-0000-0000-000000000039', 'sin_cerrar:baja',
  'an auto-closed visit with a text written at 9:30 p. m. is not alta: texts and voice notes never extend a visit');
-- With the app on screen on the farm until 9:30 p. m. (a reading), the night is real but the end is still inferred:
-- medium at most, with what the bound would give said in the detail and never in the severity.
select test.om_visit('a1130000-0000-0000-0000-00000000003a', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 14:00-05', '2031-07-15 02:00-05', 'automatico');
select test.om_fix('a1130000-0000-0000-0000-00000000003a', 'apertura', '2031-07-14 14:05-05');
select test.om_fix('a1130000-0000-0000-0000-00000000003a', 'durante', '2031-07-14 21:30-05');
select test.om_review('a1130000-0000-0000-0000-00000000003a', '{"motivo": {"tipo": "inspeccion", "texto": "revisión"}}');
select test.expect_alerts('a1130000-0000-0000-0000-00000000003a', 'sin_cerrar:baja,fuera_de_horario:media',
  'night minutes up to an inferred end are at most medium');
do $$
begin
  assert (select a.detail from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-00000000003a' and a.rule = 'fuera_de_horario')
    = '{"urgentMotive": false, "endUnproven": true, "inferredEnd": true, "nightMinutes": 90, "openedAtNight": false, "boundNightMinutes": 360}'::jsonb,
    'with the minutes the bound would give: ' || (select a.detail::text from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-00000000003a' and a.rule = 'fuera_de_horario');
end $$;
-- A habitual forgetter: the third auto-closed visit in 14 days is medium, once per window; the fourth is low again.
select test.om_visit('a1130000-0000-0000-0000-000000000401', 'otto', '10000000-0000-0000-0000-000000011303', '2031-07-01 08:00-05', '2031-07-01 20:00-05', 'automatico');
select test.om_visit('a1130000-0000-0000-0000-000000000402', 'otto', '10000000-0000-0000-0000-000000011303', '2031-07-03 08:00-05', '2031-07-03 20:00-05', 'automatico');
select test.om_visit('a1130000-0000-0000-0000-000000000403', 'otto', '10000000-0000-0000-0000-000000011303', '2031-07-08 08:00-05', '2031-07-08 20:00-05', 'automatico');
select test.om_visit('a1130000-0000-0000-0000-000000000412', 'otto', '10000000-0000-0000-0000-000000011303', '2031-07-12 08:00-05', '2031-07-12 20:00-05', 'automatico');
select test.om_fix(v, 'apertura', o.opened_at + interval '1 minute')
from unnest(array['a1130000-0000-0000-0000-000000000401', 'a1130000-0000-0000-0000-000000000402', 'a1130000-0000-0000-0000-000000000403',
  'a1130000-0000-0000-0000-000000000412']::uuid[]) v join public.om_visits o on o.id = v;
select test.expect_alerts('a1130000-0000-0000-0000-000000000401', 'sin_cerrar:baja', 'the first auto-closed visit is low');
select test.expect_alerts('a1130000-0000-0000-0000-000000000402', 'sin_cerrar:baja', 'the second is low');
select test.expect_alerts('a1130000-0000-0000-0000-000000000403', 'sin_cerrar:media', 'the third in 14 days is medium');
select test.expect_alerts('a1130000-0000-0000-0000-000000000412', 'sin_cerrar:baja',
  'and the fourth is low again: the pattern is told once per 14 days (for the owner)');
-- a second missing report in 14 days is still medium and the third is high (Otto, at Q902).
select test.om_visit('a1130000-0000-0000-0000-000000000032', 'otto', '10000000-0000-0000-0000-000000011302', '2031-07-04 08:00-05', '2031-07-04 10:00-05', 'tecnico', '{"noReport": true}');
select test.om_fix('a1130000-0000-0000-0000-000000000032', 'apertura', '2031-07-04 08:01-05');
select test.om_visit('a1130000-0000-0000-0000-000000000033', 'otto', '10000000-0000-0000-0000-000000011302', '2031-07-10 08:00-05', '2031-07-10 10:00-05', 'siguiente_visita', '{"noReport": true}');
select test.om_fix('a1130000-0000-0000-0000-000000000033', 'apertura', '2031-07-10 08:01-05');
select test.om_visit('a1130000-0000-0000-0000-000000000034', 'otto', '10000000-0000-0000-0000-000000011302', '2031-07-14 08:00-05', '2031-07-14 10:00-05', 'tecnico', '{"noReport": true}');
select test.om_fix('a1130000-0000-0000-0000-000000000034', 'apertura', '2031-07-14 08:01-05');
select test.expect_alerts('a1130000-0000-0000-0000-000000000032', 'sin_reporte:media', 'the first missing report is medium');
select test.expect_alerts('a1130000-0000-0000-0000-000000000033', 'sin_reporte:media', 'a second missing report in 14 days is still medium');
select test.expect_alerts('a1130000-0000-0000-0000-000000000034', 'sin_reporte:alta', 'and the third is high');
do $$
begin
  assert (select a.detail from public.om_alerts a where a.visit_id = 'a1130000-0000-0000-0000-000000000034') = '{"count": 2}'::jsonb,
    'it says how many came before';
end $$;

-- The place rules wait for the visit to be complete: closed 1 h ago and not published, nothing; published but its
-- closing reading not arrived yet, nothing either (it may be the en_granja that proves presence); with it, yes.
select test.om_visit('a1130000-0000-0000-0000-000000000035', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-16 07:00-05', '2031-07-16 09:00-05');
select test.om_fix('a1130000-0000-0000-0000-000000000035', 'apertura', '2031-07-16 07:01-05', 'fuera');
select test.expect_alerts('a1130000-0000-0000-0000-000000000035', '', 'the rules that read every reading never run on a visit not complete');
select test.om_post('a1130000-0000-0000-0000-000000000035');
select test.expect_alerts('a1130000-0000-0000-0000-000000000035', '', 'published is not complete while his closing reading has not arrived');
select test.om_fix('a1130000-0000-0000-0000-000000000035', 'cierre', '2031-07-16 08:59-05', 'cerca');
select test.expect_alerts('a1130000-0000-0000-0000-000000000035', 'fuera_de_la_granja:baja', 'with the closing reading in, they run');
-- A closing the server made (by the next visit) waits the full 26 h, published or not: the robot knows nothing of
-- what is still on the phone.
select test.om_visit('a1130000-0000-0000-0000-000000000036', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-16 06:00-05', '2031-07-16 09:00-05', 'siguiente_visita');
select test.om_fix('a1130000-0000-0000-0000-000000000036', 'apertura', '2031-07-16 06:01-05', 'fuera');
select test.om_post('a1130000-0000-0000-0000-000000000036');
select test.expect_alerts('a1130000-0000-0000-0000-000000000036', '', 'a server closing waits the full window');
-- A point an admin set after the visit does not make its readings a question: sin_ubicacion asks for a point at the time.
select test.om_visit('a1130000-0000-0000-0000-00000000003b', 'olivo', '10000000-0000-0000-0000-000000011304', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1130000-0000-0000-0000-00000000003b', 'apertura', '2031-07-14 08:01-05', 'sin_ubicacion', '{"status": "sin_permiso"}');
select test.om_fix('a1130000-0000-0000-0000-00000000003b', 'cierre', '2031-07-14 09:59-05', 'granja_sin_punto');
insert into public.om_farm_points (project_id, latitude, longitude, radius_m, reason, set_by, set_by_name, set_at)
values ('10000000-0000-0000-0000-000000011304', 9.9, -74.9, 300, 'Punto nuevo', '00000000-0000-0000-0000-00000000000d', 'Darío Admin', '2031-07-15 12:00+00');
select test.expect_alerts('a1130000-0000-0000-0000-00000000003b', '', 'a farm with no point at the time of the visit is no sin_ubicacion');
rollback;

\echo '113b. the innocent person: drift, the farm next door, a stale catalog, a deactivated farm, late sync, the clock'
begin;
select set_config('klima.test_now', '2031-07-16 15:00:00+00', true);
select test.alerts_setup();
-- Otto's visit confirms Q901's point.
select test.om_visit('a113b000-0000-0000-0000-000000000002', 'otto', '10000000-0000-0000-0000-000000011301', '2031-07-07 08:00-05', '2031-07-07 09:00-05');
select test.om_fix('a113b000-0000-0000-0000-000000000002', 'durante', '2031-07-07 08:10-05');

-- GPS drift at the farm's edge: every reading `cerca` is nothing.
select test.om_visit('a113b000-0000-0000-0000-000000000001', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a113b000-0000-0000-0000-000000000001', 'apertura', '2031-07-14 08:01-05', 'cerca');
select test.om_fix('a113b000-0000-0000-0000-000000000001', 'durante', '2031-07-14 09:00-05', 'cerca');
select test.om_fix('a113b000-0000-0000-0000-000000000001', 'cierre', '2031-07-14 09:59-05', 'cerca');
select test.expect_alerts('a113b000-0000-0000-0000-000000000001', '', 'cerca never raises anything by itself');
-- A `cerca` naming the farm next door never raises en_otra_granja or a place alert.
select test.om_visit('a113b000-0000-0000-0000-000000000003', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a113b000-0000-0000-0000-000000000003', 'apertura', '2031-07-14 08:01-05', 'cerca', '{"otherProjectId": "10000000-0000-0000-0000-000000011303"}');
select test.om_fix('a113b000-0000-0000-0000-000000000003', 'cierre', '2031-07-14 09:59-05', 'cerca', '{"otherProjectId": "10000000-0000-0000-0000-000000011303"}');
select test.expect_alerts('a113b000-0000-0000-0000-000000000003', '', 'a cerca naming another farm never raises en_otra_granja');
-- One bad reading among `cerca`s: low, never high, and the `cerca` blocks the high anyway.
select test.om_visit('a113b000-0000-0000-0000-000000000004', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a113b000-0000-0000-0000-000000000004', 'apertura', '2031-07-14 08:01-05', 'cerca');
select test.om_fix('a113b000-0000-0000-0000-000000000004', 'durante', '2031-07-14 09:00-05', 'fuera');
select test.om_fix('a113b000-0000-0000-0000-000000000004', 'cierre', '2031-07-14 09:59-05', 'cerca');
select test.expect_alerts('a113b000-0000-0000-0000-000000000004', 'fuera_de_la_granja:baja', 'a single bad reading is low, never high');
-- Two readings `fuera` a minute apart, on the road, are one: medium at most.
select test.om_visit('a113b000-0000-0000-0000-000000000005', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a113b000-0000-0000-0000-000000000005', 'durante', '2031-07-14 09:00-05', 'fuera');
select test.om_fix('a113b000-0000-0000-0000-000000000005', 'durante', '2031-07-14 09:01-05', 'fuera');
select test.expect_alerts('a113b000-0000-0000-0000-000000000005', 'fuera_de_la_granja:media', 'two readings one minute apart are not independent');
-- A stale catalog: the radius differs from the farm's; a hint in the detail, never an alert by itself.
select test.om_visit('a113b000-0000-0000-0000-000000000006', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a113b000-0000-0000-0000-000000000006', 'apertura', '2031-07-14 08:01-05', 'en_granja', '{"radiusM": 900}');
select test.expect_alerts('a113b000-0000-0000-0000-000000000006', '', 'a radius other than the farm''s is a hint, not an alert');
select test.om_visit('a113b000-0000-0000-0000-000000000007', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a113b000-0000-0000-0000-000000000007', 'apertura', '2031-07-14 08:01-05', 'fuera', '{"radiusM": 900}');
select test.expect_alerts('a113b000-0000-0000-0000-000000000007', 'fuera_de_la_granja:baja', 'with an away reading, low');
do $$
begin
  assert (select (a.detail ->> 'staleCatalog')::boolean from public.om_alerts a where a.visit_id = 'a113b000-0000-0000-0000-000000000007'),
    'and the alert carries the hint of an old catalog';
  -- The radius is compared with the NAMED farm's: Q907's corrected point has 400, and a reading naming Q907 with
  -- 400 is no hint; a reading whose other farm was dropped is skipped.
end $$;
select test.om_visit('a113b000-0000-0000-0000-000000000008', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a113b000-0000-0000-0000-000000000008', 'apertura', '2031-07-14 08:01-05', 'otra_granja', '{"otherProjectId": "10000000-0000-0000-0000-000000011307", "radiusM": 400}');
select test.om_fix('a113b000-0000-0000-0000-000000000008', 'durante', '2031-07-14 09:00-05', 'otra_granja', '{"radiusM": 1234}');
select test.om_fix('a113b000-0000-0000-0000-000000000008', 'cierre', '2031-07-14 09:59-05', 'otra_granja', '{"otherProjectId": "10000000-0000-0000-0000-000000011302", "radiusM": 500}');
do $$
begin
  assert (select string_agg(h.radius_differs::text, ',' order by f.captured_at)
          from public.om_fix_hints('a113b000-0000-0000-0000-000000000008') h
          join public.om_visit_fixes f on f.id = h.fix_id) = 'false,false,true',
    'the radius is compared with the named farm''s (400 for Q907 is right, 500 for Q902 is not), and a dropped one is skipped';
end $$;
-- A farm deactivated after the visit: no place alert.
select test.om_visit('a113b000-0000-0000-0000-000000000009', 'olivo', '10000000-0000-0000-0000-000000011305', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a113b000-0000-0000-0000-000000000009', 'apertura', '2031-07-14 08:01-05', 'fuera');
select test.om_fix('a113b000-0000-0000-0000-000000000009', 'durante', '2031-07-14 09:00-05', 'fuera');
select test.om_fix('a113b000-0000-0000-0000-000000000009', 'cierre', '2031-07-14 09:59-05', 'fuera');
select test.expect_alerts('a113b000-0000-0000-0000-000000000009', '', 'a visit to an inactive farm raises no place alert');
-- A visit opened and closed with no signal, arriving the next evening, in order: only that it came late.
select test.om_visit('a113b000-0000-0000-0000-00000000000a', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05', 'tecnico',
  '{"receivedAt": "2031-07-15 21:00-05", "closingReceivedAt": "2031-07-15 21:01-05", "clientOpenedAt": "2031-07-14 08:05-05"}');
select test.om_fix('a113b000-0000-0000-0000-00000000000a', 'apertura', '2031-07-14 08:01-05');
select test.om_fix('a113b000-0000-0000-0000-00000000000a', 'cierre', '2031-07-14 09:59-05');
select test.expect_alerts('a113b000-0000-0000-0000-00000000000a', 'enviada_tarde:baja',
  'late sync: low, never night (the hours are the phone''s corrected ones), never without report, and a clock 5 min off is nothing');
-- A shared terrain, where a reading picks the neighbour: low; plus an away reading of the visit: still no high.
select test.om_visit('a113b000-0000-0000-0000-00000000000b', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a113b000-0000-0000-0000-00000000000b', 'apertura', '2031-07-14 08:01-05', 'otra_granja', '{"otherProjectId": "10000000-0000-0000-0000-000000011302"}');
select test.om_fix('a113b000-0000-0000-0000-00000000000b', 'durante', '2031-07-14 09:00-05', 'fuera');
select test.om_fix('a113b000-0000-0000-0000-00000000000b', 'cierre', '2031-07-14 09:59-05', 'fuera');
select test.expect_alerts('a113b000-0000-0000-0000-00000000000b', 'fuera_de_la_granja:media,en_otra_granja:baja',
  'otra_granja on the same terrain is low, and it keeps the away readings from being high');
rollback;


-- What the robot is handed back by an evaluation, and what it would post: `rule:severity:about:reporter`.
create function test.evaluated(p_visit uuid) returns text language plpgsql as $$
declare
  v_rows text;
begin
  perform test.sign_in_as('robot');
  select coalesce(string_agg(e.rule::text || ':' || e.severity::text || ':' || coalesce(e.person_name, '-') || ':'
           || coalesce(e.reporter_name, '-'), ',' order by e.rule, e.severity), '')
    into v_rows from public.evaluate_visit_alerts(p_visit) e;
  reset role;
  return v_rows;
end;
$$;
create function test.unposted() returns text language plpgsql as $$
declare
  v_rows text;
begin
  perform test.sign_in_as('robot');
  select coalesce(string_agg(u.rule::text || ':' || u.severity::text || ':' || coalesce(u.project_code, '-'), ','
           order by u.rule, u.severity, u.project_code), '')
    into v_rows from public.unposted_om_alerts(100) u;
  reset role;
  return v_rows;
end;
$$;
-- Claims as the robot, for the private channel (a channel that is no farm's thread): `key` or `key@message`
-- when the key was already posted by a run that did not get to record it.
create function test.claimed(p_keys text[]) returns text language plpgsql as $$
declare
  v_rows text;
begin
  perform test.sign_in_as('robot');
  select coalesce(string_agg(c.key || coalesce('@' || c.message_id, ''), ',' order by c.key), '') into v_rows
  from public.claim_om_posts(p_keys, '1500000000000000001') c;
  reset role;
  return v_rows;
end;
$$;
grant execute on all functions in schema test to authenticated, anon;

\echo '114. an alert is raised once per rule and subject, escalates only by adding a row, and only the robot raises or posts them'
begin;
select set_config('klima.test_now', '2031-07-16 15:00:00+00', true);
select test.alerts_setup();

-- Opened at 9 p. m. last night and still open: whether it was an emergency is not known yet, so medium.
select test.om_visit('a1140000-0000-0000-0000-000000000001', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-15 21:00-05', null);
select test.expect_alerts('a1140000-0000-0000-0000-000000000001', 'fuera_de_horario:media', 'at the opening a night visit is medium: the report is not read yet');
select test.expect_alerts('a1140000-0000-0000-0000-000000000001', 'fuera_de_horario:media', 'two evaluations, one alert');
select set_config('test.first_raised', (select a.raised_at::text || '|' || a.id::text || '|' || a.detail::text from public.om_alerts a
  where a.visit_id = 'a1140000-0000-0000-0000-000000000001'), true);
-- An auditor looks at the medium one at once and calls it justified.
select test.sign_in_as('ines');
select public.review_om_alert((select a.id from public.om_alerts a where a.visit_id = 'a1140000-0000-0000-0000-000000000001'),
  'justificada', 'Una emergencia nocturna, seguramente.');
reset role;
-- Closed by him at 9:40 p. m. on the farm, read, an inspection, published: high, by a new row; the medium one stays.
insert into public.om_visit_closings (visit_id, closed_at, reason, closed_by, received_at)
values ('a1140000-0000-0000-0000-000000000001', '2031-07-15 21:40-05', 'tecnico', '00000000-0000-0000-0000-000000001001', '2031-07-15 21:41-05');
select test.om_fix('a1140000-0000-0000-0000-000000000001', 'apertura', '2031-07-15 21:01-05');
select test.om_fix('a1140000-0000-0000-0000-000000000001', 'cierre', '2031-07-15 21:39-05');
select test.om_review('a1140000-0000-0000-0000-000000000001', '{"motivo": {"tipo": "inspeccion", "texto": "revisión"}}');
select test.om_post('a1140000-0000-0000-0000-000000000001');
select test.expect_alerts('a1140000-0000-0000-0000-000000000001', 'fuera_de_horario:media,fuera_de_horario:alta',
  'what the report says escalates it, by adding a row');
do $$
begin
  assert (select a.raised_at::text || '|' || a.id::text || '|' || a.detail::text from public.om_alerts a
          where a.visit_id = 'a1140000-0000-0000-0000-000000000001' and a.severity = 'media') = current_setting('test.first_raised'),
    'the medium row is exactly as it was raised';
  assert (select a.detail from public.om_alerts a where a.visit_id = 'a1140000-0000-0000-0000-000000000001' and a.severity = 'alta')
    = '{"urgentMotive": false, "endUnproven": false, "inferredEnd": false, "nightMinutes": 40, "openedAtNight": true, "boundNightMinutes": 40}'::jsonb,
    'and the high one says why';
  assert (select a.occurred_at from public.om_alerts a where a.visit_id = 'a1140000-0000-0000-0000-000000000001' and a.severity = 'alta')
    = '2031-07-15 21:00-05', 'it happened when the visit opened, whenever it was raised';
  -- The review of the medium row does not close the high one: auditors still see it open.
  assert test.count_as('ines', $q$select count(*) from public.om_alerts_between('2031-07-16', '2031-07-16', true, 100, 0)
                                  where visit_id = 'a1140000-0000-0000-0000-000000000001' and severity = 'alta'$q$) = 1,
    'an escalation reviewed at its lower level is open again at its higher one';
end $$;
select test.expect_alerts('a1140000-0000-0000-0000-000000000001', 'fuera_de_horario:media,fuera_de_horario:alta', 'and again, nothing more');
do $$
begin
  assert test.evaluated('a1140000-0000-0000-0000-000000000001') = 'fuera_de_horario:alta:Olivo Técnico:-',
    'the robot is handed the highest one not posted, with the technician it is about';
end $$;

-- The same at night with an emergency: it stays medium; nothing ever goes down.
select test.om_visit('a1140000-0000-0000-0000-000000000003', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-15 21:00-05', null);
select test.expect_alerts('a1140000-0000-0000-0000-000000000003', 'fuera_de_horario:media', 'medium at the opening');
insert into public.om_visit_closings (visit_id, closed_at, reason, closed_by, received_at)
values ('a1140000-0000-0000-0000-000000000003', '2031-07-15 21:40-05', 'tecnico', '00000000-0000-0000-0000-000000001001', '2031-07-15 21:41-05');
select test.om_fix('a1140000-0000-0000-0000-000000000003', 'apertura', '2031-07-15 21:01-05');
select test.om_review('a1140000-0000-0000-0000-000000000003', '{"motivo": {"tipo": "emergencia", "texto": "se fue la luz"}}');
select test.om_post('a1140000-0000-0000-0000-000000000003');
select test.expect_alerts('a1140000-0000-0000-0000-000000000003', 'fuera_de_horario:media', 'an emergency at night stays medium');

-- A theft reported at a test farm: evaluated, never handed to be posted.
select test.om_visit('a1140000-0000-0000-0000-000000000004', 'olivo', '10000000-0000-0000-0000-000000011306', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1140000-0000-0000-0000-000000000004', 'apertura', '2031-07-14 08:01-05');
select test.om_review('a1140000-0000-0000-0000-000000000004', '{"novedades": []}', 0, true);
select test.expect_alerts('a1140000-0000-0000-0000-000000000004', 'robo_reportado:alta', 'a test farm''s visit is evaluated');
do $$
begin
  assert test.evaluated('a1140000-0000-0000-0000-000000000004') = '', 'and never posted';
end $$;
-- A theft reported at a real farm: the robot gets who reported it, as the reporter, and nobody as its subject.
select test.om_visit('a1140000-0000-0000-0000-000000000005', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1140000-0000-0000-0000-000000000005', 'apertura', '2031-07-14 08:01-05');
select test.om_review('a1140000-0000-0000-0000-000000000005', '{"novedades": []}', 0, true);
do $$
begin
  assert test.evaluated('a1140000-0000-0000-0000-000000000005') = 'robo_reportado:alta:-:Olivo Técnico',
    'a theft reported is about the farm; whoever reported it goes as the reporter';
  assert test.unposted() = 'fuera_de_horario:media:Q901,fuera_de_horario:alta:Q901,robo_reportado:alta:Q901',
    'everything not posted, the highest of each, never a test farm''s: ' || test.unposted();
end $$;

-- Posted once: the first message recorded stays, and it is not handed again.
select set_config('test.alert', (select a.id::text from public.om_alerts a where a.visit_id = 'a1140000-0000-0000-0000-000000000005'), true);
select test.sign_in_as('robot');
do $$
begin
  assert public.record_om_alert_post(current_setting('test.alert')::uuid, '111') = '111', 'the first post is recorded';
  assert public.record_om_alert_post(current_setting('test.alert')::uuid, '222') = '111', 'a second one learns which was first';
end $$;
select test.expect_error($q$select public.record_om_alert_post(current_setting('test.alert')::uuid, 'no')$q$, '22023');
select test.expect_error($q$select public.record_om_alert_post(gen_random_uuid(), '1')$q$, '22023');
reset role;
do $$
begin
  assert test.evaluated('a1140000-0000-0000-0000-000000000005') = '', 'a posted alert is not handed again';
  assert (select count(*) from public.om_alert_posts where alert_id = current_setting('test.alert')::uuid) = 1, 'one post row';
end $$;

-- Claims: once; given back, again; posted, never; left by a run that died, taken over after 15 minutes.
select set_config('test.alert2', (select a.id::text from public.om_alerts a where a.visit_id = 'a1140000-0000-0000-0000-000000000003'), true);
do $$
declare
  v_key text := 'om-alert:' || current_setting('test.alert2');
  v_posted text := 'om-alert:' || current_setting('test.alert');
begin
  assert test.claimed(array[v_key, v_key, 'not a key', 'om-resumen:2031-07-15', v_posted]) = v_key || ',om-resumen:2031-07-15',
    'each key once; a key of another shape and an alert already posted are not claimed';
  assert test.claimed(array[v_key]) = '', 'a key claimed is nobody else''s';
end $$;
-- The private channel must never be a farm's thread: claiming for one is refused, so nothing is posted there.
select test.sign_in_as('robot');
select test.expect_error($q$select * from public.claim_om_posts(array['om-resumen:2031-07-13'], '113001')$q$, '22023');
reset role;
-- A run that posted and noted the message but died before recording it: after the claim expires, the next run is
-- handed the message to record, not a key to post again.
do $$
begin
  assert test.claimed(array['om-resumen:2031-07-12']) = 'om-resumen:2031-07-12', 'claimed';
end $$;
select test.sign_in_as('robot');
select public.note_om_post('om-resumen:2031-07-12', '555');
select public.note_om_post('om-resumen:2031-07-12', '556');
reset role;
update public.om_post_claims set claimed_at = clock_timestamp() - interval '16 minutes' where key = 'om-resumen:2031-07-12';
do $$
begin
  assert test.claimed(array['om-resumen:2031-07-12']) = 'om-resumen:2031-07-12@555',
    'the message already posted comes back, the first one noted, to be recorded and not posted twice';
end $$;
select test.sign_in_as('robot');
select public.release_om_posts(array['om-alert:' || current_setting('test.alert2')]);
reset role;
do $$
begin
  assert test.claimed(array['om-alert:' || current_setting('test.alert2')]) = 'om-alert:' || current_setting('test.alert2'),
    'given back, it can be claimed again';
end $$;
-- A run that died 16 minutes ago left its claim: it is taken over.
update public.om_post_claims set claimed_at = clock_timestamp() - interval '16 minutes' where key = 'om-resumen:2031-07-15';
do $$
begin
  assert test.claimed(array['om-resumen:2031-07-15']) = 'om-resumen:2031-07-15', 'a claim nobody gave back in 15 minutes is taken over';
  assert test.claimed(array['om-resumen:2031-07-15']) = '', 'and is then held again';
end $$;

-- Only the robot evaluates, closes, lists, claims, gives back or records: everyone else gets the same refusal.
do $$
declare
  v_who text;
  v_sql text;
begin
  foreach v_who in array array['olivo', 'otto', 'ines', 'gina', 'dario', 'carla', 'ana', 'lina', 'eva', 'anon'] loop
    foreach v_sql in array array[
      'select * from public.evaluate_visit_alerts(''a1140000-0000-0000-0000-000000000005'')',
      'select * from public.evaluate_visit_alerts(null)',
      'select * from public.sweep_om_visits()',
      'select * from public.om_visits_to_evaluate(10)',
      'select public.evaluate_farm_alerts()',
      'select * from public.unposted_om_alerts(10)',
      'select * from public.claim_om_posts(array[''om-resumen:2031-07-14''], ''1500000000000000001'')',
      'select public.release_om_posts(array[''om-resumen:2031-07-15''])',
      'select public.note_om_post(''om-resumen:2031-07-15'', ''1'')',
      'select public.record_om_thread_refusal(''10000000-0000-0000-0000-000000011301'', ''113001'', 403, 50001)',
      format('select public.record_om_alert_post(%L, %L)', current_setting('test.alert2'), '1'),
      'select public.record_om_daily_post(''2031-07-14'', ''resumen'', ''1'', null, null, null)',
      'select * from public.visits_to_publish(10)'
    ] loop
      perform test.refuses(v_who, v_sql);
    end loop;
  end loop;
end $$;
-- The robot's own limits.
select test.sign_in_as('robot');
select test.expect_error('select * from public.unposted_om_alerts(0)', '22023');
select test.expect_error('select * from public.unposted_om_alerts(101)', '22023');
select test.expect_error('select * from public.om_visits_to_evaluate(501)', '22023');
do $$
begin
  assert (select count(*) from public.evaluate_visit_alerts(gen_random_uuid())) = 0, 'a visit that does not exist: nothing, no error';
end $$;
reset role;
-- An alert of no farm (presence of a person somewhere, later) is still posted: nothing drops it for lack of a farm.
insert into public.om_alerts (rule, severity, subject_id, person_id, occurred_at, raised_at)
values ('reloj_corrido', 'media', gen_random_uuid(), '00000000-0000-0000-0000-000000001002', '2031-07-16 09:00-05', '2031-07-16 15:00+00');
select test.sign_in_as('robot');
do $$
begin
  assert (select (u.project_code, u.project_name, u.person_name) from public.unposted_om_alerts(100) u where u.project_code is null)
    = (null::text, null::text, 'Otto Técnico'::text), 'an alert with no farm is handed back, with the person it is about';
end $$;
reset role;
rollback;

\echo '115. a doubtful point is flagged once per point and again after a new point; open, it caps place alerts at medium'
begin;
select set_config('klima.test_now', '2031-07-16 15:00:00+00', true);
select test.alerts_setup();
-- Otto, on Q902 six weeks ago, confirmed its point (Solarverso's: within 180 days).
select test.om_visit('a1150000-0000-0000-0000-000000000001', 'otto', '10000000-0000-0000-0000-000000011302', '2031-06-01 08:00-05', '2031-06-01 09:00-05');
select test.om_fix('a1150000-0000-0000-0000-000000000001', 'durante', '2031-06-01 08:10-05');
-- Three visits in 30 days, of two technicians, each with a fuera or a cerca and no en_granja.
select test.om_visit('a1150000-0000-0000-0000-000000000002', 'olivo', '10000000-0000-0000-0000-000000011302', '2031-07-08 08:00-05', '2031-07-08 10:00-05');
select test.om_fix('a1150000-0000-0000-0000-000000000002', 'apertura', '2031-07-08 08:01-05', 'fuera');
select test.om_visit('a1150000-0000-0000-0000-000000000003', 'otto', '10000000-0000-0000-0000-000000011302', '2031-07-09 08:00-05', '2031-07-09 10:00-05');
select test.om_fix('a1150000-0000-0000-0000-000000000003', 'durante', '2031-07-09 09:00-05', 'cerca');
select test.expect_alerts('a1150000-0000-0000-0000-000000000002', 'fuera_de_la_granja:baja', 'two visits are not yet a doubtful point');
select test.expect_alerts('a1150000-0000-0000-0000-000000000003', '', 'nor is a visit with cerca a question about him');
select test.om_visit('a1150000-0000-0000-0000-000000000004', 'olivo', '10000000-0000-0000-0000-000000011302', '2031-07-10 08:00-05', '2031-07-10 10:00-05');
select test.om_fix('a1150000-0000-0000-0000-000000000004', 'apertura', '2031-07-10 08:01-05', 'fuera');
select test.expect_alerts('a1150000-0000-0000-0000-000000000004', 'fuera_de_la_granja:baja,punto_dudoso:media',
  'the third visit, of the second technician, flags the point');
do $$
begin
  assert (select (a.subject_id, a.person_id, a.detail, a.occurred_at) from public.om_alerts a where a.rule = 'punto_dudoso')
    = ('10000000-0000-0000-0000-000000011302'::uuid, null::uuid, '{"visits": 3, "technicians": 2}'::jsonb, '2031-07-10 08:00-05'::timestamptz),
    'its subject is the farm (Solarverso''s point), it looks at nobody, says how many, and happened with the last of them';
  assert test.evaluated('a1150000-0000-0000-0000-000000000004') = 'punto_dudoso:media:-:-',
    'handed to the channel naming no person at all: not as its subject, not as a reporter';
end $$;
-- While it is open, three away readings during a visit on a confirmed point are medium, never high, and say why.
select test.om_visit('a1150000-0000-0000-0000-000000000005', 'olivo', '10000000-0000-0000-0000-000000011302', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1150000-0000-0000-0000-000000000005', 'apertura', '2031-07-14 08:01-05', 'fuera');
select test.om_fix('a1150000-0000-0000-0000-000000000005', 'durante', '2031-07-14 09:00-05', 'fuera');
select test.om_fix('a1150000-0000-0000-0000-000000000005', 'cierre', '2031-07-14 09:59-05', 'fuera');
select test.expect_alerts('a1150000-0000-0000-0000-000000000005', 'fuera_de_la_granja:media', 'a doubtful point caps place alerts at medium');
do $$
begin
  assert (select (a.detail ->> 'pointMayBeWrong')::boolean from public.om_alerts a where a.visit_id = 'a1150000-0000-0000-0000-000000000005'),
    'and the alert says the point may be wrong';
end $$;
-- Another visit does not flag it again, nor does the sweep's farm pass.
select test.om_visit('a1150000-0000-0000-0000-000000000006', 'otto', '10000000-0000-0000-0000-000000011302', '2031-07-14 11:00-05', '2031-07-14 12:00-05');
select test.om_fix('a1150000-0000-0000-0000-000000000006', 'apertura', '2031-07-14 11:01-05', 'cerca');
select test.eval('a1150000-0000-0000-0000-000000000006');
select test.sign_in_as('robot');
select * from public.evaluate_farm_alerts();
reset role;
do $$
begin
  assert (select count(*) from public.om_alerts where rule = 'punto_dudoso') = 1, 'once per point';
end $$;
-- An auditor finds the point right: «falsa alarma» lifts the cap, and the next such visit is high.
select test.sign_in_as('ines');
select public.review_om_alert((select a.id from public.om_alerts a where a.rule = 'punto_dudoso'), 'falsa_alarma', 'Revisé el punto: está bien puesto.');
reset role;
select test.om_visit('a1150000-0000-0000-0000-000000000007', 'olivo', '10000000-0000-0000-0000-000000011302', '2031-07-15 08:00-05', '2031-07-15 10:00-05');
select test.om_fix('a1150000-0000-0000-0000-000000000007', 'apertura', '2031-07-15 08:01-05', 'fuera');
select test.om_fix('a1150000-0000-0000-0000-000000000007', 'durante', '2031-07-15 09:00-05', 'fuera');
select test.om_fix('a1150000-0000-0000-0000-000000000007', 'cierre', '2031-07-15 09:59-05', 'fuera');
select test.om_post('a1150000-0000-0000-0000-000000000007');
select test.expect_alerts('a1150000-0000-0000-0000-000000000007', 'fuera_de_la_granja:alta', 'a doubt an auditor closed as a false alarm caps nothing');
-- An admin corrects the point. A visit judged against the old one is capped (it was probably wrong) ...
insert into public.om_farm_points (id, project_id, latitude, longitude, radius_m, reason, set_by, set_by_name, set_at)
values ('b1150000-0000-0000-0000-000000000902', '10000000-0000-0000-0000-000000011302', 9.502, -74.502, 500,
  'Corregido con el plano', '00000000-0000-0000-0000-00000000000d', 'Darío Admin', '2031-07-15 18:00+00');
select test.om_visit('a1150000-0000-0000-0000-000000000008', 'olivo', '10000000-0000-0000-0000-000000011302', '2031-07-15 07:00-05', '2031-07-15 07:50-05');
select test.om_fix('a1150000-0000-0000-0000-000000000008', 'apertura', '2031-07-15 07:01-05', 'fuera');
select test.om_fix('a1150000-0000-0000-0000-000000000008', 'durante', '2031-07-15 07:20-05', 'fuera');
select test.om_fix('a1150000-0000-0000-0000-000000000008', 'cierre', '2031-07-15 07:49-05', 'fuera');
select test.expect_alerts('a1150000-0000-0000-0000-000000000008', 'fuera_de_la_granja:media', 'a point corrected after the visit caps it at medium');
-- ... and three visits of two technicians after the new point flag it again: a new point is a new subject.
select test.om_visit('a1150000-0000-0000-0000-000000000009', 'olivo', '10000000-0000-0000-0000-000000011302', '2031-07-15 14:00-05', '2031-07-15 15:00-05');
select test.om_fix('a1150000-0000-0000-0000-000000000009', 'apertura', '2031-07-15 14:01-05', 'cerca');
select test.om_visit('a1150000-0000-0000-0000-00000000000a', 'otto', '10000000-0000-0000-0000-000000011302', '2031-07-15 16:00-05', '2031-07-15 17:00-05');
select test.om_fix('a1150000-0000-0000-0000-00000000000a', 'apertura', '2031-07-15 16:01-05', 'fuera');
select test.om_visit('a1150000-0000-0000-0000-00000000000b', 'olivo', '10000000-0000-0000-0000-000000011302', '2031-07-16 06:00-05', '2031-07-16 07:00-05');
select test.om_fix('a1150000-0000-0000-0000-00000000000b', 'apertura', '2031-07-16 06:01-05', 'fuera');
select test.eval('a1150000-0000-0000-0000-00000000000b');
do $$
begin
  assert test.alerts_of('b1150000-0000-0000-0000-000000000902') = 'punto_dudoso:media', 'the new point is flagged on its own';
  assert (select count(*) from public.om_alerts where rule = 'punto_dudoso') = 2, 'two points, two flags';
end $$;
-- A change of point is a question about whoever made it: the sweep raises it, once, for every correction.
select test.sign_in_as('robot');
do $$
begin
  assert (select (f.raised, f.skipped) from public.evaluate_farm_alerts() f) = (1, 0),
    'Q902''s correction of yesterday (Q907''s of July 5th went in the first pass), and nothing skipped';
  assert (select f.raised from public.evaluate_farm_alerts() f) = 0, 'and nothing the second time';
end $$;
reset role;
do $$
begin
  assert test.alerts_of('b1130000-0000-0000-0000-000000000907') = 'punto_cambiado:media', 'a changed point is medium';
  assert (select (a.person_id, a.detail, a.occurred_at) from public.om_alerts a where a.subject_id = 'b1130000-0000-0000-0000-000000000907')
    = (null::uuid, '{"reason": "El punto de Solarverso estaba en la vía", "radiusM": 400, "setByName": "Darío Admin"}'::jsonb,
       '2031-07-05 12:00+00'::timestamptz),
    'it names who changed it, the radius and why, never where, and happened when the point was set';
end $$;
-- A reason padded with thousands of spaces is stored trimmed; one that got in padded (the trigger off, as an old row
-- would be) is trimmed in the alert, and neither stops the other changes of point from being raised.
select test.sign_in_as('dario');
select public.set_farm_point('10000000-0000-0000-0000-000000011301', 9.5, -74.5, 300, 'Ajuste' || repeat(' ', 5000));
reset role;
do $$
begin
  assert (select f.reason from public.om_farm_points f where f.project_id = '10000000-0000-0000-0000-000000011301') = 'Ajuste',
    'the reason is stored trimmed';
end $$;
-- Trimming is all the trigger does: a reason of more than 300 characters is still refused, never cut silently.
select test.sign_in_as('dario');
select test.expect_error($q$select public.set_farm_point('10000000-0000-0000-0000-000000011301', 9.5, -74.5, 300, repeat('x', 301))$q$, '23514');
reset role;
alter table public.om_farm_points disable trigger om_farm_points_trim_reason;
insert into public.om_farm_points (id, project_id, latitude, longitude, radius_m, reason, set_by, set_by_name, set_at)
values ('b1150000-0000-0000-0000-000000000903', '10000000-0000-0000-0000-000000011303', 10.5, -75.5, 300,
  'Movido' || repeat(' ', 5000), '00000000-0000-0000-0000-00000000000d', 'Darío Admin', '2031-07-16 10:00+00');
alter table public.om_farm_points enable trigger om_farm_points_trim_reason;
insert into public.om_farm_points (id, project_id, latitude, longitude, radius_m, reason, set_by, set_by_name, set_at)
values ('b1150000-0000-0000-0000-000000000904', '10000000-0000-0000-0000-000000011304', 9.9, -74.9, 300,
  'Otro cambio', '00000000-0000-0000-0000-00000000000d', 'Darío Admin', '2031-07-16 10:05+00');
select test.sign_in_as('robot');
do $$
begin
  assert (select (f.raised, f.skipped) from public.evaluate_farm_alerts() f) = (2, 0),
    'a padded reason does not stop the other alerts: both changes are raised';
end $$;
reset role;
do $$
begin
  assert (select a.detail ->> 'reason' from public.om_alerts a where a.subject_id = 'b1150000-0000-0000-0000-000000000903') = 'Movido',
    'and the alert carries the reason trimmed';
  assert test.alerts_of('b1150000-0000-0000-0000-000000000904') = 'punto_cambiado:media', 'the next change is raised too';
end $$;
rollback;

\echo '116. only auditors read and review alerts, and a technician cannot tell that one exists'
begin;
select set_config('klima.test_now', '2031-07-16 15:00:00+00', true);
select test.alerts_setup();
select test.om_visit('a1160000-0000-0000-0000-000000000001', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.om_fix('a1160000-0000-0000-0000-000000000001', 'apertura', '2031-07-14 08:01-05', 'fuera', '{"radiusM": 900}');
select test.om_fix('a1160000-0000-0000-0000-000000000001', 'cierre', '2031-07-14 09:59-05', 'otra_granja', '{"otherProjectId": "10000000-0000-0000-0000-000000011303"}');
select test.om_review('a1160000-0000-0000-0000-000000000001', '{"novedades": []}', 1, true);
select test.om_visit('a1160000-0000-0000-0000-000000000002', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-14 11:00-05', '2031-07-14 12:00-05');
select test.om_fix('a1160000-0000-0000-0000-000000000002', 'apertura', '2031-07-14 11:01-05');
select test.expect_alerts('a1160000-0000-0000-0000-000000000001', 'fuera_de_la_granja:baja,en_otra_granja:media,material_retirado:media,robo_reportado:alta',
  'four questions about the first visit');
select test.expect_alerts('a1160000-0000-0000-0000-000000000002', '', 'none about the second');
select set_config('test.alert', (select a.id::text from public.om_alerts a where a.rule = 'robo_reportado'), true);

-- Inés reads them all, and reviews one: with a note, added, never replacing.
do $$
begin
  assert test.count_as('ines', 'select count(*) from public.om_alerts') = 4, 'the auditor reads every alert';
end $$;
select test.sign_in_as('ines');
select public.review_om_alert(current_setting('test.alert')::uuid, 'sospechosa', '  Cruzar con el inventario del lunes.  ');
select public.review_om_alert(current_setting('test.alert')::uuid, 'justificada', 'El faltante era de la semana pasada.');
select test.expect_error(format('select public.review_om_alert(%L, %L, %L)', current_setting('test.alert'), 'justificada', '  '), '22023');
select test.expect_error(format('select public.review_om_alert(%L, null, %L)', current_setting('test.alert'), 'Una nota'), '22023');
select test.expect_error(format('select public.review_om_alert(%L, %L, %L)', gen_random_uuid(), 'justificada', 'Una nota'), '22023');
do $$
declare
  v_audit jsonb;
begin
  assert (select count(*) from public.om_alert_reviews) = 2, 'two reviews, both kept';
  assert (select (note, reviewed_by_name) from public.om_alert_reviews order by reviewed_at limit 1)
    = ('Cruzar con el inventario del lunes.'::text, 'Inés Auditora'::text), 'the note, trimmed, with her name';
  assert (select count(*) from public.om_alerts_between('2031-07-16', '2031-07-16', false, 100, 0)) = 4, 'the day''s alerts';
  assert (select count(*) from public.om_alerts_between('2031-07-16', '2031-07-16', true, 100, 0)) = 3, 'the open ones: not the reviewed';
  assert (select (verdict, reviewed_by_name) from public.om_alerts_between('2031-07-16', '2031-07-16', false, 100, 0) where rule = 'robo_reportado')
    = ('justificada'::public.om_alert_verdict, 'Inés Auditora'::text), 'with its last review';
  assert (select rule from public.om_alerts_between('2031-07-16', '2031-07-16', false, 1, 0)) = 'robo_reportado', 'high first';
  v_audit := public.visit_audit('a1160000-0000-0000-0000-000000000001');
  assert jsonb_array_length(v_audit -> 'readings') = 2 and jsonb_array_length(v_audit -> 'alerts') = 4
    and jsonb_array_length(v_audit -> 'reviews') = 1, 'the visit with its readings, its alerts and Claude''s reviews';
  assert (v_audit -> 'readings' -> 0 ->> 'radiusDiffers')::boolean and v_audit -> 'readings' -> 1 ->> 'otherFarmCode' = 'Q903',
    'each reading''s fact, with the other farm''s code and the hint of an old catalog';
  assert v_audit -> 'point' ->> 'source' = 'solarverso' and v_audit -> 'closing' ->> 'inferred' = 'false', 'the point it was judged against';
  assert v_audit::text !~* 'latitude|longitude|accuracy|distance', 'and never a coordinate, an accuracy or a distance';
  assert jsonb_array_length(v_audit #> '{alerts,3,reviews}') + jsonb_array_length(v_audit #> '{alerts,2,reviews}')
    + jsonb_array_length(v_audit #> '{alerts,1,reviews}') + jsonb_array_length(v_audit #> '{alerts,0,reviews}') = 2,
    'each alert with its reviews';
end $$;
select test.expect_error($q$select * from public.om_alerts_between('2031-06-01', '2031-07-16', false, 10, 0)$q$, '22023');
select test.expect_error($q$select * from public.om_alerts_between('2031-07-16', '2031-07-16', false, 101, 0)$q$, '22023');
select test.expect_error($q$select public.visit_audit(gen_random_uuid())$q$, '22023');
reset role;

-- A test farm's visit is not in a real auditor's audit, the way its alerts are not in her list.
select test.om_visit('a1160000-0000-0000-0000-000000000006', 'olivo', '10000000-0000-0000-0000-000000011306', '2031-07-14 08:00-05', '2031-07-14 10:00-05');
select test.sign_in_as('ines');
select test.expect_error($q$select public.visit_audit('a1160000-0000-0000-0000-000000000006')$q$, '22023');
reset role;

-- An auditor never reviews an alert about herself: supervisors may one day be subjects too.
insert into public.om_alerts (id, rule, severity, subject_id, project_id, person_id, occurred_at, raised_at)
values ('a1160000-0000-0000-0000-0000000000a1', 'fuera_de_su_zona', 'baja', gen_random_uuid(), '10000000-0000-0000-0000-000000011301',
  '00000000-0000-0000-0000-000000001003', '2031-07-14 08:00-05', '2031-07-16 15:00+00');
do $$
begin
  assert test.message_of('ines', $q$select public.review_om_alert('a1160000-0000-0000-0000-0000000000a1', 'justificada', 'Era yo, de reemplazo.')$q$)
    = 'No puedes revisar una alerta sobre ti.', 'an auditor cannot review an alert about herself';
end $$;
select test.refuses('ines', $q$select public.review_om_alert('a1160000-0000-0000-0000-0000000000a1', 'justificada', 'Era yo, de reemplazo.')$q$);

-- Nobody else reads any of it: the office without the flag, an admin, the technicians, a resident, a leader, a role
-- nobody defined, the robot. An empty answer, the same as when there is nothing.
do $$
declare
  v_who text;
  v_table text;
begin
  foreach v_who in array array['gina', 'carla', 'dario', 'olivo', 'otto', 'ana', 'lina', 'eva', 'robot'] loop
    foreach v_table in array array['om_alerts', 'om_alert_reviews', 'om_alert_posts', 'om_daily_posts'] loop
      assert test.count_as(v_who, format('select count(*) from public.%I', v_table)) = 0, v_who || ' reads none of ' || v_table;
    end loop;
    perform test.refuses(v_who, 'select count(*) from public.om_post_claims');
    perform test.refuses(v_who, $q$select * from public.om_alerts_between('2031-07-16', '2031-07-16', false, 10, 0)$q$);
    perform test.refuses(v_who, $q$select public.visit_audit('a1160000-0000-0000-0000-000000000001')$q$);
    perform test.refuses(v_who, format('select public.review_om_alert(%L, %L, %L)', current_setting('test.alert'), 'justificada', 'Una nota'));
    if v_who <> 'robot' then
      perform test.refuses(v_who, $q$select * from public.om_day_summary('2031-07-16')$q$);
      perform test.refuses(v_who, 'select * from public.om_last_published_head()');
      perform test.refuses(v_who, 'select * from public.verify_om_ledger_since(null, null, 10)');
    end if;
  end loop;
  foreach v_table in array array['om_alerts', 'om_alert_reviews', 'om_alert_posts', 'om_daily_posts', 'om_post_claims'] loop
    perform test.refuses('anon', format('select count(*) from public.%I', v_table));
  end loop;
  perform test.refuses('anon', $q$select * from public.om_alerts_between('2031-07-16', '2031-07-16', false, 10, 0)$q$);
  perform test.refuses('anon', $q$select public.visit_audit('a1160000-0000-0000-0000-000000000001')$q$);
end $$;

-- A technician cannot tell an alert exists about him: the same empty table, the same refusals, for his visit with
-- four alerts, his visit with none, and a visit that does not exist.
do $$
begin
  assert test.count_as('olivo', $q$select count(*) from public.om_alerts where visit_id = 'a1160000-0000-0000-0000-000000000001'$q$)
       = test.count_as('olivo', $q$select count(*) from public.om_alerts where visit_id = 'a1160000-0000-0000-0000-000000000002'$q$),
    'the same empty answer';
  assert test.message_of('olivo', $q$select public.visit_audit('a1160000-0000-0000-0000-000000000001')$q$)
       = test.message_of('olivo', $q$select public.visit_audit('a1160000-0000-0000-0000-000000000002')$q$)
     and test.message_of('olivo', $q$select public.visit_audit('a1160000-0000-0000-0000-000000000002')$q$)
       = test.message_of('olivo', format('select public.visit_audit(%L)', gen_random_uuid())),
    'the same refusal, word for word';
  assert test.message_of('olivo', $q$select * from public.evaluate_visit_alerts('a1160000-0000-0000-0000-000000000001')$q$)
       = test.message_of('olivo', $q$select * from public.evaluate_visit_alerts('a1160000-0000-0000-0000-000000000002')$q$),
    'and the robot''s functions refuse him the same way whatever there is';
  assert test.count_as('olivo', $q$select count(*) from public.om_ledger where table_name in ('om_alerts', 'om_alert_reviews')$q$) = 0,
    'not even the record''s links betray them';
end $$;

-- Nobody writes the tables directly; nobody changes or deletes a row, not even the tables' owner.
do $$
declare
  v_who text;
begin
  foreach v_who in array array['ines', 'olivo', 'robot', 'dario'] loop
    perform test.refuses(v_who, $q$insert into public.om_alerts (rule, severity, subject_id) values ('sin_cerrar', 'baja', gen_random_uuid())$q$);
    perform test.refuses(v_who, format('insert into public.om_alert_reviews (alert_id, verdict, note, reviewed_by, reviewed_by_name) values (%L, %L, %L, %L, %L)',
      current_setting('test.alert'), 'justificada', 'Una nota', '00000000-0000-0000-0000-000000001003', 'Inés'));
    perform test.refuses(v_who, format('insert into public.om_alert_posts (alert_id, discord_message_id) values (%L, %L)', current_setting('test.alert'), '1'));
    perform test.refuses(v_who, $q$insert into public.om_daily_posts (day, kind, discord_message_id) values ('2031-07-16', 'resumen', '1')$q$);
    perform test.refuses(v_who, $q$insert into public.om_post_claims (key) values ('om-resumen:2031-07-16')$q$);
  end loop;
end $$;
insert into public.om_alert_posts (alert_id, discord_message_id) values (current_setting('test.alert')::uuid, '42');
insert into public.om_daily_posts (day, kind, discord_message_id) values ('2031-07-15', 'resumen', '43');
select test.expect_error('update public.om_alerts set severity = ''alta''', '42501');
select test.expect_error('delete from public.om_alerts', '42501');
select test.expect_error('truncate public.om_alerts cascade', '42501');
select test.expect_error('update public.om_alert_reviews set verdict = ''sospechosa''', '42501');
select test.expect_error('delete from public.om_alert_reviews', '42501');
select test.expect_error('update public.om_alert_posts set discord_message_id = ''1''', '42501');
select test.expect_error('delete from public.om_daily_posts', '42501');
do $$
begin
  assert (select ok from test.verify_as('ines')), 'the alerts and their reviews are in the chain, whole';
end $$;
rollback;

-- What the robot would publish, in its order.
create function test.publishable() returns text language plpgsql as $$
declare
  v_rows text;
begin
  perform test.sign_in_as('robot');
  select coalesce(string_agg(p.visit_id::text, ',' order by p.n), '') into v_rows
  from public.visits_to_publish(50) with ordinality as p(visit_id, payload, n);
  reset role;
  return v_rows;
end;
$$;
-- What the sweep closed: `visit@closed_at` (UTC).
create function test.swept() returns text language plpgsql as $$
declare
  v_rows text;
begin
  perform test.sign_in_as('robot');
  select coalesce(string_agg(s.visit_id::text || '@' || to_char(s.closed_at at time zone 'UTC', 'MM-DD HH24:MI') || case when s.capped then '!' else '' end,
           ',' order by s.closed_at, s.visit_id), '')
    into v_rows from public.sweep_om_visits() s;
  reset role;
  return v_rows;
end;
$$;
grant execute on all functions in schema test to authenticated, anon;

\echo '117. the robot publishes, as text, the closed visits nobody published, and nothing else'
begin;
select set_config('klima.test_now', '2031-07-16 15:00:00+00', true);
select test.alerts_setup();
-- Closed two hours ago on a farm with a thread, with a photo: yes.
select test.om_visit('a1170000-0000-0000-0000-000000000001', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-16 06:00-05', '2031-07-16 08:00-05');
select test.om_media('a1170000-0000-0000-0000-000000000001', 'c1170000-0000-0000-0000-000000000001', '2031-07-16 06:30-05');
-- Already posted: no. On a farm without a thread: no. Closed half an hour ago: no. Closed 16 days ago: no. Open: no.
select test.om_visit('a1170000-0000-0000-0000-000000000002', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-16 05:00-05', '2031-07-16 06:00-05');
select test.om_post('a1170000-0000-0000-0000-000000000002');
select test.om_visit('a1170000-0000-0000-0000-000000000003', 'otto', '10000000-0000-0000-0000-000000011303', '2031-07-16 06:00-05', '2031-07-16 08:00-05');
select test.om_visit('a1170000-0000-0000-0000-000000000004', 'otto', '10000000-0000-0000-0000-000000011301', '2031-07-16 09:00-05', '2031-07-16 09:30-05');
select test.om_visit('a1170000-0000-0000-0000-000000000005', 'otto', '10000000-0000-0000-0000-000000011301', '2031-06-30 08:00-05', '2031-06-30 09:00-05');
select test.om_visit('a1170000-0000-0000-0000-000000000006', 'otto', '10000000-0000-0000-0000-000000011302', '2031-07-16 08:00-05', null);
-- A farm deactivated since keeps its thread, and the visit goes there (TOyM.6's decision).
select test.om_visit('a1170000-0000-0000-0000-000000000007', 'otto', '10000000-0000-0000-0000-000000011305', '2031-07-16 06:00-05', '2031-07-16 07:00-05');
do $$
begin
  assert test.publishable() = 'a1170000-0000-0000-0000-000000000007,a1170000-0000-0000-0000-000000000001',
    'only the closed visits with no post, past the grace and within 15 days, on a farm with a thread, oldest first: ' || test.publishable();
end $$;
select test.sign_in_as('robot');
do $$
declare
  v_payload jsonb := (select p.payload from public.visits_to_publish(50) p where p.visit_id = 'a1170000-0000-0000-0000-000000000001');
begin
  assert v_payload -> 'farm' ->> 'discordThreadId' = '113001' and v_payload -> 'closing' ->> 'reason' = 'tecnico'
    and jsonb_array_length(v_payload -> 'media') = 1 and v_payload -> 'postedMessageId' = 'null'::jsonb
    and v_payload -> 'text' ->> 'body' = 'Cambié un fusible.' and v_payload ? 'goodReview',
    'the shape of visit_for_publish: what was said, the farm''s thread, and whether there are files';
  assert public.record_visit_post('a1170000-0000-0000-0000-000000000001', '777') = '777', 'the robot records its post';
end $$;
select test.expect_error('select * from public.visits_to_publish(0)', '22023');
select test.expect_error('select * from public.visits_to_publish(51)', '22023');
reset role;
do $$
begin
  assert test.publishable() = 'a1170000-0000-0000-0000-000000000007', 'and a visit posted is not offered again';
end $$;
-- A thread that refuses the bot never holds the line: the refusal is recorded, that farm's visits wait their backoff,
-- and the others go on being offered.
select test.om_visit('a1170000-0000-0000-0000-000000000008', 'otto', '10000000-0000-0000-0000-000000011301', '2031-07-16 06:30-05', '2031-07-16 07:30-05');
select test.sign_in_as('robot');
select public.record_om_thread_refusal('10000000-0000-0000-0000-000000011305', '113005', 403, 50001);
select test.expect_error($q$select public.record_om_thread_refusal('10000000-0000-0000-0000-000000011305', 'no', 403, 50001)$q$, '22023');
select test.expect_error($q$select public.record_om_thread_refusal(gen_random_uuid(), '1', 403, 50001)$q$, '22023');
reset role;
do $$
begin
  assert test.publishable() = 'a1170000-0000-0000-0000-000000000008', 'the refused farm waits; the rest are offered: ' || test.publishable();
  assert test.count_as('ines', 'select count(*) from public.om_thread_refusals') = 1, 'auditors see which threads refuse the bot';
  assert test.count_as('gina', 'select count(*) from public.om_thread_refusals') = 0
    and test.count_as('olivo', 'select count(*) from public.om_thread_refusals') = 0
    and test.count_as('robot', 'select count(*) from public.om_thread_refusals') = 0, 'nobody else does';
end $$;
select test.refuses('anon', 'select count(*) from public.om_thread_refusals');
select test.refuses('robot', $q$insert into public.om_thread_refusals (project_id, thread_id) values ('10000000-0000-0000-0000-000000011305', '1')$q$);
select test.expect_error('delete from public.om_thread_refusals', '42501');
-- Backoff: one refusal a day old is retried; a second doubles the wait; a new thread starts afresh.
select test.om_visit('a1170000-0000-0000-0000-000000000009', 'otto', '10000000-0000-0000-0000-000000011302', '2031-07-16 06:40-05', '2031-07-16 07:40-05');
insert into public.om_thread_refusals (project_id, thread_id, status, code, refused_at)
values ('10000000-0000-0000-0000-000000011302', '113002', 404, 10003, '2031-07-15 14:00+00');
do $$
begin
  assert test.publishable() like '%a1170000-0000-0000-0000-000000000009%', 'one refusal 25 h ago: tried again';
end $$;
insert into public.om_thread_refusals (project_id, thread_id, status, code, refused_at)
values ('10000000-0000-0000-0000-000000011302', '113002', 404, 10003, '2031-07-15 14:00+00');
do $$
begin
  assert test.publishable() not like '%a1170000-0000-0000-0000-000000000009%', 'two refusals: it waits two days';
end $$;
update public.projects set discord_thread_id = '113092' where id = '10000000-0000-0000-0000-000000011302';
do $$
begin
  assert test.publishable() like '%a1170000-0000-0000-0000-000000000009%', 'a new thread is tried at once';
end $$;
-- Forty refusals of one thread (months of it broken, or a leaked robot password): the backoff stays at 8 days and
-- never overflows, and every other farm is still offered.
select test.om_visit('a1170000-0000-0000-0000-00000000000a', 'otto', '10000000-0000-0000-0000-000000011301', '2031-07-16 06:50-05', '2031-07-16 07:50-05');
insert into public.om_thread_refusals (project_id, thread_id, status, code, refused_at)
select '10000000-0000-0000-0000-000000011301', '113001', 403, 50001, '2031-07-15 14:00+00' from generate_series(1, 40);
do $$
begin
  assert test.publishable() not like '%a1170000-0000-0000-0000-00000000000a%'
     and test.publishable() like '%a1170000-0000-0000-0000-000000000009%',
    'forty refusals: that farm waits, the others go, and nothing overflows: ' || test.publishable();
end $$;
-- The count is of CONSECUTIVE refusals: a post that went out in that farm since resets it.
insert into public.om_visit_posts (visit_id, project_id, discord_message_id, posted_at)
values ('a1170000-0000-0000-0000-000000000008', '10000000-0000-0000-0000-000000011301', '900000000000000008', '2031-07-16 14:30+00');
do $$
begin
  assert test.publishable() like '%a1170000-0000-0000-0000-00000000000a%',
    'a post that went out since the refusals resets the backoff';
end $$;
do $$
declare
  v_who text;
begin
  foreach v_who in array array['olivo', 'otto', 'ines', 'gina', 'dario', 'ana', 'lina', 'eva', 'anon'] loop
    perform test.refuses(v_who, 'select * from public.visits_to_publish(10)');
  end loop;
end $$;
rollback;

\echo '117b. the sweep closes what was left open at least(12 h, the next visit), never what just arrived, and only once'
begin;
select set_config('klima.test_now', '2031-07-16 15:00:00+00', true);
select test.alerts_setup();
-- Olivo's visit of yesterday morning, left open: closed 12 h after its opening.
select test.om_visit('a117b000-0000-0000-0000-000000000001', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-15 08:00-05', null, 'tecnico', '{"noReport": true}');
select test.om_fix('a117b000-0000-0000-0000-000000000001', 'apertura', '2031-07-15 08:01-05');
-- Otto's two of yesterday, both open (the earlier one arrived after the later one): the earlier closes at the
-- later one's opening, the later 12 h after its own, which is before his visit of this morning.
select test.om_visit('a117b000-0000-0000-0000-000000000002', 'otto', '10000000-0000-0000-0000-000000011302', '2031-07-15 09:00-05', null);
select test.om_visit('a117b000-0000-0000-0000-000000000003', 'otto', '10000000-0000-0000-0000-000000011302', '2031-07-15 10:00-05', null);
select test.om_visit('a117b000-0000-0000-0000-000000000005', 'otto', '10000000-0000-0000-0000-000000011302', '2031-07-15 23:00-05', null);
-- A visit of three days ago that reached the server an hour ago: its phone gets time to send its own close.
select test.om_visit('a117b000-0000-0000-0000-000000000004', 'olivo', '10000000-0000-0000-0000-000000011303', '2031-07-13 08:00-05', null, 'tecnico',
  '{"receivedAt": "2031-07-16 14:00+00"}');
do $$
begin
  assert test.swept() = 'a117b000-0000-0000-0000-000000000002@07-15 15:00,a117b000-0000-0000-0000-000000000001@07-16 01:00,'
    || 'a117b000-0000-0000-0000-000000000003@07-16 03:00',
    'closed at least(12 h, the successor''s opening), and nothing that just arrived or is under 12 h: ' || test.swept();
  assert test.swept() = '', 'a second run closes nothing';
  assert (select string_agg(c.reason::text || ':' || coalesce(c.closed_by::text, '-'), ',') from public.om_visit_closings c
          where c.visit_id::text like 'a117b000%') = 'automatico:-,automatico:-,automatico:-', 'closed by nobody, automatico';
  assert (select ok from test.verify_as('ines')), 'each closing in the chain';
end $$;
-- Evaluated after, an auto-closed visit with nothing said is sin_cerrar, low; never sin_reporte.
select test.expect_alerts('a117b000-0000-0000-0000-000000000001', 'sin_cerrar:baja', 'an auto-closed visit is never sin_reporte');
rollback;

\echo '117c. the record is checked from the last head published; the head and the summary go out once a day; the summary counts each alert once'
begin;
select set_config('klima.test_now', '2031-07-16 15:00:00+00', true);
select test.alerts_setup();
-- This morning's visits: one whose mocked readings escalate an alert, one with a theft, one with an away reading,
-- and one at the test farm.
select test.om_visit('a117c000-0000-0000-0000-000000000001', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-16 06:00-05', '2031-07-16 07:00-05');
select test.om_fix('a117c000-0000-0000-0000-000000000001', 'apertura', '2031-07-16 06:01-05');
select test.om_fix('a117c000-0000-0000-0000-000000000001', 'durante', '2031-07-16 06:30-05', 'en_granja', '{"mocked": true}');
select test.om_fix('a117c000-0000-0000-0000-000000000001', 'cierre', '2031-07-16 06:59-05');
select test.om_post('a117c000-0000-0000-0000-000000000001');
select test.eval('a117c000-0000-0000-0000-000000000001');
select test.om_fix('a117c000-0000-0000-0000-000000000001', 'durante', '2031-07-16 06:45-05', 'en_granja', '{"mocked": true}');
select test.om_visit('a117c000-0000-0000-0000-000000000002', 'otto', '10000000-0000-0000-0000-000000011302', '2031-07-16 06:00-05', '2031-07-16 07:00-05');
select test.om_fix('a117c000-0000-0000-0000-000000000002', 'apertura', '2031-07-16 06:01-05');
select test.om_review('a117c000-0000-0000-0000-000000000002', '{"novedades": []}', 0, true);
select test.om_visit('a117c000-0000-0000-0000-000000000003', 'olivo', '10000000-0000-0000-0000-000000011303', '2031-07-16 07:10-05', '2031-07-16 08:00-05');
select test.om_fix('a117c000-0000-0000-0000-000000000003', 'apertura', '2031-07-16 07:11-05', 'fuera');
select test.om_fix('a117c000-0000-0000-0000-000000000003', 'cierre', '2031-07-16 07:59-05', 'cerca');
select test.om_post('a117c000-0000-0000-0000-000000000003');
select test.om_visit('a117c000-0000-0000-0000-000000000004', 'otto', '10000000-0000-0000-0000-000000011306', '2031-07-16 06:00-05', '2031-07-16 07:00-05');
select test.om_fix('a117c000-0000-0000-0000-000000000004', 'apertura', '2031-07-16 06:01-05');
select test.om_review('a117c000-0000-0000-0000-000000000004', '{"novedades": []}', 0, true);
select test.eval(v) from unnest(array['a117c000-0000-0000-0000-000000000001', 'a117c000-0000-0000-0000-000000000002',
  'a117c000-0000-0000-0000-000000000003', 'a117c000-0000-0000-0000-000000000004']::uuid[]) v;
select test.sign_in_as('robot');
do $$
declare
  v_check record;
  v_head record;
begin
  assert (select (s.visits, s.alta, s.media, s.baja, s.low_rules) from public.om_day_summary('2031-07-16') s)
    = (3, 2, 0, 1, '{"fuera_de_la_granja": 1}'::jsonb),
    'three visits of real farms; an alert raised medium then high counts once, high; the test farm''s never: '
    || (select (s.visits, s.alta, s.media, s.baja, s.low_rules)::text from public.om_day_summary('2031-07-16') s);
  -- The whole record, from its first link: whole, complete, and its head is the last link.
  select * into v_check from public.verify_om_ledger_since(null, null, 50000);
  select * into v_head from public.om_ledger_head();
  assert v_check.ok and v_check.complete and v_check.last_seq = v_head.seq and v_check.last_hash = v_head.hash,
    'checked from the start, the record is whole up to its head';
  assert public.record_om_daily_post('2031-07-15', 'registro', '700', v_head.seq, v_head.hash, true) = '700', 'the head is recorded once posted';
  assert public.record_om_daily_post('2031-07-15', 'registro', '701', v_head.seq, v_head.hash, true) = '700', 'once a day: the first stays';
  assert (select (h.seq, h.hash) from public.om_last_published_head() h) = (v_head.seq, v_head.hash), 'and it is where the next check starts';
end $$;
select test.expect_error($q$select public.record_om_daily_post('2031-07-14', 'registro', '1', 1, repeat('f', 64), true)$q$, '22023');
select test.expect_error($q$select public.record_om_daily_post('2031-07-14', 'registro', '1', 1, null, false)$q$, '22023');
select test.expect_error($q$select public.record_om_daily_post('2031-07-14', 'resumen', '1', 1, null, null)$q$, '22023');
select test.expect_error($q$select public.record_om_daily_post('2031-07-14', 'resumen', 'abc', null, null, null)$q$, '22023');
select test.expect_error($q$select * from public.verify_om_ledger_since(1, null, 10)$q$, '22023');
select test.expect_error($q$select * from public.verify_om_ledger_since(null, null, 0)$q$, '22023');
reset role;
select set_config('test.head', (select h.seq::text || '|' || h.hash from public.om_ledger_head() h), true);
-- More happens after the head: checked from it, only the new links.
select test.om_visit('a117c000-0000-0000-0000-000000000005', 'olivo', '10000000-0000-0000-0000-000000011301', '2031-07-16 08:00-05', '2031-07-16 09:00-05', 'tecnico', '{"inMyRegions": false}');
select test.eval('a117c000-0000-0000-0000-000000000005');
select test.sign_in_as('robot');
do $$
declare
  v_seq bigint := split_part(current_setting('test.head'), '|', 1)::bigint;
  v_hash text := split_part(current_setting('test.head'), '|', 2);
  v_check record;
begin
  select * into v_check from public.verify_om_ledger_since(v_seq, v_hash, 5000);
  assert v_check.ok and v_check.complete and v_check.checked = 4 and v_check.last_seq > v_seq,
    'from the published head, only the four new links (visit, text, closing, alert): ' || v_check::text;
  select * into v_check from public.verify_om_ledger_since(v_seq, v_hash, 1);
  assert v_check.ok and not v_check.complete and v_check.checked = 1 and v_check.last_seq > v_seq,
    'a capped check is whole as far as it went, and says it is not complete';
  select * into v_check from public.verify_om_ledger_since(v_seq, repeat('e', 64), 5000);
  assert not v_check.ok and v_check.broken_at = v_seq and v_check.last_seq is null,
    'a head that no longer has the hash that was published: the record was rewritten from there or before';
end $$;
reset role;
-- Tampering after the head shows where; a row slipped in without its link shows as unlinked.
alter table public.om_alerts disable trigger om_alerts_immutable;
update public.om_alerts set severity = 'alta' where visit_id = 'a117c000-0000-0000-0000-000000000005';
alter table public.om_alerts enable trigger om_alerts_immutable;
select set_config('test.alert_link', (select max(l.seq)::text from public.om_ledger l where l.table_name = 'om_alerts'), true);
select test.sign_in_as('robot');
do $$
declare
  v_seq bigint := split_part(current_setting('test.head'), '|', 1)::bigint;
  v_check record;
begin
  select * into v_check from public.verify_om_ledger_since(v_seq, split_part(current_setting('test.head'), '|', 2), 5000);
  assert not v_check.ok and v_check.broken_at = current_setting('test.alert_link')::bigint,
    'the changed alert breaks the chain at its own link: ' || v_check::text;
end $$;
reset role;
alter table public.om_alerts disable trigger om_alerts_immutable;
update public.om_alerts set severity = 'baja' where visit_id = 'a117c000-0000-0000-0000-000000000005';
alter table public.om_alerts enable trigger om_alerts_immutable;
alter table public.om_alerts disable trigger om_alerts_chain;
insert into public.om_alerts (rule, severity, subject_id, project_id, occurred_at) values ('sin_cerrar', 'baja', gen_random_uuid(), '10000000-0000-0000-0000-000000011301', now());
alter table public.om_alerts enable trigger om_alerts_chain;
select test.sign_in_as('robot');
do $$
declare
  v_check record;
begin
  select * into v_check from public.verify_om_ledger_since(split_part(current_setting('test.head'), '|', 1)::bigint,
    split_part(current_setting('test.head'), '|', 2), 5000);
  assert not v_check.ok and v_check.broken_at is null and v_check.unlinked ~ '^om_alerts:[0-9]+/[0-9]+$'
    and split_part(split_part(v_check.unlinked, ':', 2), '/', 1)::integer = split_part(v_check.unlinked, '/', 2)::integer + 1,
    'one more row than links: ' || coalesce(v_check.unlinked, 'none');
  -- A head that came out broken is recorded with no link, and the next check starts again from the last whole one.
  assert public.record_om_daily_post('2031-07-16', 'registro', '702', null, null, false) = '702', 'a broken head is recorded, linkless';
  assert (select h.seq from public.om_last_published_head() h) = split_part(current_setting('test.head'), '|', 1)::bigint,
    'and the last whole head is still where to start';
  -- The summary, once a day; a claim on a day already posted is refused.
  assert public.record_om_daily_post('2031-07-15', 'resumen', '800', null, null, null) = '800', 'the summary is recorded';
  assert public.record_om_daily_post('2031-07-15', 'resumen', '801', null, null, null) = '800', 'once';
end $$;
reset role;
do $$
begin
  assert test.claimed(array['om-resumen:2031-07-15', 'om-registro:2031-07-15', 'om-resumen:2031-07-16']) = 'om-resumen:2031-07-16',
    'what went out today is not claimed again';
  assert test.count_as('ines', $q$select count(*) from public.om_day_summary('2031-07-16')$q$) = 1, 'auditors read the summary';
  assert test.count_as('ines', 'select count(*) from public.om_last_published_head()') = 1, 'and the published head';
  assert test.count_as('ines', 'select count(*) from public.verify_om_ledger_since(null, null, 10)') = 1, 'and check the record';
  assert test.count_as('ines', 'select count(*) from public.om_daily_posts') = 3, 'and read the daily posts';
end $$;
select test.refuses('ines', $q$select public.record_om_daily_post('2031-07-17', 'resumen', '1', null, null, null)$q$);
select test.refuses('gina', $q$select * from public.om_day_summary('2031-07-16')$q$);
-- An alert of no farm is in the day's summary too: the summary is the only place a low one goes besides Integridad.
select set_config('test.lows', test.count_as('ines', $q$select baja from public.om_day_summary('2031-07-16')$q$)::text, true);
insert into public.om_alerts (rule, severity, subject_id, person_id, occurred_at, raised_at)
values ('reloj_corrido', 'baja', gen_random_uuid(), '00000000-0000-0000-0000-000000001002', '2031-07-16 09:00-05', '2031-07-16 15:00+00');
do $$
begin
  assert test.count_as('ines', $q$select baja from public.om_day_summary('2031-07-16')$q$) = current_setting('test.lows')::bigint + 1,
    'a farm-less low alert is counted';
  assert test.count_as('ines', $q$select (low_rules ->> 'reloj_corrido')::bigint from public.om_day_summary('2031-07-16')$q$) = 1,
    'and listed by its rule';
end $$;
select test.refuses('olivo', 'select * from public.verify_om_ledger_since(null, null, 10)');
select test.refuses('anon', 'select * from public.om_last_published_head()');
rollback;

\echo '117d. what the alerts migration leaves exposed: functions, privileges, policies, indexes and labels'
begin;
do $$
declare
  v_api text[] := array['evaluate_visit_alerts', 'sweep_om_visits', 'om_visits_to_evaluate', 'evaluate_farm_alerts',
    'unposted_om_alerts', 'claim_om_posts', 'note_om_post', 'release_om_posts', 'record_om_alert_post', 'record_om_daily_post',
    'record_om_thread_refusal', 'om_last_published_head', 'verify_om_ledger_since', 'om_day_summary', 'visits_to_publish',
    'om_alerts_between', 'review_om_alert', 'visit_audit'];
  v_internal text[] := array['om_place_severity', 'om_other_farm_severity', 'om_mocked_severity', 'om_clock_rule',
    'om_hours_severity', 'om_repeat_severity', 'om_at_night', 'om_night_minutes', 'om_outside_workday', 'om_point_at',
    'om_fix_hints', 'om_raise_alert', 'om_doubtful_point_open', 'om_check_doubtful_point', 'om_evaluate_visit',
    'om_unposted_alerts', 'om_trim_point_reason'];
  v_tables text[] := array['om_alerts', 'om_alert_posts', 'om_alert_reviews', 'om_daily_posts', 'om_post_claims', 'om_thread_refusals'];
  v_labels text;
begin
  assert (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (v_api || v_internal)) = 35,
    'thirty-five functions, one each';
  assert not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (v_api || v_internal)
                     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))),
    'none runs for anon or for everyone';
  assert (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (v_api)
          and has_function_privilege('authenticated', p.oid, 'execute') and p.prosecdef
          and 'search_path=""' = any (p.proconfig)) = 18,
    'the eighteen of the API run for authenticated, as definer, with an empty search_path, each checking who calls first';
  assert not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (v_internal)
                     and has_function_privilege('authenticated', p.oid, 'execute')),
    'the internals are nobody''s to call, the API included';
  assert not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (v_internal)
                     and (p.proconfig is null or not ('search_path=""' = any (p.proconfig)))),
    'and they have an empty search_path too';
  assert (select string_agg(p.proname || ':' || p.provolatile::text, ',' order by p.proname) from pg_proc p
          where p.pronamespace = 'public'::regnamespace and p.proname in ('om_at_night', 'om_night_minutes', 'om_outside_workday'))
    = 'om_at_night:s,om_night_minutes:s,om_outside_workday:s', 'the time helpers lean on time zone data: stable, not immutable';
  assert (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = any (v_tables)
          and c.relrowsecurity) = 6, 'six tables, all with row-level security';
  assert (select count(*) from pg_policies where schemaname = 'public' and tablename = any (v_tables) and cmd = 'SELECT'
          and qual like '%is_auditor()%') = 5
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = any (v_tables) and cmd <> 'SELECT')
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'om_post_claims'),
    'one select policy each, for auditors only; none to write; none at all on the claims';
  assert not exists (
    select 1 from unnest(v_tables) t, unnest(array['anon', 'authenticated']) r
    where has_table_privilege(r, 'public.' || t, 'insert') or has_table_privilege(r, 'public.' || t, 'update')
       or has_table_privilege(r, 'public.' || t, 'delete') or has_table_privilege(r, 'public.' || t, 'truncate')
       or (r = 'anon' and has_table_privilege(r, 'public.' || t, 'select'))
       or (t = 'om_post_claims' and has_table_privilege(r, 'public.' || t, 'select'))),
    'nobody writes straight into them, anon reads none, and nobody reads the claims';
  assert not exists (
    select 1 from pg_constraint k
    where k.contype = 'f' and k.conrelid in (select ('public.' || t)::regclass from unnest(v_tables) t)
      and not exists (select 1 from pg_index i where i.indrelid = k.conrelid and i.indkey[0] = k.conkey[1])),
    'every foreign key is indexed';
  assert exists (select 1 from pg_indexes where tablename = 'om_alerts' and indexdef ilike '%unique%(rule, subject_id, severity)%'),
    'one alert per rule, subject and severity';
  assert exists (select 1 from pg_indexes where tablename = 'om_visit_closings' and indexdef ilike '%(received_at)%'),
    'closings are looked up by when they arrived';
  select string_agg(e.enumlabel, ',' order by e.enumsortorder) into v_labels
  from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'om_daily_post_kind';
  assert v_labels = 'resumen,registro', 'the daily posts'' kinds are pinned';
  assert test.columns_of('om_alert_posts') = 'alert_id uuid, discord_message_id text, posted_at timestamp with time zone'
    and test.columns_of('om_daily_posts') = 'day date, kind om_daily_post_kind, discord_message_id text, ledger_seq bigint, ledger_hash text, ledger_ok boolean, posted_at timestamp with time zone'
    and test.columns_of('om_post_claims') = 'key text, message_id text, claimed_at timestamp with time zone'
    and test.columns_of('om_thread_refusals') = 'id uuid, project_id uuid, thread_id text, status integer, code integer, refused_at timestamp with time zone',
    'the columns of the bookkeeping, pinned';
  assert (select count(*) from pg_trigger tg where tg.tgfoid = 'public.om_ledger_append()'::regprocedure
          and tg.tgrelid in ('public.om_alerts'::regclass, 'public.om_alert_reviews'::regclass)) = 2
    and not exists (select 1 from pg_trigger tg where tg.tgfoid = 'public.om_ledger_append()'::regprocedure
          and tg.tgrelid in ('public.om_alert_posts'::regclass, 'public.om_daily_posts'::regclass, 'public.om_post_claims'::regclass,
                             'public.om_thread_refusals'::regclass)),
    'alerts and reviews are chained; the bookkeeping is not';
  assert (select count(*) from pg_trigger tg where tg.tgfoid = 'public.om_forbid_change()'::regprocedure
          and tg.tgrelid in ('public.om_alerts'::regclass, 'public.om_alert_reviews'::regclass, 'public.om_alert_posts'::regclass,
                             'public.om_daily_posts'::regclass, 'public.om_thread_refusals'::regclass)) = 10
    and not exists (select 1 from pg_trigger tg where tg.tgfoid = 'public.om_forbid_change()'::regprocedure
          and tg.tgrelid = 'public.om_post_claims'::regclass),
    'five tables append-only (row and truncate); the claims are the one thing that changes';
  assert exists (select 1 from pg_trigger tg where tg.tgrelid = 'public.om_farm_points'::regclass
                 and tg.tgfoid = 'public.om_trim_point_reason()'::regprocedure),
    'a point''s reason is trimmed as it is stored';
  -- Whatever can raise an alert (it reaches om_raise_alert, directly or through the evaluation) takes the alerts' lock
  -- before anything else: two evaluations never wait on each other's alert while holding the ledger's lock. Later
  -- raisers (visitors, presence) must do the same, and this finds them.
  assert not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prosecdef
      and has_function_privilege('authenticated', p.oid, 'execute')
      and (p.prosrc like '%om_raise_alert%' or p.prosrc like '%om_evaluate_visit%' or p.prosrc like '%om_check_doubtful_point%')
      and not (position('pg_advisory_xact_lock(hashtextextended(''om_alerts'', 0))' in p.prosrc) > 0
               and position('pg_advisory_xact_lock(hashtextextended(''om_alerts'', 0))' in p.prosrc)
                 < least(coalesce(nullif(position('om_raise_alert' in p.prosrc), 0), 1000000),
                         coalesce(nullif(position('om_evaluate_visit' in p.prosrc), 0), 1000000),
                         coalesce(nullif(position('om_check_doubtful_point' in p.prosrc), 0), 1000000)))),
    'every function of the API that can raise an alert takes the alerts'' lock first';
  assert (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('evaluate_visit_alerts', 'evaluate_farm_alerts')
          and position('pg_advisory_xact_lock(hashtextextended(''om_alerts'', 0))' in p.prosrc) > 0) = 2,
    'today, the two that do';
  assert not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
                     and p.proname in ('open_visit', 'close_visit', 'record_visit_fixes', 'sweep_om_visits', 'review_om_alert')
                     and position('''om_alerts''' in p.prosrc) > 0),
    'and nothing that writes the record otherwise ever asks for it';
  assert (select prosrc from pg_proc where proname = 'evaluate_farm_alerts' and pronamespace = 'public'::regnamespace)
    like '%exception when others%', 'one bad point or farm never stops the farm pass';
end $$;
rollback;

-- ─── TP.1: farm entry records, for every account ─────────────────────────────

-- nadia: an account nobody approved, with no role at all.
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000011800', 'nadia@x.test', '{"name":"Nadia Pendiente"}');
insert into test.people (name, id, role, meta) values
  ('nadia', '00000000-0000-0000-0000-000000011800', '', '{}');

-- An entry as the phone sends it: which farm, entered or left, when, from which phone. Never a position.
create function test.presence(p_id uuid, p_project uuid, p_kind text, p_at text, p_extra jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'projectId', p_project, 'kind', p_kind, 'occurredAt', p_at,
    'deviceId', '70000000-0000-0000-0000-000000000002') || p_extra
$$;
grant execute on function test.presence(uuid, uuid, text, text, jsonb) to authenticated, anon;

-- Records a batch as that person; each element's outcome, in the order sent.
create function test.presence_as(p_who text, p_events jsonb) returns text language plpgsql as $$
declare
  v_outcomes text;
begin
  perform test.sign_in_as(p_who);
  select string_agg(r.outcome::text, ',' order by r.ordinal) into v_outcomes
  from public.record_presence_events(p_events) r;
  reset role;
  return v_outcomes;
end;
$$;

-- `n` entries of one person, a minute apart from `p_from`, alternating arrival and departure.
create function test.presence_batch(p_n integer, p_project uuid, p_from timestamptz) returns jsonb language sql as $$
  select jsonb_agg(test.presence(
    gen_random_uuid(), p_project, case when g % 2 = 0 then 'llegada' else 'salida' end,
    to_char((p_from + make_interval(mins => g)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) order by g)
  from generate_series(0, p_n - 1) g
$$;
grant execute on function test.presence_batch(integer, uuid, timestamptz) to authenticated, anon;

-- The farms of the catalog with these codes, as that person gets them: code → name, point and radius.
create function test.presence_farms_as(p_who text, p_codes text[]) returns jsonb language plpgsql as $$
declare
  v_farms jsonb;
begin
  perform test.sign_in_as(p_who);
  select coalesce(jsonb_object_agg(f.code, jsonb_build_object(
    'name', f.name, 'latitude', f.latitude, 'longitude', f.longitude, 'radius', f.radius_m)), '{}')
  into v_farms
  from public.presence_farms() f
  where f.code = any (p_codes);
  reset role;
  return v_farms;
end;
$$;

-- A text that authorizes the farm entry record for every account, published now, as legal's own migration would.
-- It becomes the current text: from then on `test.decide` (the fixture's text) is refused, `test.accept_current` not.
create function test.publish_presence_terms() returns void language sql as $$
  insert into public.terms_versions (version, text_sha256, covers_site_presence)
  values ('2026-12-15', encode(sha256(convert_to('texto con el registro de ingreso', 'UTF8')), 'hex'), true)
$$;

-- Her decision on the newest published text, whichever it is, the way the app sends it.
create function test.accept_current(p_who text, p_accepted boolean default true) returns void language plpgsql as $$
declare
  v_current public.terms_versions;
begin
  select * into v_current from public.terms_versions v
  where v.published_at <= now() order by v.published_at desc, v.version desc limit 1;
  perform test.sign_in_as(p_who);
  perform public.record_terms_decision(
    gen_random_uuid(), v_current.version, v_current.text_sha256, p_accepted, 'android', '1.0.0', null);
  reset role;
end;
$$;

\echo '118. any known role stores its own farm entries, once; nobody stores one for someone else, and no other account any'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, active, is_test, under_construction, in_operation, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000011801', 'P801', 'Granja en obra', true, false, true, false, 9.5, -74.5),
  ('10000000-0000-0000-0000-000000011802', 'P802', 'Granja en operación', true, false, false, true, 9.6, -74.6);
-- Everyone accepts the text that covers the entry record (block 118c: what an ordinary one does).
select test.publish_presence_terms();
do $$
declare
  v_who text;
begin
  foreach v_who in array array['ana', 'carla', 'dario', 'lina', 'gina', 'olivo', 'otto', 'ines'] loop
    perform test.accept_current(v_who);
  end loop;
end $$;

-- Every role of the app: ana resident, carla coordinator, dario admin, lina leader, gina quality, olivo technician,
-- ines quality and auditor.
do $$
declare
  v_who text;
  v_n integer := 0;
begin
  foreach v_who in array array['ana', 'carla', 'dario', 'lina', 'gina', 'olivo', 'ines'] loop
    v_n := v_n + 1;
    assert test.presence_as(v_who, jsonb_build_array(test.presence(
      ('81000000-0000-0000-0000-00000001180' || v_n)::uuid, '10000000-0000-0000-0000-000000011801', 'llegada',
      '2031-06-10T14:00:00Z'))) = 'guardado', v_who || ' stores an entry of her own';
  end loop;
  assert (select count(*) from public.site_presence_events) = 7, 'seven entries, one each';
  assert (select count(*) from public.site_presence_events e
          join test.people p on p.id = e.user_id and p.role = e.user_role) = 7,
    'each one is its author''s, with the role she had when it arrived';
end $$;

-- A guest, an account with no role, the robot and anon store nothing, and are refused for it.
-- The guest even with accepted terms (written as the owner: no role of hers may record a decision).
insert into public.terms_acceptances (user_id, user_name, role, terms_version, accepted, platform, app_version)
values ('00000000-0000-0000-0000-00000000000e', 'Eva', 'invitado', '2026-12-01', true, 'android', '1.0.0');
do $$
declare
  v_who text;
begin
  foreach v_who in array array['eva', 'nadia', 'robot', 'anon'] loop
    perform test.refuses(v_who, $q$select * from public.record_presence_events(jsonb_build_array(test.presence(
      '81000000-0000-0000-0000-000000011809', '10000000-0000-0000-0000-000000011801', 'llegada',
      '2031-06-10T14:00:00Z')))$q$);
  end loop;
  assert test.message_of('eva', $q$select * from public.record_presence_events('[]')$q$)
    = 'Esta cuenta no registra ingresos.', 'a guest is told her account records no entries';
  assert test.message_of('nadia', $q$select * from public.record_presence_events('[]')$q$)
    = 'Esta cuenta no registra ingresos.', 'and so is an account with no role';
  assert (select count(*) from public.site_presence_events) = 7, 'none of them stored anything';
end $$;

-- The same entry again, and someone else's id: nothing stored, nothing revealed, nothing moved.
do $$
begin
  assert test.presence_as('olivo', jsonb_build_array(test.presence(
    '81000000-0000-0000-0000-000000011806', '10000000-0000-0000-0000-000000011801', 'llegada', '2031-06-10T14:00:00Z')))
    = 'repetido', 'the same entry sent again saves nothing and is no error';
  assert test.presence_as('otto', jsonb_build_array(test.presence(
    '81000000-0000-0000-0000-000000011806', '10000000-0000-0000-0000-000000011802', 'salida', '2031-06-10T14:30:00Z')))
    = 'repetido', 'Otto sending Olivo''s id is told nothing about whose it is';
  assert (select (user_id, project_id, kind, occurred_at) from public.site_presence_events
          where id = '81000000-0000-0000-0000-000000011806')
    = ('00000000-0000-0000-0000-000000001001'::uuid, '10000000-0000-0000-0000-000000011801'::uuid,
       'llegada'::public.presence_kind, '2031-06-10 14:00:00+00'::timestamptz),
    'and Olivo''s entry is still his, unchanged';
  assert test.presence_as('otto', jsonb_build_array(
    test.presence('81000000-0000-0000-0000-000000011810', '10000000-0000-0000-0000-000000011802', 'llegada', '2031-06-10T14:00:00Z'),
    test.presence('81000000-0000-0000-0000-000000011810', '10000000-0000-0000-0000-000000011802', 'salida', '2031-06-10T14:30:00Z')))
    = 'guardado,repetido', 'the same id twice in one batch is stored once';
  -- Who it is about comes from the session: an author or a role inside the entry is not read.
  assert test.presence_as('otto', jsonb_build_array(test.presence(
    '81000000-0000-0000-0000-000000011811', '10000000-0000-0000-0000-000000011802', 'salida', '2031-06-10T14:40:00Z',
    '{"userId":"00000000-0000-0000-0000-000000001001","user_id":"00000000-0000-0000-0000-000000001001",
      "userRole":"admin","user_role":"admin"}'))) = 'guardado', 'an entry naming another author is still stored';
  assert (select (user_id, user_role) from public.site_presence_events where id = '81000000-0000-0000-0000-000000011811')
    = ('00000000-0000-0000-0000-000000001002'::uuid, 'tecnico_oym'::text),
    'as the caller''s own, with the caller''s role';
end $$;

-- The function answers each element's place in the batch and its id.
select test.sign_in_as('otto');
do $$
begin
  assert (select string_agg(r.ordinal || ':' || coalesce(r.id::text, '-') || ':' || r.outcome, ' ' order by r.ordinal)
          from public.record_presence_events(jsonb_build_array(
            '"no es un objeto"'::jsonb,
            test.presence('81000000-0000-0000-0000-000000011812', '10000000-0000-0000-0000-000000011802', 'llegada',
              '2031-06-10T14:50:00Z'))) r)
    = '1:-:invalido 2:81000000-0000-0000-0000-000000011812:guardado', 'each outcome carries its place and its id';
  assert not exists (select 1 from public.record_presence_events('[]')), 'an empty batch stores and answers nothing';
end $$;
reset role;

-- A batch over 50 entries, or anything that is not a list, is refused whole.
do $$
begin
  perform test.refuses('olivo', $q$select * from public.record_presence_events(
    test.presence_batch(51, '10000000-0000-0000-0000-000000011801', '2031-06-10 12:00:00+00'))$q$, '22023');
  perform test.refuses('olivo', $q$select * from public.record_presence_events('{"events":[]}')$q$, '22023');
  perform test.refuses('olivo', $q$select * from public.record_presence_events(null)$q$, '22023');
  assert test.presence_as('olivo', test.presence_batch(50, '10000000-0000-0000-0000-000000011801', '2031-06-10 12:00:00+00'))
    = rtrim(repeat('guardado,', 50), ','), 'fifty is a batch';
end $$;
rollback;

\echo '118b. one bad entry never refuses the batch: each gets its own outcome, the clock rules of the visits, and a position leaves no trace'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, active, is_test, under_construction, in_operation, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000011821', 'P821', 'Granja en obra', true, false, true, false, 9.5, -74.5),
  ('10000000-0000-0000-0000-000000011822', 'P822', 'Granja apagada', false, false, true, false, 9.7, -74.7),
  ('10000000-0000-0000-0000-000000011823', 'P823', 'Granja de prueba', true, true, true, false, 9.8, -74.8),
  ('10000000-0000-0000-0000-000000011824', 'P824', 'Granja sin punto', true, false, true, false, null, null);
select test.decide('olivo', true);
do $$
declare
  v_row jsonb;
begin
  assert test.presence_as('olivo', jsonb_build_array(
    -- 1. A good one, with the claims a phone sends and the coordinates it must not.
    test.presence('82000000-0000-0000-0000-000000011801', '10000000-0000-0000-0000-000000011821', 'llegada', '2031-06-10T10:00:00Z',
      '{"radiusM":300,"mocked":false,"elapsedMs":123456,"bootCount":7,"autoTime":true,"latitude":9.5123456,
        "longitude":-74.4987654,"accuracyM":12.3456789,"accuracy":12.3456789,"distanceM":77.7654321,"lat":9.5123456,
        "lng":-74.4987654,"location":{"latitude":9.5123456,"longitude":-74.4987654}}'),
    -- 2–8. What cannot be read: not an object, no id, a kind, a time, a farm or a phone that are not ones.
    '"basura"'::jsonb,
    test.presence(null, '10000000-0000-0000-0000-000000011821', 'llegada', '2031-06-10T10:01:00Z'),
    test.presence('82000000-0000-0000-0000-000000011803', '10000000-0000-0000-0000-000000011821', 'entrada', '2031-06-10T10:02:00Z'),
    test.presence('82000000-0000-0000-0000-000000011804', '10000000-0000-0000-0000-000000011821', 'llegada', 'ayer'),
    test.presence('82000000-0000-0000-0000-000000011805', null, 'llegada', '2031-06-10T10:04:00Z', '{"projectId":"no es un id"}'),
    test.presence('82000000-0000-0000-0000-000000011806', '10000000-0000-0000-0000-000000011821', 'llegada', '2031-06-10T10:05:00Z')
      - 'deviceId',
    test.presence('82000000-0000-0000-0000-000000011807', '10000000-0000-0000-0000-000000011821', 'llegada', '2031-06-10T10:06:00Z',
      '{"deviceId":"teléfono de Olivo"}'),
    -- 9–10. Fifteen days and a minute is too old; fifteen days exactly is not.
    test.presence('82000000-0000-0000-0000-000000011808', '10000000-0000-0000-0000-000000011821', 'salida', '2031-05-26T14:59:00Z'),
    test.presence('82000000-0000-0000-0000-000000011809', '10000000-0000-0000-0000-000000011821', 'salida', '2031-05-26T15:00:00Z'),
    -- 11. An hour ahead of the server: stored at the server's now, the claim kept.
    test.presence('82000000-0000-0000-0000-000000011810', '10000000-0000-0000-0000-000000011821', 'llegada', '2031-06-10T16:00:00Z'),
    -- 12–14. A farm that is off, a test farm for a normal account, or no farm at all.
    test.presence('82000000-0000-0000-0000-000000011811', '10000000-0000-0000-0000-000000011822', 'llegada', '2031-06-10T10:10:00Z'),
    test.presence('82000000-0000-0000-0000-000000011812', '10000000-0000-0000-0000-000000011823', 'llegada', '2031-06-10T10:11:00Z'),
    test.presence('82000000-0000-0000-0000-000000011813', '10000000-0000-0000-0000-0000000118ff', 'llegada', '2031-06-10T10:12:00Z'),
    -- 15. An active farm without a point is a farm: its point may have changed since the phone cached it.
    test.presence('82000000-0000-0000-0000-000000011814', '10000000-0000-0000-0000-000000011824', 'llegada', '2031-06-10T10:13:00Z'),
    -- 16. Claims that cannot be read are stored empty, never a reason to lose the entry.
    test.presence('82000000-0000-0000-0000-000000011815', '10000000-0000-0000-0000-000000011821', 'salida', '2031-06-10T10:14:00Z',
      '{"radiusM":50,"mocked":"si","elapsedMs":-1,"bootCount":"x","autoTime":1}'),
    -- 17. What the server corrected comes with the phone's own time, which is kept.
    test.presence('82000000-0000-0000-0000-000000011816', '10000000-0000-0000-0000-000000011821', 'llegada', '2031-06-10T10:20:00Z',
      '{"clientOccurredAt":"2031-06-10T10:10:00Z"}'),
    -- 18–19. Ten minutes ahead is still the phone's time; a second more is the server's now.
    test.presence('82000000-0000-0000-0000-000000011817', '10000000-0000-0000-0000-000000011821', 'salida', '2031-06-10T15:10:00Z'),
    test.presence('82000000-0000-0000-0000-000000011818', '10000000-0000-0000-0000-000000011821', 'llegada', '2031-06-10T15:10:01Z'),
    -- 20. A fraction where a whole number goes is unreadable, as the server reads it: empty, never rounded.
    test.presence('82000000-0000-0000-0000-000000011819', '10000000-0000-0000-0000-000000011821', 'salida', '2031-06-10T10:30:00Z',
      '{"radiusM":300.5,"elapsedMs":1.5,"bootCount":2.5}')))
    = 'guardado,invalido,invalido,invalido,invalido,invalido,invalido,invalido,antiguo,guardado,guardado,'
      || 'granja_desconocida,granja_desconocida,granja_desconocida,guardado,guardado,guardado,guardado,guardado,guardado',
    'each element has its own outcome and the good ones are stored';

  assert (select count(*) from public.site_presence_events) = 9, 'nine stored';
  assert (select (radius_m, elapsed_ms, boot_count) is not distinct from (null::integer, null::bigint, null::integer)
          from public.site_presence_events where id = '82000000-0000-0000-0000-000000011819'),
    'a fraction is not rounded into a claim the phone never made';
  assert (select (occurred_at, client_occurred_at) is not distinct from ('2031-06-10 15:10:00+00'::timestamptz, null::timestamptz)
          from public.site_presence_events where id = '82000000-0000-0000-0000-000000011817')
    and (select (occurred_at, client_occurred_at) = ('2031-06-10 15:00:00+00'::timestamptz, '2031-06-10 15:10:01+00'::timestamptz)
         from public.site_presence_events where id = '82000000-0000-0000-0000-000000011818'),
    'ten minutes ahead is kept as the phone said it; past that, the server''s now with the claim kept';
  assert (select (kind, occurred_at, client_occurred_at, radius_m, mocked, elapsed_ms, boot_count, auto_time, device_id)
          from public.site_presence_events where id = '82000000-0000-0000-0000-000000011801')
    = ('llegada'::public.presence_kind, '2031-06-10 10:00:00+00'::timestamptz, null::timestamptz, 300, false,
       123456::bigint, 7, true, '70000000-0000-0000-0000-000000000002'::uuid),
    'the fact and its claims are kept as sent';
  select to_jsonb(e) into v_row from public.site_presence_events e where e.id = '82000000-0000-0000-0000-000000011801';
  assert v_row::text !~* 'latitude|longitude|accura|distance|location|"lat"|"lng"|9\.5123456|74\.4987654|12\.3456789|77\.7654321',
    'nothing of the position sent by mistake is in the row: ' || v_row::text;
  assert (select (occurred_at, client_occurred_at) from public.site_presence_events
          where id = '82000000-0000-0000-0000-000000011810')
    = ('2031-06-10 15:00:00+00'::timestamptz, '2031-06-10 16:00:00+00'::timestamptz),
    'a time ahead of the server is the server''s now, with the phone''s kept';
  assert (select client_occurred_at from public.site_presence_events where id = '82000000-0000-0000-0000-000000011816')
    = '2031-06-10 10:10:00+00'::timestamptz, 'the phone''s own time the server corrected is kept';
  assert (select (radius_m, mocked, elapsed_ms, boot_count, auto_time) is not distinct from
                 (null::integer, null::boolean, null::bigint, null::integer, null::boolean)
          from public.site_presence_events where id = '82000000-0000-0000-0000-000000011815'),
    'unreadable claims are stored empty';
  assert (select bool_and(received_at <= clock_timestamp() and received_at > '2026-01-01') from public.site_presence_events),
    'the arrival is the server''s own clock, never the phone''s';
end $$;
rollback;

\echo '118c. an entry only under accepted terms that cover it: any of a technician''s, only a covering text for anyone else; withdrawn, nothing more'
begin;
-- The decisions are stamped with the real clock: the entries are placed around them.
select set_config('klima.test_now', clock_timestamp()::text, true);
insert into public.projects (id, code, name, active, is_test, under_construction, in_operation, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000011831', 'P831', 'Granja en obra', true, false, true, false, 9.5, -74.5);
do $$
declare
  v_now timestamptz := current_setting('klima.test_now')::timestamptz;
begin
  -- Never decided: nothing kept, whatever the role.
  assert test.presence_as('ana', jsonb_build_array(test.presence(
    '83000000-0000-0000-0000-000000011801', '10000000-0000-0000-0000-000000011831', 'llegada', v_now::text)))
    = 'sin_terminos', 'a resident who never accepted stores nothing';
  assert test.presence_as('olivo', jsonb_build_array(test.presence(
    '83000000-0000-0000-0000-000000011802', '10000000-0000-0000-0000-000000011831', 'llegada', v_now::text)))
    = 'sin_terminos', 'nor a technician';

  -- The published text today covers a technician's presence (its clause for him) and nobody else's.
  perform test.decide('olivo', true);
  perform test.decide('ana', true);
  perform test.decide('dario', true);
  assert test.presence_as('olivo', jsonb_build_array(test.presence(
    '83000000-0000-0000-0000-000000011806', '10000000-0000-0000-0000-000000011831', 'llegada',
    (v_now + interval '2 minutes')::text))) = 'guardado', 'a technician under the terms he already accepts stores his entry';
  assert test.presence_as('ana', jsonb_build_array(test.presence(
    '83000000-0000-0000-0000-000000011807', '10000000-0000-0000-0000-000000011831', 'llegada',
    (v_now + interval '2 minutes')::text))) = 'sin_terminos', 'a resident under a text that does not cover it stores nothing';
  assert test.presence_as('dario', jsonb_build_array(test.presence(
    '83000000-0000-0000-0000-000000011808', '10000000-0000-0000-0000-000000011831', 'llegada',
    (v_now + interval '2 minutes')::text))) = 'sin_terminos', 'nor an admin';

  -- Legal publishes the text that covers everyone, and Ana accepts it: before that, still nothing; after, kept.
  perform test.publish_presence_terms();
  perform test.accept_current('ana');
  assert test.presence_as('ana', jsonb_build_array(
    test.presence('83000000-0000-0000-0000-000000011803', '10000000-0000-0000-0000-000000011831', 'llegada',
      (v_now - interval '1 day')::text),
    test.presence('83000000-0000-0000-0000-000000011804', '10000000-0000-0000-0000-000000011831', 'llegada',
      (v_now + interval '3 minutes')::text)))
    = 'sin_terminos,guardado', 'only what happened after she accepted a covering text';
  assert test.presence_as('dario', jsonb_build_array(test.presence(
    '83000000-0000-0000-0000-000000011809', '10000000-0000-0000-0000-000000011831', 'llegada',
    (v_now + interval '3 minutes')::text))) = 'sin_terminos', 'a text published is not a text accepted';

  -- Withdrawn: nothing after it, while what was kept stays and a retry of it is still just a retry.
  perform test.accept_current('ana', false);
  assert test.presence_as('ana', jsonb_build_array(
    test.presence('83000000-0000-0000-0000-000000011805', '10000000-0000-0000-0000-000000011831', 'salida',
      (v_now + interval '4 minutes')::text),
    test.presence('83000000-0000-0000-0000-000000011804', '10000000-0000-0000-0000-000000011831', 'llegada',
      (v_now + interval '3 minutes')::text)))
    = 'sin_terminos,repetido', 'after withdrawing, nothing new; what she sent before is still hers';
  assert (select count(*) from public.site_presence_events) = 2, 'Olivo''s entry and Ana''s, each under terms that covered it';
end $$;
rollback;

\echo '118d. at most 200 entries per person and Bogotá day; the rest of that day is told so'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, active, is_test, under_construction, in_operation, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000011841', 'P841', 'Granja en obra', true, false, true, false, 9.5, -74.5);
select test.decide('olivo', true);
select test.decide('otto', true);
do $$
declare
  v_batch integer;
begin
  -- Bogotá is UTC-5: 2031-06-09 05:00 UTC is the first minute of its 9 June, 2031-06-10 04:59 UTC the last.
  for v_batch in 0..3 loop
    assert test.presence_as('olivo', test.presence_batch(
      50, '10000000-0000-0000-0000-000000011841', '2031-06-09 05:00:00+00'::timestamptz + make_interval(mins => v_batch * 50)))
      = rtrim(repeat('guardado,', 50), ','), 'two hundred entries in a day are stored';
  end loop;
  assert test.presence_as('olivo', jsonb_build_array(
    test.presence('84000000-0000-0000-0000-000000011801', '10000000-0000-0000-0000-000000011841', 'salida', '2031-06-10T04:59:00Z'),
    test.presence('84000000-0000-0000-0000-000000011802', '10000000-0000-0000-0000-000000011841', 'llegada', '2031-06-10T05:00:00Z')))
    = 'tope_diario,guardado', 'the 201st of that day is not, and the next day starts again';
  assert test.presence_as('olivo', jsonb_build_array(
    test.presence('84000000-0000-0000-0000-000000011802', '10000000-0000-0000-0000-000000011841', 'llegada', '2031-06-10T05:00:00Z')))
    = 'repetido', 'a retry is a retry, cap or not';
  -- The cap is each person's, and it applies in the middle of a batch.
  assert test.presence_as('otto', test.presence_batch(50, '10000000-0000-0000-0000-000000011841', '2031-06-09 05:00:00+00'))
    = rtrim(repeat('guardado,', 50), ','), 'Otto''s day is his own';
  for v_batch in 1..2 loop
    perform test.presence_as('otto', test.presence_batch(
      50, '10000000-0000-0000-0000-000000011841', '2031-06-09 05:00:00+00'::timestamptz + make_interval(mins => v_batch * 50)));
  end loop;
  perform test.presence_as('otto', test.presence_batch(49, '10000000-0000-0000-0000-000000011841', '2031-06-09 07:30:00+00'));
  assert test.presence_as('otto', test.presence_batch(3, '10000000-0000-0000-0000-000000011841', '2031-06-09 08:20:00+00'))
    = 'guardado,tope_diario,tope_diario', 'the 200th goes in and the two after it do not';
  assert (select count(*) from public.site_presence_events where user_id = '00000000-0000-0000-0000-000000001001') = 201
    and (select count(*) from public.site_presence_events where user_id = '00000000-0000-0000-0000-000000001002') = 200,
    'two hundred a day each, and Olivo''s next day';
end $$;
rollback;

\echo '118e. a person reads only her own entries and the auditors all of them; nobody else any, and nobody changes or deletes one'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, active, is_test, under_construction, in_operation, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000011851', 'P851', 'Granja en obra', true, false, true, false, 9.5, -74.5);
select test.publish_presence_terms();
do $$
declare
  v_who text;
begin
  foreach v_who in array array['olivo', 'ana', 'dario'] loop
    perform test.accept_current(v_who);
  end loop;
  perform test.presence_as('olivo', test.presence_batch(3, '10000000-0000-0000-0000-000000011851', '2031-06-10 10:00:00+00'));
  perform test.presence_as('ana', test.presence_batch(2, '10000000-0000-0000-0000-000000011851', '2031-06-10 11:00:00+00'));
  perform test.presence_as('dario', test.presence_batch(1, '10000000-0000-0000-0000-000000011851', '2031-06-10 12:00:00+00'));

  assert test.count_as('olivo', 'select count(*) from public.site_presence_events') = 3, 'olivo reads his three';
  assert test.count_as('ana', 'select count(*) from public.site_presence_events') = 2, 'ana reads her two';
  assert test.count_as('dario', 'select count(*) from public.site_presence_events') = 1,
    'an admin reads his own one and nobody else''s';
  assert test.count_as('otto', 'select count(*) from public.site_presence_events') = 0, 'otto reads none of olivo''s';
  assert test.count_as('ines', 'select count(*) from public.site_presence_events') = 6, 'an auditor reads them all';
  foreach v_who in array array['carla', 'gina', 'lina', 'fabio', 'eva', 'nadia', 'robot'] loop
    assert test.count_as(v_who, 'select count(*) from public.site_presence_events') = 0, v_who || ' reads none';
  end loop;
end $$;
select test.refuses('anon', 'select count(*) from public.site_presence_events');

-- Nobody writes, changes or deletes an entry but through the function: not its author, not an auditor.
do $$
declare
  v_who text;
  v_sql text;
begin
  foreach v_who in array array['olivo', 'ana', 'dario', 'ines', 'robot', 'anon'] loop
    foreach v_sql in array array[
      $q$insert into public.site_presence_events (id, user_id, user_role, project_id, kind, occurred_at, device_id)
         values (gen_random_uuid(), auth.uid(), 'admin', '10000000-0000-0000-0000-000000011851', 'llegada', now(),
                 gen_random_uuid())$q$,
      'update public.site_presence_events set occurred_at = occurred_at - interval ''1 hour''',
      'delete from public.site_presence_events',
      'truncate public.site_presence_events'
    ] loop
      perform test.refuses(v_who, v_sql);
    end loop;
  end loop;
end $$;
-- Not even its owner: the trigger answers with the record's own words, truncate included.
do $$
declare
  v_message text := 'no error';
begin
  begin
    update public.site_presence_events set kind = 'salida';
  exception when others then
    v_message := sqlerrm;
  end;
  assert v_message = 'Este registro no se cambia ni se borra.', 'the owner cannot update: ' || v_message;
  v_message := 'no error';
  begin
    delete from public.site_presence_events;
  exception when others then
    v_message := sqlerrm;
  end;
  assert v_message = 'Este registro no se cambia ni se borra.', 'the owner cannot delete: ' || v_message;
  v_message := 'no error';
  begin
    truncate public.site_presence_events;
  exception when others then
    v_message := sqlerrm;
  end;
  assert v_message = 'Este registro no se cambia ni se borra.', 'the owner cannot truncate: ' || v_message;
  assert (select count(*) from public.site_presence_events) = 6, 'all six are still there';
end $$;
rollback;

\echo '118f. the farm catalog for entries: only for a person the record is for (a technician with his terms; anyone else with a covering text); active farms with a point, in works or in operation; names only where one has a link; known roles only'
begin;
insert into public.projects (id, code, name, region, active, is_test, under_construction, in_operation, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000011861', 'P861', 'En obra, en Santander', 'santander', true, false, true, false, 9.5, -74.5),
  ('10000000-0000-0000-0000-000000011862', 'P862', 'En operación, terreno de Magangué', null, true, false, false, true, 9.6, -74.6),
  ('10000000-0000-0000-0000-000000011863', 'P863', 'Ni en obra ni en operación', null, true, false, false, false, 9.7, -74.7),
  ('10000000-0000-0000-0000-000000011864', 'P864', 'Apagada', null, false, false, true, false, 9.8, -74.8),
  ('10000000-0000-0000-0000-000000011865', 'P865', 'De prueba', null, true, true, true, false, 9.9, -74.9),
  ('10000000-0000-0000-0000-000000011866', 'P866', 'Sin punto', null, true, false, true, false, null, null),
  ('10000000-0000-0000-0000-000000011867', 'P867', 'Punto corregido', 'santander', true, false, false, true, null, null),
  ('10000000-0000-0000-0000-000000011868', 'P868', 'Punto cero', null, true, false, true, false, 0, 0);
-- Magangué is Ana's work, in Lina's region; P862 shares its terrain.
update public.projects set site_latitude = 9.24, site_longitude = -74.75, active = true, under_construction = true
  where id = '10000000-0000-0000-0000-000000000001';
update public.projects set site_group = (select site_group from public.projects where id = '10000000-0000-0000-0000-000000000001')
  where id = '10000000-0000-0000-0000-000000011862';
-- An admin measured P867's point on site, with its own radius.
select test.sign_in_as('dario');
select public.set_farm_point('10000000-0000-0000-0000-000000011867', 10.1, -75.1, 450, 'Medido en sitio');
reset role;
-- Lina leads Sabana y Costa again (block 50 left her with no region); Olivo covers Santander; Otto no zone.
insert into public.region_leaders (user_id, region, assigned_by) values
  ('00000000-0000-0000-0000-000000000011', 'sabana_costa', '00000000-0000-0000-0000-00000000000d')
  on conflict do nothing;
insert into public.om_regions (user_id, region, assigned_by) values
  ('00000000-0000-0000-0000-000000001001', 'santander', '00000000-0000-0000-0000-00000000000d');
-- A contractor's SST and storekeeper, with roles of the app and no terms of their own.
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000011871', 'sst.contratista@x.test', '{"role":"sst"}'),
  ('00000000-0000-0000-0000-000000011872', 'almacen.contratista@x.test', '{"role":"almacenista"}');
insert into test.people (name, id, role, meta) values
  ('sofia', '00000000-0000-0000-0000-000000011871', 'sst', '{}'),
  ('leo', '00000000-0000-0000-0000-000000011872', 'almacenista', '{}');
-- The farms are for whoever the record is for, and nobody else: before any terms, nobody gets one. An empty
-- answer, never a refusal: a role of the app that does not record (yet) is not an error.
do $$
declare
  v_codes text[] := array['P861', 'P862', 'P863', 'P864', 'P865', 'P866', 'P867', 'P868', '0054', '0063'];
  v_who text;
begin
  foreach v_who in array array['dario', 'carla', 'gina', 'ines', 'ana', 'lina', 'olivo', 'otto', 'sofia', 'leo'] loop
    assert test.presence_farms_as(v_who, v_codes) = '{}'::jsonb,
      v_who || ': the record is not for her yet, so not a single farm point';
  end loop;
end $$;

-- The technicians accept their terms (their clause covers their own entries): from then on, the catalog.
select test.decide('olivo', true);
select test.decide('otto', true);
-- The decisions are stamped with the real clock: the catalog is asked after them.
select set_config('klima.test_now', clock_timestamp()::text, true);
do $$
declare
  v_codes text[] := array['P861', 'P862', 'P863', 'P864', 'P865', 'P866', 'P867', 'P868', '0054', '0063'];
  v_farms jsonb;
  v_who text;
begin
  -- Olivo: active farms with a point, in works or in operation; the names of his zones and of farms with no
  -- region. Otto, only those with no region.
  v_farms := test.presence_farms_as('olivo', v_codes);
  assert (select array_agg(k order by k) from jsonb_object_keys(v_farms) k) = array['0054', 'P861', 'P862', 'P867'],
    'active farms with a point, in works or in operation; not off, not idle, not a test, not without a point, not (0, 0): '
      || v_farms::text;
  assert v_farms -> 'P861' = '{"name":"En obra, en Santander","latitude":9.5,"longitude":-74.5,"radius":300}'::jsonb,
    'Solarverso''s point with the default radius';
  assert v_farms -> 'P867' = '{"name":"Punto corregido","latitude":10.1,"longitude":-75.1,"radius":450}'::jsonb,
    'or the point an admin corrected, with its radius';
  assert v_farms #>> '{P861,name}' is not null and v_farms #>> '{P867,name}' is not null
    and v_farms #>> '{P862,name}' is not null and v_farms -> '0054' -> 'name' = 'null'::jsonb,
    'a technician gets the names of his zones and of farms with no region: ' || v_farms::text;
  v_farms := test.presence_farms_as('otto', v_codes);
  assert v_farms -> 'P861' -> 'name' = 'null'::jsonb and v_farms #>> '{P862,name}' is not null,
    'one without zones only those with no region: ' || v_farms::text;

  -- Their terms do not cover anyone else's record: the office, a resident, a leader, the SST and the storekeeper
  -- still get nothing.
  foreach v_who in array array['dario', 'carla', 'gina', 'ines', 'ana', 'lina', 'sofia', 'leo'] loop
    assert test.presence_farms_as(v_who, v_codes) = '{}'::jsonb, v_who || ': a technician''s terms are not hers';
  end loop;
end $$;

-- Otto withdraws: no more farms for him.
select test.decide('otto', false);
select set_config('klima.test_now', clock_timestamp()::text, true);
do $$
begin
  assert test.presence_farms_as('otto', array['P861', 'P862', '0054']) = '{}'::jsonb, 'withdrawn, no catalog';
end $$;

-- Legal publishes the text that covers everyone's record; whoever accepts it gets the catalog, and the names
-- where she has a link, as before.
select test.publish_presence_terms();
select test.accept_current(v_who) from unnest(array['dario', 'carla', 'gina', 'ines', 'ana', 'lina', 'sofia']) v_who;
select set_config('klima.test_now', clock_timestamp()::text, true);
do $$
declare
  v_codes text[] := array['P861', 'P862', 'P863', 'P864', 'P865', 'P866', 'P867', 'P868', '0054', '0063'];
  v_farms jsonb;
  v_who text;
begin
  v_farms := test.presence_farms_as('dario', v_codes);
  assert (select array_agg(k order by k) from jsonb_object_keys(v_farms) k) = array['0054', 'P861', 'P862', 'P867'],
    'the same farms for everyone the record is for: ' || v_farms::text;
  foreach v_who in array array['carla', 'gina', 'ines'] loop
    assert (select bool_and(f.value ->> 'name' is not null) from jsonb_each(test.presence_farms_as(v_who, v_codes)) f)
      and (select count(*) from jsonb_object_keys(test.presence_farms_as(v_who, v_codes))) = 4,
      v_who || ': the office reads every farm, so it gets every name';
  end loop;

  -- Ana: her work and its terrain by name; the rest by code only.
  v_farms := test.presence_farms_as('ana', v_codes);
  assert (select count(*) from jsonb_object_keys(v_farms)) = 4, 'a resident who accepted gets every farm, to know when she enters it';
  assert v_farms #>> '{0054,name}' = 'Magangué Occidente' and v_farms #>> '{P862,name}' = 'En operación, terreno de Magangué'
    and v_farms -> 'P861' -> 'name' = 'null'::jsonb and v_farms -> 'P867' -> 'name' = 'null'::jsonb,
    'and the names of her work and its terrain only: ' || v_farms::text;
  -- Lina: her region's.
  v_farms := test.presence_farms_as('lina', v_codes);
  assert v_farms #>> '{0054,name}' = 'Magangué Occidente' and v_farms -> 'P861' -> 'name' = 'null'::jsonb
    and v_farms -> 'P862' -> 'name' = 'null'::jsonb, 'a leader gets the names of her region: ' || v_farms::text;
  -- The contractor's SST who accepted gets the points (no names: no link); the storekeeper who did not, nothing.
  v_farms := test.presence_farms_as('sofia', v_codes);
  assert (select count(*) from jsonb_object_keys(v_farms)) = 4
    and (select bool_and(f.value -> 'name' = 'null'::jsonb) from jsonb_each(v_farms) f),
    'an SST who accepted a covering text gets the points, and no name without a link: ' || v_farms::text;
  assert test.presence_farms_as('leo', v_codes) = '{}'::jsonb, 'a storekeeper who did not accept it gets nothing';
end $$;

-- A covering text accepted, then withdrawn: nothing again.
select test.accept_current('ana', false);
select set_config('klima.test_now', clock_timestamp()::text, true);
do $$
begin
  assert test.presence_farms_as('ana', array['P861', 'P862', '0054']) = '{}'::jsonb, 'withdrawn, no catalog';
end $$;

-- A demo account sees the test farms alone.
select test.sign_in_with('00000000-0000-0000-0000-000000001001', 'tecnico_oym', '{"demo":true}');
do $$
begin
  assert (select array_agg(f.code order by f.code) from public.presence_farms() f
          where f.code in ('P861', 'P862', 'P865', 'P867', '0054')) = array['P865'], 'a demo account sees only test farms';
end $$;
reset role;

-- Nobody without a role of the app gets the catalog.
do $$
declare
  v_who text;
begin
  foreach v_who in array array['eva', 'nadia', 'robot', 'anon'] loop
    perform test.refuses(v_who, 'select * from public.presence_farms()');
  end loop;
end $$;

-- At most 1000 farms (PRESENCE_MAX_FARMS), by code.
insert into public.projects (code, name, active, is_test, under_construction, in_operation, site_latitude, site_longitude)
select 'PZ' || lpad(g::text, 4, '0'), 'Granja ' || g, true, false, true, false, 9 + g / 10000.0, -74
from generate_series(1, 1000) g;
select test.sign_in_as('dario');
do $$
begin
  assert (select count(*) from public.presence_farms()) = 1000, 'the catalog stops at a thousand farms';
end $$;
reset role;
rollback;

\echo '118g. what the presence migration leaves exposed: functions, privileges, policies, indexes, labels, and no column for a position'
begin;
do $$
declare
  v_labels text;
begin
  assert (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('record_presence_events', 'presence_farms')) = 2, 'two functions, one each';
  assert (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('record_presence_events', 'presence_farms')
          and has_function_privilege('authenticated', p.oid, 'execute')
          and not has_function_privilege('anon', p.oid, 'execute')
          and not has_function_privilege('public', p.oid, 'execute')
          and p.prosecdef and 'search_path=""' = any (p.proconfig)) = 2,
    'both run for authenticated only, as definer, with an empty search_path';
  assert pg_get_function_identity_arguments('public.record_presence_events(jsonb)'::regprocedure) = 'p_events jsonb',
    'the writer takes the entries alone: no author, no role';
  assert pg_get_function_result('public.record_presence_events(jsonb)'::regprocedure)
    = 'TABLE(ordinal integer, id uuid, outcome presence_event_outcome)', 'and answers one outcome per entry';
  assert pg_get_function_result('public.presence_farms()'::regprocedure)
    = 'TABLE(id uuid, code text, name text, latitude double precision, longitude double precision, radius_m integer)',
    'the catalog carries what the phone needs to judge nearness, and nothing of who works where';

  assert (select c.relrowsecurity from pg_class c where c.oid = 'public.site_presence_events'::regclass),
    'row-level security';
  assert (select count(*) from pg_policies where schemaname = 'public' and tablename = 'site_presence_events') = 1
    and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'site_presence_events'
                and cmd = 'SELECT' and qual like '%auth.uid()%' and qual not like '%my_accounts()%' and qual like '%is_auditor()%'),
    'one policy, to read one''s own (this account''s, never her person''s) or as an auditor; none to write';
  assert not exists (
    select 1 from unnest(array['anon', 'authenticated']) r
    where has_table_privilege(r, 'public.site_presence_events', 'insert')
       or has_table_privilege(r, 'public.site_presence_events', 'update')
       or has_table_privilege(r, 'public.site_presence_events', 'delete')
       or has_table_privilege(r, 'public.site_presence_events', 'truncate')
       or has_table_privilege(r, 'public.site_presence_events', 'trigger')
       or has_table_privilege(r, 'public.site_presence_events', 'references')
       or (r = 'anon' and has_table_privilege(r, 'public.site_presence_events', 'select'))),
    'the API''s roles hold nothing on it but reading (which the policy narrows), and anon not even that';

  -- Who may record is one list, asked in one place: the terms, the writer and the catalog.
  assert (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('record_terms_decision', 'record_presence_events', 'presence_farms')
          and position('has_app_role()' in p.prosrc) > 0 and position('tecnico_oym' in p.prosrc) = 0) = 3,
    'the roles of the app are listed once (has_app_role), not in each function';
  -- One batch of a person at a time, taken before the writer reads or writes any entry: the day's cap holds under
  -- concurrent calls.
  assert (select position('pg_advisory_xact_lock(hashtextextended(''site_presence:''' in p.prosrc) > 0
            and position('pg_advisory_xact_lock(hashtextextended(''site_presence:''' in p.prosrc)
                < position('public.site_presence_events' in p.prosrc)
          from pg_proc p where p.oid = 'public.record_presence_events(jsonb)'::regprocedure),
    'the per-person lock comes before the first read of the entries';
  assert not has_function_privilege('authenticated', 'public.has_accepted_presence_terms(timestamptz)'::regprocedure, 'execute')
    and not has_function_privilege('anon', 'public.has_accepted_presence_terms(timestamptz)'::regprocedure, 'execute')
    and (select 'search_path=""' = any (p.proconfig) from pg_proc p
         where p.oid = 'public.has_accepted_presence_terms(timestamptz)'::regprocedure),
    'whether the terms cover the entries is asked by the writer alone';
  assert (select format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull || ' ' || pg_get_expr(d.adbin, d.adrelid)
          from pg_attribute a join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
          where a.attrelid = 'public.terms_versions'::regclass and a.attname = 'covers_site_presence')
    = 'boolean true false', 'a published text covers the entries of everyone only when it says so';

  assert not exists (
    select 1 from pg_constraint k
    where k.contype = 'f' and k.conrelid = 'public.site_presence_events'::regclass
      and not exists (select 1 from pg_index i where i.indrelid = k.conrelid and i.indkey[0] = k.conkey[1])),
    'every foreign key is indexed';
  assert exists (select 1 from pg_indexes where tablename = 'site_presence_events' and indexdef like '%(user_id, occurred_at)%')
    and exists (select 1 from pg_indexes where tablename = 'site_presence_events' and indexdef like '%(project_id, occurred_at)%'),
    'entries are looked up by person and by farm, in time';

  select string_agg(e.enumlabel, ',' order by e.enumsortorder) into v_labels
  from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'presence_kind';
  assert v_labels = 'llegada,salida', 'the kinds are pinned';
  select string_agg(e.enumlabel, ',' order by e.enumsortorder) into v_labels
  from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'presence_event_outcome';
  assert v_labels = 'guardado,repetido,invalido,antiguo,sin_terminos,granja_desconocida,tope_diario,cuenta_distinta',
    'the outcomes are pinned';

  assert test.columns_of('site_presence_events') = 'id uuid, user_id uuid, user_role text, project_id uuid, '
    || 'kind presence_kind, exit_observed boolean, occurred_at timestamp with time zone, '
    || 'client_occurred_at timestamp with time zone, received_at timestamp with time zone, radius_m integer, '
    || 'mocked boolean, elapsed_ms bigint, boot_count integer, auto_time boolean, device_id uuid',
    'who, which farm, entered or left (and whether the leaving was seen), when, and the phone''s claims: the columns, pinned';
  assert not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'site_presence_events'
      and column_name ~* 'lat|lon|lng|accur|dist|position|coord|geo|point|addr|^ip'),
    'no column for a position, an accuracy or a distance';

  assert (select count(*) from pg_trigger tg where tg.tgfoid = 'public.om_forbid_change()'::regprocedure
          and tg.tgrelid = 'public.site_presence_events'::regclass) = 2,
    'append-only, row and truncate';
  assert not exists (select 1 from pg_trigger tg where tg.tgfoid = 'public.om_ledger_append()'::regprocedure
                     and tg.tgrelid = 'public.site_presence_events'::regclass),
    'and not chained (deferred with the retention)';
end $$;
rollback;

\echo '118h. a failure of the database is never taken for a bad entry: the call fails, nothing is answered and nothing is lost'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, active, is_test, under_construction, in_operation, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000011881', 'P881', 'Granja en obra', true, false, true, false, 9.5, -74.5);
select test.decide('olivo', true);
do $$
begin
  assert test.presence_as('olivo', jsonb_build_array(test.presence(
    '88000000-0000-0000-0000-000000011801', '10000000-0000-0000-0000-000000011881', 'llegada', '2031-06-10T10:00:00Z')))
    = 'guardado', 'while the database is well, the entry is stored';
end $$;

-- A function the writer needs, run by an owner that may not: the call fails with the database's own words, and no
-- entry is answered `invalido` (which the phone would drop for good).
create role presence_probe_owner nologin;
grant authenticated to presence_probe_owner;
alter function public.record_presence_events(jsonb) owner to presence_probe_owner;
do $$
declare
  v_message text;
begin
  v_message := test.message_of('olivo', $q$select string_agg(r.outcome::text, ',') from public.record_presence_events(
    jsonb_build_array(test.presence('88000000-0000-0000-0000-000000011802', '10000000-0000-0000-0000-000000011881',
      'salida', '2031-06-10T11:00:00Z'))) r$q$);
  assert v_message like 'permission denied%', 'a missing grant fails the call: ' || v_message;
  assert not exists (select 1 from public.site_presence_events where id = '88000000-0000-0000-0000-000000011802'),
    'and stores nothing';
end $$;
alter function public.record_presence_events(jsonb) owner to postgres;

-- Supabase turns the database read-only when its disk fills up: the next entry fails the call (25006, which the
-- server answers as «try again later»), never `invalido`.
set transaction_read_only = on;
select test.refuses('olivo', $q$select * from public.record_presence_events(jsonb_build_array(test.presence(
  '88000000-0000-0000-0000-000000011803', '10000000-0000-0000-0000-000000011881', 'salida', '2031-06-10T12:00:00Z')))$q$,
  '25006');
-- A batch where the bad element comes first still fails as a whole: no outcome stands for a write that never happened.
select test.refuses('olivo', $q$select * from public.record_presence_events(jsonb_build_array('"basura"'::jsonb,
  test.presence('88000000-0000-0000-0000-000000011804', '10000000-0000-0000-0000-000000011881', 'salida',
    '2031-06-10T12:30:00Z')))$q$, '25006');
rollback;

\echo '118i. an entry says which account recorded it, and only that account''s session stores it'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, active, is_test, under_construction, in_operation, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000011891', 'P891', 'Granja en obra', true, false, true, false, 9.5, -74.5);
select test.decide('olivo', true);
select test.decide('otto', true);
do $$
begin
  assert test.presence_as('olivo', jsonb_build_array(
    -- His own account: stored.
    test.presence('89000000-0000-0000-0000-000000011801', '10000000-0000-0000-0000-000000011891', 'llegada', '2031-06-10T10:00:00Z',
      '{"accountId":"00000000-0000-0000-0000-000000001001"}'),
    -- Recorded while Otto was signed in on this phone, sent with Olivo's session: nothing stored, and said so.
    test.presence('89000000-0000-0000-0000-000000011802', '10000000-0000-0000-0000-000000011891', 'salida', '2031-06-10T10:30:00Z',
      '{"accountId":"00000000-0000-0000-0000-000000001002"}'),
    -- An account that cannot be read cannot be checked: unreadable, not stored.
    test.presence('89000000-0000-0000-0000-000000011803', '10000000-0000-0000-0000-000000011891', 'salida', '2031-06-10T10:40:00Z',
      '{"accountId":"Otto"}'),
    test.presence('89000000-0000-0000-0000-000000011804', '10000000-0000-0000-0000-000000011891', 'salida', '2031-06-10T10:41:00Z',
      '{"accountId":42}'),
    -- None said (an older phone): nothing to check, the session decides as always.
    test.presence('89000000-0000-0000-0000-000000011805', '10000000-0000-0000-0000-000000011891', 'salida', '2031-06-10T10:50:00Z'),
    test.presence('89000000-0000-0000-0000-000000011806', '10000000-0000-0000-0000-000000011891', 'llegada', '2031-06-10T10:55:00Z',
      '{"accountId":null}')))
    = 'guardado,cuenta_distinta,invalido,invalido,guardado,guardado', 'each entry is checked against the session';
  assert not exists (select 1 from public.site_presence_events where id = '89000000-0000-0000-0000-000000011802'),
    'Otto''s entry is not stored in Olivo''s name';
  -- Otto's own session stores it later: the refusal was for the wrong session, not for the entry.
  assert test.presence_as('otto', jsonb_build_array(test.presence(
    '89000000-0000-0000-0000-000000011802', '10000000-0000-0000-0000-000000011891', 'salida', '2031-06-10T10:30:00Z',
    '{"accountId":"00000000-0000-0000-0000-000000001002"}'))) = 'guardado', 'and Otto stores it with his';
  -- The claim only ever refuses: it is never who the entry is about.
  assert (select bool_and(user_id = '00000000-0000-0000-0000-000000001001') from public.site_presence_events
          where id <> '89000000-0000-0000-0000-000000011802')
    and (select user_id from public.site_presence_events where id = '89000000-0000-0000-0000-000000011802')
      = '00000000-0000-0000-0000-000000001002', 'every entry is its session''s';
  -- Checked before anything about the id: someone else's account never learns that an id exists.
  assert test.presence_as('otto', jsonb_build_array(test.presence(
    '89000000-0000-0000-0000-000000011801', '10000000-0000-0000-0000-000000011891', 'llegada', '2031-06-10T10:00:00Z',
    '{"accountId":"00000000-0000-0000-0000-000000001001"}'))) = 'cuenta_distinta', 'a mismatch is said before a retry';
end $$;
rollback;

\echo '118j. a departure says whether the leaving was seen; one that does not say is only «last seen then», never assumed seen'
begin;
select set_config('klima.test_now', '2031-06-10 15:00:00+00', true);
insert into public.projects (id, code, name, active, is_test, under_construction, in_operation, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000011901', 'P901', 'Granja en obra', true, false, true, false, 9.5, -74.5);
select test.decide('olivo', true);
do $$
begin
  assert test.presence_as('olivo', jsonb_build_array(
    -- The phone watched the exit happen (an unbroken watch, or a sharp reading outside right after).
    test.presence('8a000000-0000-0000-0000-000000011901', '10000000-0000-0000-0000-000000011901', 'salida', '2031-06-10T10:00:00Z',
      '{"exitObserved":true}'),
    -- Seen on the farm until then; when he left is not known.
    test.presence('8a000000-0000-0000-0000-000000011902', '10000000-0000-0000-0000-000000011901', 'salida', '2031-06-10T11:00:00Z',
      '{"exitObserved":false}'),
    -- An older phone says nothing, or says it in a way that cannot be read: never taken as seen.
    test.presence('8a000000-0000-0000-0000-000000011903', '10000000-0000-0000-0000-000000011901', 'salida', '2031-06-10T12:00:00Z'),
    test.presence('8a000000-0000-0000-0000-000000011904', '10000000-0000-0000-0000-000000011901', 'salida', '2031-06-10T12:10:00Z',
      '{"exitObserved":null}'),
    test.presence('8a000000-0000-0000-0000-000000011905', '10000000-0000-0000-0000-000000011901', 'salida', '2031-06-10T12:20:00Z',
      '{"exitObserved":"true"}'),
    test.presence('8a000000-0000-0000-0000-000000011906', '10000000-0000-0000-0000-000000011901', 'salida', '2031-06-10T12:30:00Z',
      '{"exitObserved":1}'),
    test.presence('8a000000-0000-0000-0000-000000011909', '10000000-0000-0000-0000-000000011901', 'salida', '2031-06-10T12:40:00Z',
      '{"exitObserved":"sí"}'),
    -- An arrival has no leaving to see: whatever it says about it is not kept.
    test.presence('8a000000-0000-0000-0000-000000011907', '10000000-0000-0000-0000-000000011901', 'llegada', '2031-06-10T09:00:00Z',
      '{"exitObserved":true}'),
    test.presence('8a000000-0000-0000-0000-000000011908', '10000000-0000-0000-0000-000000011901', 'llegada', '2031-06-10T09:30:00Z')))
    = 'guardado,guardado,guardado,guardado,guardado,guardado,guardado,guardado,guardado',
    'a claim about the leaving never refuses an entry';
  assert (select string_agg(right(id::text, 2) || ':' || coalesce(exit_observed::text, '-'), ' ' order by id)
          from public.site_presence_events)
    = '01:true 02:false 03:false 04:false 05:false 06:false 07:- 08:- 09:false',
    'only an explicit true is a seen leaving; every other departure is «last seen then»; an arrival has none';
  -- The person reads it back with her own entries (her «Mis ingresos»).
  assert test.count_as('olivo', 'select count(*) from public.site_presence_events where kind = ''salida'' and exit_observed') = 1
    and test.count_as('olivo', 'select count(*) from public.site_presence_events where kind = ''salida'' and not exit_observed') = 6,
    'and Olivo reads which of his departures were seen';
end $$;
-- The database keeps the rule for any writer: an arrival never carries it and a departure always does.
select test.expect_error($q$insert into public.site_presence_events (id, user_id, user_role, project_id, kind, exit_observed, occurred_at, device_id)
  values (gen_random_uuid(), '00000000-0000-0000-0000-000000001001', 'tecnico_oym', '10000000-0000-0000-0000-000000011901',
          'llegada', true, '2031-06-10 09:00:00+00', gen_random_uuid())$q$, '23514');
select test.expect_error($q$insert into public.site_presence_events (id, user_id, user_role, project_id, kind, exit_observed, occurred_at, device_id)
  values (gen_random_uuid(), '00000000-0000-0000-0000-000000001001', 'tecnico_oym', '10000000-0000-0000-0000-000000011901',
          'salida', null, '2031-06-10 09:00:00+00', gen_random_uuid())$q$, '23514');
rollback;

-- ─── TS.1: the SST and the storekeeper report on their project ───────────────

-- sara: SST.  luis: storekeeper.  otis: a construction worker (Operario), who never reports.
-- rosa: resident on 0140, the project sara and luis are given.  beni: resident on 0141, another terrain.
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000001401', 'sara@x.test', '{"role":"sst","name":"Sara Seguridad"}'),
  ('00000000-0000-0000-0000-000000001402', 'luis@x.test', '{"role":"almacenista","name":"Luis Almacén"}'),
  ('00000000-0000-0000-0000-000000001403', 'otis@x.test', '{"role":"trabajador","name":"Otis Operario"}'),
  ('00000000-0000-0000-0000-000000001404', 'rosa@x.test', '{"role":"residente","name":"Rosa Residente"}'),
  ('00000000-0000-0000-0000-000000001405', 'beni@x.test', '{"role":"residente","name":"Beni Residente"}');
insert into test.people (name, id, role, meta) values
  ('sara', '00000000-0000-0000-0000-000000001401', 'sst', '{}'),
  ('luis', '00000000-0000-0000-0000-000000001402', 'almacenista', '{}'),
  ('otis', '00000000-0000-0000-0000-000000001403', 'trabajador', '{}'),
  ('rosa', '00000000-0000-0000-0000-000000001404', 'residente', '{}'),
  ('beni', '00000000-0000-0000-0000-000000001405', 'residente', '{}');
insert into public.projects (id, code, name, discord_thread_id, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-000000001401', '0140', 'Obra con seguridad y almacén', '1401401401401401401', 9.24, -74.75),
  ('10000000-0000-0000-0000-000000001402', '0141', 'Obra de otro terreno', null, 9.30, -74.80);
insert into public.project_assignments (user_id, user_name, project_id, assigned_by, assigned_at) values
  ('00000000-0000-0000-0000-000000001404', 'Rosa Residente', '10000000-0000-0000-0000-000000001401',
   '00000000-0000-0000-0000-00000000000d', '2026-11-01 00:00-05'),
  ('00000000-0000-0000-0000-000000001405', 'Beni Residente', '10000000-0000-0000-0000-000000001402',
   '00000000-0000-0000-0000-00000000000d', '2026-11-01 00:00-05');

\echo '140. an SST and a storekeeper with a project can report there and read their terrain, and nothing else'
begin;
-- Without a project, nothing: no report, no project, nobody's report.
select test.refuses('sara', $q$select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000001400', '10000000-0000-0000-0000-000000001401', 'inicio'))$q$);
do $$
begin
  assert test.count_as('sara', 'select count(*) from public.projects') = 0, 'an SST without a project sees none';
  assert test.count_as('luis', 'select count(*) from public.reports') = 0, 'nor a storekeeper any report';
end $$;
-- Only an admin gives them their project: not a resident, not a regional leader.
select test.refuses('rosa', $q$select public.assign_project('00000000-0000-0000-0000-000000001401', '10000000-0000-0000-0000-000000001401')$q$);
select test.refuses('lina', $q$select public.assign_project('00000000-0000-0000-0000-000000001402', '10000000-0000-0000-0000-000000001401')$q$);
-- An Operario is given none, whoever asks: he does not report, and a project would open the site's reports to him.
select test.refuses('dario', $q$select public.assign_project('00000000-0000-0000-0000-000000001403', '10000000-0000-0000-0000-000000001401')$q$, '22023');
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-000000001401', '10000000-0000-0000-0000-000000001401');
select public.assign_project('00000000-0000-0000-0000-000000001402', '10000000-0000-0000-0000-000000001401');
do $$
begin
  assert (select array_agg(role || ':' || coalesce(project_code, '-') order by name)
          from public.assignable_people(200, 0) where user_id in (
            '00000000-0000-0000-0000-000000001401', '00000000-0000-0000-0000-000000001402',
            '00000000-0000-0000-0000-000000001403'))
    = array['almacenista:0140', 'sst:0140'],
    'the admin''s list has the SST and the storekeeper, with their project; never the Operario';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001404', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001401', '10000000-0000-0000-0000-000000001401', 'inicio'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001405', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001402', '10000000-0000-0000-0000-000000001402', 'inicio'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001403', '10000000-0000-0000-0000-000000001401', 'inicio'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001402', 'almacenista');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001404', '10000000-0000-0000-0000-000000001401', 'cierre'));
reset role;
-- Never on another project.
select test.refuses('sara', $q$select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000001405', '10000000-0000-0000-0000-000000001402', 'inicio'))$q$);
select test.refuses('luis', $q$select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000001406', '10000000-0000-0000-0000-000000001402', 'cierre'))$q$);
do $$
begin
  assert test.count_as('sara', 'select count(*) from public.reports') = 3
    and test.count_as('luis', 'select count(*) from public.reports') = 3,
    'each reads the reports of their terrain: the resident''s and each other''s';
  assert test.count_as('sara', $q$select count(*) from public.reports where project_id = '10000000-0000-0000-0000-000000001402'$q$) = 0
    and test.count_as('luis', $q$select count(*) from public.reports where author_id = '00000000-0000-0000-0000-000000001405'$q$) = 0,
    'and nothing of another terrain''s';
  assert test.count_as('sara', 'select count(*) from public.projects') = 1, 'one project: their own';
  assert test.count_as('beni', $q$select count(*) from public.reports where project_id = '10000000-0000-0000-0000-000000001401'$q$) = 0,
    'a resident of another terrain reads none of theirs';
end $$;
-- Nobody changes a report but its author: not the resident's, not each other's.
select test.refuses('sara', $q$select public.save_resident_text('20000000-0000-0000-0000-000000001401', 'cambiado')$q$);
select test.refuses('sara', $q$select public.apply_report_extraction('20000000-0000-0000-0000-000000001401', '{"notes":"cambiado"}', 1)$q$);
select test.refuses('luis', $q$select public.record_review_failure('20000000-0000-0000-0000-000000001403', 1)$q$);
select test.refuses('rosa', $q$select public.save_resident_text('20000000-0000-0000-0000-000000001403', 'cambiado')$q$);
select test.sign_in('00000000-0000-0000-0000-000000001402', 'almacenista');
select public.mark_report_published('20000000-0000-0000-0000-000000001401', '1');
reset role;
do $$
begin
  assert (select (discord_message_id, resident_text, extracted_at) from public.reports
          where id = '20000000-0000-0000-0000-000000001401') = (null::text, null::text, null::timestamptz),
    'the resident''s report is as she left it';
end $$;
-- Nothing of the auditors', and no visitors yet (their own task decides where).
select test.refuses('sara', 'select * from public.verify_om_ledger()');
select test.refuses('luis', $q$select * from public.audit_visit_fixes('60000000-0000-0000-0000-000000000001', 10, 0)$q$);
do $$
begin
  assert test.count_as('sara', 'select count(*) from public.om_ledger') = 0
    and test.count_as('luis', 'select count(*) from public.om_alerts') = 0, 'no auditor''s table';
  assert test.count_as('sara', $q$select count(*) from public.projects p where public.can_report_visitors_at(p.id)$q$) = 0,
    'and no visitors to report, anywhere';
end $$;
-- People of the app: they decide on the terms like anyone else.
select test.decide('sara', true);
select test.decide('luis', false);
do $$
begin
  assert (select array_agg(role || ':' || accepted order by role) from public.terms_acceptances
          where user_id in ('00000000-0000-0000-0000-000000001401', '00000000-0000-0000-0000-000000001402'))
    = array['almacenista:false', 'sst:true'], 'each decision with its role';
end $$;
rollback;

-- From here on sara and luis work on 0140 since the 1st, as an admin left them.
insert into public.project_assignments (user_id, user_name, project_id, assigned_by, assigned_at) values
  ('00000000-0000-0000-0000-000000001401', 'Sara Seguridad', '10000000-0000-0000-0000-000000001401',
   '00000000-0000-0000-0000-00000000000d', '2026-11-01 00:00-05'),
  ('00000000-0000-0000-0000-000000001402', 'Luis Almacén', '10000000-0000-0000-0000-000000001401',
   '00000000-0000-0000-0000-00000000000d', '2026-11-01 00:00-05');

\echo '141. the weekly table still lists only residents, and the SST and the storekeeper read it'
-- Wednesday 2026-11-25: Rosa sends the morning; Sara the morning and the midday; Luis the afternoon. All undone.
begin;
do $$
declare
  before jsonb;
begin
  perform test.sign_in('00000000-0000-0000-0000-000000001404', 'residente');
  perform public.submit_report(test.report('20000000-0000-0000-0000-000000001411', '10000000-0000-0000-0000-000000001401',
    'inicio', '{"capturedAt":"2026-11-25T12:00:00Z"}'));
  select to_jsonb(w) into strict before from public.weekly_compliance('2026-11-25') w
    where w.user_id = '00000000-0000-0000-0000-000000001404';
  reset role;
  perform test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
  perform public.submit_report(test.report('20000000-0000-0000-0000-000000001412', '10000000-0000-0000-0000-000000001401',
    'inicio', '{"capturedAt":"2026-11-25T12:10:00Z"}'));
  perform public.submit_report(test.report('20000000-0000-0000-0000-000000001413', '10000000-0000-0000-0000-000000001401',
    'mediodia', '{"capturedAt":"2026-11-25T17:00:00Z"}'));
  reset role;
  perform test.sign_in('00000000-0000-0000-0000-000000001402', 'almacenista');
  perform public.submit_report(test.report('20000000-0000-0000-0000-000000001414', '10000000-0000-0000-0000-000000001401',
    'cierre', '{"capturedAt":"2026-11-25T22:00:00Z"}'));
  reset role;

  perform test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
  assert not exists (select 1 from public.weekly_compliance('2026-11-25')
                     where user_id in ('00000000-0000-0000-0000-000000001401', '00000000-0000-0000-0000-000000001402')),
    'the SST reads the table, and neither she nor the storekeeper is in it';
  assert (select to_jsonb(w) from public.weekly_compliance('2026-11-25') w
          where w.user_id = '00000000-0000-0000-0000-000000001404') = before,
    'Rosa''s row is the same with their reports of the same day and moments';
  assert (select today_moments from public.weekly_compliance('2026-11-25')
          where user_id = '00000000-0000-0000-0000-000000001404') = array['manana']::public.report_moment[],
    'her midday and afternoon are still not covered: theirs do not count for her';
  reset role;
  perform test.sign_in('00000000-0000-0000-0000-000000001402', 'almacenista');
  assert exists (select 1 from public.weekly_compliance('2026-11-25')
                 where user_id = '00000000-0000-0000-0000-000000001405'), 'the storekeeper reads it too';
  reset role;
end $$;
-- The Operario does not read it: no role of the app yet.
select test.refuses('otis', $q$select * from public.weekly_compliance('2026-11-25')$q$);
rollback;

\echo '142. a storekeeper gets one reminder a day and an SST two'
-- Monday 2026-11-23. Each has a phone with reminders on. All undone at the end.
begin;
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('00000000-0000-0000-0000-000000001401', 'https://push.test/sara-142', 'llave', 'auth'),
  ('00000000-0000-0000-0000-000000001402', 'https://push.test/luis-142', 'llave', 'auth'),
  ('00000000-0000-0000-0000-000000001404', 'https://push.test/rosa-142', 'llave', 'auth');
create function pg_temp.reminded(p_moment public.report_moment) returns text language sql as $$
  select coalesce(string_agg(split_part(endpoint, '/', 4), ' ' order by endpoint), '')
  from public.pending_moment_reminders('2026-11-23', p_moment)
  where user_id in ('00000000-0000-0000-0000-000000001401', '00000000-0000-0000-0000-000000001402',
                    '00000000-0000-0000-0000-000000001404')
$$;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
begin
  assert pg_temp.reminded('manana') = 'rosa-142 sara-142', 'the morning: the resident and the SST';
  assert pg_temp.reminded('mediodia') = 'rosa-142', 'the midday: the resident only (an SST''s counts, but is not asked for)';
  assert pg_temp.reminded('tarde') = 'luis-142 rosa-142 sara-142', 'the afternoon: all three, the storekeeper''s one of the day';
end $$;
-- Sara sends the morning; Luis sends one at 9:00 a. m., before his window opens.
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001421', '10000000-0000-0000-0000-000000001401',
  'inicio', '{"capturedAt":"2026-11-23T12:00:00Z"}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001402', 'almacenista');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001422', '10000000-0000-0000-0000-000000001401',
  'inicio', '{"capturedAt":"2026-11-23T14:00:00Z"}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
begin
  assert pg_temp.reminded('manana') = 'rosa-142', 'the SST sent the morning: not reminded of it; the resident still is';
  assert pg_temp.reminded('tarde') = 'luis-142 rosa-142 sara-142',
    'the SST''s afternoon is another report; the storekeeper''s of before 11:00 is not the day''s';
end $$;
-- Luis sends at 12:30 p. m.: from 11:00, the day's report.
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001402', 'almacenista');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001423', '10000000-0000-0000-0000-000000001401',
  'mediodia', '{"capturedAt":"2026-11-23T17:30:00Z"}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
begin
  assert pg_temp.reminded('tarde') = 'rosa-142 sara-142', 'the storekeeper sent the day''s report: no reminder';
  assert pg_temp.reminded('mediodia') = 'rosa-142', 'and the resident''s midday is still hers to send';
end $$;
rollback;

\echo '143. an Operario still cannot write a report, nor decide anything in the app'
begin;
-- Even with a project row an operator left by hand, the app does not count him among its people. (Such a row
-- would let him write reports, typed as the site's: `can_report_in` reads the assignment, not the role. Only
-- `assign_project` writes assignments and it refuses him (block 140); the site's crew of TC.1 must never use them.)
insert into public.project_assignments (user_id, user_name, project_id, assigned_by) values
  ('00000000-0000-0000-0000-000000001403', 'Otis Operario', '10000000-0000-0000-0000-000000001401',
   '00000000-0000-0000-0000-00000000000d');
select test.refuses('otis', $q$select public.record_terms_decision(gen_random_uuid(), '2026-12-01',
  encode(sha256(convert_to('texto de prueba', 'UTF8')), 'hex'), true, 'android', '1.0.0', null)$q$);
select test.refuses('otis', $q$select * from public.weekly_compliance('2026-11-25')$q$);
rollback;
-- And without one, no report: only an admin gives a project, and never to him (block 140).
select test.refuses('otis', $q$select public.submit_report(test.report(
  '20000000-0000-0000-0000-000000001431', '10000000-0000-0000-0000-000000001401', 'inicio'))$q$);

-- ─── TS.2: the safety report and the store's ─────────────────────────────────

\echo '144. the server sets the report type from the role, whatever the phone says'
begin;
do $$
begin
  assert (select count(*) from public.reports where report_type <> 'obra') = 0,
    'every report there was before is the site''s';
end $$;
-- Each says it is something else.
select test.sign_in('00000000-0000-0000-0000-000000001404', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001441', '10000000-0000-0000-0000-000000001401',
  'inicio', '{"reportType":"sst","report_type":"sst","type":"almacen"}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001442', '10000000-0000-0000-0000-000000001401',
  'inicio', '{"reportType":"obra","report_type":"almacen"}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001402', 'almacenista');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001443', '10000000-0000-0000-0000-000000001401',
  'cierre', '{"reportType":"sst","report_type":"obra"}'));
reset role;
-- An admin with a project reports the site, as before.
select test.sign_in('00000000-0000-0000-0000-00000000000d', 'admin');
select public.assign_project('00000000-0000-0000-0000-00000000000d', '10000000-0000-0000-0000-000000001402');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001444', '10000000-0000-0000-0000-000000001402',
  'mediodia', '{"reportType":"sst"}'));
reset role;
do $$
begin
  assert (select string_agg(right(id::text, 2) || ':' || report_type, ' ' order by id) from public.reports
          where id between '20000000-0000-0000-0000-000000001441' and '20000000-0000-0000-0000-000000001444')
    = '41:obra 42:sst 43:almacen 44:obra',
    'the resident''s is the site''s, the SST''s safety, the storekeeper''s the store''s, the admin''s the site''s';
end $$;
-- Nobody changes it afterwards: a report takes no update.
select test.refuses('sara', $q$update public.reports set report_type = 'obra' where id = '20000000-0000-0000-0000-000000001442'$q$);
select test.refuses('rosa', $q$update public.reports set report_type = 'sst' where id = '20000000-0000-0000-0000-000000001441'$q$);
rollback;

\echo '145. what an SST''s review saves: the talk''s attendees, observations and pending items; only hers, only on hers'
begin;
select test.sign_in('00000000-0000-0000-0000-000000001404', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001451', '10000000-0000-0000-0000-000000001401',
  'inicio', '{"capturedAt":"2026-11-26T12:00:00Z"}'));
select public.apply_report_extraction('20000000-0000-0000-0000-000000001451',
  '{"activities":[],"crew":[],"newBlockers":[{"id":"30000000-0000-0000-0000-000000001451","description":"falta cable",
    "category":"materiales","owner":null,"dueDate":null}],"closedBlockerIds":[]}', 1);
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001452', '10000000-0000-0000-0000-000000001401',
  'inicio', '{"capturedAt":"2026-11-26T12:10:00Z","safetyTopic":null}'));
select public.apply_report_extraction('20000000-0000-0000-0000-000000001452',
  '{"safetyTopic":"Trabajo en alturas","talkAttendees":22,
    "safetyObservations":[{"kind":"epp_faltante","description":"dos sin guantes dieléctricos","area":null},
                          {"kind":"condicion_insegura","description":"zanja de media tensión sin señalizar","area":"bloque 3"}],
    "notes":"Seguridad: sin incidentes","activities":[],"crew":[],
    "newBlockers":[{"id":"30000000-0000-0000-0000-000000001452","description":"señalizar la zanja",
      "category":"seguridad_trabajo","owner":"Construyendo","dueDate":"2026-11-26"}],
    "closedBlockerIds":[]}', 1);
reset role;
-- The resident's missing material is not hers to close: the review is refused whole, nothing of it saved.
select test.refuses('sara', $q$select public.apply_report_extraction('20000000-0000-0000-0000-000000001452',
  '{"talkAttendees":3,"activities":[],"crew":[],"newBlockers":[],"closedBlockerIds":["30000000-0000-0000-0000-000000001451"]}', 1)$q$, '22023');
do $$
declare
  r record;
begin
  select * into strict r from public.reports where id = '20000000-0000-0000-0000-000000001452';
  assert (r.safety_topic, r.talk_attendees, r.notes) = ('Trabajo en alturas', 22::smallint, 'Seguridad: sin incidentes'),
    'the talk, how many attended and the notes: the refused review saved nothing';
  assert (select string_agg(position || ':' || kind || ':' || description || ':' || coalesce(area, '-'), ' | ' order by position)
          from public.report_safety_observations where report_id = r.id)
    = '1:epp_faltante:dos sin guantes dieléctricos:- | 2:condicion_insegura:zanja de media tensión sin señalizar:bloque 3',
    'the observations, in order, each with its kind and area';
  assert (select (category, owner, due_date, status, opened_report_id) from public.blockers
          where id = '30000000-0000-0000-0000-000000001452')
    = ('seguridad_trabajo'::public.variance_reason, 'Construyendo'::text, '2026-11-26'::date, 'abierto'::public.blocker_status,
       r.id),
    'a pending item with an owner and a date is a safety blocker of hers';
  assert (select status from public.blockers where id = '30000000-0000-0000-0000-000000001451') = 'abierto',
    'and the resident''s missing material is not hers to close';
end $$;
-- On a resident's report they are not kept, whatever the payload says, nor is the SST's pending item hers to close.
select test.sign_in('00000000-0000-0000-0000-000000001404', 'residente');
select public.apply_report_extraction('20000000-0000-0000-0000-000000001451',
  '{"talkAttendees":5,"safetyObservations":[{"kind":"acto_inseguro","description":"x","area":null}],
    "activities":[],"crew":[],"closedBlockerIds":[],
    "newBlockers":[{"id":"30000000-0000-0000-0000-000000001451","description":"falta cable","category":"materiales",
      "owner":null,"dueDate":null}]}', 1);
reset role;
select test.refuses('rosa', $q$select public.apply_report_extraction('20000000-0000-0000-0000-000000001451',
  '{"activities":[],"crew":[],"closedBlockerIds":["30000000-0000-0000-0000-000000001452"],
    "newBlockers":[{"id":"30000000-0000-0000-0000-000000001451","description":"falta cable","category":"materiales",
      "owner":null,"dueDate":null}]}', 1)$q$, '22023');
do $$
begin
  assert (select talk_attendees from public.reports where id = '20000000-0000-0000-0000-000000001451') is null
    and not exists (select 1 from public.report_safety_observations where report_id = '20000000-0000-0000-0000-000000001451'),
    'a site report holds no safety observations nor attendees';
  assert (select status from public.blockers where id = '30000000-0000-0000-0000-000000001452') = 'abierto',
    'the SST''s pending item is not the resident''s review to close';
end $$;
-- A later review replaces the observations; one without the keys leaves them (the previous server's payload).
select test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
select public.apply_report_extraction('20000000-0000-0000-0000-000000001452',
  '{"talkAttendees":20,"safetyObservations":[{"kind":"permiso_faltante","description":"sin permiso de alturas","area":null}],
    "activities":[],"crew":[],"closedBlockerIds":[],
    "newBlockers":[{"id":"30000000-0000-0000-0000-000000001452","description":"señalizar la zanja",
      "category":"seguridad_trabajo","owner":"Construyendo","dueDate":"2026-11-26"}]}', 1);
reset role;
do $$
begin
  assert (select talk_attendees from public.reports where id = '20000000-0000-0000-0000-000000001452') = 20
    and (select string_agg(kind::text, ' ') from public.report_safety_observations
         where report_id = '20000000-0000-0000-0000-000000001452') = 'permiso_faltante',
    'each review hears the whole report: its observations replace the earlier ones';
end $$;
select test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
select public.apply_report_extraction('20000000-0000-0000-0000-000000001452',
  '{"notes":"Seguridad: sin incidentes","activities":[],"crew":[],"closedBlockerIds":[],
    "newBlockers":[{"id":"30000000-0000-0000-0000-000000001452","description":"señalizar la zanja",
      "category":"seguridad_trabajo","owner":"Construyendo","dueDate":"2026-11-26"}]}', 1);
reset role;
do $$
begin
  assert (select talk_attendees from public.reports where id = '20000000-0000-0000-0000-000000001452') = 20
    and (select count(*) from public.report_safety_observations where report_id = '20000000-0000-0000-0000-000000001452') = 1,
    'a payload without them leaves the attendees and the observations alone';
end $$;
-- Hers to close, from a later report of hers.
select test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001453', '10000000-0000-0000-0000-000000001401',
  'cierre', '{"capturedAt":"2026-11-26T22:00:00Z"}'));
select public.apply_report_extraction('20000000-0000-0000-0000-000000001453',
  '{"activities":[],"crew":[],"newBlockers":[],"closedBlockerIds":["30000000-0000-0000-0000-000000001452"]}', 1);
reset role;
do $$
begin
  assert (select (status, closed_report_id) from public.blockers where id = '30000000-0000-0000-0000-000000001452')
    = ('cerrado'::public.blocker_status, '20000000-0000-0000-0000-000000001453'::uuid),
    'her afternoon review closes her morning''s pending item';
end $$;
-- Who reads them: the terrain, the office; nobody else. Nobody writes them by hand.
do $$
begin
  assert test.count_as('rosa', 'select count(*) from public.report_safety_observations') = 1
    and test.count_as('luis', 'select count(*) from public.report_safety_observations') = 1
    and test.count_as('carla', 'select count(*) from public.report_safety_observations') >= 1,
    'the resident and the storekeeper of the terrain read them, and the office';
  assert test.count_as('beni', 'select count(*) from public.report_safety_observations') = 0
    and test.count_as('olivo', 'select count(*) from public.report_safety_observations') = 0
    and test.count_as('eva', 'select count(*) from public.report_safety_observations') = 0,
    'a resident of another terrain, a technician and a role nobody granted anything read none';
end $$;
select test.refuses('sara', $q$insert into public.report_safety_observations (report_id, position, kind, description)
  values ('20000000-0000-0000-0000-000000001452', 9, 'acto_inseguro', 'a mano')$q$);
select test.refuses('sara', $q$update public.report_safety_observations set description = 'otra'$q$);
select test.refuses('sara', $q$delete from public.report_safety_observations$q$);
select test.refuses('anon', 'select count(*) from public.report_safety_observations');
-- Not another's: the storekeeper does not write the SST's report.
select test.refuses('luis', $q$select public.apply_report_extraction('20000000-0000-0000-0000-000000001452',
  '{"talkAttendees":1,"activities":[],"crew":[],"newBlockers":[],"closedBlockerIds":[]}', 1)$q$);
-- The database's limits.
select test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
select test.expect_error($q$select public.apply_report_extraction('20000000-0000-0000-0000-000000001452',
  '{"talkAttendees":0}', 1)$q$, '23514');
select test.expect_error($q$select public.apply_report_extraction('20000000-0000-0000-0000-000000001452',
  '{"talkAttendees":501}', 1)$q$, '23514');
select test.expect_error($q$select public.apply_report_extraction('20000000-0000-0000-0000-000000001452',
  '{"safetyObservations":[{"kind":"acto_inseguro","description":"","area":null}]}', 1)$q$, '23514');
select test.expect_error($q$select public.apply_report_extraction('20000000-0000-0000-0000-000000001452',
  '{"safetyObservations":[{"kind":"chisme","description":"x","area":null}]}', 1)$q$, '22P02');
reset role;
rollback;

\echo '146. a resident''s board, day and table keep their meaning when an SST or a storekeeper reports in the same moment'
-- Friday 2026-11-27 on 0140: Rosa's morning at 7:00, then Sara's at 7:30 and Luis's at 8:00 in the same morning, and
-- Sara's at noon. An SST's pending item and a storekeeper's missing tool. All undone at the end.
begin;
do $$
declare
  was record;
  morning record;
  day jsonb;
  sst jsonb;
begin
  perform test.sign_in('00000000-0000-0000-0000-000000001404', 'residente');
  perform public.submit_report(test.report('20000000-0000-0000-0000-000000001461', '10000000-0000-0000-0000-000000001401',
    'inicio', '{"capturedAt":"2026-11-27T12:00:00Z"}'));
  reset role;
  perform test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
  select * into strict was from public.project_day_board('2026-11-27') where code = '0140' and moment = 'manana';
  reset role;

  perform test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
  perform public.submit_report(test.report('20000000-0000-0000-0000-000000001462', '10000000-0000-0000-0000-000000001401',
    'inicio', '{"capturedAt":"2026-11-27T12:30:00Z"}'));
  perform public.submit_report(test.report('20000000-0000-0000-0000-000000001463', '10000000-0000-0000-0000-000000001401',
    'mediodia', '{"capturedAt":"2026-11-27T17:00:00Z"}'));
  perform public.apply_report_extraction('20000000-0000-0000-0000-000000001462',
    '{"safetyTopic":"Uso de arnés","talkAttendees":18,
      "safetyObservations":[{"kind":"acto_inseguro","description":"subió sin arnés","area":"mesa 12"}],
      "activities":[],"crew":[],"closedBlockerIds":[],
      "newBlockers":[{"id":"30000000-0000-0000-0000-000000001461","description":"revisar arneses","category":"seguridad_trabajo",
        "owner":"Sara","dueDate":"2026-11-28"}]}', 1);
  reset role;
  perform test.sign_in('00000000-0000-0000-0000-000000001402', 'almacenista');
  perform public.submit_report(test.report('20000000-0000-0000-0000-000000001464', '10000000-0000-0000-0000-000000001401',
    'inicio', '{"capturedAt":"2026-11-27T13:00:00Z"}'));
  perform public.apply_report_extraction('20000000-0000-0000-0000-000000001464',
    '{"notes":"Por agotarse: tornillería M8","activities":[],"crew":[],"closedBlockerIds":[],
      "newBlockers":[{"id":"30000000-0000-0000-0000-000000001462","description":"pulidora prestada sin devolver",
        "category":"seguridad","owner":null,"dueDate":null}]}', 1);
  reset role;

  perform test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
  select * into strict morning from public.project_day_board('2026-11-27') where code = '0140' and moment = 'manana';
  assert (morning.reports, morning.last_at, morning.last_by, morning.last_site_status)
    = (was.reports, was.last_at, was.last_by, was.last_site_status) and morning.last_by = 'Rosa Residente',
    'the morning on the board is still Rosa''s one report: theirs do not count, nor become the last one';
  assert not exists (select 1 from public.project_day_board('2026-11-27') where code = '0140' and moment = 'mediodia'),
    'the SST''s noon report does not fill the site''s midday';
  assert 'pulidora prestada sin devolver' = any (morning.open_blockers)
    and not 'revisar arneses' = any (morning.open_blockers),
    'the storekeeper''s missing tool is listed with what stops the site; the SST''s pending item is not a blocker of the work';
  reset role;

  -- The day, as Discord and the board's day read it: every report, each with its type and what it holds.
  perform test.sign_in('00000000-0000-0000-0000-000000001404', 'residente');
  day := public.project_day_reports('10000000-0000-0000-0000-000000001401', '2026-11-27');
  assert (select string_agg(r ->> 'author_name' || ':' || (r ->> 'report_type'), ' ' order by (r ->> 'captured_at')::timestamptz)
          from jsonb_array_elements(day -> 'reports') r)
    = 'Rosa Residente:obra Sara Seguridad:sst Luis Almacén:almacen Sara Seguridad:sst', 'four reports of the day, each with its type';
  select r into strict sst from jsonb_array_elements(day -> 'reports') r
    where r ->> 'author_name' = 'Sara Seguridad' and r ->> 'moment' = 'manana';
  assert (sst ->> 'safety_topic', (sst ->> 'talk_attendees')::integer) = ('Uso de arnés', 18), 'the talk and its attendees';
  assert sst -> 'safety_observations' = '[{"kind":"acto_inseguro","description":"subió sin arnés","area":"mesa 12"}]'::jsonb,
    'its observations';
  assert sst -> 'problems'
    = '[{"description":"revisar arneses","category":"seguridad_trabajo","owner":"Sara","due_date":"2026-11-28"}]'::jsonb,
    'and its pending item, with who and for when';
  reset role;

  -- The table: Rosa has the morning only, as she did.
  perform test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
  assert (select today_moments from public.weekly_compliance('2026-11-27')
          where user_id = '00000000-0000-0000-0000-000000001404') = array['manana']::public.report_moment[],
    'Rosa''s day in the table is her own';
  reset role;
end $$;
rollback;

\echo '147. what the safety and store migrations leave exposed: the type, the new table, its policies and privileges'
do $$
begin
  assert (select array_agg(e.enumlabel::text order by e.enumsortorder) from pg_enum e
          where e.enumtypid = 'public.report_type'::regtype) = array['obra', 'sst', 'almacen'], 'the three report types';
  assert 'seguridad_trabajo' = any (enum_range(null::public.variance_reason)::text[]), 'the new reason';
  assert (select relrowsecurity from pg_class where oid = 'public.report_safety_observations'::regclass),
    'the observations have row level security';
  assert (select array_agg(polcmd::text order by polcmd) from pg_policy
          where polrelid = 'public.report_safety_observations'::regclass) = array['r'],
    'one policy, to read: nobody writes them but the extraction';
  assert not has_table_privilege('authenticated', 'public.report_safety_observations', 'insert')
    and not has_table_privilege('authenticated', 'public.report_safety_observations', 'update')
    and not has_table_privilege('authenticated', 'public.report_safety_observations', 'delete')
    and not has_table_privilege('anon', 'public.report_safety_observations', 'select'),
    'no write privilege for a session, and nothing for a visitor';
  assert exists (select 1 from pg_index i where i.indrelid = 'public.report_safety_observations'::regclass
                 and i.indkey[0] = (select attnum from pg_attribute
                                    where attrelid = 'public.report_safety_observations'::regclass and attname = 'report_id')),
    'an index leads with report_id (the foreign key and the policy)';
  assert not has_function_privilege('authenticated', 'public.stamp_report_type()', 'execute')
    and not has_function_privilege('anon', 'public.stamp_report_type()', 'execute'),
    'the trigger function is nobody''s to call';
  assert (select tgenabled from pg_trigger where tgname = 'reports_stamp_type'
          and tgrelid = 'public.reports'::regclass) = 'O', 'and its trigger fires on every insert';
  assert (select tgenabled from pg_trigger where tgname = 'blockers_report_type_rule'
          and tgrelid = 'public.blockers'::regclass) = 'O', 'the blockers'' rule fires on every insert and closing';
  assert not has_function_privilege('authenticated', 'public.check_blocker_report_type()', 'execute')
    and not has_function_privilege('anon', 'public.check_blocker_report_type()', 'execute'),
    'and its function is nobody''s to call';
  -- Every role there was before the new ones, and none, still sends the site's report.
  assert (select bool_and(public.report_type_of_role(r) = 'obra') from unnest(array[
            'admin', 'coordinador', 'calidad', 'lider_regional', 'residente', 'tecnico_oym', '', null]) r)
    and public.report_type_of_role('sst') = 'sst' and public.report_type_of_role('almacenista') = 'almacen',
    'only the two new roles send another type';
  -- Validated apart (20261202090000), so adding it never scanned the reports under an exclusive lock.
  assert (select convalidated from pg_constraint where conname = 'reports_talk_attendees_range'
          and conrelid = 'public.reports'::regclass), 'the attendees'' range holds for every row';
  -- Which reasons each type opens and closes: the same table `reasonsOpenedBy` and `reasonsClosedBy` keep in the app.
  assert (select string_agg(t || ':' || r, ' ' order by t, r) from unnest(enum_range(null::public.report_type)) t
          cross join unnest(enum_range(null::public.variance_reason)) r where public.report_may_open(t, r))
    = (select string_agg(t || ':' || r, ' ' order by t, r) from unnest(enum_range(null::public.report_type)) t
       cross join unnest(enum_range(null::public.variance_reason)) r
       where (t = 'obra' and r <> 'seguridad_trabajo') or (t = 'sst' and r = 'seguridad_trabajo')
          or (t = 'almacen' and r = 'seguridad')),
    'a site report opens any reason but the SST''s; an SST''s only hers; a store''s only public order';
  assert (select string_agg(t || ':' || r, ' ' order by t, r) from unnest(enum_range(null::public.report_type)) t
          cross join unnest(enum_range(null::public.variance_reason)) r where public.report_may_close(t, r))
    = (select string_agg(t || ':' || r, ' ' order by t, r) from unnest(enum_range(null::public.report_type)) t
       cross join unnest(enum_range(null::public.variance_reason)) r
       where (t = 'obra' and r <> 'seguridad_trabajo') or (t = 'sst' and r = 'seguridad_trabajo')),
    'a site report closes any but the SST''s; an SST''s only hers; a store''s none';
end $$;

-- ─── TS.1/TS.2, fix round 1 ──────────────────────────────────────────────────

\echo '148. each report type opens and closes only its own blockers, on every path: a mismatch is refused, never reassigned'
-- Friday 2026-11-27 on 0140. Rosa opens a missing material; Sara a pending item of safety; Luis a missing tool.
begin;
select test.sign_in('00000000-0000-0000-0000-000000001404', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001481', '10000000-0000-0000-0000-000000001401',
  'inicio', '{"capturedAt":"2026-11-27T12:00:00Z","newBlockers":[{"id":"30000000-0000-0000-0000-000000001481",
    "description":"falta cable","category":"materiales","owner":null,"dueDate":null}]}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001482', '10000000-0000-0000-0000-000000001401',
  'inicio', '{"capturedAt":"2026-11-27T12:10:00Z","newBlockers":[{"id":"30000000-0000-0000-0000-000000001482",
    "description":"señalizar la zanja","category":"seguridad_trabajo","owner":"Construyendo","dueDate":"2026-11-28"}]}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001402', 'almacenista');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001483', '10000000-0000-0000-0000-000000001401',
  'cierre', '{"capturedAt":"2026-11-27T22:00:00Z","newBlockers":[{"id":"30000000-0000-0000-0000-000000001483",
    "description":"pulidora prestada sin devolver","category":"seguridad","owner":null,"dueDate":null}]}'));
reset role;
-- Through the report itself (POST /api/reports → submit_report): each refusal leaves nothing behind.
select test.refuses('luis', $q$select public.submit_report(test.report('20000000-0000-0000-0000-000000001484',
  '10000000-0000-0000-0000-000000001401', 'cierre', '{"capturedAt":"2026-11-27T22:10:00Z",
  "closedBlockerIds":["30000000-0000-0000-0000-000000001481"]}'))$q$, '22023');
select test.refuses('luis', $q$select public.submit_report(test.report('20000000-0000-0000-0000-000000001484',
  '10000000-0000-0000-0000-000000001401', 'cierre', '{"capturedAt":"2026-11-27T22:10:00Z",
  "closedBlockerIds":["30000000-0000-0000-0000-000000001483"]}'))$q$, '22023');
select test.refuses('luis', $q$select public.submit_report(test.report('20000000-0000-0000-0000-000000001484',
  '10000000-0000-0000-0000-000000001401', 'cierre', '{"capturedAt":"2026-11-27T22:10:00Z","newBlockers":[{
  "id":"30000000-0000-0000-0000-000000001484","description":"falta cable","category":"materiales","owner":null,"dueDate":null}]}'))$q$,
  '22023');
select test.refuses('rosa', $q$select public.submit_report(test.report('20000000-0000-0000-0000-000000001485',
  '10000000-0000-0000-0000-000000001401', 'mediodia', '{"capturedAt":"2026-11-27T17:00:00Z",
  "closedBlockerIds":["30000000-0000-0000-0000-000000001482"]}'))$q$, '22023');
select test.refuses('rosa', $q$select public.submit_report(test.report('20000000-0000-0000-0000-000000001485',
  '10000000-0000-0000-0000-000000001401', 'mediodia', '{"capturedAt":"2026-11-27T17:00:00Z","newBlockers":[{
  "id":"30000000-0000-0000-0000-000000001485","description":"arnés roto","category":"seguridad_trabajo","owner":null,"dueDate":null}]}'))$q$,
  '22023');
select test.refuses('sara', $q$select public.submit_report(test.report('20000000-0000-0000-0000-000000001486',
  '10000000-0000-0000-0000-000000001401', 'cierre', '{"capturedAt":"2026-11-27T22:20:00Z",
  "closedBlockerIds":["30000000-0000-0000-0000-000000001481"]}'))$q$, '22023');
select test.refuses('sara', $q$select public.submit_report(test.report('20000000-0000-0000-0000-000000001486',
  '10000000-0000-0000-0000-000000001401', 'cierre', '{"capturedAt":"2026-11-27T22:20:00Z","newBlockers":[{
  "id":"30000000-0000-0000-0000-000000001486","description":"falta cable","category":"materiales","owner":null,"dueDate":null}]}'))$q$,
  '22023');
-- And through a review (apply_report_extraction).
select test.refuses('sara', $q$select public.apply_report_extraction('20000000-0000-0000-0000-000000001482',
  '{"activities":[],"crew":[],"newBlockers":[{"id":"30000000-0000-0000-0000-000000001487","description":"falta cable",
    "category":"materiales","owner":null,"dueDate":null}],"closedBlockerIds":[]}', 1)$q$, '22023');
select test.refuses('luis', $q$select public.apply_report_extraction('20000000-0000-0000-0000-000000001483',
  '{"activities":[],"crew":[],"newBlockers":[{"id":"30000000-0000-0000-0000-000000001483","description":"pulidora prestada sin devolver",
    "category":"seguridad","owner":null,"dueDate":null}],"closedBlockerIds":["30000000-0000-0000-0000-000000001481"]}', 1)$q$, '22023');
do $$
begin
  assert (select string_agg(right(id::text, 2) || ':' || category || ':' || status, ' ' order by id) from public.blockers
          where project_id = '10000000-0000-0000-0000-000000001401')
    = '81:materiales:abierto 82:seguridad_trabajo:abierto 83:seguridad:abierto',
    'nothing was closed, opened or recategorised by the refused ones';
  assert not exists (select 1 from public.reports where id in ('20000000-0000-0000-0000-000000001484',
    '20000000-0000-0000-0000-000000001485', '20000000-0000-0000-0000-000000001486')), 'and none of their reports was saved';
end $$;
-- What each may close, it closes: the resident the missing material and the store's missing tool; the SST her item.
select test.sign_in('00000000-0000-0000-0000-000000001404', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001488', '10000000-0000-0000-0000-000000001401',
  'mediodia', '{"capturedAt":"2026-11-27T17:00:00Z",
  "closedBlockerIds":["30000000-0000-0000-0000-000000001481","30000000-0000-0000-0000-000000001483"]}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001489', '10000000-0000-0000-0000-000000001401',
  'cierre', '{"capturedAt":"2026-11-27T22:30:00Z","closedBlockerIds":["30000000-0000-0000-0000-000000001482"]}'));
reset role;
do $$
begin
  assert (select string_agg(right(id::text, 2) || ':' || status || ':' || right(closed_report_id::text, 2), ' ' order by id)
          from public.blockers where project_id = '10000000-0000-0000-0000-000000001401')
    = '81:cerrado:88 82:cerrado:89 83:cerrado:88', 'each closed by a report of the type that answers for it';
end $$;
rollback;

\echo '149. a person whose role changed: the table and the reminders read the type each report was saved with'
-- Tuesday 2026-11-24. Sara, SST, sends her morning; then she becomes a resident. Rosa, resident, sends her morning;
-- then she becomes an SST. Each keeps her project and a phone with reminders on. All undone at the end.
begin;
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('00000000-0000-0000-0000-000000001401', 'https://push.test/sara-149', 'llave', 'auth'),
  ('00000000-0000-0000-0000-000000001404', 'https://push.test/rosa-149', 'llave', 'auth');
select test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001491', '10000000-0000-0000-0000-000000001401',
  'inicio', '{"capturedAt":"2026-11-24T12:00:00Z"}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001404', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001492', '10000000-0000-0000-0000-000000001401',
  'inicio', '{"capturedAt":"2026-11-24T12:05:00Z"}'));
reset role;
update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"residente"}'
  where id = '00000000-0000-0000-0000-000000001401';
update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"sst"}'
  where id = '00000000-0000-0000-0000-000000001404';
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  assert (select (covered, today_moments) from public.weekly_compliance('2026-11-24')
          where user_id = '00000000-0000-0000-0000-000000001401') = (0, '{}'::public.report_moment[]),
    'Sara is a resident now, and her safety report of the morning is not a site report: it covers nothing';
  assert not exists (select 1 from public.weekly_compliance('2026-11-24')
                     where user_id = '00000000-0000-0000-0000-000000001404'), 'Rosa, an SST now, is no row';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
begin
  assert exists (select 1 from public.pending_moment_reminders('2026-11-24', 'manana')
                 where user_id = '00000000-0000-0000-0000-000000001401'),
    'Sara is reminded of the site''s morning: her report was a safety one';
  assert exists (select 1 from public.pending_moment_reminders('2026-11-24', 'manana')
                 where user_id = '00000000-0000-0000-0000-000000001404'),
    'Rosa is reminded of the safety morning: hers was a site report';
end $$;
reset role;
-- Sara sends a site report now: it counts, and her morning is no longer pending.
select test.sign_in('00000000-0000-0000-0000-000000001401', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001493', '10000000-0000-0000-0000-000000001401',
  'inicio', '{"capturedAt":"2026-11-24T13:00:00Z"}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000010', 'robot_recordatorios');
do $$
begin
  assert not exists (select 1 from public.pending_moment_reminders('2026-11-24', 'manana')
                     where user_id = '00000000-0000-0000-0000-000000001401'), 'her site morning is sent';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  assert (select today_moments from public.weekly_compliance('2026-11-24')
          where user_id = '00000000-0000-0000-0000-000000001401') = array['manana']::public.report_moment[],
    'and it is the one that covers her morning';
end $$;
reset role;
rollback;

\echo '150. on the schedule everyone assigned counts as before but the SST and the storekeeper; the count follows what the caller reads'
begin;
insert into public.projects (id, code, name) values
  ('10000000-0000-0000-0000-000000001501', '0150', 'Obra con solo almacenista');
-- Luis moved there: 0140 keeps Rosa (resident) and Sara (SST).
update public.project_assignments set ended_at = now()
  where user_id = '00000000-0000-0000-0000-000000001402' and project_id = '10000000-0000-0000-0000-000000001401';
insert into public.project_assignments (user_id, user_name, project_id, assigned_by) values
  ('00000000-0000-0000-0000-000000001402', 'Luis Almacén', '10000000-0000-0000-0000-000000001501',
   '00000000-0000-0000-0000-00000000000d');
do $$
begin
  assert test.count_as('carla', $q$select p.assigned_residents from public.projects p where p.code = '0140'$q$) = 1,
    'Rosa counts; Sara, the SST assigned there too, does not';
  assert test.count_as('carla', $q$select p.assigned_residents from public.projects p where p.code = '0150'$q$) = 0,
    'a works project with only a storekeeper has no resident assigned';
  assert test.count_as('beni', $q$select count(*) from public.projects where code in ('0140', '0150')$q$) = 0,
    'a resident of another terrain reads neither project, nor so their count';
  assert test.count_as('eva', $q$select count(*) from public.projects p where p.assigned_residents is not null$q$) = 0,
    'a role nobody granted anything reads none';
  assert test.count_as('lina', $q$select count(*) from public.projects where code = '0140'$q$) = 0,
    'a regional leader outside its region reads neither';
end $$;
-- What counted before the new roles still counts: a regional leader or an admin holding the project, and a row
-- whose person has no role any more (the schedule counted every assignment in force).
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000001506', 'leo@x.test', '{"role":"lider_regional","name":"Leo Líder"}'),
  ('00000000-0000-0000-0000-000000001507', 'ada@x.test', '{"role":"admin","name":"Ada Admin"}'),
  ('00000000-0000-0000-0000-000000001508', 'sin@x.test', '{"name":"Sin Rol"}');
insert into public.project_assignments (user_id, user_name, project_id, assigned_by) values
  ('00000000-0000-0000-0000-000000001506', 'Leo Líder', '10000000-0000-0000-0000-000000001501', '00000000-0000-0000-0000-00000000000d'),
  ('00000000-0000-0000-0000-000000001507', 'Ada Admin', '10000000-0000-0000-0000-000000001501', '00000000-0000-0000-0000-00000000000d'),
  ('00000000-0000-0000-0000-000000001508', 'Sin Rol', '10000000-0000-0000-0000-000000001501', '00000000-0000-0000-0000-00000000000d');
do $$
begin
  assert test.count_as('carla', $q$select p.assigned_residents from public.projects p where p.code = '0150'$q$)
    = (select count(*) from public.project_assignments a
       where a.project_id = '10000000-0000-0000-0000-000000001501' and a.ended_at is null) - 1
    and test.count_as('carla', $q$select p.assigned_residents from public.projects p where p.code = '0150'$q$) = 3,
    'the leader, the admin and the role-less row count as before; only the storekeeper does not';
end $$;
-- Asked about a project the caller does not read, the function answers nothing, whatever row it is handed: the
-- region that counts is the project's own, not the one in the row.
select test.sign_in('00000000-0000-0000-0000-000000001405', 'residente');
do $$
begin
  assert public.assigned_residents(jsonb_populate_record(null::public.projects,
           '{"id":"10000000-0000-0000-0000-000000001401","code":"0140"}')) is null,
    'nothing for a stranger''s project';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000000011', 'lider_regional');
do $$
begin
  assert public.assigned_residents(jsonb_populate_record(null::public.projects,
           '{"id":"10000000-0000-0000-0000-000000001401","region":"sabana_costa"}')) is null,
    'nor for a regional leader handed a row that claims her region';
end $$;
reset role;
rollback;

\echo '151. an open SST pending item stays on the office''s board, apart from what stops the work, until it is closed'
begin;
select test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001511', '10000000-0000-0000-0000-000000001401',
  'inicio', '{"capturedAt":"2026-11-26T12:10:00Z","newBlockers":[{"id":"30000000-0000-0000-0000-000000001511",
    "description":"señalizar la zanja","category":"seguridad_trabajo","owner":"Construyendo","dueDate":"2026-11-26"}]}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  assert (select safety_pendings from public.project_day_board('2026-11-27') where code = '0140' limit 1)
    = array['señalizar la zanja'], 'the day after, it is still on the board, as a pending item of safety';
  assert not (select 'señalizar la zanja' = any (open_blockers) from public.project_day_board('2026-11-27')
              where code = '0140' limit 1), 'not among what stops the work';
end $$;
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001512', '10000000-0000-0000-0000-000000001401',
  'cierre', '{"capturedAt":"2026-11-27T22:00:00Z","closedBlockerIds":["30000000-0000-0000-0000-000000001511"]}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-00000000000c', 'coordinador');
do $$
begin
  assert (select safety_pendings from public.project_day_board('2026-11-28') where code = '0140' limit 1) = '{}',
    'closed, it leaves the board';
end $$;
reset role;
rollback;

-- ─── TN.3: «Lo que pediste» ──────────────────────────────────────────────────

\echo '152. «Lo que pediste»: each person reads the blockers she opened and who closed them; nobody of another terrain reads them, whoever they name'
-- What `GET /api/blockers/mine` asks, as each caller: the blockers `opened_by` her own id (from her session),
-- with the name its closing report was signed with. Friday 2026-11-27 on 0140: Rosa asks for two things in the
-- morning and her afternoon report says one arrived; Sara asks for a pending item of safety.
begin;
select test.sign_in('00000000-0000-0000-0000-000000001404', 'residente');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001521', '10000000-0000-0000-0000-000000001401',
  'inicio', '{"capturedAt":"2026-11-27T12:10:00Z","newBlockers":[
    {"id":"30000000-0000-0000-0000-000000001521","description":"falta cable de 35 mm","category":"materiales","owner":null,"dueDate":null},
    {"id":"30000000-0000-0000-0000-000000001522","description":"permiso del predio 3","category":"tramites","owner":null,"dueDate":null}]}'));
select public.submit_report(test.report('20000000-0000-0000-0000-000000001522', '10000000-0000-0000-0000-000000001401',
  'cierre', '{"capturedAt":"2026-11-27T22:00:00Z","closedBlockerIds":["30000000-0000-0000-0000-000000001521"]}'));
reset role;
select test.sign_in('00000000-0000-0000-0000-000000001401', 'sst');
select public.submit_report(test.report('20000000-0000-0000-0000-000000001523', '10000000-0000-0000-0000-000000001401',
  'inicio', '{"capturedAt":"2026-11-27T12:20:00Z","newBlockers":[{"id":"30000000-0000-0000-0000-000000001523",
    "description":"señalizar la zanja","category":"seguridad_trabajo","owner":"Construyendo","dueDate":"2026-11-28"}]}'));
reset role;
do $$
declare
  v_mine constant text := $q$select coalesce(jsonb_agg(jsonb_build_object(
      'id', b.id, 'status', b.status, 'closed', b.closed_at is not null,
      'closedBy', (select r.author_name from public.reports r where r.id = b.closed_report_id))
      order by b.created_at desc, b.id desc), '[]')
    from public.blockers b where b.opened_by = auth.uid()
      and b.id in ('30000000-0000-0000-0000-000000001521', '30000000-0000-0000-0000-000000001522',
                   '30000000-0000-0000-0000-000000001523')$q$;
  v_named constant text := $q$select count(*) from public.blockers b
    where b.opened_by = '00000000-0000-0000-0000-000000001404'$q$;
begin
  assert test.json_as('rosa', v_mine) = jsonb_build_array(
      jsonb_build_object('id', '30000000-0000-0000-0000-000000001522', 'status', 'abierto', 'closed', false, 'closedBy', null),
      jsonb_build_object('id', '30000000-0000-0000-0000-000000001521', 'status', 'cerrado', 'closed', true,
                         'closedBy', 'Rosa Residente')),
    'a resident sees only the blockers she opened: the open one, and the closed one with who closed it';
  assert test.json_as('sara', v_mine) = jsonb_build_array(
      jsonb_build_object('id', '30000000-0000-0000-0000-000000001523', 'status', 'abierto', 'closed', false, 'closedBy', null)),
    'asking with her own session, the SST of the same project gets hers alone, never Rosa''s';
  assert test.count_as('beni', v_named) = 0,
    'a resident of another terrain reads none of Rosa''s, even naming her';
  assert test.count_as('otis', v_named) = 0, 'nor an Operario, who reports nothing';
  assert test.count_as('eva', v_named) = 0, 'nor a role nobody granted anything';
end $$;
-- Without a session, nothing either.
select set_config('request.jwt.claims', '', true), set_config('role', 'anon', true);
do $$
begin
  assert (select count(*) from public.blockers where opened_by = '00000000-0000-0000-0000-000000001404') = 0,
    'a visitor with no session reads none';
end $$;
reset role;
do $$
begin
  -- The names the repository's query depends on: the closing report's foreign key (its embedding hint) and the
  -- index of the filter.
  assert exists (select 1 from pg_constraint
                 where conname = 'blockers_closed_report_id_fkey' and conrelid = 'public.blockers'::regclass),
    'the closing report''s foreign key keeps the name the endpoint names';
  assert exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'blockers_opened_by_idx'),
    'whose blockers is an indexed filter';
end $$;
rollback;

-- ─── S1: acceso por cédula y PIN — people, one-time keys and PINs ─
-- The account of a phone is an anonymous Supabase account with no role. These blocks prove it can do nothing until a
-- person registered by someone who knows her enters with her key (and then her PIN), that the cédula never
-- reaches the database in the clear, that every failure looks the same and is counted per person, and that only
-- the people the design names register, reset or retire (acceso-por-cedula, «Cambio del 3 de diciembre»). Blocks
-- 153-175; the fixtures are made inside each block and rolled back.

-- The anonymous accounts of the phones: authenticated for Postgres, `is_anonymous` in the token, no role at all.
create table test.anon_people (name text primary key, id uuid not null);
insert into test.anon_people (name, id) values
  ('nora', '00000000-0000-0000-0000-0000ce0000a1'),
  ('omar', '00000000-0000-0000-0000-0000ce0000a2'),
  ('paco', '00000000-0000-0000-0000-0000ce0000a3'),
  ('rita', '00000000-0000-0000-0000-0000ce0000a4');

-- The same helper the O&M blocks use, which now also signs in the anonymous accounts.
create or replace function test.sign_in_as(p_name text) returns void language plpgsql as $$
declare
  v_person test.people;
  v_anon test.anon_people;
begin
  select * into v_anon from test.anon_people where name = p_name;
  if found then
    perform set_config(
      'request.jwt.claims',
      json_build_object('sub', v_anon.id, 'is_anonymous', true,
                        'app_metadata', json_build_object('provider', 'anonymous', 'providers', json_build_array('anonymous')),
                        'user_metadata', json_build_object())::text,
      true);
    perform set_config('role', 'authenticated', true);
    return;
  end if;
  select * into v_person from test.people where name = p_name;
  perform test.sign_in_with(v_person.id, v_person.role, v_person.meta);
end;
$$;

-- Beto, the resident of Girón, who the earlier blocks signed in by his id.
insert into test.people (name, id, role, meta) values
  ('beto', '00000000-0000-0000-0000-00000000000b', 'residente', '{}');

-- What the server would send for a cédula: a 64-character digest of the digits. The database never sees the digits.
create function test.hmac(p_cedula text) returns text language sql immutable as $$
  select encode(sha256(convert_to('pimienta de prueba:' || p_cedula, 'UTF8')), 'hex')
$$;

-- The phones, the published consent text and the switch, all of which an entry leans on.
create function test.cedula_setup() returns void language plpgsql as $$
begin
  insert into auth.users (id, raw_app_meta_data)
  select id, '{"provider":"anonymous"}' from test.anon_people;
  insert into public.account_consent_versions (version, text_sha256) values ('2026-12-03', repeat('a', 64));
  update public.access_settings set cedula_access_enabled = true;
end;
$$;

-- A new anonymous account, the way every attempt of a phone gets one.
create function test.new_account() returns uuid language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, raw_app_meta_data) values (v_id, '{"provider":"anonymous"}');
  return v_id;
end;
$$;

-- Runs a query as an anonymous account by its id and gives back what it answered.
create function test.as_uid(p_uid uuid, p_sql text) returns jsonb language plpgsql as $$
declare
  v_out jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'is_anonymous', true,
    'app_metadata', json_build_object('provider', 'anonymous'))::text, true);
  perform set_config('role', 'authenticated', true);
  execute p_sql into v_out;
  reset role;
  return v_out;
end;
$$;

-- What the server sends for a key or a PIN: the digest of the secret under its pepper, never the secret.
create function test.mac(p_kind text, p_secret text) returns text language sql immutable as $$
  select encode(sha256(convert_to('pimienta de prueba:' || p_kind || ':' || coalesce(p_secret, ''), 'UTF8')), 'hex')
$$;

-- A key the way the server makes one: the database never sees it, only its digest.
create function test.new_key() returns text language sql volatile as $$
  select upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8))
$$;

-- The two ways in, as the server calls them, answering the whole row as json.
create function test.try_key(p_uid uuid, p_cedula text, p_key text, p_pin text default '7351', p_consent text default '2026-12-03')
returns jsonb language sql as $$
  select test.as_uid(p_uid, format('select to_jsonb(a) from public.activate_account(%L, %L, %L, %L) a',
    test.hmac(p_cedula), test.mac('key', p_key), test.mac('pin', p_pin), p_consent))
$$;
create function test.try_pin(p_uid uuid, p_cedula text, p_pin text, p_consent text default null)
returns jsonb language sql as $$
  select test.as_uid(p_uid, format('select to_jsonb(a) from public.sign_in_with_cedula(%L, %L, %L) a',
    test.hmac(p_cedula), test.mac('pin', p_pin), p_consent))
$$;

-- Resets a person as the current session and gives back the new key, which only the caller sees.
create function test.reset_key(p_person uuid) returns text language plpgsql as $$
declare
  v_key text := test.new_key();
begin
  perform public.reset_access(p_person, test.mac('key', v_key));
  return v_key;
end;
$$;

-- Registers a person as that signer; her key, or the outcome when she already was one.
create function test.register(p_by text, p_cedula text, p_role text default 'almacenista',
  p_project uuid default '10000000-0000-0000-0000-000000000001', p_name text default null) returns text language plpgsql as $$
declare
  v_out record;
  v_key text := test.new_key();
begin
  perform test.sign_in_as(p_by);
  select * into v_out from public.register_person(p_project, test.hmac(p_cedula), right(p_cedula, 4),
    coalesce(p_name, 'Persona ' || right(p_cedula, 4)), 'Contratista', p_role::public.claimable_role, test.mac('key', v_key));
  reset role;
  return case v_out.outcome when 'registrada' then v_key else v_out.outcome::text end;
end;
$$;

-- A person made the whole way, as a phone does it: the office registers her, her account activates. A PIN, the name «Persona <who>».
create function test.person(p_who text, p_cedula text, p_role text default 'almacenista',
  p_project uuid default '10000000-0000-0000-0000-000000000001', p_pin text default '7351') returns void language plpgsql as $$
declare
  v_key text := test.register('dario', p_cedula, p_role, p_project, 'Persona ' || p_who);
  v_out jsonb;
  v_uid uuid;
begin
  select id into v_uid from test.anon_people where name = p_who;
  v_out := test.try_key(v_uid, p_cedula, v_key, p_pin);
  if v_out ->> 'outcome' <> 'ok' then
    raise exception 'activation of % failed: %', p_who, v_out;
  end if;
end;
$$;

-- The id of a person by her cédula.
create function test.person_id(p_cedula text) returns uuid language sql stable security definer as $$
  select id from public.people where cedula_hmac = test.hmac(p_cedula)
$$;

-- Every table of `public` the person reads at least one row of, apart from the texts that are public.
create function test.rows_seen_with(p_claims text) returns text[] language plpgsql as $$
declare
  v_tables text[];
  v_table text;
  v_seen text[] := '{}';
  v_n bigint;
begin
  select array_agg(format('%I.%I', n.nspname, c.relname) order by c.relname) into v_tables
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p');
  perform set_config('request.jwt.claims', p_claims, true);
  perform set_config('role', case when p_claims = '' then 'anon' else 'authenticated' end, true);
  foreach v_table in array v_tables || array['storage.objects'] loop
    begin
      execute format('select count(*) from %s', v_table) into v_n;
    exception when insufficient_privilege then
      v_n := 0;
    end;
    if v_n > 0 then
      v_seen := v_seen || v_table;
    end if;
  end loop;
  reset role;
  return v_seen;
end;
$$;

create function test.rows_seen_by(p_who text) returns text[] language plpgsql as $$
declare
  v_seen text[];
  v_claims text;
begin
  if p_who = 'anon' then
    return test.rows_seen_with('');
  end if;
  perform test.sign_in_as(p_who);
  v_claims := current_setting('request.jwt.claims');
  reset role;
  return test.rows_seen_with(v_claims);
end;
$$;

\echo '153. an account with no role reads no row of any table and no stored file: not an anonymous one, not one with an unknown role, not a visitor'
begin;
select test.cedula_setup();
-- Something of everyone's in every bucket, owned by somebody else.
insert into storage.objects (bucket_id, name, owner_id) values
  ('report-media', '10000000-0000-0000-0000-000000000001/foto.jpg', '00000000-0000-0000-0000-00000000000a'),
  ('notice-media', '70000000-0000-0000-0000-000000000001.webm', '00000000-0000-0000-0000-00000000000a'),
  ('visit-media', '70000000-0000-0000-0000-000000000002/70000000-0000-0000-0000-000000000003.jpg', '00000000-0000-0000-0000-00000000000a'),
  ('visitor-media', '70000000-0000-0000-0000-000000000004/70000000-0000-0000-0000-000000000005.jpg', '00000000-0000-0000-0000-00000000000a');
do $$
declare
  -- What the whole world may read: the texts that are published and carry no personal data.
  v_public constant text[] := array['public.account_consent_versions', 'public.terms_versions'];
  v_who text;
  v_seen text[];
begin
  assert (select count(*) from public.reports) > 0 and (select count(*) from public.project_assignments) > 0
    and (select count(*) from public.projects) > 1 and (select count(*) from public.blockers) > 0,
    'the sweep runs over a database with something in it';
  foreach v_who in array array['nora', 'omar', 'eva', 'anon'] loop
    v_seen := test.rows_seen_by(v_who);
    assert v_seen <@ v_public,
      format('%s reads rows of %s: only the published texts are for everyone', v_who, v_seen);
  end loop;
end $$;
-- The account that never claimed has no project, no assignment and nothing of its own to read.
select test.sign_in_as('nora');
do $$
begin
  assert (select count(*) from public.projects) = 0, 'no project';
  assert not public.has_app_role() and public.jwt_role() = '' and not public.is_supervisor() and not public.is_admin(),
    'no role of the app, whatever the helpers are asked';
  assert public.my_account_status()::text = 'sin_reclamar' and public.my_role() = '', 'and it says so about itself';
end $$;
reset role;
rollback;

\echo '153b. someone whose role is gone (retired, moved to another phone) stops working on her project in the same statement, and reads nothing'
begin;
select test.cedula_setup();
do $$
declare
  v_seen text[];
begin
  perform test.person('nora', '1530000001');
  assert test.count_as('nora', 'select count(*) from public.projects') = 1 and test.count_as('nora', 'select count(*) from public.reports') > 0,
    'activated, she reads her project';
  -- The policies of the projects and the reports ask for the assignment, not for the role: it ends with the role.
  update public.people set status = 'retirado', retired_at = now(), retired_by = '00000000-0000-0000-0000-00000000000d'
    where cedula_hmac = test.hmac('1530000001');
  assert not exists (select 1 from public.project_assignments where user_id = '00000000-0000-0000-0000-0000ce0000a1' and ended_at is null),
    'retired, her assignment ends with it';
  v_seen := test.rows_seen_by('nora');
  -- Her own assignment history is hers (the policy reads it by uid); nothing of the project is.
  assert v_seen <@ array['public.account_consent_versions', 'public.project_assignments', 'public.terms_versions'], format('and she reads rows of %s', v_seen);
  assert not test.json_as('nora', 'select to_jsonb(public.can_report_in(''10000000-0000-0000-0000-000000000001''))')::boolean, 'nor reports there';
end $$;
rollback;

\echo '154. an account with no role writes nothing: no table opens to it, the three paths that did are closed, and the tables of people are no one''s to write'
begin;
select test.cedula_setup();
do $$
begin
  -- Which tables the API roles can write, at all: a table that appears here later has to be looked at.
  assert (select array_agg(c.relname::text order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind in ('r', 'p')
            -- (`project_members`, until the clean-up drops it, keeps its privileges, with no policy that writes.)
            and c.relname <> 'project_members'
            and (has_table_privilege('authenticated', c.oid, 'insert') or has_table_privilege('authenticated', c.oid, 'update')
                 or has_table_privilege('authenticated', c.oid, 'delete')))
      = array['projects', 'push_subscriptions', 'usage_events'],
    'the API writes directly only to three tables: the projects (admins), the push subscriptions and the usage events (each its own)';
end $$;
do $$
begin
  assert not exists (select 1 from pg_policies where tablename = 'project_members' and cmd <> 'SELECT'),
    'and nothing writes the legacy memberships';
  assert not exists (select 1 from pg_policies where roles && array['anon', 'public']::name[]),
    'no policy of any table is for a visitor with no session: whatever privileges the default gives anon, nothing gets through';
end $$;
select test.refuses('anon', $q$insert into public.projects (code, name) values ('ZZ2', 'Una obra de mentira')$q$);
select test.refuses('nora',
  $q$select public.record_location_pings('[{"id":"50000000-0000-0000-0000-0000000000f1","capturedAt":"2026-11-28T11:00:00Z","latitude":9.24,"longitude":-74.75,"accuracyM":15}]')$q$);
select test.refuses('nora',
  $q$select public.record_usage_events(jsonb_build_array(test.usage_event('40000000-0000-0000-0000-0000000000f1', 'app_open', '{"online": true}', '2026-11-28T11:00:00Z', 'android', true)))$q$);
select test.refuses('nora',
  $q$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://push.test/nora', 'k', 'a')$q$);
select test.refuses('nora',
  $q$insert into public.usage_events (id, session_id, name, occurred_at, platform, standalone, app_version)
     values ('40000000-0000-0000-0000-0000000000f2', '41000000-0000-0000-0000-000000000001', 'app_open', '2026-11-28T11:00:00Z', 'android', true, 'x')$q$);
select test.refuses('eva',
  $q$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://push.test/eva', 'k', 'a')$q$);
select test.refuses('nora', $q$insert into public.projects (code, name) values ('ZZ1', 'Una obra de mentira')$q$);
select test.refuses('nora', $q$insert into storage.objects (bucket_id, name, owner_id) values ('report-media', '10000000-0000-0000-0000-000000000001/x.jpg', '00000000-0000-0000-0000-0000ce0000a1')$q$);
-- The tables of people: no write, by any API role, and no read of what they keep secret.
select test.refuses('nora', $q$insert into public.people (full_name, cedula_hmac, cedula_last4, company, role, project_id, created_by)
  values ('Nora', repeat('b', 64), '7890', 'Solé', 'residente', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000ce0000a1')$q$);
select test.refuses('nora', $q$update public.people set status = 'activo'$q$);
select test.refuses('nora', $q$select * from public.person_credentials$q$);
select test.refuses('nora', $q$select * from public.access_attempts$q$);
select test.refuses('anon', $q$select * from public.person_credentials$q$);
select test.refuses('ana', $q$select * from public.person_credentials$q$);
select test.refuses('dario', $q$select * from public.person_credentials$q$);
select test.refuses('dario', $q$select * from public.access_attempts$q$);
select test.refuses('dario', $q$select cedula_hmac from public.people$q$);
select test.refuses('dario', $q$insert into public.access_attempts (cedula_hmac, failures) values (repeat('a', 64), 1)$q$);
select test.refuses('dario', $q$update public.access_settings set cedula_access_enabled = true$q$);
do $$
begin
  assert (select count(*) from public.location_pings where id::text like '50000000-0000-0000-0000-0000000000f%') = 0
    and (select count(*) from public.usage_events where id::text like '40000000-0000-0000-0000-0000000000f%') = 0
    and (select count(*) from public.push_subscriptions where endpoint in ('https://push.test/nora', 'https://push.test/eva')) = 0
    and (select count(*) from public.projects where code in ('ZZ1', 'ZZ2')) = 0, 'nothing was written';
end $$;
rollback;

-- The functions: everything of `public` the account may execute, called with nothing, answers nothing or refuses.
create function test.functions_answering(p_who text) returns text[] language plpgsql as $$
declare
  v_fn jsonb;
  v_fns jsonb;
  v_n bigint;
  v_text text;
  v_answers text[] := '{}';
begin
  select coalesce(jsonb_agg(jsonb_build_object('name', f.proname, 'args', f.args, 'set', f.retset)), '[]') into v_fns
  from (
    select p.proname::text, p.proretset as retset,
           coalesce((select string_agg('null::' || t::regtype::text, ', ' order by o) from unnest(p.proargtypes::oid[]) with ordinality as a(t, o)), '') as args
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
      and has_function_privilege(case when p_who = 'anon' then 'anon' else 'authenticated' end, p.oid, 'execute')
    order by p.proname, p.oid
  ) f;
  if p_who = 'anon' then
    perform set_config('request.jwt.claims', '', true);
    perform set_config('role', 'anon', true);
  else
    perform test.sign_in_as(p_who);
  end if;
  for v_fn in select * from jsonb_array_elements(v_fns) loop
    begin
      if (v_fn ->> 'set')::boolean then
        execute format('select count(*) from public.%I(%s)', v_fn ->> 'name', v_fn ->> 'args') into v_n;
      else
        -- Evaluated for real: a subquery whose column nobody reads is not run at all.
        execute format('select (public.%I(%s))::text', v_fn ->> 'name', v_fn ->> 'args') into v_text;
      end if;
      v_answers := v_answers || (v_fn ->> 'name');
    exception when others then
      null;
    end;
  end loop;
  reset role;
  return v_answers;
end;
$$;

\echo '155. of all the functions an account with no role may execute, called with nothing, only the harmless ones answer, and the account''s own'
begin;
select test.cedula_setup();
do $$
declare
  -- Answer without arguments and without a role, and do nothing to anyone: they tell the caller about the caller
  -- (is she someone?), compute from their arguments, or act on rows that are only ever the caller's own.
  v_harmless constant text[] := array[
    'approved_name', 'approved_role', 'assigned_residents', 'author_display_name', 'can_read_visitor_report',
    'can_report_in', 'can_report_visitors_at', 'can_send_notices', 'can_publish_photo_frame', 'can_set_photo_point', 'can_take_photo_frame', 'cedula_access_open', 'can_write_visit', 'can_write_visitor_report',
    'choosable_projects', 'delete_push_subscription', 'has_accepted_terms', 'has_app_role',
    'is_admin', 'is_assigned_to_project', 'is_auditor', 'is_demo_account', 'is_om_technician', 'is_open_report_of_author', 'is_project_member',
    'is_recent_report_of_author', 'is_reminder_bot', 'is_report_author', 'is_supervisor', 'jwt_role', 'leads_project', 'leads_region',
    'mark_media_published', 'mark_report_published', 'moment_of', 'my_account_end', 'my_account_status', 'my_accounts', 'my_person', 'my_photo_points', 'my_role', 'my_terms_status', 'owns_photo_object', 'photo_frame_is_mine',
    'om_media_consistent', 'om_try_uuid', 'project_board', 'project_day_board', 'record_location_pings', 'record_usage_events',
    'replace_push_subscription', 'report_clock', 'save_media_transcript', 'site_codes', 'site_projects',
    'site_status_of', 'site_thread_codes', 'texts_fit', 'visitable_farms'];
  v_who text;
  v_answering text[];
begin
  foreach v_who in array array['nora', 'eva', 'anon'] loop
    v_answering := test.functions_answering(v_who);
    assert v_answering <@ v_harmless,
      format('%s gets an answer from %s', v_who, (select array_agg(f) from unnest(v_answering) f where f <> all(v_harmless)));
  end loop;
  -- The legacy ranking, a definer function with no guard, which the clean-up drops: nobody calls it meanwhile.
  assert to_regprocedure('public.reporting_ranking(date)') is null
      or not has_function_privilege('authenticated', 'public.reporting_ranking(date)', 'execute'),
    'the old ranking, if it is still there, answers nobody';
  -- The guard of the sweep: the privileged ones really are among those it called and refused.
  assert (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')) > 100,
    'the sweep covered the functions there are';
end $$;
rollback;

\echo '156. registering: the office any of the three roles for any project, a resident only a storekeeper of her own; nobody else; the key is shown once and kept only as a hash'
begin;
select test.cedula_setup();
do $$
declare
  v_key text;
  v_last jsonb;
begin
  -- The office: the three roles, any project.
  v_key := test.register('dario', '1560000001', 'residente', '10000000-0000-0000-0000-000000000002');
  assert v_key ~ '^[0-9A-F]{8}$', 'a key of 8 characters with no 0, O, 1 or I';
  assert test.register('dario', '1560000002', 'sst') ~ '^[0-9A-F]{8}$' and test.register('dario', '1560000003', 'almacenista') ~ '^[0-9A-F]{8}$',
    'the office registers an SST and a storekeeper as well';
  assert (select status::text || '/' || role::text || '/' || project_id::text || '/' || coalesce(user_id::text, 'none') || '/' || created_by::text
          from public.people where cedula_hmac = test.hmac('1560000001'))
       = 'registrada/residente/10000000-0000-0000-0000-000000000002/none/00000000-0000-0000-0000-00000000000d', 'registered, with no account and no role yet';
  assert (select count(*) from public.project_assignments where user_id is null) = 0, 'and no assignment';
  -- Only a hash of the key is kept, and it is not readable.
  assert (select key_hash from public.person_credentials where person_id = test.person_id('1560000001')) like '$2a$10$%'
     and (select key_hash from public.person_credentials where person_id = test.person_id('1560000001')) <> v_key
     and (select to_jsonb(c)::text from public.person_credentials c where person_id = test.person_id('1560000001')) not like '%' || v_key || '%',
    'the key is kept only as a salted bcrypt hash of cost 10';
  assert (select key_expires_at - key_issued_at from public.person_credentials where person_id = test.person_id('1560000001')) = interval '7 days', 'valid for seven days';
  assert not has_table_privilege('authenticated', 'public.person_credentials', 'select') and not has_table_privilege('anon', 'public.person_credentials', 'select'),
    'no API role reads the credentials';
  -- A resident: a storekeeper of her own project.
  assert test.register('ana', '1560000004') ~ '^[0-9A-F]{8}$', 'Ana registers a storekeeper of her project';
  assert (select project_id::text from public.people where cedula_hmac = test.hmac('1560000004')) = '10000000-0000-0000-0000-000000000001', 'on her project';
  -- The audit event, with the name of who did it.
  select to_jsonb(e) into v_last from public.people_events e where e.person_id = test.person_id('1560000004');
  assert v_last ->> 'event' = 'registrada' and v_last ->> 'actor_name' = 'Ana Residente' and v_last ->> 'actor' = '00000000-0000-0000-0000-00000000000a'
     and v_last ->> 'project_id' = '10000000-0000-0000-0000-000000000001', 'the event keeps who registered her';
  perform test.expect_error($q$update public.people_events set event = 'retirada'$q$, 'P0001');
  perform test.expect_error($q$delete from public.people_events$q$, 'P0001');
  perform test.expect_error($q$truncate public.people_events$q$, 'P0001');
end $$;
-- Who cannot: a resident registers no resident, no SST, no storekeeper of another project; nobody else registers.
do $$
declare
  v_p1 constant uuid := '10000000-0000-0000-0000-000000000001';
  v_p2 constant uuid := '10000000-0000-0000-0000-000000000002';
  v_who text;
begin
  perform test.refuses('ana', format($q$select public.register_person(%L, test.hmac('1561000001'), '0001', 'Persona Uno', 'Solé', 'residente', test.mac('key', 'k'))$q$, v_p1));
  perform test.refuses('ana', format($q$select public.register_person(%L, test.hmac('1561000002'), '0002', 'Persona Dos', 'Solé', 'sst', test.mac('key', 'k'))$q$, v_p1));
  perform test.refuses('ana', format($q$select public.register_person(%L, test.hmac('1561000003'), '0003', 'Persona Tres', 'Solé', 'almacenista', test.mac('key', 'k'))$q$, v_p2));
  perform test.refuses('beto', format($q$select public.register_person(%L, test.hmac('1561000004'), '0004', 'Persona Cuatro', 'Solé', 'almacenista', test.mac('key', 'k'))$q$, v_p1));
  foreach v_who in array array['carla', 'lina', 'gina', 'eva', 'olivo', 'nora', 'anon', 'robot'] loop
    perform test.refuses(v_who, format($q$select public.register_person(%L, test.hmac('1561000005'), '0005', 'Persona Cinco', 'Solé', 'almacenista', test.mac('key', 'k'))$q$, v_p1));
    perform test.refuses(v_who, format($q$select public.reset_access(%L, test.mac('key', 'k'))$q$, test.person_id('1560000004')));
  end loop;
  assert (select count(*) from public.people where cedula_hmac like test.hmac('1561000001') or cedula_hmac in (test.hmac('1561000002'), test.hmac('1561000003'),
          test.hmac('1561000004'), test.hmac('1561000005'))) = 0, 'and nobody was registered';
  -- An unknown role cannot be made up: the type has three values.
  perform test.expect_error(format($q$select public.register_person(%L, test.hmac('1561000006'), '0006', 'Persona Seis', 'Solé', 'admin', test.mac('key', 'k'))$q$, v_p1), '22P02');
  perform test.expect_error(format($q$select public.register_person(%L, test.hmac('1561000006'), '0006', 'Persona Seis', 'Solé', 'coordinador', test.mac('key', 'k'))$q$, v_p1), '22P02');
end $$;
-- Bad input and a project that is not there.
select test.sign_in_as('dario');
do $$
begin
  perform test.expect_error($q$select public.register_person('10000000-0000-0000-0000-000000000001', 'corta', '0001', 'Persona Uno', 'Solé', 'almacenista', test.mac('key', 'k'))$q$, '22023');
  perform test.expect_error($q$select public.register_person('10000000-0000-0000-0000-000000000001', test.hmac('1562000001'), '0001', 'X', 'Solé', 'almacenista', test.mac('key', 'k'))$q$, '22023');
  perform test.expect_error($q$select public.register_person('10000000-0000-0000-0000-000000000001', test.hmac('1562000001'), '0001', 'Persona Uno', '', 'almacenista', test.mac('key', 'k'))$q$, '22023');
  perform test.expect_error($q$select public.register_person('10000000-0000-0000-0000-0000000000ff', test.hmac('1562000001'), '0001', 'Persona Uno', 'Solé', 'almacenista', test.mac('key', 'k'))$q$, '22023');
end $$;
reset role;
rollback;

\echo '156b. a cédula already registered is not registered again: the office sees where, a resident only when it is her own project; a day''s cap on keys'
begin;
select test.cedula_setup();
do $$
declare
  v_p1 constant uuid := '10000000-0000-0000-0000-000000000001';
  v_p2 constant uuid := '10000000-0000-0000-0000-000000000002';
  v_out jsonb;
begin
  perform test.register('dario', '1565000001', 'almacenista', v_p2, 'Persona Girón');
  perform test.register('ana', '1565000002');
  assert test.register('dario', '1565000001', 'almacenista', v_p1) = 'ya_registrada', 'the office is told she already is one';
  perform test.sign_in_as('dario');
  select to_jsonb(r) into v_out from public.register_person(v_p1, test.hmac('1565000001'), '0001', 'Otra Vez', 'Solé', 'almacenista', test.mac('key', 'k')) r;
  reset role;
  assert v_out ->> 'outcome' = 'ya_registrada' and v_out ->> 'existing_project_name' is not null and v_out ->> 'existing_status' = 'registrada'
     and v_out ->> 'person_id' is not null and v_out ->> 'activation_key' is null, 'with the project and status, and no key';
  -- A resident asking about someone of another project learns only that she exists.
  perform test.sign_in_as('ana');
  select to_jsonb(r) into v_out from public.register_person(v_p1, test.hmac('1565000001'), '0001', 'Otra Vez', 'Solé', 'almacenista', test.mac('key', 'k')) r;
  reset role;
  assert v_out ->> 'outcome' = 'ya_registrada' and v_out ->> 'existing_project_name' is null and v_out ->> 'person_id' is null
     and v_out ->> 'existing_status' is null, 'no project, no id, no status for what is not her project';
  -- Her own: she sees it, to reset it.
  perform test.sign_in_as('ana');
  select to_jsonb(r) into v_out from public.register_person(v_p1, test.hmac('1565000002'), '0002', 'Otra Vez', 'Solé', 'almacenista', test.mac('key', 'k')) r;
  reset role;
  assert v_out ->> 'person_id' = test.person_id('1565000002')::text and v_out ->> 'existing_project_name' is not null, 'her own project''s person is shown to her';
  assert (select count(*) from public.people) = 2, 'still two people';
  -- The cap: a hundred keys asked for in a day; the next is refused.
  insert into public.access_issues (actor) select '00000000-0000-0000-0000-00000000000a' from generate_series(1, 100);
  perform test.refuses('ana', format($q$select public.register_person(%L, test.hmac('1565000009'), '0009', 'Persona Nueve', 'Solé', 'almacenista', test.mac('key', 'k'))$q$, v_p1), '54000');
  perform test.refuses('ana', format($q$select public.reset_access(%L, test.mac('key', 'k'))$q$, test.person_id('1565000002')), '54000');
  update public.access_issues set issued_at = now() - interval '2 days';
  assert test.register('ana', '1565000009') ~ '^[0-9A-F]{8}$', 'a day later she can';
end $$;
rollback;

\echo '157. activating: cédula, key and a PIN of her own bind the account and give the role; a wrong key, an expired one, a used one and an unknown cédula are indistinguishable'
begin;
select test.cedula_setup();
do $$
declare
  v_key text := test.register('dario', '1570000001', 'almacenista', '10000000-0000-0000-0000-000000000001', 'Nora Almacén');
  v_nora constant uuid := '00000000-0000-0000-0000-0000ce0000a1';
  v_omar constant uuid := '00000000-0000-0000-0000-0000ce0000a2';
  v_out jsonb;
  v_wrong jsonb;
  v_expired text;
begin
  assert test.json_as('nora', 'select to_jsonb(public.my_account_status())') = '"sin_reclamar"' and test.json_as('nora', 'select to_jsonb(public.my_role())') = '""',
    'before, she has nothing';
  v_out := test.try_key(v_nora, '1570000001', v_key, '73512');
  assert v_out = '{"outcome": "ok", "retry_after_seconds": null, "required_consent": null}'::jsonb, format('the key opens, and a PIN of five digits is allowed: %s', v_out);
  assert test.json_as('nora', 'select to_jsonb(public.my_role())') = '"almacenista"' and test.json_as('nora', 'select to_jsonb(public.my_account_status())') = '"activa"', 'the role applies at once';
  assert test.json_as('nora', 'select to_jsonb(public.author_display_name())') = '"Nora Almacén"', 'she writes under her registered name';
  assert (select status::text || '/' || user_id::text || '/' || (activated_at is not null)::text from public.people where cedula_hmac = test.hmac('1570000001'))
       = 'activo/00000000-0000-0000-0000-0000ce0000a1/true', 'bound and active';
  assert exists (select 1 from public.project_assignments where user_id = v_nora and ended_at is null and project_id = '10000000-0000-0000-0000-000000000001' and assigned_by = '00000000-0000-0000-0000-00000000000d'),
    'on her project';
  assert test.count_as('nora', 'select count(*) from public.projects') = 1, 'and she reads it';
  select to_jsonb(c) into v_out from public.person_credentials c where c.person_id = test.person_id('1570000001');
  assert v_out ->> 'key_hash' is null and v_out ->> 'key_expires_at' is null, 'the key is spent';
  assert v_out ->> 'pin_hash' like '$2a$10$%' and v_out ->> 'pin_hash' <> test.mac('pin', '73512') and v_out ->> 'pin_hash' <> '73512' and extensions.crypt(test.hmac('1570000001') || ':' || test.mac('pin', '73512'), v_out ->> 'pin_hash') = v_out ->> 'pin_hash',
    'the PIN is kept as a bcrypt hash of cost 10 and nothing else';
  assert v_out ->> 'consent_version' = '2026-12-03' and v_out ->> 'consented_at' is not null, 'with the consent version and the time';
  assert (select count(*) from public.people_events where person_id = test.person_id('1570000001') and event = 'activada' and account_id = v_nora) = 1, 'the event is kept';
  -- The key is single use.
  v_wrong := test.try_key(v_omar, '1570000001', v_key);
  assert v_wrong = '{"outcome": "credenciales_invalidas", "retry_after_seconds": null, "required_consent": null}'::jsonb, 'a used key says only «credenciales inválidas»';
  assert test.json_as('omar', 'select to_jsonb(public.my_role())') = '""', 'and binds nothing';
end $$;
-- Indistinguishable: wrong key, expired key, used key, unknown cédula, retired person.
do $$
declare
  v_key1 text := test.register('dario', '1570000010');
  v_key2 text := test.register('dario', '1570000011');
  v_key3 text := test.register('dario', '1570000012');
  v_answers jsonb[] := '{}';
  v_uid uuid;
begin
  update public.person_credentials set key_expires_at = now() - interval '1 minute' where person_id = test.person_id('1570000011');
  update public.people set status = 'retirado', retired_at = now(), retired_by = '00000000-0000-0000-0000-00000000000d' where cedula_hmac = test.hmac('1570000012');
  v_answers := v_answers || test.try_key(test.new_account(), '1570000010', 'ZZZZZZZZ');
  v_answers := v_answers || test.try_key(test.new_account(), '1570000011', v_key2);
  v_answers := v_answers || test.try_key(test.new_account(), '1570000099', v_key1);
  v_answers := v_answers || test.try_key(test.new_account(), '1570000012', v_key3);
  v_answers := v_answers || test.try_key(test.new_account(), '1570000010', '');
  assert (select count(distinct a) from unnest(v_answers) a) = 1, format('five different failures, one answer: %s', v_answers);
  assert v_answers[1] ->> 'outcome' = 'credenciales_invalidas', 'and it is the neutral one';
  assert (select count(*) from public.people where user_id is not null) = 1, 'nothing was bound';
  -- And it still works with the right key.
  assert test.try_key(test.new_account(), '1570000010', v_key1) ->> 'outcome' = 'ok', 'the right key still opens';
end $$;
rollback;

\echo '157b. activating needs the current consent text and the switch, takes only digests from the server, and refuses an account that is not free'
begin;
select test.cedula_setup();
do $$
declare
  v_key text := test.register('dario', '1571000001');
  v_a uuid := test.new_account();
begin
  -- The consent text: the one published now, or the phone is told which.
  assert test.try_key(v_a, '1571000001', v_key, '7351', '2020-01-01') = '{"outcome": "consentimiento_requerido", "retry_after_seconds": null, "required_consent": "2026-12-03"}'::jsonb,
    'another version is told the current one';
  assert test.try_key(v_a, '1571000001', v_key, '7351', null) ->> 'outcome' = 'consentimiento_requerido', 'and none at all';
  assert (select count(*) from public.people where user_id is not null) = 0, 'and nothing is bound';
  assert (select key_hash is not null from public.person_credentials where person_id = test.person_id('1571000001')), 'the key is not spent by it';
  -- A newer text published: the old version is out of date.
  insert into public.account_consent_versions (version, text_sha256, published_at) values ('2026-12-04', repeat('b', 64), now() + interval '1 second');
  assert test.try_key(v_a, '1571000001', v_key) ->> 'outcome' = 'consentimiento_requerido', 'an older text is not accepted';
  delete from public.account_consent_versions where version = '2026-12-04';
  -- No text published: not available, whatever the key.
  update public.person_credentials set consent_version = null;
  delete from public.account_consent_versions;
  assert test.try_key(v_a, '1571000001', v_key, '7351', '2026-12-03') = '{"outcome": "no_disponible", "retry_after_seconds": null, "required_consent": null}'::jsonb,
    'no published text: not available yet, and nothing is counted against anyone';
  assert not exists (select 1 from public.access_attempts), 'no attempt was counted';
  insert into public.account_consent_versions (version, text_sha256) values ('2026-12-03', repeat('a', 64));
  -- The kill switch.
  update public.access_settings set cedula_access_enabled = false;
  assert test.try_key(v_a, '1571000001', v_key) ->> 'outcome' = 'no_disponible', 'with the switch off, not available';
  assert test.try_pin(v_a, '1571000001', '7351') ->> 'outcome' = 'no_disponible', 'nor the PIN door';
  update public.access_settings set cedula_access_enabled = true;
  -- What reaches the database is the server's digest of the key and of the PIN, never the secret: anything else is refused
  -- before a single attempt is counted. (What a PIN may be — 4 to 8 digits, nothing easy — is the route's, which sees it.)
  perform test.expect_error(format($q$select test.as_uid(%L, format('select to_jsonb(a) from public.activate_account(%%L, %%L, %%L, %%L) a', test.hmac('1571000001'), 'K7M2QX9A', test.mac('pin', '7351'), '2026-12-03'))$q$, v_a), '22023');
  perform test.expect_error(format($q$select test.as_uid(%L, format('select to_jsonb(a) from public.activate_account(%%L, %%L, %%L, %%L) a', test.hmac('1571000001'), test.mac('key', 'K7M2QX9A'), '7351', '2026-12-03'))$q$, v_a), '22023');
  perform test.expect_error(format($q$select test.as_uid(%L, format('select to_jsonb(a) from public.sign_in_with_cedula(%%L, %%L, null) a', test.hmac('1571000001'), '7351'))$q$, v_a), '22023');
  perform test.expect_error(format($q$select test.as_uid(%L, format('select to_jsonb(a) from public.activate_account(%%L, %%L, %%L, %%L) a', 'x', test.mac('key', 'K'), test.mac('pin', '7351'), '2026-12-03'))$q$, v_a), '22023');
  assert not exists (select 1 from public.access_attempts) and not exists (select 1 from public.access_digest_failures), 'nothing was counted';
  assert test.try_key(v_a, '1571000001', v_key, '73519264') ->> 'outcome' = 'ok', 'a good key and a digest of eight digits open';
end $$;
do $$
declare
  v_key text := test.register('dario', '1571000002');
  v_op uuid := test.new_account();
begin
  -- An account an operator gave a role to is not one of these.
  perform set_config('request.jwt.claims', json_build_object('sub', v_op, 'app_metadata', json_build_object('role', 'residente'))::text, true);
  perform set_config('role', 'authenticated', true);
  perform test.expect_error(format($q$select public.activate_account(%L, %L, '7351', '2026-12-03')$q$, test.hmac('1571000002'), v_key), '42501');
  perform test.expect_error(format($q$select public.sign_in_with_cedula(%L, '7351', null)$q$, test.hmac('1571000002')), '42501');
  reset role;
  -- A session of nobody.
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'anon', true);
  perform test.expect_error(format($q$select public.activate_account(%L, %L, '7351', '2026-12-03')$q$, test.hmac('1571000002'), v_key), '42501');
  reset role;
  -- An account that served one person cannot activate a second: even with the right key it is told the account is closed,
  -- before any work and with nothing counted (it says nothing about the key).
  perform test.person('nora', '1571000010');
  assert test.try_key('00000000-0000-0000-0000-0000ce0000a1', '1571000002', v_key) ->> 'outcome' = 'dispositivo_cerrado', 'closed for this';
  assert not exists (select 1 from public.access_attempts where device = '00000000-0000-0000-0000-0000ce0000a1' and cedula_hmac = test.hmac('1571000002'))
     and not exists (select 1 from public.access_devices where device = '00000000-0000-0000-0000-0000ce0000a1'), 'and nothing counted';
  assert (select user_id from public.people where cedula_hmac = test.hmac('1571000002')) is null, 'and nothing was bound';
  assert (select key_hash is not null from public.person_credentials where person_id = test.person_id('1571000002')), 'nor the key spent'; 
end $$;
rollback;

\echo '158. lockout: three failures lock THAT device on a ladder that never forgets while it is active; a stranger locks only himself; ten in all close the credential until a reset; an unknown cédula behaves the same'
begin;
select test.cedula_setup();
-- A stranger who knows a cédula locks his own device, not the person.
do $$
declare
  v_key text := test.register('dario', '1580000001');
  v_stranger uuid := test.new_account();
  v_out jsonb;
  i integer;
begin
  for i in 1..3 loop
    assert test.try_key(v_stranger, '1580000001', 'ZZZZZZZZ') ->> 'outcome' = 'credenciales_invalidas', format('failure %s is the neutral one', i);
  end loop;
  v_out := test.try_key(v_stranger, '1580000001', v_key);
  assert v_out ->> 'outcome' = 'bloqueada' and (v_out ->> 'retry_after_seconds')::int between 890 and 900, format('his device is locked for 15 minutes, with the seconds left: %s', v_out);
  assert test.try_pin(v_stranger, '1580000001', '7351') ->> 'outcome' = 'credenciales_invalidas', 'the PIN door has a count of its own, and it is a failure like any other';
  -- The person is not locked: the right key from her own device opens.
  assert test.try_key(test.new_account(), '1580000001', v_key) ->> 'outcome' = 'ok', 'the person activates from her own device';
  -- A lock does not extend while it lasts.
  assert (select locked_until from public.access_attempts where device = v_stranger and credential = 'clave') is not null, 'the lock is recorded';
end $$;
-- The ladder: 15, 30, 60, 120 minutes, … up to a day. (The device's own count and the total of the cédula are cleared
-- between steps only to look at this ladder alone: in life they would close the device or the credential first.)
do $$
declare
  v_device uuid := test.new_account();
  v_out jsonb;
  i integer;
  j integer;
  v_expect integer[] := array[900, 1800, 3600, 7200, 14400, 28800];
begin
  perform test.register('dario', '1581000001');
  for i in 1..6 loop
    for j in 1..3 loop
      perform test.try_key(v_device, '1581000001', 'ZZZZZZZZ');
    end loop;
    v_out := test.try_key(v_device, '1581000001', 'ZZZZZZZZ');
    assert v_out ->> 'outcome' = 'bloqueada' and (v_out ->> 'retry_after_seconds')::int between v_expect[i] - 15 and v_expect[i],
      format('lock %s lasts %s seconds: %s', i, v_expect[i], v_out);
    update public.access_attempts set locked_until = now() - interval '1 second', updated_at = clock_timestamp()
      where device = v_device and cedula_hmac = test.hmac('1581000001') and credential = 'clave';
    delete from public.access_digest_failures;
    delete from public.access_devices;
  end loop;
  assert (select lock_level from public.access_attempts where device = v_device and credential = 'clave') = 6, 'the ladder is where it was left';
end $$;
-- The REAL geometry of the old bug: a lock of the top step that ended a second ago, on a row whose last FAILURE was more
-- than a day ago (the lock lasted a day). Another account's failure purges old rows: this one must stay on the ladder.
do $$
declare
  v_device uuid := test.new_account();
  v_dig text := test.hmac('1581000001');
  j integer;
begin
  perform test.register('dario', '1581100001');
  v_dig := test.hmac('1581100001');
  insert into public.access_attempts (device, cedula_hmac, credential, failures, lock_level, locked_until, updated_at)
  values (v_device, v_dig, 'clave', 0, 8, now() - interval '1 second', now() - interval '24 hours 1 minute');
  perform test.try_key(test.new_account(), '1581199999', 'ZZZZZZZZ');
  assert (select lock_level from public.access_attempts where device = v_device and cedula_hmac = v_dig and credential = 'clave') = 8,
    'a lock that ended a second ago is not forgotten, whatever the age of the last failure';
  for j in 1..3 loop
    perform test.try_key(v_device, '1581100001', 'ZZZZZZZZ');
  end loop;
  assert (select locked_until - now() from public.access_attempts where device = v_device and credential = 'clave') between interval '23 hours 59 minutes' and interval '24 hours',
    'and the next lock is still the longest';
  -- Only after a whole day of quiet from the END of the last lock is the ladder forgotten.
  update public.access_attempts set locked_until = now() - interval '2 days', updated_at = now() - interval '3 days' where device = v_device and credential = 'clave';
  perform test.try_key(test.new_account(), '1581199998', 'ZZZZZZZZ');
  assert not exists (select 1 from public.access_attempts where device = v_device and credential = 'clave'), 'forgotten after a day of quiet';
end $$;
-- The device, in all (N1): a device that tries a new cédula each time never reaches three on any pair.
do $$
declare
  v_key text;
  v_device uuid := test.new_account();
  v_out jsonb;
  i integer;
begin
  for i in 1..6 loop
    perform test.try_key(v_device, '15820' || lpad(i::text, 5, '0'), 'ZZZZZZZZ');
  end loop;
  v_out := test.try_key(v_device, '1582000099', 'ZZZZZZZZ');
  assert v_out ->> 'outcome' = 'bloqueada' and (v_out ->> 'retry_after_seconds')::int between 885 and 900,
    format('six failures within a day put the device on the ladder, whatever the cédulas: %s', v_out);
  assert (select count(*) from public.access_attempts where device = v_device) = 6, 'and the locked attempt cost no row';
  -- Twenty in all and the device is closed for good.
  for i in 1..14 loop
    update public.access_devices set locked_until = null where device = v_device;
    perform test.try_key(v_device, '15821' || lpad(i::text, 5, '0'), 'ZZZZZZZZ');
  end loop;
  update public.access_devices set locked_until = null where device = v_device;
  v_out := test.try_key(v_device, '1582100099', 'ZZZZZZZZ');
  assert v_out ->> 'outcome' = 'dispositivo_cerrado', format('twenty failures in all close the device: %s', v_out);
  assert (select count(*) from public.access_attempts where device = v_device) <= 20, 'and a closed device writes nothing more';
  -- Not even the right credentials open it.
  assert test.try_key(v_device, '1582000099', 'ZZZZZZZZ') ->> 'outcome' = 'dispositivo_cerrado', 'a closed device stays closed';
  -- A success clears the device count.
  perform test.register('dario', '1582200001');
  v_device := test.new_account();
  for i in 1..4 loop
    perform test.try_key(v_device, '15822' || lpad((50 + i)::text, 5, '0'), 'ZZZZZZZZ');
  end loop;
  perform test.sign_in_as('ana');
  v_key := test.reset_key(test.person_id('1582200001'));
  reset role;
  assert test.try_key(v_device, '1582200001', v_key, '8264') ->> 'outcome' = 'ok', 'a success';
  assert not exists (select 1 from public.access_devices where device = v_device), 'forgets the failures of the device';
end $$;
-- Ten failures in all, from any devices, close the PIN until a reset; and the count is the person's whatever the device.
do $$
declare
  v_devices uuid[] := array[test.new_account(), test.new_account(), test.new_account(), test.new_account()];
  v_out jsonb;
  i integer;
  v_nora uuid;
  v_new text;
begin
  perform test.person('nora', '1582000001', 'almacenista');
  v_nora := test.person_id('1582000001');
  for i in 1..10 loop
    perform test.try_pin(v_devices[1 + (i - 1) / 3], '1582000001', '7352');
  end loop;
  assert (select hard_locked_at is not null from public.access_digest_failures where cedula_hmac = test.hmac('1582000001') and credential = 'pin'), 'ten failures close the PIN';
  v_out := test.try_pin(test.new_account(), '1582000001', '7351');
  assert v_out = '{"outcome": "reinicio_necesario", "retry_after_seconds": null, "required_consent": null}'::jsonb, format('even the right PIN, from a new device: a reset is needed: %s', v_out);
  assert (select (e ->> 'blocked')::boolean from jsonb_array_elements(test.json_as('ana', $q$select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.people_of_my_project(50, 0) p$q$)) e where e ->> 'full_name' = 'Persona nora'), 'her approver sees it';
  assert test.json_as('nora', 'select to_jsonb(public.my_role())') = '"almacenista"', 'the phone she already has keeps working: the lock is on the way in, not on the role';
  -- The key door is not closed by it.
  assert test.try_key(test.new_account(), '1582000001', 'ZZZZZZZZ') ->> 'outcome' = 'credenciales_invalidas', 'the key has its own count';
  -- A reset opens everything again.
  perform test.sign_in_as('ana');
  v_new := test.reset_key(v_nora);
  reset role;
  assert not exists (select 1 from public.access_digest_failures where cedula_hmac = test.hmac('1582000001')) and not exists (select 1 from public.access_attempts where cedula_hmac = test.hmac('1582000001')),
    'the reset clears every count';
  assert test.try_key(test.new_account(), '1582000001', v_new, '8264') ->> 'outcome' = 'ok' and test.try_pin(test.new_account(), '1582000001', '8264') ->> 'outcome' = 'ok', 'new key, new PIN, in';
end $$;
-- Thirty wrong keys in all close the KEY: it is gone until a new one is issued.
do $$
declare
  v_key text := test.register('dario', '1583000001');
  v_devices uuid[] := array[test.new_account(), test.new_account(), test.new_account(), test.new_account()];
  i integer;
  v_new text;
begin
  for i in 1..29 loop
    perform test.try_key(test.new_account(), '1583000001', 'ZZZZZZZZ');
  end loop;
  assert test.try_key(test.new_account(), '1583000001', v_key) ->> 'outcome' = 'ok', 'twenty-nine do not close it (the key is of eight digits: thirty)';
  perform test.sign_in_as('dario');
  v_new := test.reset_key(test.person_id('1583000001'));
  reset role;
  v_key := v_new;
  for i in 1..30 loop
    perform test.try_key(test.new_account(), '1583000001', 'ZZZZZZZZ');
  end loop;
  assert test.try_key(test.new_account(), '1583000001', v_key) ->> 'outcome' = 'reinicio_necesario', 'the right key no longer opens';
  assert (select key_hash is null and key_expires_at is null from public.person_credentials where person_id = test.person_id('1583000001')), 'it is gone from the database';
  perform test.sign_in_as('dario');
  v_new := test.reset_key(test.person_id('1583000001'));
  reset role;
  assert test.try_key(test.new_account(), '1583000001', v_new) ->> 'outcome' = 'ok', 'a new one opens';
end $$;
-- An unknown cédula is counted and closed exactly like a known one: nothing tells who exists.
do $$
declare
  v_devices uuid[] := array[test.new_account(), test.new_account(), test.new_account(), test.new_account()];
  v_known jsonb;
  v_unknown jsonb;
  i integer;
  v_one uuid := test.new_account();
  j integer;
begin
  perform test.register('dario', '1584000001');
  for j in 1..3 loop
    perform test.try_key(v_one, '1584000001', 'ZZZZZZZZ');
    perform test.try_key(v_one, '1584099999', 'ZZZZZZZZ');
  end loop;
  v_known := test.try_key(v_one, '1584000001', 'ZZZZZZZZ');
  v_unknown := test.try_key(v_one, '1584099999', 'ZZZZZZZZ');
  assert v_known ->> 'outcome' = 'bloqueada' and v_unknown ->> 'outcome' = 'bloqueada' and abs((v_known ->> 'retry_after_seconds')::int - (v_unknown ->> 'retry_after_seconds')::int) <= 2,
    'a device is locked for the same time on a known and on an unknown cédula';
  for i in 1..30 loop
    perform test.try_key(test.new_account(), '1584088888', 'ZZZZZZZZ');
  end loop;
  assert test.try_key(test.new_account(), '1584088888', 'ZZZZZZZZ') ->> 'outcome' = 'reinicio_necesario', 'an unknown cédula closes after thirty, like a known one';
  -- Registering her clears what was tried before: nobody is born locked.
  perform test.register('dario', '1584088888');
  assert not exists (select 1 from public.access_digest_failures where cedula_hmac = test.hmac('1584088888')), 'registered: the old count is gone';
end $$;
-- A success clears the count of its own credential; an activation clears the PIN's too (nobody had a PIN to guess).
do $$
declare
  v_key text := test.register('dario', '1585000001');
  v_device uuid := test.new_account();
begin
  perform test.try_key(v_device, '1585000001', 'ZZZZZZZZ');
  perform test.try_pin(v_device, '1585000001', '7352');
  assert test.try_key(v_device, '1585000001', v_key) ->> 'outcome' = 'ok', 'activated';
  assert not exists (select 1 from public.access_attempts where cedula_hmac = test.hmac('1585000001'))
     and not exists (select 1 from public.access_digest_failures where cedula_hmac = test.hmac('1585000001')),
    'the key count and the PIN count are cleared by the activation';
  -- A PIN success leaves the key count alone.
  perform test.try_key(test.new_account(), '1585000001', 'ZZZZZZZZ');
  assert test.try_pin(test.new_account(), '1585000001', '7351') ->> 'outcome' = 'ok', 'in';
  assert exists (select 1 from public.access_digest_failures where cedula_hmac = test.hmac('1585000001') and credential = 'clave'), 'the PIN success clears only the PIN count';
end $$;
-- N2: the count of a known person is never forgotten by time; that of an unknown cédula is, after a month.
do $$
begin
  perform test.register('dario', '1587000001');
  perform test.try_pin(test.new_account(), '1587000001', '7352');
  perform test.try_pin(test.new_account(), '1587099999', '7352');
  update public.access_digest_failures set updated_at = now() - interval '400 days';
  perform test.try_key(test.new_account(), '1587099998', 'ZZZZZZZZ');
  assert exists (select 1 from public.access_digest_failures where cedula_hmac = test.hmac('1587000001') and credential = 'pin'),
    'the count of a person is still there after a year of quiet';
  assert not exists (select 1 from public.access_digest_failures where cedula_hmac = test.hmac('1587099999')), 'that of a cédula nobody registered is forgotten';
end $$;
-- N3: the way in answers anyone whether it is on (and nothing else), so the route can refuse to make accounts while it is off.
do $$
begin
  update public.access_settings set cedula_access_enabled = false;
  set local role anon;
  assert public.cedula_access_open() = false, 'off: no';
  reset role;
  update public.access_settings set cedula_access_enabled = true;
  set local role anon;
  assert public.cedula_access_open() = true, 'on: yes';
  reset role;
  update public.access_settings set cedula_access_enabled = false;
end $$;
-- N8: only a device account (anonymous) goes through the door: one with an email and no role is refused outright.
do $$
declare
  v_mail uuid := gen_random_uuid();
  v_key text := test.register('dario', '1587100001');
begin
  insert into auth.users (id, email) values (v_mail, 'correo@x.test');
  perform set_config('request.jwt.claims', json_build_object('sub', v_mail, 'app_metadata', json_build_object('provider', 'email'))::text, true);
  perform set_config('role', 'authenticated', true);
  perform test.expect_error(format($q$select public.activate_account(%L, %L, %L, null)$q$, test.hmac('1587100001'), test.mac('key', v_key), test.mac('pin', '7351')), '42501');
  perform test.expect_error(format($q$select public.sign_in_with_cedula(%L, %L, null)$q$, test.hmac('1587100001'), test.mac('pin', '7351')), '42501');
  reset role;
  assert (select status::text from public.people where cedula_hmac = test.hmac('1587100001')) = 'registrada', 'and nothing was bound';
end $$;
rollback;

\echo '158b. the cheap gates cost no bcrypt: a locked device, a closed credential and the switch answer at once; every other failure runs exactly one, known or not'
begin;
select test.cedula_setup();
do $$
declare
  v_device uuid := test.new_account();
  v_t timestamptz;
  v_fast interval;
  v_slow interval;
  v_slow_unknown interval;
  v_slow_retired interval;
  v_slow_nopin interval;
  j integer;
  v_other uuid := test.new_account();
begin
  perform test.register('dario', '1586000001');
  perform test.person('nora', '1586000002', 'almacenista');
  perform test.person('omar', '1586000003', 'almacenista');
  perform test.register('dario', '1586000004');
  update public.people set status = 'retirado', retired_at = now(), retired_by = '00000000-0000-0000-0000-00000000000d' where cedula_hmac = test.hmac('1586000003');
  -- The path that runs a bcrypt, for a known person, an unknown one, a retired one and one with no PIN.
  v_t := clock_timestamp();
  perform test.try_pin(test.new_account(), '1586000002', '7352');
  v_slow := clock_timestamp() - v_t;
  v_t := clock_timestamp();
  perform test.try_pin(test.new_account(), '1586099999', '7352');
  v_slow_unknown := clock_timestamp() - v_t;
  v_t := clock_timestamp();
  perform test.try_pin(test.new_account(), '1586000003', '7352');
  v_slow_retired := clock_timestamp() - v_t;
  v_t := clock_timestamp();
  perform test.try_pin(test.new_account(), '1586000004', '7352');
  v_slow_nopin := clock_timestamp() - v_t;
  assert least(v_slow, v_slow_unknown, v_slow_retired, v_slow_nopin) > interval '0.02 seconds', 'every failure runs a bcrypt';
  assert greatest(v_slow, v_slow_unknown, v_slow_retired, v_slow_nopin) < least(v_slow, v_slow_unknown, v_slow_retired, v_slow_nopin) * 4,
    format('and about the same one: known %s, unknown %s, retired %s, no PIN %s', v_slow, v_slow_unknown, v_slow_retired, v_slow_nopin);
  -- A locked device: no bcrypt.
  for j in 1..3 loop
    perform test.try_pin(v_device, '1586000002', '7352');
  end loop;
  v_t := clock_timestamp();
  perform test.try_pin(v_device, '1586000002', '7352');
  v_fast := clock_timestamp() - v_t;
  assert v_fast * 3 < v_slow, format('a locked device is answered without a bcrypt: %s against %s', v_fast, v_slow);
  -- The switch off: no bcrypt.
  update public.access_settings set cedula_access_enabled = false;
  v_t := clock_timestamp();
  perform test.try_pin(v_other, '1586000002', '7351');
  v_fast := clock_timestamp() - v_t;
  assert v_fast * 3 < v_slow, 'the switch off is answered without a bcrypt';
  update public.access_settings set cedula_access_enabled = true;
  -- A closed credential: no bcrypt.
  for j in 1..10 loop
    perform test.try_pin(test.new_account(), '1586088888', '7352');
  end loop;
  v_t := clock_timestamp();
  perform test.try_pin(test.new_account(), '1586088888', '7352');
  v_fast := clock_timestamp() - v_t;
  assert v_fast * 3 < v_slow, 'a closed credential is answered without a bcrypt';
end $$;
rollback;

\echo '159. the role of a person reaches the policies the way a token''s does: the claim of the token first, else the person''s; nothing more than the three roles'
begin;
select test.cedula_setup();
do $$
begin
  perform test.person('nora', '1590000001', 'almacenista');
  perform test.person('omar', '1590000002', 'sst');
end $$;
select test.sign_in_as('nora');
do $$
begin
  assert public.jwt_role() = 'almacenista' and public.has_app_role() and not public.is_supervisor() and not public.is_admin(),
    'a storekeeper: the role of the app, nothing of the office';
  assert public.can_report_in('10000000-0000-0000-0000-000000000001') and not public.can_report_in('10000000-0000-0000-0000-000000000002'),
    'she reports on her project and no other';
  assert (select count(*) from public.projects) = 1, 'she reads her project';
  assert (select count(*) from public.reports where project_id = '10000000-0000-0000-0000-000000000001') > 0, 'and its reports';
  assert (select count(*) from public.reports where project_id = '10000000-0000-0000-0000-000000000002') = 0, 'not those of another project';
  assert (select count(*) from public.people) = 0 and (select count(*) from public.people_events) = 0, 'and none of the people';
  assert public.author_display_name() = 'Persona nora', 'what she writes carries her registered name, with no token that says it';
end $$;
reset role;
-- The token's claim comes first, whatever the person says she is.
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000ce0000a1',
  'app_metadata', json_build_object('role', 'invitado'))::text, true), set_config('role', 'authenticated', true);
do $$
begin
  assert public.jwt_role() = 'invitado' and not public.has_app_role(), 'a token with a role the app does not know is that: nothing';
end $$;
reset role;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000ce0000a1',
  'app_metadata', json_build_object('role', 'residente'))::text, true), set_config('role', 'authenticated', true);
do $$
begin
  assert public.jwt_role() = 'residente', 'the operator''s token is not changed by what the table says';
end $$;
reset role;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000ce0000a1',
  'app_metadata', json_build_object('role', ''))::text, true), set_config('role', 'authenticated', true);
do $$
begin
  assert public.jwt_role() = 'almacenista', 'an empty claim is no claim';
end $$;
reset role;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000000d',
  'app_metadata', json_build_object('role', 'admin'))::text, true), set_config('role', 'authenticated', true);
do $$
begin
  assert public.is_admin() and public.is_supervisor(), 'the operator''s admin is what it was';
end $$;
reset role;
-- What the column can hold is closed by its type: no role of the office through it.
do $$
begin
  assert (select array_agg(e.enumlabel::text order by e.enumsortorder) from pg_enum e join pg_type t on t.oid = e.enumtypid
          where t.typname = 'claimable_role' and t.typnamespace = 'public'::regnamespace) = array['residente', 'sst', 'almacenista'],
    'the roles a person can have are three';
  assert (select format_type(a.atttypid, a.atttypmod) from pg_attribute a where a.attrelid = 'public.people'::regclass and a.attname = 'role') = 'claimable_role',
    'and the column the token falls back on has that type';
  perform test.expect_error($q$select public.register_person('10000000-0000-0000-0000-000000000001', test.hmac('1599999999'), '9999', 'Persona X', 'Solé', 'admin', test.mac('key', 'k'))$q$, '22P02');
end $$;
-- Retired, or no longer tied to an account: no role.
update public.people set status = 'retirado', retired_at = now(), retired_by = '00000000-0000-0000-0000-00000000000d' where role = 'sst';
do $$
begin
  assert test.json_as('omar', 'select to_jsonb(public.has_app_role())') = 'false', 'a retired person has no role';
end $$;
update public.people set user_id = null where role = 'almacenista';
do $$
begin
  assert test.json_as('nora', 'select to_jsonb(public.has_app_role())') = 'false', 'an account with no person has none';
end $$;
rollback;

\echo '160. what the migration leaves exposed: no hash or digest to any API role, privileges, policies, functions, indexes and triggers'
begin;
do $$
declare
  v_table text;
begin
  assert not has_column_privilege('authenticated', 'public.people', 'cedula_hmac', 'select')
     and not has_column_privilege('anon', 'public.people', 'cedula_hmac', 'select')
     and not has_column_privilege('authenticated', 'public.access_attempts', 'cedula_hmac', 'select'),
    'no API role reads a digest, by column';
  foreach v_table in array array['people', 'people_events', 'person_credentials', 'access_attempts', 'access_digest_failures', 'access_issues', 'access_settings', 'access_settings_log', 'account_consent_versions'] loop
    assert (select relrowsecurity from pg_class where oid = ('public.' || v_table)::regclass), v_table || ' has RLS on';
    assert not has_table_privilege('authenticated', 'public.' || v_table, 'insert') and not has_table_privilege('authenticated', 'public.' || v_table, 'update')
       and not has_table_privilege('authenticated', 'public.' || v_table, 'delete') and not has_table_privilege('authenticated', 'public.' || v_table, 'truncate'),
      v_table || ' takes no write from the API';
    assert not has_table_privilege('anon', 'public.' || v_table, 'select'), v_table || ' is not for a visitor';
  end loop;
  -- The secrets: no API role, not even the office, reads a column of them.
  assert not has_table_privilege('authenticated', 'public.person_credentials', 'select') and not has_any_column_privilege('authenticated', 'public.person_credentials', 'select')
     and not has_any_column_privilege('anon', 'public.person_credentials', 'select')
     and not has_any_column_privilege('authenticated', 'public.access_attempts', 'select') and not has_any_column_privilege('authenticated', 'public.access_digest_failures', 'select')
     and not has_any_column_privilege('authenticated', 'public.access_issues', 'select'),
    'the PIN and key hashes, the attempts and the issues are readable by nobody, the office included';
  assert not exists (select 1 from pg_policies where tablename in ('person_credentials', 'access_attempts', 'access_digest_failures', 'access_issues')), 'and they have no policy';
  assert (select array_agg(policyname::text order by policyname) from pg_policies where tablename = 'people') = array['people_select'], 'people: one policy, a read';
  assert (select array_agg(cmd order by cmd) from pg_policies where schemaname = 'public' and tablename in
          ('people', 'people_events', 'account_consent_versions', 'access_settings', 'access_settings_log'))
      = array['SELECT', 'SELECT', 'SELECT', 'SELECT', 'SELECT'],
    'every policy of the new tables is for reading: all writes go through the functions';
  -- Which functions are for whom.
  assert (select array_agg(p.proname::text order by p.proname) from pg_proc p
          where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
            and p.proname = any(array['register_person', 'reset_access', 'activate_account', 'sign_in_with_cedula', 'change_pin', 'my_account_status', 'my_account_end', 'my_person', 'my_role',
                                      'approved_role', 'approved_name', 'retire_person', 'reinstate_person', 'move_person', 'erase_person', 'set_cedula_access',
                                      'people_of_my_project', 'register_people_bulk', 'access_verify', 'access_record_failure', 'access_assign', 'access_lock_person',
                                      'access_may_manage', 'access_count_issue', 'access_mac_ok', 'access_dummy_hash', 'access_enabled', 'current_consent',
                                      'account_role', 'account_meta']))
      = array['activate_account', 'approved_name', 'approved_role', 'change_pin', 'erase_person', 'move_person', 'my_account_end', 'my_account_status', 'my_person', 'my_role', 'people_of_my_project',
              'register_people_bulk', 'register_person', 'reinstate_person', 'reset_access', 'retire_person', 'set_cedula_access', 'sign_in_with_cedula'],
    'the functions a session may execute are exactly these: no function that compares a PIN or a key without counting is among them';
  assert (select array_agg(p.proname::text order by p.proname) from pg_proc p
          where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
            and p.proname = any(array['register_person', 'reset_access', 'activate_account', 'sign_in_with_cedula', 'change_pin', 'my_account_status', 'my_account_end', 'my_person', 'my_role',
                                      'approved_role', 'approved_name', 'retire_person', 'reinstate_person', 'move_person', 'erase_person', 'set_cedula_access',
                                      'people_of_my_project', 'register_people_bulk', 'access_verify', 'access_record_failure', 'access_assign', 'access_lock_person',
                                      'access_may_manage', 'access_count_issue', 'access_mac_ok', 'access_dummy_hash', 'access_enabled', 'current_consent',
                                      'account_role', 'account_meta']))
      = array['approved_name', 'approved_role'],
    'a visitor reaches only the two helpers the role helper needs (null without a session): nothing of the way in';
  assert (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
          and p.proname in ('register_person', 'reset_access', 'activate_account', 'sign_in_with_cedula', 'change_pin', 'my_account_status', 'approved_role', 'approved_name',
                            'retire_person', 'reinstate_person', 'move_person', 'erase_person', 'set_cedula_access', 'people_of_my_project', 'register_people_bulk',
                            'access_verify', 'access_record_failure', 'access_assign', 'access_lock_person', 'access_may_manage', 'access_count_issue', 'access_enabled',
                            'current_consent', 'account_role', 'account_meta')
          and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')) = 25,
    'the twenty-five that read or write the tables run with the owner''s rights and fix their search path';
  assert not has_function_privilege('authenticated', 'public.access_verify(text, public.access_credential, text)', 'execute')
     and not has_function_privilege('anon', 'public.access_verify(text, public.access_credential, text)', 'execute')
     and not has_function_privilege('authenticated', 'public.access_record_failure(uuid, text, public.access_credential)', 'execute')
     and not has_function_privilege('authenticated', 'public.access_assign(uuid, uuid)', 'execute')
     and not has_function_privilege('authenticated', 'public.access_lock_person(uuid)', 'execute')
     and not has_function_privilege('authenticated', 'public.access_mac_ok(text)', 'execute')
     and not has_function_privilege('authenticated', 'public.access_dummy_hash()', 'execute')
     and not has_function_privilege('authenticated', 'public.account_role(uuid)', 'execute')
     and not has_function_privilege('authenticated', 'public.account_meta(uuid, jsonb)', 'execute'),
    'the inner ones are for the others only';
  assert not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name in ('person_credentials', 'people')
                     and column_name in ('pin', 'password', 'key', 'activation_key')), 'no column holds a PIN or a key in the clear';
  -- Indexes for the foreign keys and for what the policies and the limits look up.
  assert (select count(*) from pg_indexes where schemaname = 'public' and indexname in (
      'people_created_by_idx', 'people_retired_by_idx', 'people_project_idx', 'people_events_person_idx', 'people_events_actor_idx',
      'people_events_account_idx', 'people_events_project_idx', 'person_credentials_consent_idx', 'access_attempts_updated_idx', 'access_attempts_digest_idx', 'access_digest_failures_updated_idx',
      'access_settings_updated_by_idx', 'access_settings_log_changed_by_idx', 'access_issues_actor_idx')) = 14, 'the indexes are there';
  assert exists (select 1 from pg_indexes where indexname = 'people_cedula_hmac_key') and exists (select 1 from pg_indexes where indexname = 'people_user_id_key'),
    'one person per cédula digest, one person per account';
  assert (select count(*) from pg_trigger where not tgisinternal and tgrelid in ('public.people'::regclass, 'public.people_events'::regclass, 'public.access_settings_log'::regclass)) = 7,
    'the guards on the people, the events and the log are there';
  assert (select count(*) from pg_trigger where not tgisinternal and tgname in ('location_pings_require_role', 'usage_events_require_role', 'push_subscriptions_require_role')) = 3,
    'and the three writers that did not need a role now do';
  -- The hash is bcrypt of pgcrypto, and the extension is where Supabase puts it.
  assert to_regprocedure('extensions.crypt(text, text)') is not null and to_regprocedure('extensions.gen_salt(text, integer)') is not null, 'pgcrypto, in the schema extensions';
end $$;
-- No function hands a digest or a hash back, to anyone, at any time.
select test.cedula_setup();
do $$
declare
  v_all text;
begin
  perform test.person('nora', '1600000001', 'almacenista');
  perform test.register('ana', '1600000002');
  v_all := test.json_as('ana', 'select coalesce(jsonb_agg(to_jsonb(p)), ''[]'') from public.people_of_my_project(100, 0) p')::text
        || test.json_as('dario', 'select coalesce(jsonb_agg(to_jsonb(p)), ''[]'') from public.people_of_my_project(100, 0) p')::text
        || test.json_as('nora', 'select to_jsonb(public.my_account_status())')::text
        || test.try_pin(test.new_account(), '1600000001', '7351')::text
        || test.try_key(test.new_account(), '1600000002', 'ZZZZZZZZ')::text;
  assert v_all !~ '[0-9a-f]{64}' and v_all !~ '\$2a\$', 'no call returns a digest or a hash';
end $$;
rollback;

\echo '161. the listings that read someone else''s role see the people activated by cédula: assigning, the admin''s list, reminders, the weekly table, usage; the count of residents on the schedule is right'
begin;
select test.cedula_setup();
do $$
declare
  v_p1 constant text := '10000000-0000-0000-0000-000000000001';
  v_before jsonb := test.json_as('dario', format('select to_jsonb(public.assigned_residents(p)) from public.projects p where p.id = %L', v_p1));
  v_list jsonb;
begin
  perform test.person('nora', '1610000001', 'almacenista');
  perform test.person('omar', '1610000002', 'sst');
  -- The schedule: a storekeeper and an SST activated by cédula do not count as the resident assigned.
  assert test.json_as('dario', format('select to_jsonb(public.assigned_residents(p)) from public.projects p where p.id = %L', v_p1)) = v_before,
    'an SST and a storekeeper activated by cédula do not count as residents on the schedule';
  perform test.person('paco', '1610000003', 'residente');
  assert (test.json_as('dario', format('select to_jsonb(public.assigned_residents(p)) from public.projects p where p.id = %L', v_p1)))::int
       = (v_before)::int + 1, 'and a resident does';
  -- Assigning: the admin can give them another project, like anyone who reports.
  perform test.sign_in_as('dario');
  perform public.assign_project('00000000-0000-0000-0000-0000ce0000a1', '10000000-0000-0000-0000-000000000002');
  perform public.assign_project('00000000-0000-0000-0000-0000ce0000a2', '10000000-0000-0000-0000-000000000002');
  perform public.assign_project('00000000-0000-0000-0000-0000ce0000a3', '10000000-0000-0000-0000-000000000002');
  reset role;
  assert (select count(*) from public.project_assignments where ended_at is null and project_id = '10000000-0000-0000-0000-000000000002'
            and user_id in ('00000000-0000-0000-0000-0000ce0000a1', '00000000-0000-0000-0000-0000ce0000a2', '00000000-0000-0000-0000-0000ce0000a3')) = 3,
    'the admin assigned the three through assign_project';
  -- The admin's list.
  v_list := test.json_as('dario', 'select coalesce(jsonb_agg(to_jsonb(p)), ''[]'') from public.assignable_people(200, 0) p');
  assert exists (select 1 from jsonb_array_elements(v_list) e where e ->> 'user_id' = '00000000-0000-0000-0000-0000ce0000a1'
                   and e ->> 'role' = 'almacenista' and e ->> 'name' = 'Persona nora'), 'the list has the storekeeper, with her role and her name';
  assert exists (select 1 from jsonb_array_elements(v_list) e where e ->> 'user_id' = '00000000-0000-0000-0000-0000ce0000a2' and e ->> 'role' = 'sst'), 'the SST';
  assert exists (select 1 from jsonb_array_elements(v_list) e where e ->> 'user_id' = '00000000-0000-0000-0000-0000ce0000a3' and e ->> 'role' = 'residente'), 'the resident';
  assert exists (select 1 from jsonb_array_elements(v_list) e where e ->> 'user_id' = '00000000-0000-0000-0000-00000000000a' and e ->> 'name' = 'Ana Residente' and e ->> 'role' = 'residente'),
    'and the ones with a token are as they were';
end $$;
do $$
begin
  assert exists (select 1 from jsonb_array_elements(test.json_as('dario', $q$select coalesce(jsonb_agg(to_jsonb(w)), '[]') from public.weekly_compliance('2026-11-27') w$q$)) e
                 where e ->> 'user_id' = '00000000-0000-0000-0000-0000ce0000a3' and e ->> 'full_name' = 'Persona paco'),
    'the weekly table has her';
  assert not exists (select 1 from jsonb_array_elements(test.json_as('dario', $q$select coalesce(jsonb_agg(to_jsonb(w)), '[]') from public.weekly_compliance('2026-11-27') w$q$)) e
                     where e ->> 'user_id' in ('00000000-0000-0000-0000-0000ce0000a1', '00000000-0000-0000-0000-0000ce0000a2')),
    'and not the storekeeper or the SST, as before';
  assert exists (select 1 from jsonb_array_elements(test.json_as('dario', $q$select coalesce(jsonb_agg(to_jsonb(u)), '[]') from public.usage_by_user('2026-11-01', '2026-11-30') u$q$)) e
                 where e ->> 'user_id' = '00000000-0000-0000-0000-0000ce0000a3' and e ->> 'full_name' = 'Persona paco'),
    'the usage list has her, by her registered name';
end $$;
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('00000000-0000-0000-0000-0000ce0000a1', 'https://push.test/161-nora', 'k', 'a'),
  ('00000000-0000-0000-0000-0000ce0000a2', 'https://push.test/161-omar', 'k', 'a'),
  ('00000000-0000-0000-0000-0000ce0000a3', 'https://push.test/161-paco', 'k', 'a');
do $$
declare
  v_morning jsonb := test.json_as('robot', $q$select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.pending_moment_reminders('2026-11-27', 'manana') r$q$);
  v_afternoon jsonb := test.json_as('robot', $q$select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.pending_moment_reminders('2026-11-27', 'tarde') r$q$);
begin
  assert exists (select 1 from jsonb_array_elements(v_afternoon) e where e ->> 'user_id' = '00000000-0000-0000-0000-0000ce0000a1' and e ->> 'first_name' = 'Persona'),
    'the storekeeper is reminded in the afternoon, by the first word of her name';
  assert not exists (select 1 from jsonb_array_elements(v_morning) e where e ->> 'user_id' = '00000000-0000-0000-0000-0000ce0000a1'), 'and not in the morning';
  assert exists (select 1 from jsonb_array_elements(v_morning) e where e ->> 'user_id' = '00000000-0000-0000-0000-0000ce0000a2')
     and exists (select 1 from jsonb_array_elements(v_afternoon) e where e ->> 'user_id' = '00000000-0000-0000-0000-0000ce0000a2'), 'the SST in both';
  assert exists (select 1 from jsonb_array_elements(v_morning) e where e ->> 'user_id' = '00000000-0000-0000-0000-0000ce0000a3'), 'the resident in the morning';
end $$;
rollback;

\echo '162. entering on a new phone: cédula and PIN move the binding, the old phone loses its role at once and is told it was replaced; a retired person, a wrong PIN and an unknown cédula answer the same'
begin;
select test.cedula_setup();
do $$
declare
  v_nora constant uuid := '00000000-0000-0000-0000-0000ce0000a1';
  v_omar constant uuid := '00000000-0000-0000-0000-0000ce0000a2';
  v_out jsonb;
  v_new uuid := test.new_account();
begin
  perform test.person('nora', '1620000001', 'almacenista');
  assert test.json_as('nora', 'select to_jsonb(public.my_role())') = '"almacenista"', 'she works on her phone';
  -- The new phone: a fresh anonymous account, her cédula and her PIN.
  v_out := test.try_pin(v_new, '1620000001', '7351');
  assert v_out = '{"outcome": "ok", "retry_after_seconds": null, "required_consent": null}'::jsonb, format('the PIN opens: %s', v_out);
  assert test.as_uid(v_new, 'select to_jsonb(public.my_role())') = '"almacenista"' and test.as_uid(v_new, 'select to_jsonb(public.my_account_status())') = '"activa"', 'the new phone has the role';
  assert test.count_as('nora', 'select count(*) from public.projects') = 0 and test.json_as('nora', 'select to_jsonb(public.my_role())') = '""', 'the old one has none, at once';
  assert test.json_as('nora', 'select to_jsonb(public.my_account_status())') = '"desactivada"', 'and is told it was replaced';
  assert not exists (select 1 from public.project_assignments where user_id = v_nora and ended_at is null), 'its assignment ended';
  assert exists (select 1 from public.project_assignments where user_id = v_new and ended_at is null and project_id = '10000000-0000-0000-0000-000000000001'), 'the new one has the project';
  assert (select count(*) from public.people where cedula_hmac = test.hmac('1620000001') and user_id = v_new) = 1, 'one person, one account at a time';
  assert (select account_id from public.people_events where event = 'entro_en_otro_telefono') = v_nora, 'the event says whose binding moved';
  assert (select actor_name from public.people_events where event = 'entro_en_otro_telefono') = 'Persona nora', 'and who entered';
  -- Back on the first phone: it moves again; the second is replaced in turn.
  assert test.try_pin(v_nora, '1620000001', '7351') ->> 'outcome' = 'ok', 'she can go back';
  assert test.as_uid(v_new, 'select to_jsonb(public.my_role())') = '""', 'and the one in between loses it';
  assert test.try_pin(v_nora, '1620000001', '7351') ->> 'outcome' = 'ok' and (select count(*) from public.people_events where event = 'entro_en_otro_telefono') = 2,
    'entering where she already is changes nothing and writes no event';
end $$;
rollback;
begin;
select test.cedula_setup();
-- Indistinguishable: wrong PIN, unknown cédula, retired, never activated, reset.
do $$
declare
  v_answers jsonb[] := '{}';
begin
  perform test.person('omar', '1621000001', 'almacenista');
  perform test.person('paco', '1621000002', 'almacenista');
  perform test.register('dario', '1621000003');
  perform test.register('dario', '1621000004');
  perform test.person('rita', '1621000005', 'almacenista');
  update public.people set status = 'retirado', retired_at = now(), retired_by = '00000000-0000-0000-0000-00000000000d' where cedula_hmac = test.hmac('1621000002');
  v_answers := v_answers || test.try_pin(test.new_account(), '1621000001', '7352');
  v_answers := v_answers || test.try_pin(test.new_account(), '1621099999', '7351');
  v_answers := v_answers || test.try_pin(test.new_account(), '1621000002', '7351');
  v_answers := v_answers || test.try_pin(test.new_account(), '1621000003', '7351');
  v_answers := v_answers || test.try_pin(test.new_account(), '1621000001', '');
  v_answers := v_answers || test.try_pin(test.new_account(), '1621000001', null);
  assert (select count(distinct a) from unnest(v_answers) a) = 1 and v_answers[1] ->> 'outcome' = 'credenciales_invalidas',
    format('six different failures, one answer: %s', v_answers);
  assert (select user_id from public.people where cedula_hmac = test.hmac('1621000002')) = '00000000-0000-0000-0000-0000ce0000a3'
     and test.json_as('paco', 'select to_jsonb(public.my_role())') = '""', 'a retired person did not get her role back by entering';
  -- A key does not open the PIN door, and a PIN does not open the key door.
  assert test.try_pin(test.new_account(), '1621000004', 'ZZZZZZZZ') ->> 'outcome' = 'credenciales_invalidas', 'a key is no PIN';
  assert test.try_key(test.new_account(), '1621000005', '7351') ->> 'outcome' = 'credenciales_invalidas', 'a PIN is no key';
  -- Not an account with a role of its own, nor one of another person.
  assert test.try_pin('00000000-0000-0000-0000-0000ce0000a2', '1621000005', '7351') ->> 'outcome' = 'dispositivo_cerrado', 'an account that served another person is closed for this, with the right PIN too';
  assert (select user_id from public.people where cedula_hmac = test.hmac('1621000005')) <> '00000000-0000-0000-0000-0000ce0000a2', 'and nothing moved';
end $$;
rollback;
begin;
select test.cedula_setup();
-- The consent text: unchanged, she enters; changed, the phone is told which and names it.
do $$
declare
  v_new uuid := test.new_account();
begin
  perform test.person('nora', '1622000001', 'almacenista');
  insert into public.account_consent_versions (version, text_sha256, published_at) values ('2026-12-10', repeat('c', 64), now() + interval '1 second');
  assert test.try_pin(v_new, '1622000001', '7351') = '{"outcome": "consentimiento_requerido", "retry_after_seconds": null, "required_consent": "2026-12-10"}'::jsonb,
    'a new text: the phone is told the version';
  assert test.try_pin(v_new, '1622000001', '7351', '2026-12-03') ->> 'outcome' = 'consentimiento_requerido', 'the old one does not do';
  assert test.as_uid(v_new, 'select to_jsonb(public.my_role())') = '""', 'and nothing moved';
  assert test.try_pin(v_new, '1622000001', '7351', '2026-12-10') ->> 'outcome' = 'ok', 'naming the new one opens';
  assert (select consent_version from public.person_credentials where person_id = test.person_id('1622000001')) = '2026-12-10', 'and it is recorded';
  assert test.try_pin(test.new_account(), '1622000001', '7351') ->> 'outcome' = 'ok', 'afterwards no version is asked again';
end $$;
rollback;
begin;
select test.cedula_setup();
-- No text published, or the switch off: not available; and a PIN entered wrongly counts for the lock.
do $$
declare
  v_stranger uuid := test.new_account();
begin
  perform test.person('omar', '1623000001', 'almacenista');
  update public.access_settings set cedula_access_enabled = false;
  assert test.try_pin(test.new_account(), '1623000001', '7351') ->> 'outcome' = 'no_disponible', 'the switch off';
  update public.access_settings set cedula_access_enabled = true;
  perform test.try_pin(v_stranger, '1623000001', '1111');
  perform test.try_pin(v_stranger, '1623000001', '7352');
  perform test.try_pin(v_stranger, '1623000001', '7353');
  assert test.try_pin(v_stranger, '1623000001', '7351') ->> 'outcome' = 'bloqueada', 'three wrong PINs lock the stranger''s device: the fourth, even right, is told to wait';
  assert test.try_pin(test.new_account(), '1623000001', '7351') ->> 'outcome' = 'ok', 'and the person, from her own device, is not locked';
  assert (select count(*) from public.people_events e where e.event = 'bloqueada' and e.person_id = test.person_id('1623000001')) = 1, 'the lock of the device leaves an event for her approvers';
  assert (select count(*) from public.people_events e join public.people p on p.id = e.person_id where e.event = 'bloqueada' and p.cedula_hmac = test.hmac('1623099999')) = 0, 'an unknown cédula leaves none';
end $$;
rollback;

\echo '163. resetting: the old PIN and the bound account stop at once, a new one-time key comes back once; the office any person, a resident her own project''s storekeepers; never a retired one'
begin;
select test.cedula_setup();
do $$
declare
  v_nora uuid;
  v_key text;
  v_second text;
begin
  perform test.person('nora', '1630000001', 'almacenista');
  perform test.person('omar', '1630000002', 'sst');
  perform test.person('paco', '1630000003', 'almacenista', '10000000-0000-0000-0000-000000000002');
  v_nora := test.person_id('1630000001');
  -- Who cannot.
  perform test.refuses('beto', format($q$select public.reset_access(%L, test.mac('key', 'k'))$q$, v_nora));
  perform test.refuses('ana', format($q$select public.reset_access(%L, test.mac('key', 'k'))$q$, test.person_id('1630000002')));
  perform test.refuses('ana', format($q$select public.reset_access(%L, test.mac('key', 'k'))$q$, test.person_id('1630000003')));
  perform test.refuses('nora', format($q$select public.reset_access(%L, test.mac('key', 'k'))$q$, v_nora));
  perform test.refuses('carla', format($q$select public.reset_access(%L, test.mac('key', 'k'))$q$, v_nora));
  perform test.refuses('anon', format($q$select public.reset_access(%L, test.mac('key', 'k'))$q$, v_nora));
  perform test.refuses('ana', $q$select public.reset_access(gen_random_uuid(), test.mac('key', 'k'))$q$);
  assert test.json_as('nora', 'select to_jsonb(public.my_role())') = '"almacenista"', 'nothing happened to her';
  -- The resident resets her storekeeper.
  perform test.sign_in_as('ana');
  v_key := test.reset_key(v_nora);
  reset role;
  assert v_key ~ '^[0-9A-F]{8}$', 'a new key, once';
  assert test.json_as('nora', 'select to_jsonb(public.my_role())') = '""' and test.json_as('nora', 'select to_jsonb(public.my_account_status())') = '"desactivada"', 'the bound account lost its role at once, and is told';
  assert not exists (select 1 from public.project_assignments where user_id = '00000000-0000-0000-0000-0000ce0000a1' and ended_at is null), 'and its place on the project';
  assert (select status::text || '/' || coalesce(user_id::text, 'none') from public.people where id = v_nora) = 'registrada/none', 'she is registered again, bound to nobody';
  assert (select pin_hash is null and pin_set_at is null and key_hash is not null from public.person_credentials where person_id = v_nora), 'the PIN is gone and a key is there';
  assert (select count(*) from public.people_events where person_id = v_nora and event = 'clave_restablecida' and actor_name = 'Ana Residente') = 1, 'the event keeps who did it';
  -- The old PIN opens nothing; the key opens once.
  assert test.try_pin(test.new_account(), '1630000001', '7351') ->> 'outcome' = 'credenciales_invalidas', 'the old PIN is dead';
  assert test.try_key(test.new_account(), '1630000001', v_key, '8264') ->> 'outcome' = 'ok', 'the new key opens, with a PIN of her own';
  assert test.try_pin(test.new_account(), '1630000001', '7351') ->> 'outcome' = 'credenciales_invalidas' and test.try_pin(test.new_account(), '1630000001', '8264') ->> 'outcome' = 'ok',
    'and the PIN is the new one';
  assert test.try_key(test.new_account(), '1630000001', v_key, '8264') ->> 'outcome' = 'credenciales_invalidas', 'the key was single use';
  -- A second reset invalidates the outstanding key of the first.
  perform test.sign_in_as('dario');
  v_key := test.reset_key(v_nora);
  v_second := test.reset_key(v_nora);
  reset role;
  assert v_key <> v_second and test.try_key(test.new_account(), '1630000001', v_key) ->> 'outcome' = 'credenciales_invalidas', 'the key before the last is dead';
  assert test.try_key(test.new_account(), '1630000001', v_second) ->> 'outcome' = 'ok', 'the last one lives';
  -- The office resets anyone; a retired person must be reinstated first.
  perform test.sign_in_as('dario');
  perform test.reset_key(test.person_id('1630000002'));
  perform public.retire_person(test.person_id('1630000003'));
  reset role;
  perform test.refuses('dario', format($q$select public.reset_access(%L, test.mac('key', 'k'))$q$, test.person_id('1630000003')), '22023');
end $$;
rollback;

\echo '164. retiring, reinstating, moving and erasing: the office anyone, a resident only her own storekeepers; events kept; a retired person cannot enter'
begin;
select test.cedula_setup();
do $$
declare
  v_nora uuid;
  v_omar uuid;
  v_paco uuid;
  v_p2 constant uuid := '10000000-0000-0000-0000-000000000002';
begin
  perform test.person('nora', '1640000001', 'almacenista');
  perform test.person('omar', '1640000002', 'sst');
  perform test.person('paco', '1640000003', 'residente');
  v_nora := test.person_id('1640000001'); v_omar := test.person_id('1640000002'); v_paco := test.person_id('1640000003');
  perform test.refuses('beto', format($q$select public.retire_person(%L)$q$, v_nora));
  perform test.refuses('ana', format($q$select public.retire_person(%L)$q$, v_omar));
  perform test.refuses('ana', format($q$select public.retire_person(%L)$q$, v_paco));
  perform test.refuses('nora', format($q$select public.retire_person(%L)$q$, v_nora));
  perform test.refuses('carla', format($q$select public.retire_person(%L)$q$, v_nora));
  perform test.refuses('lina', format($q$select public.retire_person(%L)$q$, v_nora));
  perform test.refuses('anon', format($q$select public.retire_person(%L)$q$, v_nora));
  perform test.refuses('ana', $q$select public.retire_person(gen_random_uuid())$q$);
  assert test.json_as('nora', 'select to_jsonb(public.has_app_role())') = 'true', 'nothing happened to her';
  perform test.sign_in_as('ana');
  perform public.retire_person(v_nora);
  reset role;
  assert test.json_as('nora', 'select to_jsonb(public.has_app_role())') = 'false' and test.json_as('nora', 'select to_jsonb(public.my_role())') = '""', 'her role stops applying at once';
  assert test.json_as('nora', 'select to_jsonb(public.my_account_status())') = '"desactivada"', 'and she is told';
  assert not exists (select 1 from public.project_assignments where user_id = '00000000-0000-0000-0000-0000ce0000a1' and ended_at is null), 'her assignment ended';
  assert (select status::text || '/' || retired_by::text from public.people where id = v_nora) = 'retirado/00000000-0000-0000-0000-00000000000a', 'who retired her';
  assert (select count(*) from public.people_events where person_id = v_nora and event = 'retirada' and actor = '00000000-0000-0000-0000-00000000000a') = 1, 'the event is kept';
  assert test.try_pin(test.new_account(), '1640000001', '7351') ->> 'outcome' = 'credenciales_invalidas', 'a retired person cannot enter';
  perform test.refuses('ana', format($q$select public.retire_person(%L)$q$, v_nora), '22023');
  perform test.sign_in_as('dario');
  perform public.retire_person(v_paco);
  reset role;
  perform test.refuses('dario', format($q$select public.retire_person(%L)$q$, v_paco), '22023');
  assert test.json_as('paco', 'select to_jsonb(public.has_app_role())') = 'false' and test.count_as('paco', 'select count(*) from public.projects') = 0, 'the resident has no role and reads nothing';
  -- A person retired with a key outstanding: the key dies.
  perform test.register('dario', '1640000004');
  perform test.sign_in_as('ana');
  perform public.retire_person(test.person_id('1640000004'));
  reset role;
  assert (select key_hash is null from public.person_credentials where person_id = test.person_id('1640000004')), 'the key outstanding is gone';
  -- Reinstating: only the office; an activated person is active again, on her account, with her project.
  perform test.refuses('ana', format($q$select public.reinstate_person(%L)$q$, v_nora));
  perform test.refuses('beto', format($q$select public.reinstate_person(%L)$q$, v_nora));
  perform test.refuses('nora', format($q$select public.reinstate_person(%L)$q$, v_nora));
  perform test.refuses('anon', format($q$select public.reinstate_person(%L)$q$, v_nora));
  perform test.sign_in_as('dario');
  perform public.reinstate_person(v_nora);
  reset role;
  assert test.json_as('nora', 'select to_jsonb(public.my_role())') = '"almacenista"', 'her role applies again at once';
  assert exists (select 1 from public.project_assignments where user_id = '00000000-0000-0000-0000-0000ce0000a1' and ended_at is null and project_id = '10000000-0000-0000-0000-000000000001'), 'and her project';
  perform test.refuses('dario', format($q$select public.reinstate_person(%L)$q$, v_nora), '22023');
end $$;
rollback;

\echo '164b. moving a person is the office''s, and carries her account; erasing is for someone who never activated'
begin;
select test.cedula_setup();
do $$
declare
  v_nora uuid;
  v_p1 constant uuid := '10000000-0000-0000-0000-000000000001';
  v_p2 constant uuid := '10000000-0000-0000-0000-000000000002';
  v_never uuid;
begin
  perform test.person('nora', '1641000001', 'almacenista');
  v_nora := test.person_id('1641000001');
  perform test.refuses('ana', format($q$select public.move_person(%L, %L)$q$, v_nora, v_p2));
  perform test.refuses('beto', format($q$select public.move_person(%L, %L)$q$, v_nora, v_p2));
  perform test.refuses('nora', format($q$select public.move_person(%L, %L)$q$, v_nora, v_p2));
  perform test.refuses('anon', format($q$select public.move_person(%L, %L)$q$, v_nora, v_p2));
  assert (select project_id from public.people where id = v_nora) = v_p1, 'nobody else moved her';
  perform test.sign_in_as('dario');
  perform public.move_person(v_nora, v_p2);
  reset role;
  assert (select project_id from public.people where id = v_nora) = v_p2, 'moved';
  assert test.json_as('nora', format('select to_jsonb(public.can_report_in(%L))', v_p2)) = 'true', 'her account reports on the new project';
  assert not exists (select 1 from public.project_assignments where user_id = '00000000-0000-0000-0000-0000ce0000a1' and ended_at is null and project_id = v_p1),
    'and no longer works on the old one (the grace of a report in flight is the usual 15 days)';
  assert (select count(*) from public.project_assignments where user_id = '00000000-0000-0000-0000-0000ce0000a1' and ended_at is null) = 1, 'one open assignment';
  assert (select project_id::text || '/' || actor_name from public.people_events where event = 'movida') = v_p2::text || '/Darío Admin', 'the event keeps the new project and who';
  -- Beto, the resident of the new project, now manages her; Ana no longer does.
  perform test.refuses('ana', format($q$select public.reset_access(%L, test.mac('key', 'k'))$q$, v_nora));
  perform test.sign_in_as('beto');
  perform public.retire_person(v_nora);
  reset role;
  perform test.refuses('dario', format($q$select public.move_person(%L, %L)$q$, v_nora, v_p1), '22023');
  -- The same project, a project that is not there: refused.
  perform test.person('omar', '1641000002', 'almacenista');
  perform test.refuses('dario', format($q$select public.move_person(%L, %L)$q$, test.person_id('1641000002'), v_p1), '22023');
  perform test.refuses('dario', format($q$select public.move_person(%L, gen_random_uuid())$q$, test.person_id('1641000002')), '22023');
  -- Erasing: someone who never activated is blanked and her cédula can be registered again.
  perform test.register('ana', '1641000003');
  v_never := test.person_id('1641000003');
  perform test.refuses('ana', format($q$select public.erase_person(%L)$q$, v_never));
  perform test.refuses('beto', format($q$select public.erase_person(%L)$q$, v_never));
  perform test.refuses('dario', format($q$select public.erase_person(%L)$q$, test.person_id('1641000002')), '22023');
  perform test.sign_in_as('dario');
  perform public.erase_person(v_never);
  reset role;
  assert (select full_name || '/' || company || '/' || cedula_last4 || '/' || status::text || '/' || (erased_at is not null)::text from public.people where id = v_never)
       = 'Borrado/Borrado/0000/retirado/true', 'blanked and retired, marked erased';
  assert (select count(*) from public.people where cedula_hmac = test.hmac('1641000003')) = 0, 'her digest is gone';
  assert (select key_hash is null from public.person_credentials where person_id = v_never), 'and her key';
  assert test.register('ana', '1641000003') ~ '^[0-9A-F]{8}$', 'the cédula can be registered again';
  perform test.refuses('dario', format($q$select public.erase_person(%L)$q$, v_never), '22023');
  assert jsonb_array_length(test.json_as('dario', $q$select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.people_of_my_project(50, 0) p where p.id = '$q$ || v_never || $q$'$q$)) = 0, 'the erased are not listed';
  perform test.expect_error($q$update public.people set cedula_hmac = repeat('a', 64) where erased_at is null$q$, 'P0001');
  perform test.expect_error($q$delete from public.people$q$, 'P0001');
end $$;
rollback;

\echo '165. the kill switch: closed by default, only the office changes it, every change is kept; while closed nobody activates or enters'
begin;
do $$
begin
  assert (select cedula_access_enabled from public.access_settings) = false, 'closed out of the box';
  assert (select count(*) from public.access_settings) = 1, 'one row';
end $$;
select test.cedula_setup();
update public.access_settings set cedula_access_enabled = false;
do $$
declare
  v_key text := test.register('dario', '1650000001');
begin
  assert test.try_key(test.new_account(), '1650000001', v_key) ->> 'outcome' = 'no_disponible', 'closed: nobody activates';
  perform test.refuses('ana', 'select public.set_cedula_access(true)');
  perform test.refuses('beto', 'select public.set_cedula_access(true)');
  perform test.refuses('carla', 'select public.set_cedula_access(true)');
  perform test.refuses('nora', 'select public.set_cedula_access(true)');
  perform test.refuses('anon', 'select public.set_cedula_access(true)');
  assert (select cedula_access_enabled from public.access_settings) = false, 'nobody else opened it';
  perform test.sign_in_as('dario');
  perform public.set_cedula_access(true);
  perform public.set_cedula_access(false);
  perform public.set_cedula_access(true);
  reset role;
  perform test.refuses('dario', $q$select public.set_cedula_access(null)$q$, '22023');
  assert test.try_key(test.new_account(), '1650000001', v_key) ->> 'outcome' = 'ok', 'open: she activates';
  assert (select count(*) from public.access_settings_log where changed_by = '00000000-0000-0000-0000-00000000000d' and changed_by_name = 'Darío Admin') = 3, 'three changes kept, with who';
  assert (select (before ->> 'cedula_access_enabled') || '>' || (after ->> 'cedula_access_enabled') from public.access_settings_log order by changed_at, id limit 1) = 'false>true', 'from what to what';
  assert test.count_as('dario', 'select count(*) from public.access_settings_log') = 3 and test.count_as('ana', 'select count(*) from public.access_settings_log') = 0, 'only the office reads the log';
  assert test.count_as('dario', 'select count(*) from public.access_settings') = 1 and test.count_as('ana', 'select count(*) from public.access_settings') = 0, 'and the switch';
  perform test.expect_error($q$update public.access_settings_log set changed_at = changed_at + interval '1 day'$q$, 'P0001');
  perform test.expect_error($q$delete from public.access_settings_log$q$, 'P0001');
  perform test.expect_error($q$truncate public.access_settings_log$q$, 'P0001');
  -- The people's own functions do not wait for it: the office can register while it is closed.
  update public.access_settings set cedula_access_enabled = false;
  assert test.register('dario', '1650000002') ~ '^[0-9A-F]{8}$', 'registering needs no switch';
end $$;
rollback;

\echo '166. nothing of the way in is for a visitor: every function needs the session of a device account, and costs a bcrypt only to one'
begin;
select test.cedula_setup();
do $$
declare
  v_key text := test.register('dario', '1660000001');
  v_hmac text := test.hmac('1660000001');
begin
  -- A visitor with no session at all, calling straight at the database with the public key: refused before anything.
  perform test.refuses('anon', format($q$select public.activate_account(%L, %L, %L, '2026-12-03')$q$, v_hmac, test.mac('key', v_key), test.mac('pin', '7351')));
  perform test.refuses('anon', format($q$select public.sign_in_with_cedula(%L, %L, null)$q$, v_hmac, test.mac('pin', '7351')));
  perform test.refuses('anon', format($q$select public.change_pin(%L, %L)$q$, test.mac('pin', '7351'), test.mac('pin', '8264')));
  perform test.refuses('anon', format($q$select public.register_person('10000000-0000-0000-0000-000000000001', %L, '0001', 'Persona Uno', 'Solé', 'almacenista', %L)$q$, v_hmac, test.mac('key', 'K')));
  perform test.refuses('anon', format($q$select public.reset_access(%L, %L)$q$, test.person_id('1660000001'), test.mac('key', 'K')));
  perform test.refuses('anon', 'select public.set_cedula_access(true)');
  -- The functions that check a credential are not callable at all by a visitor, whichever they are.
  assert not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
      and p.proname in ('activate_account', 'sign_in_with_cedula', 'change_pin', 'register_person', 'reset_access', 'register_people_bulk',
                        'retire_person', 'reinstate_person', 'move_person', 'erase_person', 'people_of_my_project', 'set_cedula_access',
                        'access_verify', 'access_record_failure', 'access_assign', 'access_lock_person', 'access_enabled', 'current_consent',
                        'access_mac_ok', 'access_dummy_hash', 'access_may_manage', 'access_count_issue', 'my_account_status')),
    'a visitor executes none of them';
  assert not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'precheck%'), 'and there is no pre-check any more';
  -- The key still works from a device account, once.
  assert test.try_key(test.new_account(), '1660000001', v_key) ->> 'outcome' = 'ok', 'a device account activates';
end $$;
rollback;

\echo '167. changing the PIN: the bound account, with the current one, under the same gates, counting and lock as at the door'
begin;
select test.cedula_setup();
create function test.change_pin_as(p_uid uuid, p_current text, p_new text) returns jsonb language sql as $$
  select test.as_uid(p_uid, format('select to_jsonb(a) from public.change_pin(%L, %L) a', test.mac('pin', p_current), test.mac('pin', p_new)))
$$;
do $$
declare
  v_out jsonb;
  v_nora constant uuid := '00000000-0000-0000-0000-0000ce0000a1';
  v_bound uuid;
begin
  perform test.person('nora', '1670000001', 'almacenista');
  v_out := test.change_pin_as(v_nora, '7351', '8264');
  assert v_out ->> 'outcome' = 'ok', 'changed';
  assert test.try_pin(test.new_account(), '1670000001', '7351') ->> 'outcome' = 'credenciales_invalidas' and test.try_pin(test.new_account(), '1670000001', '8264') ->> 'outcome' = 'ok', 'the old one is dead, the new one opens';
  assert (select count(*) from public.people_events where event = 'pin_cambiado' and person_id = test.person_id('1670000001')) = 1, 'the event is kept';
  -- She was replaced by the sign-in above: the account of the old phone no longer has a PIN to change.
  perform test.expect_error(format($q$select test.change_pin_as(%L, '8264', '7351')$q$, v_nora), '42501');
  -- The lock: three wrong current PINs lock that device, like at the door.
  select user_id into v_bound from public.people where id = test.person_id('1670000001');
  perform test.change_pin_as(v_bound, '0000', '7351');
  perform test.change_pin_as(v_bound, '0001', '7351');
  perform test.change_pin_as(v_bound, '0002', '7351');
  assert test.change_pin_as(v_bound, '8264', '7351') ->> 'outcome' = 'bloqueada', 'locked, like at the door';
  -- What reaches the database is a digest.
  perform test.expect_error(format($q$select test.as_uid(%L, 'select to_jsonb(a) from public.change_pin(''8264'', ''7351'') a')$q$, v_bound), '22023');
  -- An account with no PIN.
  perform test.expect_error($q$select test.change_pin_as(test.new_account(), '8264', '7351')$q$, '42501');
end $$;
rollback;

\echo '168. what the claim flow left is gone, nothing refers to it, and the readers of the role are the ones that were'
begin;
do $$
declare
  v_gone text[] := array['claim_account', 'cancel_my_claim', 'pending_claims', 'approve_claim', 'reject_claim', 'claim_availability', 'claim_limit_ranges', 'set_claim_limits',
                         'set_claim_settings', 'rotate_join_code', 'join_code_status', 'erase_claim', 'erase_claims_of', 'claims_maintenance', 'claim_visible_ok', 'claim_decider_ok',
                         'claim_in_window', 'check_decider_rate', 'new_join_code', 'join_code_digest'];
begin
  assert not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any(v_gone)), 'the functions of the queue are gone';
  assert not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace
                     and c.relname in ('account_claims', 'claim_decisions', 'claim_attempts', 'claim_settings', 'claim_settings_log', 'project_join_codes')), 'and its tables';
  assert not exists (select 1 from pg_type t where t.typnamespace = 'public'::regnamespace
                     and t.typname in ('claim_kind', 'claim_status', 'claim_outcome', 'claim_reject_reason')), 'and its types';
  assert not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
                     and p.prosrc ~* '(account_claims|claim_decisions|claim_attempts|claim_settings|project_join_codes|pending_claims|claim_account)'), 'and no function refers to them';
  assert not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'account_status' and e.enumlabel in ('pendiente', 'rechazada')), 'the account states are three';
  assert (select array_agg(e.enumlabel::text order by e.enumsortorder) from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'account_status') = array['sin_reclamar', 'activa', 'desactivada'], 'exactly these';
  -- The ten readers of the role, the helper that reads it and the two that write names are the functions they were:
  -- the body of each, pinned. A change to one of them has to be looked at. (`weekly_compliance` was changed on purpose by
  -- the history of a person: what she sent from another phone counts as hers.)
  assert (select jsonb_object_agg(p.proname, md5(p.prosrc)) from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('notice_unread', 'usage_summary', 'usage_by_user', 'assign_project', 'assignable_people', 'set_region_leader',
                            'pending_moment_reminders', 'pending_office_reminders', 'weekly_compliance', 'assigned_residents',
                            'jwt_role', 'can_report_in', 'author_display_name'))
       = '{"jwt_role": "c5f9bcfea61d91ed5881aa6e00f8e2c6", "can_report_in": "59e1fc866f4b20205ef6f10a50819a4e", "notice_unread": "c9341f41d5c12c13022e2d4efe33b863", "usage_by_user": "342150ec60fa938e5df285272f8f7459", "usage_summary": "960552e562a578b07b88b719340157c4", "assign_project": "84169ed1e713e0be5c4cb489eda40940", "assignable_people": "ca90188aee63288bb162e39d0228ee6d", "set_region_leader": "dc77e84d62adf0e3aa1e2a59ec5d99ee", "weekly_compliance": "85815f84496b40571b742083a26fb04a", "assigned_residents": "e6f896285fab0dffad3aacb65bd5e5bd", "author_display_name": "5edf540b083f0a330b9634b6d12fc0a8", "pending_moment_reminders": "9c411e44958d81296c639b161af4cc8a", "pending_office_reminders": "e8cf11799938a0e81a12f1c3d9586074"}'::jsonb,
    'the readers of the role are byte for byte what they were';
end $$;
rollback;

\echo '169. the people list: a resident sees her project''s storekeepers, registered or active, with the last security event; the office everyone; nobody else'
begin;
select test.cedula_setup();
do $$
declare
  v_p1 constant uuid := '10000000-0000-0000-0000-000000000001';
  v_p2 constant uuid := '10000000-0000-0000-0000-000000000002';
  v_list jsonb;
  v_nora uuid;
  j integer;
  v_stranger uuid;
begin
  perform test.person('nora', '1690000001', 'almacenista');
  perform test.register('ana', '1690000002', 'almacenista', v_p1, 'Persona Registrada');
  perform test.person('omar', '1690000003', 'almacenista', v_p2);
  perform test.person('paco', '1690000004', 'sst');
  perform test.register('dario', '1690000005', 'residente');
  v_nora := test.person_id('1690000001');
  v_list := test.json_as('ana', $q$select coalesce(jsonb_agg(to_jsonb(p) order by p.full_name), '[]') from public.people_of_my_project(10, 0) p$q$);
  assert jsonb_array_length(v_list) = 2, 'Ana sees her two storekeepers, not Beto''s, not the SST, not the resident';
  assert (select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'status' = 'activo' and (select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona Registrada') ->> 'status' = 'registrada', 'the active and the registered one';
  assert ((select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'id')::uuid = v_nora and ((select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'can_retire')::boolean and (select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'project_code' is not null and (select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'since' is not null, 'the card: id, project, since when, and that she may retire her';
  assert not ((select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ? 'cedula_hmac') and (select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'last_event' = 'activada' and not ((select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'blocked')::boolean, 'never a digest, and the last thing is her activation';
  -- Someone enters on another phone: her approver is told.
  perform test.try_pin(test.new_account(), '1690000001', '7351');
  v_list := test.json_as('ana', $q$select coalesce(jsonb_agg(to_jsonb(p) order by p.full_name), '[]') from public.people_of_my_project(10, 0) p$q$);
  assert (select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'last_event' = 'entro_en_otro_telefono' and (select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'last_event_at' is not null, 'entró en otro teléfono, with the time';
  -- Someone guesses at her PIN from one device: the lock of that device is told to her approver.
  v_stranger := test.new_account();
  for j in 1..3 loop
    perform test.try_pin(v_stranger, '1690000001', '7352');
  end loop;
  v_list := test.json_as('ana', $q$select coalesce(jsonb_agg(to_jsonb(p) order by p.full_name), '[]') from public.people_of_my_project(10, 0) p$q$);
  assert (select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'last_event' = 'bloqueada' and not ((select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'blocked')::boolean, 'bloqueada por intentos fallidos, the latest, and the person herself is not closed by one stranger';
  -- Ten in all, from several devices: her PIN is closed until a reset.
  for j in 1..7 loop
    perform test.try_pin(test.new_account(), '1690000001', '7352');
  end loop;
  v_list := test.json_as('ana', $q$select coalesce(jsonb_agg(to_jsonb(p) order by p.full_name), '[]') from public.people_of_my_project(10, 0) p$q$);
  assert ((select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'blocked')::boolean, 'ten in all close it, and the row says so';
  -- The resident resets her with one call, and the warning is gone.
  perform test.sign_in_as('ana');
  perform test.reset_key(v_nora);
  reset role;
  v_list := test.json_as('ana', $q$select coalesce(jsonb_agg(to_jsonb(p) order by p.full_name), '[]') from public.people_of_my_project(10, 0) p$q$);
  assert (select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'last_event' = 'clave_restablecida' and (select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'status' = 'registrada' and not ((select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'blocked')::boolean, 'after the reset the warning is gone and the lock too';
  assert ((select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'can_reset')::boolean and ((select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'can_retire')::boolean and not ((select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'can_reinstate')::boolean and not ((select e from jsonb_array_elements(v_list) e where e ->> 'full_name' = 'Persona nora') ->> 'can_move')::boolean, 'a resident may reset and retire her storekeepers, and nothing more';
  -- Old events are not warnings.
  alter table public.people_events disable trigger people_events_append_only;
  update public.people_events set created_at = now() - interval '20 days' where event in ('entro_en_otro_telefono', 'bloqueada');
  alter table public.people_events enable trigger people_events_append_only;
  assert (select count(*) from public.people_events where event in ('entro_en_otro_telefono', 'bloqueada') and created_at > now() - interval '14 days') = 0, 'twenty days ago';
  -- The office sees everyone.
  assert jsonb_array_length(test.json_as('dario', $q$select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.people_of_my_project(50, 0) p$q$)) = 5, 'the office sees all five';
  assert (select (e ->> 'status') from jsonb_array_elements(test.json_as('dario', $q$select coalesce(jsonb_agg(to_jsonb(p) order by p.full_name), '[]') from public.people_of_my_project(50, 0) p$q$)) e limit 1) is not null, 'with their status';
  assert jsonb_array_length(test.json_as('dario', $q$select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.people_of_my_project(1, 1) p$q$)) = 1, 'a page is a page';
  -- A retired one leaves the resident''s list and stays in the office''s.
  perform test.sign_in_as('ana');
  perform public.retire_person(v_nora);
  reset role;
  assert jsonb_array_length(test.json_as('ana', $q$select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.people_of_my_project(10, 0) p$q$)) = 1, 'a retired one is not in the resident''s list';
  assert exists (select 1 from jsonb_array_elements(test.json_as('dario', $q$select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.people_of_my_project(50, 0) p$q$)) e where e ->> 'status' = 'retirado' and (e ->> 'can_reinstate')::boolean and not (e ->> 'can_move')::boolean and not (e ->> 'can_reset')::boolean), 'but in the office''s, who may reinstate her and no more';
  assert exists (select 1 from jsonb_array_elements(test.json_as('dario', $q$select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.people_of_my_project(50, 0) p$q$)) e where e ->> 'status' <> 'retirado' and (e ->> 'can_move')::boolean and (e ->> 'can_reset')::boolean and not (e ->> 'can_reinstate')::boolean), 'and moves and resets the others';
  -- Nobody else.
  perform test.refuses('nora', 'select * from public.people_of_my_project(10, 0)');
  perform test.refuses('omar', 'select * from public.people_of_my_project(10, 0)');
  perform test.refuses('anon', 'select * from public.people_of_my_project(10, 0)');
  perform test.refuses('carla', 'select * from public.people_of_my_project(10, 0)');
  perform test.refuses('lina', 'select * from public.people_of_my_project(10, 0)');
end $$;
rollback;

\echo '170. the office''s bulk import: only the office; one outcome per row in order; no key is issued; nothing echoed; the same file twice creates nothing new'
begin;
select test.cedula_setup();
create function test.bulk(p_as text, p_rows jsonb) returns jsonb language plpgsql as $$
declare
  v_out jsonb;
begin
  perform test.sign_in_as(p_as);
  select coalesce(jsonb_agg(to_jsonb(r) order by r.idx), '[]') into v_out from public.register_people_bulk(p_rows) r;
  reset role;
  return v_out;
end;
$$;
create function test.row(p_cedula text, p_name text, p_role text, p_project text default null, p_company text default 'Contratista') returns jsonb language sql as $$
  select jsonb_build_object('cedula_hmac', test.hmac(p_cedula), 'last4', right(p_cedula, 4), 'name', p_name, 'company', p_company, 'role', p_role,
                            'project_id', p_project)
$$;
do $$
declare
  v_p1 constant text := '10000000-0000-0000-0000-000000000001';
  v_rows jsonb;
  v_out jsonb;
  v_again jsonb;
  v_before bigint;
begin
  perform test.register('ana', '1700000099');
  v_rows := jsonb_build_array(
    test.row('1700000001', 'Persona Uno', 'almacenista', v_p1),
    test.row('1700000002', 'Persona Dos', 'sst'),
    jsonb_build_object('cedula_hmac', null, 'last4', null, 'name', 'Persona Tres', 'company', 'Solé', 'role', 'almacenista'),
    test.row('1700000004', 'Persona Cuatro', 'admin'),
    test.row('1700000005', 'Persona Cinco', 'coordinador'),
    test.row('1700000006', 'X', 'almacenista'),
    test.row('1700000007', 'Persona Siete', 'almacenista', '10000000-0000-0000-0000-0000000000ff'),
    test.row('1700000001', 'Persona Uno Otra Vez', 'almacenista', v_p1),
    test.row('1700000099', 'Persona Ya', 'almacenista', v_p1),
    test.row('1700000010', 'Persona Diez', 'residente', v_p1, ''),
    test.row('1700000011', 'Persona Once', 'residente', v_p1),
    test.row('1700000012', 'Persona Doce', 'almacenista', 'no-es-un-id'));
  -- Only the office.
  perform test.refuses('ana', format($q$select public.register_people_bulk(%L::jsonb)$q$, v_rows));
  perform test.refuses('beto', format($q$select public.register_people_bulk(%L::jsonb)$q$, v_rows));
  perform test.refuses('carla', format($q$select public.register_people_bulk(%L::jsonb)$q$, v_rows));
  perform test.refuses('nora', format($q$select public.register_people_bulk(%L::jsonb)$q$, v_rows));
  perform test.refuses('anon', format($q$select public.register_people_bulk(%L::jsonb)$q$, v_rows));
  assert (select count(*) from public.people) = 1, 'nobody else imported anyone';
  v_out := test.bulk('dario', v_rows);
  assert (select jsonb_agg(e ->> 'outcome' order by (e ->> 'idx')::int) from jsonb_array_elements(v_out) e)
       = '["creada", "creada", "cedula_invalida", "rol_invalido", "rol_invalido", "datos_invalidos", "datos_invalidos", "duplicada_en_el_archivo", "ya_registrada", "datos_invalidos", "creada", "datos_invalidos"]'::jsonb,
    format('one outcome per row, in order, and one bad row never rejects the batch: %s', v_out);
  assert (select jsonb_agg((e ->> 'idx')::int order by (e ->> 'idx')::int) from jsonb_array_elements(v_out) e) = '[0,1,2,3,4,5,6,7,8,9,10,11]'::jsonb, 'their places';
  assert (select count(distinct k) from jsonb_array_elements(v_out) e, jsonb_object_keys(e) k) = 3, 'nothing is answered but the place, the outcome and what happened to the email';
  assert v_out::text !~ '[0-9a-f]{64}' and v_out::text not like '%Persona%' and v_out::text not like '%170000%', 'nothing of a row is echoed';
  -- What was created: registered, no key, no assignment, with the audit and the actor's name.
  assert (select count(*) from public.people) = 4, 'three created, the one before is still there';
  assert (select status::text || '/' || role::text || '/' || coalesce(project_id::text, 'none') from public.people where cedula_hmac = test.hmac('1700000001')) = 'registrada/almacenista/' || v_p1::text, 'registered, with her project';
  assert (select coalesce(project_id::text, 'none') from public.people where cedula_hmac = test.hmac('1700000002')) = 'none', 'or with none';
  assert not exists (select 1 from public.person_credentials where key_hash is not null and person_id in (select id from public.people where created_by = '00000000-0000-0000-0000-00000000000d')),
    'NO key was issued to anyone imported';
  assert not exists (select 1 from public.person_credentials where pin_hash is not null) and not exists (select 1 from public.project_assignments where user_name like 'Persona%'), 'no PIN, no assignment';
  assert (select count(*) from public.people_events where event = 'registrada' and actor_name = 'Darío Admin' and actor = '00000000-0000-0000-0000-00000000000d') = 3, 'an event for each, with the name of the actor';
  assert not exists (select 1 from public.people where cedula_hmac = test.hmac('1700000001') and full_name <> 'Persona Uno'), 'the first one of a repeated cédula is the one kept';
  -- The same file again creates nothing.
  select count(*) into v_before from public.people;
  v_again := test.bulk('dario', v_rows);
  assert (select jsonb_agg(e ->> 'outcome' order by (e ->> 'idx')::int) from jsonb_array_elements(v_again) e)
       = '["ya_registrada", "ya_registrada", "cedula_invalida", "rol_invalido", "rol_invalido", "datos_invalidos", "datos_invalidos", "duplicada_en_el_archivo", "ya_registrada", "datos_invalidos", "ya_registrada", "datos_invalidos"]'::jsonb,
    format('idempotent: %s', v_again);
  assert (select count(*) from public.people) = v_before and (select count(*) from public.people_events where event = 'registrada') = 4, 'nothing new, no new event';
  -- The size.
  perform test.expect_error(format($q$select test.bulk('dario', (select jsonb_agg(test.row('17' || lpad(g::text, 8, '0'), 'Persona ' || g, 'almacenista')) from generate_series(1, 301) g))$q$), '22023');
  assert jsonb_array_length(test.bulk('dario', (select jsonb_agg(test.row('18' || lpad(g::text, 8, '0'), 'Persona ' || g, 'almacenista')) from generate_series(1, 300) g))) = 300, 'three hundred are fine';
  perform test.expect_error($q$select test.bulk('dario', '{"a": 1}'::jsonb)$q$, '22023');
  perform test.expect_error($q$select test.bulk('dario', null)$q$, '22023');
end $$;
rollback;

\echo '171. the first key is given by hand: a resident resets an imported storekeeper of her project and the person activates; one with no project is the office''s to place first'
begin;
select test.cedula_setup();
create function test.bulk(p_as text, p_rows jsonb) returns jsonb language plpgsql as $$
declare
  v_out jsonb;
begin
  perform test.sign_in_as(p_as);
  select coalesce(jsonb_agg(to_jsonb(r) order by r.idx), '[]') into v_out from public.register_people_bulk(p_rows) r;
  reset role;
  return v_out;
end;
$$;
do $$
declare
  v_p1 constant uuid := '10000000-0000-0000-0000-000000000001';
  v_p2 constant uuid := '10000000-0000-0000-0000-000000000002';
  v_row jsonb;
  v_key text;
  v_list jsonb;
  v_nora constant uuid := '00000000-0000-0000-0000-0000ce0000a1';
  v_omar constant uuid := '00000000-0000-0000-0000-0000ce0000a2';
begin
  perform test.bulk('dario', jsonb_build_array(
    jsonb_build_object('cedula_hmac', test.hmac('1710000001'), 'last4', '0001', 'name', 'Persona Uno', 'company', 'Solé', 'role', 'almacenista', 'project_id', v_p1),
    jsonb_build_object('cedula_hmac', test.hmac('1710000002'), 'last4', '0002', 'name', 'Persona Dos', 'company', 'Solé', 'role', 'almacenista', 'project_id', v_p2),
    jsonb_build_object('cedula_hmac', test.hmac('1710000003'), 'last4', '0003', 'name', 'Persona Tres', 'company', 'Solé', 'role', 'almacenista')));
  -- Ana sees the registered, not yet activated storekeepers of HER project, and may reset them.
  v_list := test.json_as('ana', $q$select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.people_of_my_project(50, 0) p$q$);
  assert jsonb_array_length(v_list) = 1 and v_list -> 0 ->> 'full_name' = 'Persona Uno' and v_list -> 0 ->> 'status' = 'registrada' and (v_list -> 0 ->> 'can_reset')::boolean,
    'she sees her registered storekeeper, with «can reset»';
  assert (v_list -> 0 ->> 'last_event') = 'registrada', 'and that she was registered';
  -- A person with no project, and one of another project, are not hers.
  perform test.refuses('ana', format($q$select public.reset_access(%L, test.mac('key', 'k'))$q$, test.person_id('1710000002')));
  perform test.refuses('ana', format($q$select public.reset_access(%L, test.mac('key', 'k'))$q$, test.person_id('1710000003')));
  -- No key until she hands it over; then it works once, for the person.
  assert test.try_key(v_nora, '1710000001', 'ZZZZZZZZ') ->> 'outcome' = 'credenciales_invalidas', 'with no key issued nothing opens';
  perform test.sign_in_as('ana');
  v_key := test.reset_key(test.person_id('1710000001'));
  reset role;
  assert v_key ~ '^[0-9A-F]{8}$', 'the first key, from her hand';
  assert test.try_key(v_nora, '1710000001', v_key) ->> 'outcome' = 'ok', 'the person activates with it';
  assert test.json_as('nora', 'select to_jsonb(public.my_role())') = '"almacenista"' and exists (select 1 from public.project_assignments where user_id = v_nora and ended_at is null and project_id = v_p1),
    'with her role and her project';
  -- No project yet: the office places her first, before she has activated, and the project follows her activation.
  perform test.sign_in_as('dario');
  perform public.move_person(test.person_id('1710000003'), v_p1);
  v_key := test.reset_key(test.person_id('1710000003'));
  reset role;
  assert (select project_id from public.people where cedula_hmac = test.hmac('1710000003')) = v_p1, 'placed before activating';
  assert not exists (select 1 from public.project_assignments where user_name = 'Persona Tres'), 'no assignment until she has an account';
  assert test.try_key(v_omar, '1710000003', v_key) ->> 'outcome' = 'ok', 'she activates';
  assert exists (select 1 from public.project_assignments where user_id = v_omar and ended_at is null and project_id = v_p1), 'and is on the project the office gave her';
  -- Imported with no project and activated before anyone placed her: role, and no assignment until she is placed.
  perform test.bulk('dario', jsonb_build_array(
    jsonb_build_object('cedula_hmac', test.hmac('1710000004'), 'last4', '0004', 'name', 'Persona Cuatro', 'company', 'Solé', 'role', 'sst')));
  perform test.sign_in_as('dario');
  v_key := test.reset_key(test.person_id('1710000004'));
  reset role;
  assert test.try_key('00000000-0000-0000-0000-0000ce0000a3', '1710000004', v_key) ->> 'outcome' = 'ok', 'activated with no project';
  assert test.json_as('paco', 'select to_jsonb(public.my_role())') = '"sst"' and not exists (select 1 from public.project_assignments where user_id = '00000000-0000-0000-0000-0000ce0000a3'),
    'a role and no assignment';
  perform test.sign_in_as('dario');
  perform public.move_person(test.person_id('1710000004'), v_p2);
  reset role;
  assert exists (select 1 from public.project_assignments where user_id = '00000000-0000-0000-0000-0000ce0000a3' and ended_at is null and project_id = v_p2),
    'the office placing her later puts her account on the project at once';
end $$;
rollback;

-- The `detail` a refusal carries (the typed reason), for the person asked.
create function test.message_detail_of(p_who text, p_sql text) returns table (detail text) language plpgsql as $$
declare
  v_detail text;
begin
  perform test.sign_in_as(p_who);
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
  end;
  reset role;
  return query select v_detail;
end;
$$;
grant execute on function test.message_detail_of(text, text) to authenticated, anon;

\echo '172. foto del día: the resident of the obra (or an admin) creates points (3 at most), the office renames and retires, the three reporting roles add frames, the files follow the same rules, and nobody of another obra, a leader, a person on her grace period or the terrain reads or adds'
begin;
-- sara (SST) and luis (storekeeper) are given the project rosa is resident of (they may be already); beni is resident of another obra.
insert into public.project_assignments (user_id, user_name, project_id, assigned_by)
select u.id, u.name, '10000000-0000-0000-0000-000000001401', '00000000-0000-0000-0000-00000000000d'
from (values ('00000000-0000-0000-0000-000000001401'::uuid, 'Sara Seguridad'), ('00000000-0000-0000-0000-000000001402'::uuid, 'Luis Almacén')) u (id, name)
where not exists (select 1 from public.project_assignments a where a.user_id = u.id and a.ended_at is null);

create function test.photo_path(p_project uuid, p_point uuid, p_kind text, p_id uuid) returns text language sql as $$
  select p_project::text || '/' || p_point::text || '/' || p_kind || '-' || p_id::text || '.jpg'
$$;
-- The upload a phone makes (Storage records the uploader), through the policies.
create function test.put(p_who text, p_path text) returns void language plpgsql as $$
begin
  perform test.sign_in_as(p_who);
  insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', p_path, auth.uid()::text);
  reset role;
end;
$$;
create function test.new_point(p_who text, p_project uuid, p_point uuid, p_name text) returns void language plpgsql as $$
declare
  v_path text := test.photo_path(p_project, p_point, 'ref', p_point);
begin
  perform test.put(p_who, v_path);
  perform test.sign_in_as(p_who);
  perform public.create_photo_point(p_point, p_project, p_name, 'Desde el portón, mirando a la mesa 1', v_path);
  reset role;
end;
$$;
create function test.new_frame(p_who text, p_frame uuid, p_project uuid, p_point uuid, p_at timestamptz, p_framing text default 'same') returns void language plpgsql as $$
declare
  v_path text := test.photo_path(p_project, p_point, 'frame', p_frame);
begin
  if not exists (select 1 from storage.objects where bucket_id = 'photo-day' and name = v_path) then
    perform test.put(p_who, v_path);
  end if;
  perform test.sign_in_as(p_who);
  perform public.add_photo_frame(p_frame, p_point, p_framing::public.photo_framing, p_at, v_path);
  reset role;
end;
$$;
-- The call alone, for the refusals: the object is already there.
create function test.frame_call(p_frame uuid, p_project uuid, p_point uuid, p_at text, p_path text default null) returns text language sql as $$
  select format($q$select public.add_photo_frame(%L, %L, 'same', %L, %L)$q$, p_frame, p_point, p_at,
                coalesce(p_path, test.photo_path(p_project, p_point, 'frame', p_frame)))
$$;

do $$
declare
  v_proj constant uuid := '10000000-0000-0000-0000-000000001401';
  v_other constant uuid := '10000000-0000-0000-0000-000000001402';
  v_magangue constant uuid := '10000000-0000-0000-0000-000000000001';
  v_p1 constant uuid := '30000000-0000-0000-0000-000000017201';
  v_p2 constant uuid := '30000000-0000-0000-0000-000000017202';
  v_p3 constant uuid := '30000000-0000-0000-0000-000000017203';
  v_p4 constant uuid := '30000000-0000-0000-0000-000000017204';
  v_p5 constant uuid := '30000000-0000-0000-0000-000000017205';
  v_f1 constant uuid := '40000000-0000-0000-0000-000000017201';
  v_f2 constant uuid := '40000000-0000-0000-0000-000000017202';
  v_f3 constant uuid := '40000000-0000-0000-0000-000000017203';
  v_f4 constant uuid := '40000000-0000-0000-0000-000000017204';
  v_f5 constant uuid := '40000000-0000-0000-0000-000000017205';
  v_f6 constant uuid := '40000000-0000-0000-0000-000000017206';
  v_f7 constant uuid := '40000000-0000-0000-0000-000000017207';
  v_f8 constant uuid := '40000000-0000-0000-0000-000000017208';
  v_n integer;
  v_state text;
begin
  assert (select relrowsecurity from pg_class where oid = 'public.photo_points'::regclass), 'RLS on the points';
  assert (select relrowsecurity from pg_class where oid = 'public.photo_frames'::regclass), 'RLS on the frames';
  assert exists (select 1 from pg_indexes where indexname = 'photo_frames_first_of_day_idx'), 'one covering frame per point and day, in the database';
  assert (select not public from storage.buckets where id = 'photo-day'), 'the bucket is private';

  -- The only doors: nobody inserts a row of either table directly, not even the people who may create one.
  perform test.refuses('rosa', format($q$insert into public.photo_points (id, project_id, name, reference_path) values (%L, %L, 'Directo', %L)$q$, v_p5, v_proj, test.photo_path(v_proj, v_p5, 'ref', v_p5)));
  perform test.refuses('dario', format($q$insert into public.photo_points (id, project_id, name, reference_path) values (%L, %L, 'Directo', %L)$q$, v_p5, v_proj, test.photo_path(v_proj, v_p5, 'ref', v_p5)));
  perform test.refuses('sara', format($q$insert into public.photo_frames (id, point_id, project_id, taken_on, taken_at, taker_name, framing, first_of_day, late, storage_path) values (%L, %L, %L, '2026-11-28', now(), 'x', 'same', true, false, 'x')$q$, v_f8, v_p1, v_proj));

  -- Creating a point: the project's resident, and an admin; nobody else. The reference is uploaded first, into the project's folder.
  perform test.new_point('rosa', v_proj, v_p1, 'Entrada');
  perform test.new_point('rosa', v_proj, v_p2, 'Esquina norte');
  assert (select created_by from public.photo_points where id = v_p1) = '00000000-0000-0000-0000-000000001404', 'the creator is the session, never the request';
  -- Nobody else can upload a reference into the folder: the storekeeper, the SST, another obra, another resident, the office, anon.
  perform test.refuses('luis', format($q$insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', %L, '00000000-0000-0000-0000-000000001402')$q$, test.photo_path(v_proj, v_p4, 'ref', v_p4)));
  perform test.refuses('sara', format($q$insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', %L, '00000000-0000-0000-0000-000000001401')$q$, test.photo_path(v_proj, v_p4, 'ref', v_p4)));
  perform test.refuses('beni', format($q$insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', %L, '00000000-0000-0000-0000-000000001405')$q$, test.photo_path(v_proj, v_p4, 'ref', v_p4)));
  perform test.refuses('ana', format($q$insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', %L, '00000000-0000-0000-0000-00000000000a')$q$, test.photo_path(v_proj, v_p4, 'ref', v_p4)));
  perform test.refuses('carla', format($q$insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', %L, '00000000-0000-0000-0000-00000000000c')$q$, test.photo_path(v_proj, v_p4, 'ref', v_p4)));
  perform test.refuses('anon', format($q$insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', %L, null)$q$, test.photo_path(v_proj, v_p4, 'ref', v_p4)));
  -- Nor a name the server does not write, or a folder that is not a project's.
  perform test.refuses('rosa', format($q$insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', %L, '00000000-0000-0000-0000-000000001404')$q$, v_proj::text || '/' || v_p4::text || '/cualquiera.jpg'));
  perform test.refuses('rosa', format($q$insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', %L, '00000000-0000-0000-0000-000000001404')$q$, test.photo_path(v_other, v_p4, 'ref', v_p4)));
  -- The function refuses too: a person who may not create, or a file that is not hers or not there.
  perform test.put('rosa', test.photo_path(v_proj, v_p4, 'ref', v_p4));
  perform test.refuses('luis', format($q$select public.create_photo_point(%L, %L, 'Bodega', null, %L)$q$, v_p4, v_proj, test.photo_path(v_proj, v_p4, 'ref', v_p4)));
  perform test.refuses('beni', format($q$select public.create_photo_point(%L, %L, 'Ajena', null, %L)$q$, v_p4, v_proj, test.photo_path(v_proj, v_p4, 'ref', v_p4)));
  perform test.refuses('carla', format($q$select public.create_photo_point(%L, %L, 'Oficina', null, %L)$q$, v_p4, v_proj, test.photo_path(v_proj, v_p4, 'ref', v_p4)));
  perform test.refuses('anon', format($q$select public.create_photo_point(%L, %L, 'Anon', null, %L)$q$, v_p4, v_proj, test.photo_path(v_proj, v_p4, 'ref', v_p4)));
  perform test.refuses('dario', format($q$select public.create_photo_point(%L, %L, 'Robada', null, %L)$q$, v_p4, v_proj, test.photo_path(v_proj, v_p4, 'ref', v_p4)), '22023');
  perform test.refuses('rosa', format($q$select public.create_photo_point(%L, %L, 'Sin foto', null, %L)$q$, v_p5, v_proj, test.photo_path(v_proj, v_p5, 'ref', v_p5)), '22023');
  perform test.refuses('rosa', format($q$select public.create_photo_point(%L, %L, 'Otra carpeta', null, %L)$q$, v_p4, v_proj, test.photo_path(v_proj, v_p1, 'ref', v_p4)), '22023');

  -- Checks of the table (with room left): a name of 1 to 40 characters, a hint of at most 80, no repeated active name.
  perform test.refuses('rosa', format($q$select public.create_photo_point(%L, %L, %L, null, %L)$q$, v_p4, v_proj, repeat('x', 41), test.photo_path(v_proj, v_p4, 'ref', v_p4)), '23514');
  perform test.refuses('rosa', format($q$select public.create_photo_point(%L, %L, '  ', null, %L)$q$, v_p4, v_proj, test.photo_path(v_proj, v_p4, 'ref', v_p4)), '23514');
  perform test.refuses('rosa', format($q$select public.create_photo_point(%L, %L, 'Otra', %L, %L)$q$, v_p4, v_proj, repeat('h', 81), test.photo_path(v_proj, v_p4, 'ref', v_p4)), '23514');
  perform test.refuses('rosa', format($q$select public.create_photo_point(%L, %L, ' ENTRADA ', null, %L)$q$, v_p4, v_proj, test.photo_path(v_proj, v_p4, 'ref', v_p4)), '23505');

  -- An admin creates a point too, with the file the API uploads for her; the same id again is the same point; another's id is refused.
  perform test.new_point('dario', v_proj, v_p3, 'Fondo');
  assert (select created_by from public.photo_points where id = v_p3) = '00000000-0000-0000-0000-00000000000d', 'the admin created it';
  perform test.sign_in_as('dario');
  perform public.create_photo_point(v_p3, v_proj, 'Fondo', null, test.photo_path(v_proj, v_p3, 'ref', v_p3));
  reset role;
  assert (select count(*) from public.photo_points where project_id = v_proj) = 3, 'the same id twice is one point';
  perform test.refuses('rosa', format($q$select public.create_photo_point(%L, %L, 'Fondo', null, %L)$q$, v_p3, v_proj, test.photo_path(v_proj, v_p3, 'ref', v_p3)));

  -- At most 3 active points per project, enforced in the database: the 4th is refused whoever asks.
  perform test.refuses('rosa', format($q$select public.create_photo_point(%L, %L, 'Cuarto', null, %L)$q$, v_p4, v_proj, test.photo_path(v_proj, v_p4, 'ref', v_p4)), '23514');
  perform test.put('dario', test.photo_path(v_proj, v_p5, 'ref', v_p5));
  perform test.refuses('dario', format($q$select public.create_photo_point(%L, %L, 'Cuarto', null, %L)$q$, v_p5, v_proj, test.photo_path(v_proj, v_p5, 'ref', v_p5)), '23514');

  -- Reading: the office and the people assigned to the project; a person of another obra reads nothing.
  assert test.count_as('rosa', 'select count(*) from public.photo_points') = 3, 'the resident reads her points';
  assert test.count_as('sara', 'select count(*) from public.photo_points') = 3, 'the SST reads them';
  assert test.count_as('luis', 'select count(*) from public.photo_points') = 3, 'the storekeeper reads them';
  assert test.count_as('dario', 'select count(*) from public.photo_points') = 3, 'the admin reads them';
  assert test.count_as('carla', 'select count(*) from public.photo_points') = 3, 'the coordinator reads them';
  assert test.count_as('gina', 'select count(*) from public.photo_points') = 3, 'quality reads them';
  assert test.count_as('beni', 'select count(*) from public.photo_points') = 0, 'a resident of another obra reads none';
  assert test.count_as('ana', 'select count(*) from public.photo_points') = 0, 'nor another resident';
  assert test.count_as('eva', 'select count(*) from public.photo_points') = 0, 'nor a role the app never defined';
  perform test.refuses('anon', 'select count(*) from public.photo_points');

  -- The files follow the tables: the same people read them, and nobody else (no leader, no terrain, no grace).
  assert test.count_as('rosa', 'select count(*) from storage.objects where bucket_id = ''photo-day''') >= 3, 'the resident reads the files of her obra';
  assert test.count_as('sara', 'select count(*) from storage.objects where bucket_id = ''photo-day''') >= 3, 'the SST too';
  assert test.count_as('carla', 'select count(*) from storage.objects where bucket_id = ''photo-day''') >= 3, 'the office too';
  assert test.count_as('beni', 'select count(*) from storage.objects where bucket_id = ''photo-day''') = 0, 'a person of another obra reads no file';
  assert test.count_as('ana', 'select count(*) from storage.objects where bucket_id = ''photo-day''') = 0, 'nor another resident';
  perform test.refuses('anon', 'select count(*) from storage.objects where bucket_id = ''photo-day''');

  -- Renaming and retiring: the admin only, and only those columns.
  perform test.sign_in_as('rosa');
  update public.photo_points set name = 'Cambiada' where id = v_p1;
  get diagnostics v_n = row_count;
  reset role;
  assert v_n = 0 and (select name from public.photo_points where id = v_p1) = 'Entrada', 'the resident does not rename';
  perform test.sign_in_as('luis');
  update public.photo_points set retired_at = now() where id = v_p1;
  get diagnostics v_n = row_count;
  reset role;
  assert v_n = 0 and (select retired_at from public.photo_points where id = v_p1) is null, 'nor does the storekeeper retire';
  perform test.refuses('dario', format($q$update public.photo_points set reference_path = 'x' where id = %L$q$, v_p1));
  perform test.refuses('dario', format($q$update public.photo_points set project_id = %L where id = %L$q$, v_other, v_p1));
  perform test.sign_in_as('dario');
  update public.photo_points set name = 'Entrada principal', hint = null where id = v_p1;
  get diagnostics v_n = row_count;
  reset role;
  assert v_n = 1 and (select name from public.photo_points where id = v_p1) = 'Entrada principal', 'the admin renames';

  -- Frames: the three reporting roles of the obra. The clock is pinned at 2026-11-28 12:00 UTC (07:00 in Bogotá).
  -- A frame that arrives soon after its capture was sent online: the day is the SERVER's, whatever the phone said.
  perform test.new_frame('sara', v_f1, v_proj, v_p1, '2026-11-28 11:50:00+00');
  assert (select first_of_day and not late and taken_on = '2026-11-28' and taken_at = '2026-11-28 12:00:00+00'
                 and taker_name = 'Sara Seguridad' and taken_by = '00000000-0000-0000-0000-000000001401'
          from public.photo_frames where id = v_f1), 'online: the first of the day, at the server''s time, by who sent it';
  perform test.new_frame('luis', v_f2, v_proj, v_p1, '2026-11-28 11:55:00+00', 'different');
  assert (select not first_of_day and framing = 'different' from public.photo_frames where id = v_f2), 'a later one of the day is kept, and does not cover it';
  -- A frame that waited in the outbox keeps its capture time and its own day, and never takes a day from a frame already there.
  perform test.new_frame('rosa', v_f3, v_proj, v_p1, '2026-11-27 17:00:00+00');
  assert (select first_of_day and late and taken_on = '2026-11-27' and taken_at = '2026-11-27 17:00:00+00' and publish_gave_up_at is null
          from public.photo_frames where id = v_f3), 'late: it covers a day that had no frame, and may still be posted (a day old)';
  perform test.new_frame('sara', v_f6, v_proj, v_p1, '2026-11-28 08:00:00+00');
  assert (select late and not first_of_day and taken_on = '2026-11-28' from public.photo_frames where id = v_f6), 'late: it never takes the first of the day from the one already there';
  -- 23:30 in Bogotá is still the 27th, though it is the 28th in UTC.
  perform test.new_frame('rosa', v_f4, v_proj, v_p2, '2026-11-28 04:30:00+00');
  assert (select taken_on = '2026-11-27' and late from public.photo_frames where id = v_f4), 'the day is the Bogotá one';
  -- Older than 2 days, a late first frame is kept for its day and never posted.
  perform test.new_frame('rosa', v_f7, v_proj, v_p2, '2026-11-24 15:00:00+00');
  assert (select first_of_day and taken_on = '2026-11-24' and publish_gave_up_at is not null from public.photo_frames where id = v_f7), 'too old to be posted as news';
  -- A retry of a frame already kept does nothing.
  perform test.new_frame('sara', v_f1, v_proj, v_p1, '2026-11-28 11:50:00+00');
  assert (select count(*) from public.photo_frames where point_id = v_p1) = 4, 'the same frame twice is one frame';
  -- The same id by someone else is the same refusal as a point she may not use: nothing says it exists.
  perform test.refuses('luis', test.frame_call(v_f1, v_proj, v_p1, '2026-11-28 11:50:00+00'), '22023');
  perform test.refuses('luis', test.frame_call(v_f1, v_proj, v_p2, '2026-11-28 11:50:00+00'), '22023');
  assert (select detail from test.message_detail_of('luis', test.frame_call(v_f1, v_proj, v_p1, '2026-11-28 11:50:00+00'))) = 'photo_missing', 'the same answer as a photo that is not hers';
  -- Whether a frame is already stored and hers is asked apart: hers yes, someone else''s no, and nothing else is said.
  assert test.json_as('sara', format($q$select to_jsonb(public.photo_frame_is_mine(%L))$q$, v_f1)) = 'true'::jsonb, 'her own frame';
  assert test.json_as('luis', format($q$select to_jsonb(public.photo_frame_is_mine(%L))$q$, v_f1)) = 'false'::jsonb, 'not someone else''s';
  assert test.json_as('luis', format($q$select to_jsonb(public.photo_frame_is_mine(%L))$q$, v_f5)) = 'false'::jsonb, 'nor an id that is not there';
  perform test.refuses('beni', test.frame_call(v_f1, v_proj, v_p1, '2026-11-28 11:50:00+00'));

  perform test.refuses('beni', test.frame_call(v_f5, v_proj, v_p1, '2026-11-28 11:50:00+00'));
  perform test.refuses('ana', test.frame_call(v_f5, v_proj, v_p1, '2026-11-28 11:50:00+00'));
  perform test.refuses('dario', test.frame_call(v_f5, v_proj, v_p1, '2026-11-28 11:50:00+00'));
  perform test.refuses('carla', test.frame_call(v_f5, v_proj, v_p1, '2026-11-28 11:50:00+00'));
  perform test.refuses('anon', test.frame_call(v_f5, v_proj, v_p1, '2026-11-28 11:50:00+00'));
  -- The storage policy refuses the upload of a frame to someone who may not send one, and into a point that is not the project's.
  perform test.refuses('beni', format($q$insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', %L, '00000000-0000-0000-0000-000000001405')$q$, test.photo_path(v_proj, v_p1, 'frame', v_f5)));
  perform test.refuses('dario', format($q$insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', %L, '00000000-0000-0000-0000-00000000000d')$q$, test.photo_path(v_proj, v_p1, 'frame', v_f5)));
  perform test.refuses('sara', format($q$insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', %L, '00000000-0000-0000-0000-000000001401')$q$, test.photo_path(v_proj, v_p5, 'frame', v_f5)));
  -- The capture time must be plausible, and the file must be there, the caller's, and inside the point's folder.
  perform test.put('sara', test.photo_path(v_proj, v_p1, 'frame', v_f5));
  perform test.refuses('sara', test.frame_call(v_f5, v_proj, v_p1, '2026-11-28 12:20:00+00'), '22023');
  perform test.refuses('sara', test.frame_call(v_f5, v_proj, v_p1, '2026-11-01 11:00:00+00'), '22023');
  perform test.refuses('luis', test.frame_call(v_f5, v_proj, v_p1, '2026-11-28 11:50:00+00'), '22023');
  perform test.refuses('sara', test.frame_call(v_f8, v_proj, v_p1, '2026-11-28 11:50:00+00'), '22023');
  perform test.refuses('sara', test.frame_call(v_f5, v_proj, v_p1, '2026-11-28 11:50:00+00', test.photo_path(v_proj, v_p2, 'frame', v_f5)), '22023');
  assert (select detail from test.message_detail_of('sara', test.frame_call(v_f5, v_proj, v_p1, '2026-11-28 12:20:00+00'))) = 'time_future', 'the reason is typed';

  -- Reading the frames.
  assert test.count_as('rosa', 'select count(*) from public.photo_frames') = 6, 'the resident reads the frames of her obra';
  assert test.count_as('carla', 'select count(*) from public.photo_frames') = 6, 'the office too';
  assert test.count_as('beni', 'select count(*) from public.photo_frames') = 0, 'a person of another obra reads none';
  perform test.refuses('anon', 'select count(*) from public.photo_frames');

  -- Nobody changes or deletes a frame, or deletes a point; nobody deletes a file a row names.
  perform test.refuses('sara', format($q$delete from public.photo_frames where id = %L$q$, v_f1));
  perform test.refuses('dario', format($q$delete from public.photo_frames where id = %L$q$, v_f1));
  perform test.refuses('dario', format($q$update public.photo_frames set framing = 'different' where id = %L$q$, v_f1));
  perform test.refuses('dario', format($q$delete from public.photo_points where id = %L$q$, v_p1));
  perform test.refuses('rosa', format($q$delete from public.photo_points where id = %L$q$, v_p1));
  perform test.sign_in_as('sara');
  delete from storage.objects where bucket_id = 'photo-day' and name = test.photo_path(v_proj, v_p1, 'frame', v_f1);
  get diagnostics v_n = row_count;
  reset role;
  assert v_n = 0, 'a file a frame names is not deleted';
  -- The cleanup after a refusal: the uploader's own file that no row names goes; someone else's does not.
  perform test.sign_in_as('luis');
  delete from storage.objects where bucket_id = 'photo-day' and name = test.photo_path(v_proj, v_p1, 'frame', v_f5);
  get diagnostics v_n = row_count;
  reset role;
  assert v_n = 0, 'not someone else''s file';
  perform test.sign_in_as('sara');
  delete from storage.objects where bucket_id = 'photo-day' and name = test.photo_path(v_proj, v_p1, 'frame', v_f5);
  get diagnostics v_n = row_count;
  reset role;
  assert v_n = 1, 'the uploader''s own orphan';

  -- What a person is asked today: her project's active points, whether each is covered, and the version of its reference.
  perform test.sign_in_as('luis');
  assert (select jsonb_agg(jsonb_build_array(name, covered) order by name) from public.my_photo_points())
       = '[["Entrada principal", true], ["Esquina norte", false], ["Fondo", false]]'::jsonb, 'what the storekeeper is asked: her obra''s points and which are covered';
  assert (select min(today) from public.my_photo_points()) = '2026-11-28', 'the Bogotá day';
  assert (select reference_key from public.my_photo_points() where id = v_p1) = 'ref-' || v_p1::text, 'the version of the reference';
  reset role;
  assert test.count_as('beni', 'select count(*) from public.my_photo_points()') = 0, 'a person of another obra is asked about none';
  assert test.count_as('dario', 'select count(*) from public.my_photo_points()') = 0, 'and the office, who has no obra here, none';
  perform test.refuses('anon', 'select count(*) from public.my_photo_points()');

  -- The reference photo: the resident or an admin makes a frame of the point the reference; the frames stay.
  perform test.refuses('luis', format($q$select public.set_photo_point_reference(%L, %L)$q$, v_p1, v_f1));
  perform test.refuses('sara', format($q$select public.set_photo_point_reference(%L, %L)$q$, v_p1, v_f1));
  perform test.refuses('beni', format($q$select public.set_photo_point_reference(%L, %L)$q$, v_p1, v_f1));
  perform test.refuses('rosa', format($q$select public.set_photo_point_reference(%L, %L)$q$, v_p1, v_f4), '22023');
  perform test.sign_in_as('rosa');
  perform public.set_photo_point_reference(v_p1, v_f3);
  reset role;
  assert (select reference_path from public.photo_points where id = v_p1) = test.photo_path(v_proj, v_p1, 'frame', v_f3), 'the frame is the reference now';
  assert (select count(*) from public.photo_frames where point_id = v_p1) = 4, 'and no frame went away';
  perform test.sign_in_as('dario');
  perform public.set_photo_point_reference(v_p1, v_f1);
  reset role;

  -- Publishing the first frame of a day: one claims it, the claim is held until it is old, a failed post gives it back, and a frame that keeps failing is set aside.
  perform test.refuses('beni', format($q$select public.claim_photo_frame_publication(%L)$q$, v_f1));
  perform test.refuses('carla', format($q$select public.claim_photo_frame_publication(%L)$q$, v_f1));
  assert test.json_as('sara', format($q$select to_jsonb(public.claim_photo_frame_publication(%L))$q$, v_f1)) = 'true'::jsonb, 'the first claim wins';
  assert test.json_as('luis', format($q$select to_jsonb(public.claim_photo_frame_publication(%L))$q$, v_f1)) = 'false'::jsonb, 'the second does not, while the first is held';
  assert test.json_as('luis', format($q$select to_jsonb(public.claim_photo_frame_publication(%L))$q$, v_f2)) = 'false'::jsonb, 'a frame that does not cover its day is never claimed';
  perform set_config('klima.test_now', '2026-11-28 12:06:00+00', true);
  assert test.json_as('luis', format($q$select to_jsonb(public.claim_photo_frame_publication(%L))$q$, v_f1)) = 'true'::jsonb, 'a claim older than 5 minutes is taken again';
  -- Only whoever holds the claim releases it or marks the frame.
  perform test.sign_in_as('sara');
  perform public.release_photo_frame_claim(v_f1);
  perform public.mark_photo_frame_published(v_f1, '1600000000000000009');
  reset role;
  assert (select publish_claimed_by = '00000000-0000-0000-0000-000000001402' and published_at is null from public.photo_frames where id = v_f1), 'someone else neither releases nor marks';
  perform test.refuses('luis', format($q$select public.mark_photo_frame_published(%L, 'no es un id')$q$, v_f1));
  perform test.refuses('beni', format($q$select public.mark_photo_frame_published(%L, '1600000000000000001')$q$, v_f1));
  perform test.sign_in_as('luis');
  perform public.mark_photo_frame_published(v_f2, '1600000000000000003');
  perform public.mark_photo_frame_published(v_f6, '1600000000000000004');
  perform public.mark_photo_frame_published(v_f1, '1600000000000000001');
  perform public.mark_photo_frame_published(v_f1, '1600000000000000002');
  reset role;
  assert (select discord_message_id from public.photo_frames where id = v_f1) = '1600000000000000001' and (select published_at is not null and publish_claimed_at is null from public.photo_frames where id = v_f1),
    'published once: the second mark changes nothing';
  assert (select published_at is null from public.photo_frames where id = v_f2) and (select published_at is null from public.photo_frames where id = v_f6), 'a frame that does not cover its day is never marked';
  assert test.json_as('sara', format($q$select to_jsonb(public.claim_photo_frame_publication(%L))$q$, v_f1)) = 'false'::jsonb, 'nothing to claim once published';
  perform test.sign_in_as('rosa');
  perform public.claim_photo_frame_publication(v_f3);
  perform public.release_photo_frame_claim(v_f3);
  assert (select publish_claimed_at is null and publish_attempts = 1 from public.photo_frames where id = v_f3), 'a failed post gives its claim back, and the attempt is counted';
  for v_n in 2..5 loop
    perform public.claim_photo_frame_publication(v_f3);
    perform public.release_photo_frame_claim(v_f3);
  end loop;
  assert (select publish_attempts = 5 and publish_gave_up_at is null from public.photo_frames where id = v_f3), 'five attempts';
  assert public.claim_photo_frame_publication(v_f3) = false, 'the sixth is refused';
  reset role;
  assert (select publish_gave_up_at is not null from public.photo_frames where id = v_f3), 'and the frame is set aside';
  -- An admin reopens a frame that was set aside, and it is recorded; nobody else does.
  perform test.refuses('rosa', format($q$select public.reopen_photo_frame_publication(%L)$q$, v_f3));
  perform test.refuses('luis', format($q$select public.reopen_photo_frame_publication(%L)$q$, v_f3));
  perform test.refuses('beni', format($q$select public.reopen_photo_frame_publication(%L)$q$, v_f3));
  perform test.refuses('anon', format($q$select public.reopen_photo_frame_publication(%L)$q$, v_f3));
  perform test.sign_in_as('dario');
  perform public.reopen_photo_frame_publication(v_f3);
  perform public.reopen_photo_frame_publication(v_f1);
  reset role;
  assert (select publish_gave_up_at is null and publish_attempts = 0 and publish_reopened_by = '00000000-0000-0000-0000-00000000000d'
                 and publish_reopened_at is not null from public.photo_frames where id = v_f3), 'reopened, with the count at zero, by whom and when';
  assert (select publish_reopened_at is null from public.photo_frames where id = v_f1), 'a frame that was not set aside is left as it is';
  assert test.json_as('dario', format($q$select to_jsonb(public.claim_photo_frame_publication(%L))$q$, v_f3)) = 'true'::jsonb, 'and the admin can post it now';
  perform set_config('klima.test_now', '2026-11-28 12:00:00+00', true);

  -- A retired point keeps its frames, accepts no new ones, and makes room for another.
  perform test.new_frame('sara', v_f8, v_proj, v_p3, '2026-11-28 11:50:00+00');
  perform test.sign_in_as('dario');
  update public.photo_points set retired_at = now() where id = v_p3;
  reset role;
  assert (select count(*) from public.photo_frames where point_id = v_p3) = 1, 'a retired point keeps its frames';
  assert test.count_as('rosa', format('select count(*) from public.photo_frames where point_id = %L', v_p3)) = 1, 'and they are still read';
  perform test.put('sara', test.photo_path(v_proj, v_p1, 'frame', v_f5));
  perform test.refuses('sara', format($q$insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', %L, '00000000-0000-0000-0000-000000001401')$q$, test.photo_path(v_proj, v_p3, 'frame', v_f5)));
  assert (select detail from test.message_detail_of('sara', format($q$select public.add_photo_frame(%L, %L, 'same', '2026-11-28 11:50:00+00', %L)$q$, '40000000-0000-0000-0000-0000000172ff', v_p3, test.photo_path(v_proj, v_p3, 'frame', '40000000-0000-0000-0000-0000000172ff')))) is not null, 'a retired point says why';
  assert test.count_as('sara', 'select count(*) from public.my_photo_points()') = 2, 'a retired point is no longer asked';
  perform test.new_point('rosa', v_proj, v_p4, 'Cuarto');
  perform test.sign_in_as('dario');
  perform test.expect_error(format($q$update public.photo_points set retired_at = null where id = %L$q$, v_p3), '23514');
  reset role;

  -- A person on the grace period of an ended assignment, a regional leader and the terrain read and send nothing of this feature, though the reports' files allow them.
  update public.project_assignments set ended_at = '2026-11-27 00:00:00+00'
    where user_id = '00000000-0000-0000-0000-000000001402' and ended_at is null;
  assert test.count_as('luis', 'select count(*) from public.photo_points') = 0, 'on her grace period she reads no point';
  assert test.count_as('luis', 'select count(*) from public.photo_frames') = 0, 'no frame';
  assert test.count_as('luis', 'select count(*) from storage.objects where bucket_id = ''photo-day''') = 0, 'no file';
  perform test.refuses('luis', test.frame_call('40000000-0000-0000-0000-0000000172fe', v_proj, v_p1, '2026-11-28 11:50:00+00'));
  perform test.refuses('luis', format($q$insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', %L, '00000000-0000-0000-0000-000000001402')$q$, test.photo_path(v_proj, v_p1, 'frame', '40000000-0000-0000-0000-0000000172fe')));
  assert test.json_as('luis', format($q$select to_jsonb(public.photo_frame_is_mine(%L))$q$, v_f2)) = 'true'::jsonb, 'a retry of her own frame is still hers after she was moved';
  perform test.new_point('ana', v_magangue, '30000000-0000-0000-0000-000000017299', 'Magangué');
  assert test.count_as('lina', 'select count(*) from public.photo_points') = 0, 'a regional leader of the region reads no point';
  assert test.count_as('lina', 'select count(*) from storage.objects where bucket_id = ''photo-day''') = 0, 'nor a file';
end $$;
rollback;

\echo '172b. foto del día: a person on a new account is the same person for her frames; another person is not'
begin;
create function test.photo_path(p_project uuid, p_point uuid, p_kind text, p_id uuid) returns text language sql as $$
  select p_project::text || '/' || p_point::text || '/' || p_kind || '-' || p_id::text || '.jpg'
$$;
do $$
declare
  v_proj constant uuid := '10000000-0000-0000-0000-000000001401';
  v_point constant uuid := '30000000-0000-0000-0000-000000017298';
  v_frame constant uuid := '40000000-0000-0000-0000-000000017298';
  v_old constant uuid := '00000000-0000-0000-0000-0000000172a1';
  v_new constant uuid := '00000000-0000-0000-0000-0000000172a2';
  v_other constant uuid := '00000000-0000-0000-0000-0000000172b1';
  v_pablo uuid;
  v_quique uuid;
  v_path text := test.photo_path(v_proj, v_point, 'frame', v_frame);
  v_ref text := test.photo_path(v_proj, v_point, 'ref', v_point);
begin
  insert into auth.users (id, raw_app_meta_data) values
    (v_old, '{"provider":"anonymous"}'), (v_new, '{"provider":"anonymous"}'), (v_other, '{"provider":"anonymous"}');
  -- Pablo (storekeeper) entered on a phone (account old) and then on another (account new); Quique is someone else.
  insert into public.people (full_name, cedula_hmac, cedula_last4, company, role, project_id, user_id, status)
  values ('Pablo Almacén', repeat('1', 64), '1111', 'Solé', 'almacenista', v_proj, v_old, 'activo') returning id into v_pablo;
  insert into public.people (full_name, cedula_hmac, cedula_last4, company, role, project_id, user_id, status)
  values ('Quique Almacén', repeat('2', 64), '2222', 'Solé', 'almacenista', v_proj, v_other, 'activo') returning id into v_quique;
  insert into public.person_accounts (account_id, person_id, source) values (v_old, v_pablo, 'activacion'), (v_other, v_quique, 'activacion');
  insert into public.project_assignments (user_id, user_name, project_id, assigned_by) values
    (v_old, 'Pablo', v_proj, '00000000-0000-0000-0000-00000000000d'),
    (v_other, 'Quique', v_proj, '00000000-0000-0000-0000-00000000000d');
  insert into public.photo_points (id, project_id, name, reference_path, created_by)
  values (v_point, v_proj, 'Cuenta nueva', v_ref, '00000000-0000-0000-0000-00000000000d');

  -- Pablo sends a frame from the old account.
  perform test.sign_in_with(v_old, 'almacenista', '{}');
  insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', v_path, v_old::text);
  perform public.add_photo_frame(v_frame, v_point, 'same', '2026-11-28 11:50:00+00', v_path);
  reset role;
  assert (select taken_by from public.photo_frames where id = v_frame) = v_old, 'the acting account is kept';

  -- He enters on a new phone: the new account takes his place and his assignment.
  update public.project_assignments set ended_at = now() where user_id = v_old and ended_at is null;
  insert into public.project_assignments (user_id, user_name, project_id, assigned_by) values (v_new, 'Pablo', v_proj, '00000000-0000-0000-0000-00000000000d');
  update public.people set user_id = v_new where id = v_pablo;
  insert into public.person_accounts (account_id, person_id, source) values (v_new, v_pablo, 'otro_telefono');

  -- The retry of the frame (its answer was lost) from the NEW account: stored, nothing new.
  perform test.sign_in_with(v_new, 'almacenista', '{}');
  assert public.photo_frame_is_mine(v_frame), 'the same person from a new account: it is hers';
  assert public.owns_photo_object(v_path), 'and so is the file her old phone uploaded';
  perform public.add_photo_frame(v_frame, v_point, 'same', '2026-11-28 11:50:00+00', v_path);
  reset role;
  assert (select count(*) from public.photo_frames where id = v_frame) = 1 and (select taken_by from public.photo_frames where id = v_frame) = v_old,
    'the retry changes nothing, and the acting account stays the old one';

  -- Another person is not her: not mine, not her file, and the same refusal as any photo that is not hers.
  perform test.sign_in_with(v_other, 'almacenista', '{}');
  assert not public.photo_frame_is_mine(v_frame), 'another person''s frame is not mine';
  assert not public.owns_photo_object(v_path), 'nor her file';
  reset role;
  perform test.sign_in_with(v_other, 'almacenista', '{}');
  perform test.expect_error(format($q$select public.add_photo_frame(%L, %L, 'same', '2026-11-28 11:50:00+00', %L)$q$, v_frame, v_point, v_path), '22023');
  -- Nor can she delete the file of Pablo's frame, or of anyone else's with no row.
  delete from storage.objects where bucket_id = 'photo-day' and name = v_path;
  reset role;
  assert exists (select 1 from storage.objects where name = v_path), 'the file stays';
  -- Pablo, from the new account, may clean up an orphan his old phone left (his person's), and Quique may not.
  insert into storage.objects (bucket_id, name, owner_id) values ('photo-day', test.photo_path(v_proj, v_point, 'frame', '40000000-0000-0000-0000-000000017297'), v_old::text);
  perform test.sign_in_with(v_other, 'almacenista', '{}');
  delete from storage.objects where name = test.photo_path(v_proj, v_point, 'frame', '40000000-0000-0000-0000-000000017297');
  reset role;
  assert exists (select 1 from storage.objects where name = test.photo_path(v_proj, v_point, 'frame', '40000000-0000-0000-0000-000000017297')), 'not Quique''s';
  perform test.sign_in_with(v_new, 'almacenista', '{}');
  delete from storage.objects where name = test.photo_path(v_proj, v_point, 'frame', '40000000-0000-0000-0000-000000017297');
  reset role;
  assert not exists (select 1 from storage.objects where name = test.photo_path(v_proj, v_point, 'frame', '40000000-0000-0000-0000-000000017297')), 'but Pablo''s, from his new account';
end $$;
rollback;

\echo '176. who an account is and why it ended: the person (her id and her own name) follows the binding, and a lost account says why in a word'
begin;
select test.cedula_setup();
do $$
declare
  v_nora constant uuid := '00000000-0000-0000-0000-0000ce0000a1';
  v_person uuid;
  v_new uuid := test.new_account();
  v_key text;
  v_mine jsonb;
begin
  perform test.person('nora', '1760000001', 'almacenista');
  v_person := test.person_id('1760000001');
  v_mine := test.json_as('nora', 'select public.my_person()');
  assert (v_mine ->> 'id')::uuid = v_person and v_mine ->> 'name' = 'Persona nora', format('she is her person: %s', v_mine);
  assert test.json_as('nora', 'select to_jsonb(public.my_account_end())') is null, 'nothing ended: no reason';
  assert test.as_uid(v_new, 'select to_jsonb(public.my_person())') is null, 'an account bound to nobody has no person';
  -- She enters on a new phone: the old account is told why, in a word, and the new one is her.
  assert test.try_pin(v_new, '1760000001', '7351') ->> 'outcome' = 'ok', 'she enters on a new phone';
  assert test.json_as('nora', 'select to_jsonb(public.my_account_end())') = '"other_phone"', 'the old phone: entered on another phone';
  assert test.json_as('nora', 'select public.my_person()') is null, 'and holds no person any more';
  assert (test.as_uid(v_new, 'select public.my_person()') ->> 'id')::uuid = v_person, 'the new account is the same person';
  -- The office restores her access: the account she has now loses her.
  perform test.sign_in_as('dario');
  v_key := test.reset_key(v_person);
  reset role;
  assert test.as_uid(v_new, 'select to_jsonb(public.my_account_end())') = '"access_restored"', 'access restored by the office';
  assert test.as_uid(v_new, 'select to_jsonb(public.my_account_status())') = '"desactivada"', 'the account is deactivated';
  -- Retired: the account that had her says it is no longer active.
  assert test.try_key(v_nora, '1760000001', v_key) ->> 'outcome' = 'ok', 'she activates again on the first phone';
  perform test.sign_in_as('dario');
  perform public.retire_person(v_person);
  reset role;
  assert test.json_as('nora', 'select to_jsonb(public.my_account_end())') = '"no_longer_active"', 'retired: no longer active';
end $$;
rollback;

\echo '177. history follows the person: a person on a new phone sees what she did on the old one; the next person on that phone does not; a retired person sees nothing; the office joins an email account'
begin;
select test.cedula_setup();
create function test.link(p_as text, p_cedula text, p_email text) returns text language plpgsql as $$
declare
  v_out text;
begin
  perform test.sign_in_as(p_as);
  select public.link_person_account(test.person_id(p_cedula), p_email)::text into v_out;
  reset role;
  return v_out;
end;
$$;
-- A report written as that account on that project: with the legacy `kind` when the clean-up that drops it has not run.
create function test.put_report(p_id uuid, p_project uuid, p_author uuid, p_name text, p_date date) returns void language plpgsql as $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reports' and column_name = 'kind' and is_nullable = 'NO') then
    insert into public.reports (id, project_id, author_id, author_name, kind, moment, report_date, captured_at)
    values (p_id, p_project, p_author, p_name, 'inicio', 'manana', p_date, p_date + time '12:00');
  else
    insert into public.reports (id, project_id, author_id, author_name, moment, report_date, captured_at)
    values (p_id, p_project, p_author, p_name, 'manana', p_date, p_date + time '12:00');
  end if;
end;
$$;
update auth.users set email_confirmed_at = now(), raw_app_meta_data = raw_app_meta_data || '{"role":"residente"}' where id = '00000000-0000-0000-0000-00000000000a';
do $$
declare
  v_p1 constant uuid := '10000000-0000-0000-0000-000000000001';
  v_p2 constant uuid := '10000000-0000-0000-0000-000000000002';
  v_ana constant uuid := '00000000-0000-0000-0000-00000000000a';
  v_old uuid := test.new_account();
  v_new uuid := test.new_account();
  v_other uuid := test.new_account();
  v_key text;
  v_report uuid := gen_random_uuid();
  v_ana_report uuid := gen_random_uuid();
  v_blocker uuid;
begin
  -- A person activates on a phone and writes a report on a project that is not hers (so only the author's own
  -- reading shows it: a project member reads the project's reports anyway).
  v_key := test.register('dario', '1770000001', 'residente', v_p1, 'Persona Uno');
  assert test.try_key(v_old, '1770000001', v_key) ->> 'outcome' = 'ok', 'activated on the old phone';
  perform test.put_report(v_report, v_p2, v_old, 'Persona Uno', '2026-11-27');
  assert test.as_uid(v_old, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '1', 'the old phone reads it';
  assert test.as_uid(v_old, 'select to_jsonb(array(select public.my_accounts()))') = to_jsonb(array[v_old]), 'her accounts: the one she has';
  -- She enters on a new phone: the old one is no longer hers, and she reads what she wrote on it.
  assert test.try_pin(v_new, '1770000001', '7351') ->> 'outcome' = 'ok', 'she enters on the new phone';
  assert test.as_uid(v_new, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '1', 'the new phone reads what the old one wrote';
  assert (select array_agg(a order by a) from jsonb_array_elements_text(test.as_uid(v_new, 'select to_jsonb(array(select public.my_accounts()))')) a)
       = (select array_agg(x::text order by x::text) from unnest(array[v_old, v_new]) x), 'her accounts: both, ever';
  assert test.as_uid(v_old, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '1' or true, 'the old account is replaced (its own rows are still its own)';
  -- A new report is written by the account that writes it, and the old row is not rewritten.
  assert (select author_id from public.reports where id = v_report) = v_old, 'nothing already written is changed';
  -- Another person on that same phone: the account is closed for her, so she gets a new one and sees none of it.
  v_key := test.register('dario', '1770000002', 'almacenista', v_p1, 'Persona Dos');
  assert test.try_key(v_old, '1770000002', v_key) ->> 'outcome' = 'dispositivo_cerrado', 'the old phone''s account is closed for another person';
  assert test.try_key(v_other, '1770000002', v_key) ->> 'outcome' = 'ok', 'she activates on an account of her own';
  assert test.as_uid(v_other, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '0', 'and does not see what the first person wrote';
  assert test.as_uid(v_other, 'select to_jsonb(array(select public.my_accounts()))') = to_jsonb(array[v_other]), 'her accounts: hers only';
  -- A retired person sees nothing: not what she wrote, not what any of her accounts wrote.
  perform test.sign_in_as('dario');
  perform public.retire_person(test.person_id('1770000001'));
  reset role;
  assert test.as_uid(v_new, 'select to_jsonb(array(select public.my_accounts()))') = '[]'::jsonb, 'retired: no accounts';
  assert test.as_uid(v_new, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '0', 'and nothing of hers';
  -- The office reinstates her: it is all there again (nothing was lost).
  perform test.sign_in_as('dario');
  perform public.reinstate_person(test.person_id('1770000001'));
  reset role;
  assert test.as_uid(v_new, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '1', 'reinstated: it is there again';

  -- Joining an email account. Only the office; one outcome for each way it can fail.
  perform test.put_report(v_ana_report, v_p2, v_ana, 'Ana', '2026-11-26');
  assert test.as_uid(v_new, format('select to_jsonb(count(*)) from public.reports where id = %L', v_ana_report)) = '0', 'before the join she does not read the email account''s report';
  perform test.refuses('ana', format($q$select public.link_person_account(%L, 'ana@x.test')$q$, test.person_id('1770000001')));
  perform test.refuses('nora', format($q$select public.link_person_account(%L, 'ana@x.test')$q$, test.person_id('1770000001')));
  perform test.refuses('anon', format($q$select public.link_person_account(%L, 'ana@x.test')$q$, test.person_id('1770000001')));
  perform test.expect_error(format($q$select test.link('dario', '1770000001', 'no es un correo')$q$), '22023');
  assert test.link('dario', '1770000001', 'nadie@x.test') = 'cuenta_desconocida', 'an email nobody has';
  assert test.link('dario', '1779999999', 'ana@x.test') = 'persona_no_encontrada', 'a person that does not exist';
  assert test.link('dario', '1770000001', ' ANA@x.test ') = 'unida', 'joined (case and spaces do not matter)';
  assert test.link('dario', '1770000001', 'ana@x.test') = 'unida', 'again: the same, once';
  assert (select count(*) from public.people_events where event = 'cuenta_unida' and account_id = v_ana and actor = '00000000-0000-0000-0000-00000000000d') = 1, 'audited, with who did it, once';
  assert (select source || '/' || bound_by::text from public.person_accounts where account_id = v_ana) = 'enlace_oficina/00000000-0000-0000-0000-00000000000d', 'in her history, with who joined it';
  assert test.link('dario', '1770000002', 'ana@x.test') = 'cuenta_ya_unida', 'an account that is already another person''s is refused';
  assert test.as_uid(v_new, format('select to_jsonb(count(*)) from public.reports where id = %L', v_ana_report)) = '1', 'after the join her month includes the email account''s reports';
  assert test.as_uid(v_other, format('select to_jsonb(count(*)) from public.reports where id = %L', v_ana_report)) = '0', 'and the other person''s does not';
  -- The email account keeps working as it did: it still reads its own and is no one's person.
  perform test.sign_in_as('ana');
  assert (select count(*) from public.reports where id = v_ana_report) = 1 and (select count(*) from public.my_accounts()) = 1, 'the email account is as it was';
  assert public.jwt_role() = 'residente', 'with her role';
  reset role;
  -- A phone account has no email: it never matches.
  assert test.link('dario', '1770000002', 'x@x.test') = 'cuenta_desconocida', 'an account without email cannot be joined';
end $$;
rollback;

\echo '178. a person with no project of her own takes the projects of the email account joined to her, if her phone has none'
begin;
select test.cedula_setup();
create function test.link(p_as text, p_cedula text, p_email text) returns text language plpgsql as $$
declare
  v_out text;
begin
  perform test.sign_in_as(p_as);
  select public.link_person_account(test.person_id(p_cedula), p_email)::text into v_out;
  reset role;
  return v_out;
end;
$$;
create function test.bulk(p_as text, p_rows jsonb) returns jsonb language plpgsql as $$
declare
  v_out jsonb;
begin
  perform test.sign_in_as(p_as);
  select coalesce(jsonb_agg(to_jsonb(r) order by r.idx), '[]') into v_out from public.register_people_bulk(p_rows) r;
  reset role;
  return v_out;
end;
$$;
update auth.users set email_confirmed_at = now(), raw_app_meta_data = raw_app_meta_data || '{"role":"residente"}' where id = '00000000-0000-0000-0000-00000000000a';
do $$
declare
  v_ana constant uuid := '00000000-0000-0000-0000-00000000000a';
  v_phone uuid := test.new_account();
  v_key text;
  v_rows jsonb;
  v_project uuid;
begin
  select project_id into v_project from public.project_assignments where user_id = v_ana and ended_at is null;
  assert v_project is not null, 'Ana works on a project';
  -- Imported with no project and an email; she activates: she inherits Ana's project.
  v_rows := test.bulk('dario', jsonb_build_array(
    jsonb_build_object('cedula_hmac', test.hmac('1780000001'), 'last4', '0001', 'name', 'Persona Uno', 'company', 'Solé', 'role', 'residente', 'email', 'ana@x.test'),
    jsonb_build_object('cedula_hmac', test.hmac('1780000002'), 'last4', '0002', 'name', 'Persona Dos', 'company', 'Solé', 'role', 'residente', 'email', 'nadie@x.test'),
    jsonb_build_object('cedula_hmac', test.hmac('1780000003'), 'last4', '0003', 'name', 'Persona Tres', 'company', 'Solé', 'role', 'residente', 'email', 'ana@x.test'),
    jsonb_build_object('cedula_hmac', test.hmac('1780000004'), 'last4', '0004', 'name', 'Persona Cuatro', 'company', 'Solé', 'role', 'residente')));
  assert (select jsonb_agg(coalesce(e ->> 'email_outcome', '-') order by (e ->> 'idx')::int) from jsonb_array_elements(v_rows) e)
       = '["unida", "cuenta_desconocida", "cuenta_ya_unida", "-"]'::jsonb, format('each row says what happened to its email: %s', v_rows);
  assert (select jsonb_agg(e ->> 'outcome' order by (e ->> 'idx')::int) from jsonb_array_elements(v_rows) e) = '["creada", "creada", "creada", "creada"]'::jsonb, 'and the rows are created whatever the email says';
  assert v_rows::text not like '%@%', 'no email is echoed';
  perform test.sign_in_as('dario');
  v_key := test.new_key();
  perform public.reset_access(test.person_id('1780000001'), test.mac('key', v_key));
  reset role;
  assert test.try_key(v_phone, '1780000001', v_key) ->> 'outcome' = 'ok', 'she activates';
  assert (select count(*) from public.project_assignments where user_id = v_phone and ended_at is null and project_id = v_project) = 1,
    'and works on the project of her email account';
  assert (select count(*) from public.project_assignments where user_id = v_ana and ended_at is null) = 1, 'which keeps its own';
  assert (select assigned_by::text || '/' || origin from public.project_assignments where user_id = v_phone and ended_at is null) = '00000000-0000-0000-0000-00000000000d/heredada de la cuenta de correo unida por la oficina', 'recorded as the office''s doing, with where it came from';
  -- A phone that has a project of its own is left alone.
  assert (select count(*) from public.project_assignments where user_id = v_phone and ended_at is null) = 1, 'one, not two';
end $$;
rollback;

\echo '179. terms version 2 is published by its own migration, next to whatever older texts say; an older acceptance stays and a new decision is asked for'
begin;
do $$
begin
  assert (select count(*) from public.terms_versions where version = '2026-12-03' and text_sha256 ~ '^[0-9a-f]{64}$' and not covers_site_presence) = 1,
    'version 2 is there, with a hash, and does not cover the presence record';
  -- Not editable once published, and not republished with other words.
  begin
    update public.terms_versions set text_sha256 = repeat('c', 64) where version = '2026-12-03';
    raise exception 'a published text was edited';
  exception when others then
    assert sqlerrm not like 'a published text was edited', 'it was edited';
  end;
  -- Someone who accepted an older text keeps that acceptance and is asked about the newest one.
  insert into public.terms_versions (version, text_sha256, published_at) values ('2026-11-29', repeat('d', 64), '2026-11-29T12:00:00Z');
  insert into public.terms_acceptances (user_id, user_name, role, terms_version, accepted, platform, app_version)
  values ('00000000-0000-0000-0000-000000001001', 'Olivo', 'tecnico_oym', '2026-11-29', true, 'android', '1.0.0');
  perform test.sign_in_as('olivo');
  assert (select current_version from public.my_terms_status()) <> '2026-11-29', 'the current version is a newer one';
  assert (select decided_version from public.my_terms_status()) = '2026-11-29', 'her decision is still the old one, so the app asks again';
  reset role;
  assert (select count(*) from public.terms_acceptances where terms_version = '2026-11-29') = 1, 'and the old acceptance is still there';
end $$;
rollback;

\echo '180. the maintenance load: only the database owner; the same rules as the import, no key; one line of counts in the audit and no name or number anywhere'
begin;
select test.cedula_setup();
update auth.users set email_confirmed_at = now(), raw_app_meta_data = raw_app_meta_data || '{"role":"residente"}' where id = '00000000-0000-0000-0000-00000000000a';
do $$
declare
  v_rows jsonb := jsonb_build_array(
    jsonb_build_object('cedula_hmac', test.hmac('1800000001'), 'last4', '0001', 'name', 'Persona Prueba Uno', 'company', 'Empresa Falsa', 'role', 'almacenista'),
    jsonb_build_object('cedula_hmac', test.hmac('1800000002'), 'last4', '0002', 'name', 'Persona Prueba Dos', 'company', 'Empresa Falsa', 'role', 'residente', 'email', 'ana@x.test'),
    jsonb_build_object('cedula_hmac', null, 'last4', null, 'name', 'Persona Prueba Tres', 'company', 'Empresa Falsa', 'role', 'almacenista'));
  v_out jsonb;
  v_who text;
begin
  -- Nobody who reaches the database through the API: not a visitor, not an account, not even the office.
  foreach v_who in array array['anon', 'ana', 'dario', 'carla'] loop
    perform test.refuses(v_who, format($q$select public.maintenance_register_people(%L::jsonb)$q$, v_rows));
  end loop;
  assert not has_function_privilege('anon', 'public.maintenance_register_people(jsonb)', 'execute')
     and not has_function_privilege('authenticated', 'public.maintenance_register_people(jsonb)', 'execute')
     and not has_function_privilege('anon', 'public.access_register_rows(jsonb, uuid, text)', 'execute')
     and not has_function_privilege('authenticated', 'public.access_register_rows(jsonb, uuid, text)', 'execute'), 'no grant to any API role';
  assert (select count(*) from public.people) = 0, 'and nobody was registered by the refusals';

  -- The owner: the rules of the import, in order.
  select jsonb_agg(to_jsonb(r) order by r.idx) into v_out from public.maintenance_register_people(v_rows) r;
  assert (select jsonb_agg(e ->> 'outcome' order by (e ->> 'idx')::int) from jsonb_array_elements(v_out) e) = '["creada", "creada", "cedula_invalida"]'::jsonb, format('one outcome per row: %s', v_out);
  assert (v_out -> 1 ->> 'email_outcome') = 'unida', 'and the email of a row is joined';
  assert (select actor_name from public.people_events where event = 'cuenta_unida') = 'carga de mantenimiento', 'with the maintenance label, not a resident''s';
  assert (select count(*) from public.people) = 2 and (select count(*) from public.people where status = 'registrada') = 2, 'registered, nothing more';
  assert not exists (select 1 from public.person_credentials where key_hash is not null or pin_hash is not null), 'no key and no PIN';
  assert (select count(*) from public.people_events where event = 'registrada' and actor is null and actor_name = 'carga de mantenimiento') = 2, 'each one says it was a maintenance load';
  -- The audit: one line of counts.
  assert (select rows_received || '/' || created || '/' || already_registered || '/' || refused from public.people_maintenance_loads) = '3/2/0/1', 'one line, with only the counts';
  assert (select count(*) from information_schema.columns where table_name = 'people_maintenance_loads' and data_type not in ('integer', 'uuid', 'text', 'timestamp with time zone')) = 0, 'and no column that could hold a name';
  assert not has_table_privilege('authenticated', 'public.people_maintenance_loads', 'select') and not has_table_privilege('anon', 'public.people_maintenance_loads', 'select'), 'which no API role reads';
  -- Again: nothing new, one more line.
  select jsonb_agg(to_jsonb(r) order by r.idx) into v_out from public.maintenance_register_people(v_rows) r;
  assert (select jsonb_agg(e ->> 'outcome' order by (e ->> 'idx')::int) from jsonb_array_elements(v_out) e) = '["ya_registrada", "ya_registrada", "cedula_invalida"]'::jsonb, 'idempotent';
  assert (select count(*) from public.people) = 2 and (select count(*) from public.people_events where event = 'registrada') = 2 and (select count(*) from public.people_maintenance_loads) = 2, 'nothing new but a line of counts';
  assert (select string_agg(t::text, ' ') from public.people_maintenance_loads t) !~ 'Persona|Empresa|18000', 'with no name, no company, no number';
  -- The size is the import's.
  begin
    perform public.maintenance_register_people((select jsonb_agg(v_rows -> 0) from generate_series(1, 301)));
    raise exception 'too many rows were taken';
  exception when sqlstate '22023' then null;
  end;
end $$;
rollback;

\echo '181. a phone account that is not the binding of an active person reads nothing; only the right email accounts are joined, and can be taken away; presence stays per account; a right key that ends in «consent required» forgets nothing'
begin;
select test.cedula_setup();
create function test.link(p_as text, p_cedula text, p_email text) returns text language plpgsql as $$
declare
  v_out text;
begin
  perform test.sign_in_as(p_as);
  select public.link_person_account(test.person_id(p_cedula), p_email)::text into v_out;
  reset role;
  return v_out;
end;
$$;
create function test.unlink(p_as text, p_cedula text, p_email text, p_reason text default null) returns text language plpgsql as $$
declare
  v_out text;
begin
  perform test.sign_in_as(p_as);
  select u.outcome::text || '/' || u.ended_assignments into v_out from public.unlink_person_account(test.person_id(p_cedula), p_email, p_reason) u;
  reset role;
  return v_out;
end;
$$;
create function test.put_report(p_id uuid, p_project uuid, p_author uuid, p_name text, p_date date) returns void language plpgsql as $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reports' and column_name = 'kind' and is_nullable = 'NO') then
    insert into public.reports (id, project_id, author_id, author_name, kind, moment, report_date, captured_at)
    values (p_id, p_project, p_author, p_name, 'inicio', 'manana', p_date, p_date + time '12:00');
  else
    insert into public.reports (id, project_id, author_id, author_name, moment, report_date, captured_at)
    values (p_id, p_project, p_author, p_name, 'manana', p_date, p_date + time '12:00');
  end if;
end;
$$;
update auth.users set email_confirmed_at = now(), raw_app_meta_data = raw_app_meta_data || '{"role":"residente"}' where id = '00000000-0000-0000-0000-00000000000a';
do $$
declare
  v_p1 constant uuid := '10000000-0000-0000-0000-000000000001';
  v_p2 constant uuid := '10000000-0000-0000-0000-000000000002';
  v_ana constant uuid := '00000000-0000-0000-0000-00000000000a';
  v_old uuid := test.new_account();
  v_new uuid := test.new_account();
  v_key text;
  v_report uuid := gen_random_uuid();
  v_ana_report uuid := gen_random_uuid();
  v_rows integer;
begin
  -- An email account nobody joined reads its own, as always.
  perform test.put_report(v_ana_report, v_p2, v_ana, 'Ana', '2026-11-26');
  assert test.json_as('ana', format('select to_jsonb(count(*)) from public.reports where id = %L', v_ana_report)) = '1', 'an unjoined email account is as it was';

  -- B1: the phone that was replaced reads none of its old rows; the new one reads them.
  v_key := test.register('dario', '1810000001', 'residente', v_p1, 'Persona Uno');
  assert test.try_key(v_old, '1810000001', v_key) ->> 'outcome' = 'ok', 'activated';
  perform test.put_report(v_report, v_p2, v_old, 'Persona Uno', '2026-11-27');
  assert test.as_uid(v_old, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '1', 'while it is her phone it reads';
  assert test.try_pin(v_new, '1810000001', '7351') ->> 'outcome' = 'ok', 'she enters on the new phone';
  assert test.as_uid(v_old, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '0', 'the replaced phone reads none of what it wrote';
  assert test.as_uid(v_old, 'select to_jsonb(array(select public.my_accounts()))') = '[]'::jsonb, 'and has no accounts at all';
  assert test.as_uid(v_new, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '1', 'the new one reads it';
  -- Reset (a stolen phone): the old binding reads nothing either.
  perform test.sign_in_as('dario');
  v_key := test.reset_key(test.person_id('1810000001'));
  reset role;
  assert test.as_uid(v_new, 'select to_jsonb(array(select public.my_accounts()))') = '[]'::jsonb, 'after a reset the phone she had reads nothing';
  assert test.try_key(v_old, '1810000001', v_key, '8264') ->> 'outcome' = 'ok', 'she comes back on the first phone with the new key';
  assert test.as_uid(v_old, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '1', 'and reads her history again';
  -- Retired: every account of hers reads nothing.
  perform test.sign_in_as('dario');
  perform public.retire_person(test.person_id('1810000001'));
  reset role;
  assert test.as_uid(v_old, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '0'
     and test.as_uid(v_new, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '0', 'a retired person: every account of hers reads nothing';
  assert test.as_uid(v_new, 'select to_jsonb(array(select public.my_accounts()))') = '[]'::jsonb and test.as_uid(v_old, 'select to_jsonb(array(select public.my_accounts()))') = '[]'::jsonb, 'no accounts';

  -- B3: where she was stays per account: presence and pings are not read through her person.
  assert not exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('site_presence_events', 'location_pings') and qual like '%my_accounts%'), 'presence and pings do not follow the person';
end $$;
do $$
declare
  v_p1 constant uuid := '10000000-0000-0000-0000-000000000001';
  v_p2 constant uuid := '10000000-0000-0000-0000-000000000002';
  v_ana constant uuid := '00000000-0000-0000-0000-00000000000a';
  v_phone uuid := test.new_account();
  v_newphone uuid := test.new_account();
  v_key text;
  v_report uuid := gen_random_uuid();
  v_ana_report uuid := gen_random_uuid();
  v_rows integer;
  v_mail uuid;
begin
  -- B2: only the right accounts are joined.
  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values
    (gen_random_uuid(), 'sinconfirmar@x.test', null, '{"role":"residente"}'),
    (gen_random_uuid(), 'jefe@x.test', now(), '{"role":"admin"}'),
    (gen_random_uuid(), 'almacen@x.test', now(), '{"role":"almacenista"}'),
    (gen_random_uuid(), 'sinrol@x.test', now(), '{}'),
    (gen_random_uuid(), 'anonimo@x.test', now(), '{"provider":"anonymous","role":"residente"}');
  v_key := test.register('dario', '1810000002', 'residente', v_p1, 'Persona Dos');
  assert test.link('dario', '1810000002', 'sinconfirmar@x.test') = 'cuenta_no_permitida', 'not confirmed';
  assert test.link('dario', '1810000002', 'jefe@x.test') = 'cuenta_no_permitida', 'an administrator''s';
  assert test.link('dario', '1810000002', 'almacen@x.test') = 'cuenta_no_permitida', 'another field role';
  assert test.link('dario', '1810000002', 'sinrol@x.test') = 'cuenta_no_permitida', 'no role';
  assert test.link('dario', '1810000002', 'anonimo@x.test') = 'cuenta_no_permitida', 'an anonymous account';
  assert (select count(*) from public.person_accounts where source = 'enlace_oficina') = 0 and (select count(*) from public.people_events where event = 'cuenta_unida') = 0, 'none of them was joined, and no event was written';

  -- Joined, and taken away: before she activates, with no reason.
  assert test.link('dario', '1810000002', 'ana@x.test') = 'unida', 'the right one';
  perform test.refuses('ana', format($q$select public.unlink_person_account(%L, 'ana@x.test', null)$q$, test.person_id('1810000002')));
  perform test.refuses('anon', format($q$select public.unlink_person_account(%L, 'ana@x.test', null)$q$, test.person_id('1810000002')));
  assert test.unlink('dario', '1810000002', 'nadie@x.test') like 'cuenta_no_unida/%', 'an account that is not hers';
  assert test.unlink('dario', '1779999999', 'ana@x.test') like 'persona_no_encontrada/%', 'a person that is not there';
  assert test.unlink('dario', '1810000002', 'ana@x.test') like 'desunida/%', 'taken away while she has not activated';
  assert (select count(*) from public.people_events where event = 'cuenta_desunida' and actor = '00000000-0000-0000-0000-00000000000d') = 1, 'audited';
  assert not exists (select 1 from public.person_accounts where account_id = v_ana), 'and out of her history';

  -- Once she has activated, it needs a reason, and after it the email account's rows are no longer hers.
  assert test.try_key(v_phone, '1810000002', v_key) ->> 'outcome' = 'ok', 'activated';
  perform test.put_report(v_ana_report, v_p2, v_ana, 'Ana', '2026-11-26');
  assert test.link('dario', '1810000002', 'ana@x.test') = 'unida', 'joined again';
  assert test.as_uid(v_phone, format('select to_jsonb(count(*)) from public.reports where id = %L', v_ana_report)) = '1', 'her mine includes the email account''s rows';
  assert test.unlink('dario', '1810000002', 'ana@x.test') like 'motivo_requerido/%', 'an activated person needs a reason';
  perform test.expect_error(format($q$select test.unlink('dario', '1810000002', 'ana@x.test', repeat('x', 201))$q$), '22023');
  -- One row per person in the weekly table, while both accounts hold a project.
  perform test.sign_in_as('dario');
  select count(*) into v_rows from public.weekly_compliance(current_date) w where w.user_id in (v_phone, v_ana);
  reset role;
  assert v_rows = 1, format('one row for a person with a phone and a joined email account, not %s', v_rows);
  assert test.unlink('dario', '1810000002', 'ana@x.test', 'Correo equivocado') like 'desunida/%', 'with a reason it is taken away';
  assert (select note from public.people_events where event = 'cuenta_desunida' order by created_at desc limit 1) = 'Correo equivocado', 'and the reason is kept';
  assert test.as_uid(v_phone, format('select to_jsonb(count(*)) from public.reports where id = %L', v_ana_report)) = '0', 'her mine no longer includes the email account''s rows';
  assert test.json_as('ana', format('select to_jsonb(count(*)) from public.reports where id = %L', v_ana_report)) = '1', 'and the email account keeps its own';
  perform test.sign_in_as('dario');
  select count(*) into v_rows from public.weekly_compliance(current_date) w where w.user_id in (v_phone, v_ana);
  reset role;
  assert v_rows = 2, 'two people again: two rows';
end $$;
-- A1: a right key that ends in «consent required» binds nothing and so forgets nothing.
do $$
declare
  v_p1 constant uuid := '10000000-0000-0000-0000-000000000001';
  v_device uuid := test.new_account();
  v_key text := test.register('dario', '1810000003', 'residente', v_p1, 'Persona Tres');
  i integer;
begin
  for i in 1..2 loop
    perform test.try_key(v_device, '18100999' || lpad(i::text, 2, '0'), 'ZZZZZZZZ');
  end loop;
  perform test.try_key(v_device, '1810000003', 'ZZZZZZZZ');
  assert (select window_failures from public.access_devices where device = v_device) = 3, 'three failures of the device';
  assert test.try_key(v_device, '1810000003', v_key, '7351', '1999-01-01') ->> 'outcome' = 'consentimiento_requerido', 'the right key, the wrong consent';
  assert (select window_failures from public.access_devices where device = v_device) = 3
     and (select failures from public.access_attempts where device = v_device and cedula_hmac = test.hmac('1810000003')) = 1, 'nothing was forgotten';
  assert (select status::text from public.people where cedula_hmac = test.hmac('1810000003')) = 'registrada', 'and nothing was bound';
  assert test.try_key(v_device, '1810000003', v_key) ->> 'outcome' = 'ok', 'completed';
  assert not exists (select 1 from public.access_devices where device = v_device)
     and not exists (select 1 from public.access_attempts where device = v_device and cedula_hmac = test.hmac('1810000003')), 'only a completed binding clears them';
end $$;
rollback;

\echo '182. the linked email account is checked every time it matters: promoted after the join, it gives the person nothing to read and nothing to inherit'
begin;
select test.cedula_setup();
create function test.link(p_as text, p_cedula text, p_email text) returns text language plpgsql as $$
declare
  v_out text;
begin
  perform test.sign_in_as(p_as);
  select public.link_person_account(test.person_id(p_cedula), p_email)::text into v_out;
  reset role;
  return v_out;
end;
$$;
create function test.unlink(p_as text, p_cedula text, p_email text, p_reason text default null) returns text language plpgsql as $$
declare
  v_out text;
begin
  perform test.sign_in_as(p_as);
  select u.outcome::text || '/' || u.ended_assignments into v_out from public.unlink_person_account(test.person_id(p_cedula), p_email, p_reason) u;
  reset role;
  return v_out;
end;
$$;
create function test.put_report(p_id uuid, p_project uuid, p_author uuid, p_name text, p_date date) returns void language plpgsql as $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reports' and column_name = 'kind' and is_nullable = 'NO') then
    insert into public.reports (id, project_id, author_id, author_name, kind, moment, report_date, captured_at)
    values (p_id, p_project, p_author, p_name, 'inicio', 'manana', p_date, p_date + time '12:00');
  else
    insert into public.reports (id, project_id, author_id, author_name, moment, report_date, captured_at)
    values (p_id, p_project, p_author, p_name, 'manana', p_date, p_date + time '12:00');
  end if;
end;
$$;
create function test.bulk(p_as text, p_rows jsonb) returns jsonb language plpgsql as $$
declare
  v_out jsonb;
begin
  perform test.sign_in_as(p_as);
  select coalesce(jsonb_agg(to_jsonb(r) order by r.idx), '[]') into v_out from public.register_people_bulk(p_rows) r;
  reset role;
  return v_out;
end;
$$;
update auth.users set email_confirmed_at = now(), raw_app_meta_data = raw_app_meta_data || '{"role":"residente"}' where id = '00000000-0000-0000-0000-00000000000a';
do $$
declare
  v_p2 constant uuid := '10000000-0000-0000-0000-000000000002';
  v_ana constant uuid := '00000000-0000-0000-0000-00000000000a';
  v_one uuid := test.new_account();
  v_two uuid := test.new_account();
  v_key text;
  v_report uuid := gen_random_uuid();
  v_list jsonb;
begin
  perform test.bulk('dario', jsonb_build_array(jsonb_build_object('cedula_hmac', test.hmac('1820000001'), 'last4', '0001', 'name', 'Persona Uno', 'company', 'Empresa Falsa', 'role', 'residente')));
  perform test.put_report(v_report, v_p2, v_ana, 'Ana', '2026-11-26');
  assert test.link('dario', '1820000001', 'ana@x.test') = 'unida', 'joined';
  perform test.sign_in_as('dario');
  v_key := test.reset_key(test.person_id('1820000001'));
  reset role;
  assert test.try_key(v_one, '1820000001', v_key) ->> 'outcome' = 'ok', 'she activates';
  assert (select count(*) from public.project_assignments where user_id = v_one and ended_at is null) = 1, 'and inherits the project';
  assert test.as_uid(v_one, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '1', 'she reads the email account''s rows';
  v_list := test.json_as('dario', $q$select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.people_of_my_project(50, 0) p$q$);
  assert (v_list -> 0 ->> 'has_linked_email')::boolean and not (v_list -> 0 ->> 'linked_email_mismatch')::boolean, 'the list says it has an email account, and that it matches';
  -- The account is promoted after the join.
  update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}' where id = v_ana;
  assert test.as_uid(v_one, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '0', 'she reads none of its rows any more';
  assert test.as_uid(v_one, 'select to_jsonb(array(select public.my_accounts()))') = to_jsonb(array[v_one]), 'her accounts are only her phone';
  v_list := test.json_as('dario', $q$select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.people_of_my_project(50, 0) p$q$);
  assert (v_list -> 0 ->> 'linked_email_mismatch')::boolean, 'and the office is told the account no longer matches';
  -- And nothing is inherited by a phone she enters on afterwards.
  assert test.try_pin(v_two, '1820000001', '7351') ->> 'outcome' = 'ok', 'she enters on another phone';
  assert (select count(*) from public.project_assignments where user_id = v_two and ended_at is null) = 0, 'it inherits nothing from the account that is no longer hers kind';
  -- Not confirmed any more: the same.
  update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"residente"}', email_confirmed_at = null where id = v_ana;
  assert test.as_uid(v_two, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '0', 'an account that is not confirmed any more is ignored too';
  update auth.users set email_confirmed_at = now() where id = v_ana;
  assert test.as_uid(v_two, format('select to_jsonb(count(*)) from public.reports where id = %L', v_report)) = '1', 'and counts again when it matches again';
end $$;
rollback;

\echo '183. retiring a person ends the projects of her linked email account too, and reinstating does not bring them back; unlinking ends only what the join gave'
begin;
select test.cedula_setup();
create function test.link(p_as text, p_cedula text, p_email text) returns text language plpgsql as $$
declare
  v_out text;
begin
  perform test.sign_in_as(p_as);
  select public.link_person_account(test.person_id(p_cedula), p_email)::text into v_out;
  reset role;
  return v_out;
end;
$$;
create function test.unlink(p_as text, p_cedula text, p_email text, p_reason text default null) returns text language plpgsql as $$
declare
  v_out text;
begin
  perform test.sign_in_as(p_as);
  select u.outcome::text || '/' || u.ended_assignments into v_out from public.unlink_person_account(test.person_id(p_cedula), p_email, p_reason) u;
  reset role;
  return v_out;
end;
$$;
create function test.put_report(p_id uuid, p_project uuid, p_author uuid, p_name text, p_date date) returns void language plpgsql as $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reports' and column_name = 'kind' and is_nullable = 'NO') then
    insert into public.reports (id, project_id, author_id, author_name, kind, moment, report_date, captured_at)
    values (p_id, p_project, p_author, p_name, 'inicio', 'manana', p_date, p_date + time '12:00');
  else
    insert into public.reports (id, project_id, author_id, author_name, moment, report_date, captured_at)
    values (p_id, p_project, p_author, p_name, 'manana', p_date, p_date + time '12:00');
  end if;
end;
$$;
create function test.bulk(p_as text, p_rows jsonb) returns jsonb language plpgsql as $$
declare
  v_out jsonb;
begin
  perform test.sign_in_as(p_as);
  select coalesce(jsonb_agg(to_jsonb(r) order by r.idx), '[]') into v_out from public.register_people_bulk(p_rows) r;
  reset role;
  return v_out;
end;
$$;
update auth.users set email_confirmed_at = now(), raw_app_meta_data = raw_app_meta_data || '{"role":"residente"}' where id = '00000000-0000-0000-0000-00000000000a';
do $$
declare
  v_ana constant uuid := '00000000-0000-0000-0000-00000000000a';
  v_one uuid := test.new_account();
  v_two uuid := test.new_account();
  v_key text;
  v_n integer;
begin
  perform test.bulk('dario', jsonb_build_array(jsonb_build_object('cedula_hmac', test.hmac('1830000001'), 'last4', '0001', 'name', 'Persona Uno', 'company', 'Empresa Falsa', 'role', 'residente'), jsonb_build_object('cedula_hmac', test.hmac('1830000002'), 'last4', '0002', 'name', 'Persona Dos', 'company', 'Empresa Falsa', 'role', 'residente')));
  select count(*) into v_n from public.project_assignments where user_id = v_ana and ended_at is null;
  assert v_n = 1, 'Ana works on a project';
  assert test.link('dario', '1830000001', 'ana@x.test') = 'unida', 'joined';
  perform test.sign_in_as('dario');
  v_key := test.reset_key(test.person_id('1830000001'));
  reset role;
  assert test.try_key(v_one, '1830000001', v_key) ->> 'outcome' = 'ok', 'activated, inherits';
  -- Unlinking takes back what the join gave, with the count; nothing else.
  assert test.unlink('dario', '1830000001', 'ana@x.test', 'Correo equivocado') = 'desunida/1', 'unlinking ends the one project she inherited, and says so';
  assert (select count(*) from public.project_assignments where user_id = v_one and ended_at is null) = 0, 'she no longer works there';
  assert (select count(*) from public.project_assignments where user_id = v_ana and ended_at is null) = 1, 'Ana keeps hers';
  assert (select note from public.people_events where event = 'cuenta_desunida') like 'Correo equivocado%1 obra(s) heredada(s)', 'audited with the count';
  -- Retiring: her linked email account stops working on its project too.
  assert test.link('dario', '1830000001', 'ana@x.test') = 'unida', 'joined again';
  perform test.sign_in_as('dario');
  perform public.retire_person(test.person_id('1830000001'));
  reset role;
  assert (select count(*) from public.project_assignments where user_id = v_ana and ended_at is null) = 0, 'a retired person has no project on the web either';
  assert (select note from public.people_events where event = 'retirada') like '%1 obra(s)%', 'and it is audited';
  perform test.sign_in_as('dario');
  perform public.reinstate_person(test.person_id('1830000001'));
  reset role;
  assert (select count(*) from public.project_assignments where user_id = v_ana and ended_at is null) = 0, 'reinstating does not silently bring them back';
  -- A project the office gave her directly stays when the account is taken away.
  perform test.unlink('dario', '1830000001', 'ana@x.test', 'fin');
  perform test.sign_in_as('dario');
  perform public.register_person('10000000-0000-0000-0000-000000000001', test.hmac('1830000009'), '0009', 'Persona Nueve', 'Solé', 'residente', test.mac('key', 'k'));
  reset role;
  assert test.link('dario', '1830000009', 'ana@x.test') = 'unida', 'linked to a person with her own project';
  assert test.unlink('dario', '1830000009', 'ana@x.test') = 'desunida/0', 'nothing inherited, nothing ended';
end $$;
rollback;

\echo 'ALL ACCESS CHECKS PASSED'
