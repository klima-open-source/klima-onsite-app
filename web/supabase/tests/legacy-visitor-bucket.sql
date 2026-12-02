-- The visitors' bucket as someone might have made it by hand in the dashboard before the
-- visitor storage migration ran: already there, public, with no limits. Applied by
-- scripts/test-db.sh right before that migration, which must not fail on it and must leave it
-- private, limited to 4 MB and to the types the server writes (access.sql, check 131).
-- Test-only.
insert into storage.buckets (id, name, public) values ('visitor-media', 'visitor-media', true);
