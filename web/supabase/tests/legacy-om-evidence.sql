-- What the two earlier O&M migrations leave in a database that already uses them: a
-- decision about the terms and two corrections of a point, written before there was a
-- chain. Applied by test-db.sh to a copy of the database made just before the visits
-- migration, which has to chain them, in the order they happened, before anything else.
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000b001', 'legado-admin@x.test', '{"role":"admin","name":"Lalo Legado"}'),
  ('00000000-0000-0000-0000-00000000b002', 'legado-tec@x.test', '{"role":"tecnico_oym","name":"Tula Legada"}');
insert into public.projects (id, code, name, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-00000000b101', 'L701', 'Granja legada', 9.5, -74.5);
insert into public.terms_versions (version, text_sha256) values ('2026-11-30', repeat('e', 64));
insert into public.terms_acceptances (id, user_id, user_name, role, terms_version, accepted, platform, app_version, decided_at) values
  ('30000000-0000-0000-0000-00000000b301', '00000000-0000-0000-0000-00000000b002', 'Tula Legada', 'tecnico_oym',
   '2026-11-30', true, 'android', '0.9.0', '2026-11-30 12:00:00+00');
-- Written out of order on purpose: the chain follows when they happened, not the ids.
insert into public.om_farm_points (id, project_id, latitude, longitude, radius_m, reason, set_by, set_by_name, set_at) values
  ('40000000-0000-0000-0000-00000000b402', '10000000-0000-0000-0000-00000000b101', 9.51, -74.51, 400,
   'El punto estaba en el acceso', '00000000-0000-0000-0000-00000000b001', 'Lalo Legado', '2026-11-30 14:00:00+00'),
  ('40000000-0000-0000-0000-00000000b401', '10000000-0000-0000-0000-00000000b101', 9.52, -74.52, 300,
   'Se movió al centro', '00000000-0000-0000-0000-00000000b001', 'Lalo Legado', '2026-11-30 13:00:00+00');
