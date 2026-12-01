-- Demo data for the local stack: one person per role, three real project names.
-- Role and name as gateway.mjs signs them: the database reads them too, to
-- tell who reports (notices, reminders, the weekly table).
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'residente@demo.test', '{"role":"residente","name":"Ana Residente"}'),
  ('00000000-0000-0000-0000-00000000000b', 'otro@demo.test', '{"role":"residente","name":"Beto Residente"}'),
  ('00000000-0000-0000-0000-00000000000c', 'coordinador@demo.test', '{"role":"coordinador","name":"Carla Coordinadora"}'),
  ('00000000-0000-0000-0000-00000000000d', 'admin@demo.test', '{"role":"admin","name":"Darío Admin"}'),
  -- A resident nobody has assigned: sees «¿Cuál es tu obra?» on first entry.
  ('00000000-0000-0000-0000-00000000000e', 'nuevo@demo.test', '{"role":"residente","name":"Eva Nueva"}'),
  ('00000000-0000-0000-0000-00000000000f', 'lider@demo.test', '{"role":"lider_regional","name":"Lina Líder"}'),
  ('00000000-0000-0000-0000-000000000010', 'calidad@demo.test', '{"role":"calidad","name":"Gina Calidad"}');

-- Magangué is in Lina's region; the other two have none yet.
insert into public.projects (id, code, name, discord_thread_id, region) values
  ('10000000-0000-0000-0000-000000000001', '0054', 'Magangué Occidente', '1384510618622758952', 'sabana_costa'),
  ('10000000-0000-0000-0000-000000000002', '0063', 'Girón Occidente', '1465474555522060471', null),
  ('10000000-0000-0000-0000-000000000003', '0074', 'Galapa Oriente', null, null);

insert into public.region_leaders (user_id, region, assigned_by) values
  ('00000000-0000-0000-0000-00000000000f', 'sabana_costa', '00000000-0000-0000-0000-00000000000d');

-- One project per person, as an admin would have assigned them.
insert into public.project_assignments (user_id, user_name, project_id, assigned_by) values
  ('00000000-0000-0000-0000-00000000000a', 'Ana Residente', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d'),
  ('00000000-0000-0000-0000-00000000000b', 'Beto Residente', '10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000d');
