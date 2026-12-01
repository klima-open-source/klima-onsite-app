-- The visit files' bucket as someone might have made it by hand in the dashboard before the
-- visit storage migration ran: already there, public, with no limits. Applied by
-- scripts/test-db.sh right before that migration, which must not fail on it and must leave it
-- private, limited to 4 MB and to the types the server writes (access.sql, check 110).
-- Test-only.
insert into storage.buckets (id, name, public) values ('visit-media', 'visit-media', true);
