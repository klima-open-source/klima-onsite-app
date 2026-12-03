/**
 * The reading of a spoken dictation of stock movements: the audio is transcribed (the same Groq step the reports use),
 * read by Claude with its own typed schema (`~/features/inventory/extraction`), and saved as PROPOSED movements the
 * person confirms. The call, the model, its parameters and its guard are the report review's (`report-review.ts`):
 * one try, thirty seconds, effort `low`, and a reply that cannot be read is asked for once more inside that time.
 *
 * Nothing is ever confirmed here, and nothing about the audio or what it says is logged: the log says only which
 * stage failed. The dictation row keeps its transcript as soon as there is one, so a retry (the phone sends the same
 * id again) never pays for the transcription twice; the proposals and the «read» mark are saved in one transaction,
 * so it never leaves them twice either. A stage that cannot be done now throws `SERVER_ERROR`: the phone keeps the
 * dictation in its outbox and tries again.
 */
import type { H3Event } from 'h3'
import type { MovementsInput, MovementsReading } from '~/features/inventory/extraction'
import type { ModelAccess } from '~~/server/utils/claude'
import { logger } from '~/core/logger'
import {
  INVENTORY_SYSTEM_PROMPT,
  movementsPrompt,
  parseMovementsReply,
} from '~/features/inventory/extraction'
import { replyFault } from '~/features/reports/extraction'
import { isInaudible } from '~/features/reports/review'
import { apiError } from '~~/server/utils/api-error'
import { modelAccess, replyText } from '~~/server/utils/claude'
import {
  findDictation,
  listKnownItems,
  saveDictationTranscript,
  saveProposals,
} from '~~/server/utils/inventory-repository'
import { transcribe } from '~~/server/utils/transcription'

const LOG_SCOPE = 'inventory-review'

/** At most thirty movements as one line of JSON, thinking included: far more than a dictation holds. */
const MAX_TOKENS = 4000
/** The person is waiting: one try, and no longer than this. */
const REVIEW_TIMEOUT_MS = 30_000
const REVIEW_MAX_RETRIES = 0
/** A reply that cannot be read is asked for once more, inside `REVIEW_TIMEOUT_MS` and only with `MIN_RETRY_MS` left. */
const MAX_READ_ATTEMPTS = 2
const MIN_RETRY_MS = 8_000

const TRY_AGAIN = 'No pudimos leer la grabación en este momento. Se reintentará.'

/** Claude's reading of the dictation, or null when there is none to be had. Never throws. */
async function readMovements(access: ModelAccess, input: MovementsInput): Promise<MovementsReading | null> {
  const startedAt = performance.now()
  try {
    let timeout = REVIEW_TIMEOUT_MS
    for (let attempt = 1; attempt <= MAX_READ_ATTEMPTS; attempt++) {
      const response = await access.client.messages.create(
        {
          model: access.model,
          max_tokens: MAX_TOKENS,
          // Turning one short dictation into a list is light work, and the person is waiting.
          output_config: { effort: 'low' },
          system: INVENTORY_SYSTEM_PROMPT,
          messages: [{ role: 'user', content: movementsPrompt(input) }],
        },
        { timeout },
      )

      const text = replyText(response)
      if (text === null) return null

      const reading = parseMovementsReply(text, input, () => crypto.randomUUID())
      if (reading) return reading

      // What the log says about the reply is never the reply: it is the person's speech.
      logger.error(
        LOG_SCOPE,
        new Error(
          `Unreadable reply (attempt ${attempt}, stage ${replyFault(text)}, stop_reason ${response.stop_reason}, ` +
            `${text.length} chars, output_tokens ${response.usage.output_tokens})`,
        ),
      )
      // The SDK refuses a timeout that is not a whole number of milliseconds.
      timeout = Math.floor(REVIEW_TIMEOUT_MS - (performance.now() - startedAt))
      if (timeout < MIN_RETRY_MS) break
    }
    return null
  } catch (err) {
    logger.error(LOG_SCOPE, err)
    return null
  }
}

/** Transcribed once, and kept: the dictation's own row remembers it. */
async function transcriptOf(event: H3Event, dictationId: string, audio: Blob, kept: string | null): Promise<string> {
  if (kept !== null) return kept
  const text = await transcribe(event, audio, `${dictationId}.m4a`)
  if (text === null) {
    logger.error(LOG_SCOPE, new Error('The dictation could not be transcribed.'))
    throw apiError('SERVER_ERROR', TRY_AGAIN)
  }
  await saveDictationTranscript(event, dictationId, text)
  return text
}

/**
 * Reads a dictation that is already stored (`createDictation`): transcribes it, has Claude read it, and saves what it
 * proposes. A dictation already read does nothing. Silence, noise or a greeting save no proposal and mark it read.
 */
export async function readDictation(
  event: H3Event,
  dictation: { id: string; projectName: string; spokenOn: string },
  audio: Blob,
): Promise<void> {
  const stored = await findDictation(event, dictation.id)
  if (!stored) throw apiError('NOT_FOUND', 'La grabación aún no está guardada.')
  if (stored.readAt !== null) return

  const transcript = await transcriptOf(event, dictation.id, audio, stored.transcript)
  // Nothing worth reading: nothing is proposed, and it is not read again.
  if (isInaudible([transcript], null)) {
    await saveProposals(event, dictation.id, [])
    return
  }

  const config = useRuntimeConfig(event)
  const access = await modelAccess(
    event,
    { anthropic: config.reviewModel, gateway: config.reviewGatewayModel },
    { timeout: REVIEW_TIMEOUT_MS, maxRetries: REVIEW_MAX_RETRIES },
  )
  if (!access) {
    logger.error(LOG_SCOPE, new Error('Claude is not configured'))
    throw apiError('SERVER_ERROR', TRY_AGAIN)
  }

  const reading = await readMovements(access, {
    projectName: dictation.projectName,
    spokenOn: dictation.spokenOn,
    transcripts: [transcript],
    knownItems: await listKnownItems(event, stored.projectId),
  })
  if (!reading) throw apiError('SERVER_ERROR', TRY_AGAIN)
  if (reading.dropped > 0) {
    // A count and nothing else: what was said is the person's.
    logger.error(LOG_SCOPE, new Error(`${reading.dropped} movement(s) of the reply were left out.`))
  }

  await saveProposals(event, dictation.id, reading.movements)
}
