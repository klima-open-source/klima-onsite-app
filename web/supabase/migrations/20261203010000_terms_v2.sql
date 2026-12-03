-- Terms and conditions, version 2 (2026-12-03): a shorter text that says what the app records and nothing it does not.
--
-- `app/features/terms/text.ts` holds the words; this row binds them: `text_sha256` is the SHA-256, in hex, of `TERMS_TEXT`
-- as UTF-8, and `GET /api/terms` offers the text only while the two agree (a test keeps this file's hash equal to the
-- text's). A published version is never edited: this is a NEW one, and every acceptance of an older text stays as the
-- history it is. Whoever accepted another version, or none, is asked to accept this one once by the version-change handling
-- that already exists (`my_terms_status` names the newest published version).
--
-- It stands on `20261202000000_oym_role_terms`, which makes the table. Applied before it exists it does nothing and says
-- so; once that migration is applied, running the `insert` below by hand (it is the same statement and is idempotent)
-- publishes the row. Version `2026-12-01` was never published in any migration.
--
-- Legal confirms this text before the O&M role is turned on (docs/klima-onsite/ENTREGA.md).
set local lock_timeout = '3s';

do $$
begin
  if to_regclass('public.terms_versions') is null then
    raise notice 'terms_versions does not exist yet: version 2026-12-03 was NOT published. Apply 20261202000000_oym_role_terms and run this migration''s insert.';
    return;
  end if;

  insert into public.terms_versions (version, text_sha256)
  values ('2026-12-03', 'a8961dbd09771b4c221174b153424b63edaab48213b14edb95e7329aaed88bee')
  on conflict (version) do nothing;

  if not exists (select 1 from public.terms_versions v
                 where v.version = '2026-12-03'
                   and v.text_sha256 = 'a8961dbd09771b4c221174b153424b63edaab48213b14edb95e7329aaed88bee') then
    raise exception 'Version 2026-12-03 is already published with another text: a published text is never edited; publish a new version.';
  end if;
end
$$;
