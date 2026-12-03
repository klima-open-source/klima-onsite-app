-- Two requests for one dictation at once: the second waits for the first, then finds it read, writes nothing and is
-- answered the proposals the first one left. No proposal twice, whoever arrives first.
begin;
do $$
begin
  assert (select count(*) from public.inventory_movements where dictation_id = '50000000-0000-0000-0000-00000000c001') = 2, 'the dictation has the two proposals of A, not four';
  assert (select count(*) from public.inventory_movements where dictation_id = '50000000-0000-0000-0000-00000000c001' and item_name like 'de A%') = 2, 'and they are A''s';
  assert (select saved from test.inv_results where k = 'a') = 2, 'A saved two';
  assert (select saved from test.inv_results where k = 'b') = 2, 'B was answered the two that were there';
  assert (select waited_ms from test.inv_results where k = 'b') >= 700, 'after waiting for A: the dictation''s row is locked to the commit';
  assert (select read_at is not null and transcript is null from public.inventory_dictations where id = '50000000-0000-0000-0000-00000000c001'), 'and it is read, with nothing said kept';
end $$;
commit;
