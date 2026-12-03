-- «Inventario hablado» under concurrency: one storekeeper with a dictation, committed, for two sessions to race on.
insert into public.project_assignments (user_id, user_name, project_id, assigned_by)
select '00000000-0000-0000-0000-000000001402', 'Luis Almacén', '10000000-0000-0000-0000-000000001401', '00000000-0000-0000-0000-00000000000d'
where not exists (select 1 from public.project_assignments a where a.user_id = '00000000-0000-0000-0000-000000001402' and a.ended_at is null);
insert into public.inventory_dictations (id, project_id, created_by, spoken_at)
values ('50000000-0000-0000-0000-00000000c001', '10000000-0000-0000-0000-000000001401', '00000000-0000-0000-0000-000000001402', now());
create table test.inv_results (k text primary key, saved integer, waited_ms integer);
grant all on test.inv_results to authenticated;
