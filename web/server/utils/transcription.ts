/**
 * Voice notes to text, with Groq's Whisper — and the only file that knows how.
 *
 * Whisper large v3 turbo: fast, cheap (about US$0.04 per hour of audio), good
 * at Spanish, and it takes what phones record (webm on Android, m4a on iPhone).
 * Optional: without a key, voice notes still go to Discord as audio.
 */
import type { H3Event } from 'h3'
import { z } from 'zod'
import { normalizeError } from '~/core/errors'
import { logger } from '~/core/logger'
import { slugify } from '~/utils/string'

const GROQ_TRANSCRIPTIONS_URL = 'https://api.groq.com/openai/v1/audio/transcriptions'
/** A two-minute note transcribes in seconds; this only stops a hung request. */
const TIMEOUT_MS = 60_000
/** Helps Whisper spell the site's vocabulary right. */
const VOCABULARY_PROMPT =
  'Reporte de obra de una minigranja solar: hincado, tracker, inversores, shelter, cajas MT y BT, SPT, zanjas, cerramiento, contratista.'
/**
 * How sure Whisper must be of what it wrote — its words' mean log-probability —
 * for it to count as said. In the live test (2026-11-29; synthetic Spanish
 * voices through the real APIs), speech came back at −0.22 or higher (−0.07
 * to −0.18 typical), and what Whisper invented over wind, a generator or
 * faraway speech at −0.48 or lower ("Gracias por ver el video." −0.49, an echo
 * of the vocabulary prompt −0.52). Groq's `no_speech_prob` came back 0 on every
 * segment, noise included, so it cannot tell them apart.
 *
 * Groq gives `avg_logprob` per decoding window of about 30 s, the same for
 * every segment in it: the filter keeps or drops a whole window, and an
 * invention inside a window of speech gets past it (`WHISPER_INVENTIONS`
 * catches the usual ones). Site audio will score lower than the test's clean
 * voices: calibrate with the pilot's notes.
 */
const MIN_AVG_LOGPROB = -0.45
/**
 * What Whisper writes over silence or noise and nobody says on a site. Dropped
 * only when it is a whole segment: inside one, the words may be the resident's.
 */
const WHISPER_INVENTIONS: ReadonlySet<string> = new Set(
  [
    'Gracias por ver el video',
    'Subtítulos realizados por la comunidad de Amara.org',
    'Silencio',
    'Suscríbete',
  ].map(slugify),
)
/**
 * From this many words on, a segment that is a stretch of the vocabulary
 * prompt is Whisper saying its prompt back. Fewer can be the resident naming
 * the day's work in the prompt's own order ("Cajas MT y BT.", 4 words).
 */
const MIN_ECHO_WORDS = 6
/** The prompt's words, as `isInvention` compares them, with a boundary on each side. */
const VOCABULARY_WORDS = `-${slugify(VOCABULARY_PROMPT)}-`

const TranscriptionSchema = z.object({
  text: z.string(),
  segments: z.array(z.object({ text: z.string(), avg_logprob: z.number().optional() })).optional(),
})

export function isTranscriptionConfigured(event: H3Event): boolean {
  return useRuntimeConfig(event).groqApiKey !== ''
}

/** Whether a whole segment is something Whisper invents rather than something heard. */
function isInvention(text: string): boolean {
  const words = slugify(text)
  if (WHISPER_INVENTIONS.has(words)) return true
  return words.split('-').length >= MIN_ECHO_WORDS && VOCABULARY_WORDS.includes(`-${words}-`)
}

/** What was said: the segments Whisper heard with confidence, or its whole text when it sent none. */
function spokenText(response: z.infer<typeof TranscriptionSchema>): string {
  const segments = response.segments?.length ? response.segments : [{ text: response.text }]
  return segments
    .filter((segment) => (segment.avg_logprob ?? 0) >= MIN_AVG_LOGPROB)
    .map((segment) => segment.text.trim())
    .filter((text) => text && !isInvention(text))
    .join(' ')
}

/**
 * The note's text — empty when nothing in it is speech, or when Groq refuses
 * the file itself — or null when it could not be transcribed this time. Never
 * throws: a note that cannot be read must not keep the day from being posted.
 */
export async function transcribe(
  event: H3Event,
  audio: Blob,
  filename: string,
): Promise<string | null> {
  if (!isTranscriptionConfigured(event)) return null
  const config = useRuntimeConfig(event)

  const form = new FormData()
  form.append('file', audio, filename)
  form.append('model', config.transcriptionModel)
  form.append('language', 'es')
  form.append('prompt', VOCABULARY_PROMPT)
  // With how sure Whisper was of each segment, to drop what it invents.
  form.append('response_format', 'verbose_json')
  form.append('temperature', '0')

  try {
    const response = await $fetch<unknown>(GROQ_TRANSCRIPTIONS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.groqApiKey}` },
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    return spokenText(TranscriptionSchema.parse(response))
  } catch (err) {
    logger.error('transcription', err)
    // Groq refusing the file itself — empty, too short, too big, or audio it
    // cannot decode (400, 413, 415, 422) — answers the same however often it is
    // sent: the note is one where nothing was heard, kept so it is not sent
    // again, and the review goes on with the others and asks for it again.
    // Anything else may pass — the key, the model, a rate limit, an outage, no
    // answer in time — and is tried again later.
    return normalizeError(err).code === 'BAD_REQUEST' ? '' : null
  }
}
