/**
 * A report's files, as the review and the Discord post need them: each one
 * downloaded once, and each voice note transcribed once — then kept with the
 * note, so it is never paid for again.
 */
import type { H3Event } from 'h3'
import type { StoredMedia } from '~~/server/utils/reports-repository'
import { downloadReportMedia, saveTranscript } from '~~/server/utils/reports-repository'
import { transcribe } from '~~/server/utils/transcription'

/** Downloads a file the first time it is asked for, and hands back the same one after. */
export function createDownloader(event: H3Event): (media: StoredMedia) => Promise<Blob> {
  const downloads = new Map<string, Promise<Blob>>()
  return (media) => {
    let blob = downloads.get(media.id)
    if (!blob) {
      blob = downloadReportMedia(event, media.storagePath)
      downloads.set(media.id, blob)
    }
    return blob
  }
}

/** `<id>.webm`: the extension is what tells Whisper how the audio is encoded. */
function fileNameOf(media: StoredMedia): string {
  return media.storagePath.slice(media.storagePath.lastIndexOf('/') + 1)
}

/**
 * Notes transcribed at once. A closing can bring several and the resident is
 * waiting for all of them; more at once would press on Groq's per-minute limit.
 */
const MAX_PARALLEL_TRANSCRIPTIONS = 3

/** The note's text, transcribed now and kept if it had none, or null when it could not be. */
async function transcriptOf(
  event: H3Event,
  note: StoredMedia,
  download: (media: StoredMedia) => Promise<Blob>,
): Promise<string | null> {
  if (note.transcript !== null) return note.transcript
  const text = await transcribe(event, await download(note), fileNameOf(note))
  if (text !== null) await saveTranscript(event, note.id, text)
  return text
}

/**
 * What the voice notes say, in their order. A note not yet transcribed is
 * transcribed now — up to `MAX_PARALLEL_TRANSCRIPTIONS` at a time — and its
 * text kept, even when empty: silence is an answer too. A note that could not
 * be transcribed is left out, and tried again next time.
 */
export async function ensureTranscripts(
  event: H3Event,
  notes: StoredMedia[],
  download: (media: StoredMedia) => Promise<Blob>,
): Promise<string[]> {
  const texts: Array<string | null> = notes.map(() => null)
  let next = 0
  const transcribeNext = async (): Promise<void> => {
    while (next < notes.length) {
      const index = next++
      const note = notes[index]
      if (note) texts[index] = await transcriptOf(event, note, download)
    }
  }
  const lanes = Math.min(MAX_PARALLEL_TRANSCRIPTIONS, notes.length)
  await Promise.all(Array.from({ length: lanes }, transcribeNext))
  return texts.filter((text) => text !== null)
}
