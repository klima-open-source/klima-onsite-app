-- The notices' audio bucket as someone might have made it by hand in the
-- dashboard before the office reports migration ran: already there, and
-- public. Applied by scripts/test-db.sh right before that migration, which
-- must not fail on it and must leave it private (access.sql, check 62).
-- Test-only.
insert into storage.buckets (id, name, public) values ('notice-media', 'notice-media', true);
