-- Projects on shared land as production has them before the site groups
-- migration: clusters of projects a few hundred metres apart, and the people
-- the assignments say cover each — the one in force, or a row the assignments
-- migration carried over (no assigned_by, no ended_by). Applied by
-- scripts/test-db.sh right before that migration; access.sql reads the outcome
-- (check 0b) and removes them. Test-only.
--
--   rounded site   project  covered by                                   expected
--   9.24, -74.75   S011     Ulises (in force, by an admin; carried too)  ┐ one site:
--                  S012     Ulises (carried over)                        │ the same people
--                  S013     Ulises (carried over); Víctor, by an admin   ┘ (an admin's ended row
--                           and ended                                      does not count)
--                  S014     Ulises — a test project                      alone
--                  S015     Ulises — not running                         alone
--   10.11, -75.11  S021     Wendy (in force, carried over)               alone: other people
--                  S022     Ximena (in force, by an admin)               alone
--   10.22, -75.22  S031     Yago (carried over)                          ┐ one site: nobody's joins
--                  S032     nobody                                       ┘ the only set there is
--   10.33, -75.33  S041     Zoe (in force, carried over)                 ┐ one site
--                  S042     Zoe (carried over)                           ┘
--                  S043     Abel (in force, by an admin)                 alone: another set
--                  S044     nobody                                       alone: two sets, it joins neither
--   10.44, -75.44  S051     nobody                                       ┐ one site: nobody anywhere
--                  S052     nobody                                       ┘
--   0, 0           S061     nobody                                       alone: (0, 0) is no site
--                  S062     nobody                                       alone
--   no site        S071     Ulises (carried over)                        alone
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-0000000000b1', 'ulises@x.test', '{"role":"residente","name":"Ulises Uno"}'),
  ('00000000-0000-0000-0000-0000000000b2', 'victor@x.test', '{"role":"residente","name":"Víctor Dos"}'),
  ('00000000-0000-0000-0000-0000000000b3', 'wendy@x.test', '{"role":"residente","name":"Wendy Tres"}'),
  ('00000000-0000-0000-0000-0000000000b4', 'ximena@x.test', '{"role":"residente","name":"Ximena Cuatro"}'),
  ('00000000-0000-0000-0000-0000000000b5', 'yago@x.test', '{"role":"residente","name":"Yago Cinco"}'),
  ('00000000-0000-0000-0000-0000000000b6', 'zoe@x.test', '{"role":"residente","name":"Zoe Seis"}'),
  ('00000000-0000-0000-0000-0000000000b7', 'abel@x.test', '{"role":"residente","name":"Abel Siete"}'),
  ('00000000-0000-0000-0000-0000000000b9', 'bruno@x.test', '{"role":"admin","name":"Bruno Admin"}');

-- Coordinates a little apart within each cluster: what groups them is the rounding.
insert into public.projects (id, code, name, active, is_test, site_latitude, site_longitude) values
  ('10000000-0000-0000-0000-0000000b0011', 'S011', 'Loma Uno', true, false, 9.2401, -74.7499),
  ('10000000-0000-0000-0000-0000000b0012', 'S012', 'Loma Uno 2', true, false, 9.2449, -74.7451),
  ('10000000-0000-0000-0000-0000000b0013', 'S013', 'Loma Uno 3', true, false, 9.2360, -74.7540),
  ('10000000-0000-0000-0000-0000000b0014', 'S014', 'Loma de prueba', true, true, 9.2400, -74.7500),
  ('10000000-0000-0000-0000-0000000b0015', 'S015', 'Loma terminada', false, false, 9.2400, -74.7500),
  ('10000000-0000-0000-0000-0000000b0021', 'S021', 'Vega de Wendy', true, false, 10.11, -75.11),
  ('10000000-0000-0000-0000-0000000b0022', 'S022', 'Vega de Ximena', true, false, 10.11, -75.11),
  ('10000000-0000-0000-0000-0000000b0031', 'S031', 'Cerro Uno', true, false, 10.22, -75.22),
  ('10000000-0000-0000-0000-0000000b0032', 'S032', 'Cerro Dos', true, false, 10.22, -75.22),
  ('10000000-0000-0000-0000-0000000b0041', 'S041', 'Llano Uno', true, false, 10.33, -75.33),
  ('10000000-0000-0000-0000-0000000b0042', 'S042', 'Llano Dos', true, false, 10.33, -75.33),
  ('10000000-0000-0000-0000-0000000b0043', 'S043', 'Llano de Abel', true, false, 10.33, -75.33),
  ('10000000-0000-0000-0000-0000000b0044', 'S044', 'Llano sin nadie', true, false, 10.33, -75.33),
  ('10000000-0000-0000-0000-0000000b0051', 'S051', 'Sabana Uno', true, false, 10.44, -75.44),
  ('10000000-0000-0000-0000-0000000b0052', 'S052', 'Sabana Dos', true, false, 10.44, -75.44),
  ('10000000-0000-0000-0000-0000000b0061', 'S061', 'Sin sitio puesto', true, false, 0, 0),
  ('10000000-0000-0000-0000-0000000b0062', 'S062', 'Sin sitio puesto 2', true, false, 0, 0),
  ('10000000-0000-0000-0000-0000000b0071', 'S071', 'Sin sitio', true, false, null, null);

-- Carried over by the assignments migration: no assigned_by, no ended_by; in
-- force for whoever had one real project, ended for whoever had several.
insert into public.project_assignments (user_id, user_name, project_id, ended_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'Ulises Uno', '10000000-0000-0000-0000-0000000b0011', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'Ulises Uno', '10000000-0000-0000-0000-0000000b0012', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'Ulises Uno', '10000000-0000-0000-0000-0000000b0013', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'Ulises Uno', '10000000-0000-0000-0000-0000000b0014', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'Ulises Uno', '10000000-0000-0000-0000-0000000b0015', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'Ulises Uno', '10000000-0000-0000-0000-0000000b0071', now()),
  ('00000000-0000-0000-0000-0000000000b3', 'Wendy Tres', '10000000-0000-0000-0000-0000000b0021', null),
  ('00000000-0000-0000-0000-0000000000b5', 'Yago Cinco', '10000000-0000-0000-0000-0000000b0031', now()),
  ('00000000-0000-0000-0000-0000000000b6', 'Zoe Seis', '10000000-0000-0000-0000-0000000b0041', null),
  ('00000000-0000-0000-0000-0000000000b6', 'Zoe Seis', '10000000-0000-0000-0000-0000000b0042', now());

-- Given by an admin since: in force, or ended by one.
insert into public.project_assignments (user_id, user_name, project_id, assigned_by, assigned_at, ended_at, ended_by) values
  ('00000000-0000-0000-0000-0000000000b1', 'Ulises Uno', '10000000-0000-0000-0000-0000000b0011',
   '00000000-0000-0000-0000-0000000000b9', now(), null, null),
  ('00000000-0000-0000-0000-0000000000b2', 'Víctor Dos', '10000000-0000-0000-0000-0000000b0013',
   '00000000-0000-0000-0000-0000000000b9', now() - interval '20 days', now() - interval '10 days',
   '00000000-0000-0000-0000-0000000000b9'),
  ('00000000-0000-0000-0000-0000000000b4', 'Ximena Cuatro', '10000000-0000-0000-0000-0000000b0022',
   '00000000-0000-0000-0000-0000000000b9', now(), null, null),
  ('00000000-0000-0000-0000-0000000000b7', 'Abel Siete', '10000000-0000-0000-0000-0000000b0043',
   '00000000-0000-0000-0000-0000000000b9', now(), null, null);
