-- What a voice note says, once transcribed. Written when the day is posted to
-- Discord, so the transcription is paid for once and can be read later.
alter table public.report_media
  add column transcript text check (char_length(transcript) <= 10000);

-- Reports cannot be updated through the API (they are a record); this is the
-- one field of a voice note that may be filled in afterwards, once, and only
-- for the caller's own report.
create function public.save_media_transcript(p_media_id uuid, p_transcript text) returns void
language sql
security definer
set search_path = ''
as $$
  update public.report_media m
  set transcript = p_transcript
  where m.id = p_media_id
    and m.kind = 'audio'
    and m.transcript is null
    and exists (
      select 1 from public.reports r
      where r.id = m.report_id and r.author_id = auth.uid()
    )
$$;

revoke execute on function public.save_media_transcript(uuid, text) from public, anon;
grant execute on function public.save_media_transcript(uuid, text) to authenticated;
