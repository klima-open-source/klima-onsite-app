-- The range of the talk's attendees, validated for the rows there were (§3.9.3, TS.2).
--
-- 20261202080000 adds `reports.talk_attendees` with its range NOT VALID, so adding it scans nothing while it
-- holds `reports` exclusively. Here, in a transaction of its own, the existing rows are checked (every one is
-- null: the column is new) under SHARE UPDATE EXCLUSIVE — reports keep being read and written meanwhile. New
-- and changed rows were held to the range from the moment 080000 committed.
--
-- In its own file because a validation in the transaction that added the constraint would still scan under
-- that transaction's exclusive lock. Its first statement sets `lock_timeout` for the transaction
-- (`begin; <this file>; commit;`); outside one, as the local test runs it, that statement only warns.

set local lock_timeout = '3s';

alter table public.reports validate constraint reports_talk_attendees_range;
