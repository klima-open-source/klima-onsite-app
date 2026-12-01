-- Proyectos con obra activa según los reportes de noviembre de 2026, con el id
-- de su hilo en el foro "solé" de Discord. Idempotente.
--
-- Después de esto falta, por cada residente (desde el panel de Supabase):
--   1. crear su usuario en Authentication,
--   2. ponerle el rol en app_metadata:  {"role": "residente"}  (ver docs/operacion.md),
--   3. asignarle su obra en la app, en /asignaciones.
insert into public.projects (code, name, discord_thread_id) values
  ('0012', 'La Reserva', '1313154813617377320'),
  ('0028', 'Chiriguaná Norte', '1397610079934480444'),
  ('0029', 'Monterrubio', '1313154892050726923'),
  ('0030', 'Chimá Oriente', '1321147044026650736'),
  ('0031', 'Chimá Oriente 2', '1321147609544392765'),
  ('0032', 'El Paso Norte', '1321147716667047998'),
  ('0048', 'Gamarra Norte', '1408493084966391818'),
  ('0049', 'Gamarra Norte 2', '1408493347525492816'),
  ('0050', 'Gamarra Norte 3', '1408513058258686073'),
  ('0069', 'El Molino Occidente', '1409651842371158189'),
  ('0080', 'Chinú Sur 4', '1417162602034761739'),
  ('0083', 'Villa Sol 1', '1383878496375279676'),
  ('0086', 'Agustín Codazzi Sur 2', '1387206095985967375'),
  ('0091', 'San Luis de Sincé Occidente', '1441165821417230376'),
  ('0092', 'San Luis de Sincé Occidente 2', '1441165957912596644'),
  ('0097', 'Girón Oriente', '1473041503483072748'),
  ('0098', 'Girón Oriente 2', '1473041596781039616'),
  ('0099', 'Tunja Occidente', '1460655961873186888'),
  ('0101', 'El Molino Occidente 2', '1498815122485940265'),
  ('0102', 'El Molino Occidente 3', '1498815192983801967'),
  ('0106', 'Villanueva Sur', '1514657864957038692'),
  ('0107', 'Emma (San Sebastián de Buenavista Norte)', '1517255676026552351'),
  ('0110', 'Urumita Occidente', '1521626583515922545'),
  ('0042', 'San Martín Norte', '1384510432550588447'),
  ('0043', 'San Martín Norte 2', '1358860457728807034'),
  ('0044', 'Mompox Norte', '1384511120085225633'),
  ('0045', 'Mompox Norte 2', '1384511302936039455'),
  ('0051', 'Sabanalarga Occidente', '1408491181045846047'),
  ('0054', 'Magangué Occidente', '1384510618622758952'),
  ('0055', 'Magangué Occidente 2', '1384510739188023356'),
  ('0056', 'Magangué Occidente 3', '1384510926740394004'),
  ('0058', 'Tamalameque Oriente', '1476602279023870072'),
  ('0063', 'Girón Occidente', '1465474555522060471'),
  ('0064', 'El Paseo', '1409630070603251842'),
  ('0066', 'Chinú Sur 5', '1409631140838379560'),
  ('0067', 'Girón Sur', '1409651324831928321'),
  ('0068', 'Girón Sur 2', '1409651586581532702'),
  ('0073', 'Pivijay Sur', '1408516169929068706'),
  ('0074', 'Galapa Oriente', '1370152049269936280'),
  ('0075', 'Chiriguaná Norte 2', '1397692639834407113'),
  ('0077', 'Chiriguaná Norte 4', '1397693327062601790'),
  ('0078', 'Tamalameque Oriente 2', '1468339011725820131'),
  ('0084', 'Tamalameque Oriente 3', '1468339235894329600'),
  ('0085', 'Curumaní Occidente', '1414989101882413197'),
  ('0087', 'Curumaní Occidente 2', '1473059624075788362'),
  ('0088', 'Curumaní Occidente 3', '1473059815642370291')
on conflict (code) do nothing;

-- The project used to try the app. It posts to a channel outside the project
-- threads and never counts in the weekly table.
insert into public.projects (code, name, discord_thread_id, is_test)
values ('PRUEBA', 'Proyecto de prueba (tramites-or)', '1318232374789542020', true)
on conflict (code) do update set is_test = true;
