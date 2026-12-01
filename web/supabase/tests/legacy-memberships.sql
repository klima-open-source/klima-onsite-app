-- Memberships as they stood before the assignments migration, so its data step
-- has something to carry over. Applied by scripts/test-db.sh right before that
-- migration; access.sql reads the outcome (check 0) and removes them. Test-only.
--   ...0021 residente, one real project and one test project -> keeps the real one
--   ...0022 residente, only a test project                   -> none in force
--   ...0023 coordinador, one real project                    -> none in force
--   ...0024 residente, two real projects                     -> none in force
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000000021', 'legacy1@x.test', '{"role":"residente"}'),
  ('00000000-0000-0000-0000-000000000022', 'legacy2@x.test', '{"role":"residente"}'),
  ('00000000-0000-0000-0000-000000000023', 'legacy3@x.test', '{"role":"coordinador"}'),
  ('00000000-0000-0000-0000-000000000024', 'legacy4@x.test', '{"role":"residente"}');

insert into public.projects (id, code, name, is_test) values
  ('10000000-0000-0000-0000-0000000000a1', 'L001', 'Legado real uno', false),
  ('10000000-0000-0000-0000-0000000000a2', 'L002', 'Legado real dos', false),
  ('10000000-0000-0000-0000-0000000000a3', 'L003', 'Legado de prueba', true);

insert into public.project_members (project_id, user_id) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000021'),
  ('10000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000021'),
  ('10000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000022'),
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000023'),
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000024'),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000024');
