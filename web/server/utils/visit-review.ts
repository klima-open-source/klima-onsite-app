/**
 * The review of the report of a visit: what the technician has said and typed so far, read by
 * Claude, saved as the visit's data, and answered with which of the five points it covers. The
 * photos are not part of it: nothing is read from them.
 *
 * It mirrors `report-review.ts`, and the decisions are pure, in `~/features/visits/`: the prompt
 * and the parser in `extraction.ts`, the answer in `review.ts`. This file fetches, calls and
 * saves. A review NEVER holds a visit back, and the technician is never asked to redo anything:
 * when a voice note cannot be transcribed or Claude cannot be used, the review is recorded as
 * failed, the answer is «unavailable», and the visit is read again before it is posted
 * (`ensureVisitReviewed`). Nothing of what was said — audio, transcript, typed text or Claude's
 * answer — is ever logged: the log says only which stage failed.
 */
import type { H3Event } from 'h3'
import type { VisitExtractionInput } from '~/features/visits/extraction'
import type { VisitForReview } from '~/features/visits/types'
import type { VisitReviewOutcome } from '~/features/visits/review'
import type { ModelAccess } from '~~/server/utils/claude'
import { logger } from '~/core/logger'
import { replyFault } from '~/features/reports/extraction'
import { ReviewStatus } from '~/features/reports/review'
import { MediaKind } from '~/features/reports/types'
import {
  parseVisitExtraction,
  VISIT_EXTRACTION_SYSTEM_PROMPT,
  visitExtractionPrompt,
} from '~/features/visits/extraction'
import { buildVisitReviewOutcome, unreviewedVisit } from '~/features/visits/review'
import { modelAccess, replyText } from '~~/server/utils/claude'
import { createDownloader, ensureTranscripts } from '~~/server/utils/report-media'
import {
  downloadVisitMedia,
  findVisitForReview,
  recordVisitReviewFailure,
  saveVisitReview,
  saveVisitTranscript,
} from '~~/server/utils/visits-repository'

/**
 * The whole report as one line of JSON, thinking included. Generous, so a long visit is never cut
 * off mid-answer, and still within what Sonnet writes before `REVIEW_TIMEOUT_MS`.
 */
const MAX_TOKENS = 4000
/**
 * The technician is waiting: one try, and no longer than this. A review Claude did not finish is
 * recorded as failed, and tried again before the visit is posted.
 */
const REVIEW_TIMEOUT_MS = 30_000
const REVIEW_MAX_RETRIES = 0
/**
 * A reply that cannot be read is asked for once more, right away, but only inside
 * `REVIEW_TIMEOUT_MS` counted from the first call, and not when less than `MIN_RETRY_MS` is left.
 */
const MAX_READ_ATTEMPTS = 2
const MIN_RETRY_MS = 8_000

type VisitReply = NonNullable<ReturnType<typeof parseVisitExtraction>>

/** Claude's reading of the report, or null when there is none to be had. Never throws. */
async function extract(access: ModelAccess, input: VisitExtractionInput): Promise<VisitReply | null> {
  const startedAt = performance.now()
  try {
    let timeout = REVIEW_TIMEOUT_MS
    for (let attempt = 1; attempt <= MAX_READ_ATTEMPTS; attempt++) {
      const response = await access.client.messages.create(
        {
          model: access.model,
          max_tokens: MAX_TOKENS,
          // Turning a few voice notes into a report is light work, and the technician is waiting.
          output_config: { effort: 'low' },
          system: VISIT_EXTRACTION_SYSTEM_PROMPT,
          messages: [{ role: 'user', content: visitExtractionPrompt(input) }],
        },
        { timeout },
      )

      const text = replyText(response)
      if (text === null) return null

      const reply = parseVisitExtraction(text)
      if (reply) return reply

      // What the log says about the reply is never the reply: it is the technician's speech.
      logger.error(
        'visit-review',
        new Error(
          `Unreadable extraction reply (attempt ${attempt}, stage ${replyFault(text)}, ` +
            `stop_reason ${response.stop_reason}, ${text.length} chars, ` +
            `output_tokens ${response.usage.output_tokens})`,
        ),
      )
      // The SDK refuses a timeout that is not a whole number of milliseconds.
      timeout = Math.floor(REVIEW_TIMEOUT_MS - (performance.now() - startedAt))
      if (timeout < MIN_RETRY_MS) break
    }
    return null
  } catch (err) {
    logger.error('visit-review', err)
    return null
  }
}

/** Nothing said or typed in it yet: photos alone are not read, and there is nothing to try again. */
function hasNothingToRead(visit: VisitForReview): boolean {
  return visit.text === null && !visit.media.some((media) => media.kind === MediaKind.AUDIO)
}

/**
 * Reads everything the visit holds, saves what Claude made of it, and says which points it
 * covers. The author only (the database says so); a visit older than 15 days is not written to.
 */
export async function reviewVisit(event: H3Event, visitId: string): Promise<VisitReviewOutcome> {
  const startedAt = performance.now()
  const elapsedMs = () => performance.now() - startedAt

  const visit = await findVisitForReview(event, visitId)
  // Not a failure: there is nothing to try again.
  if (hasNothingToRead(visit)) return unreviewedVisit(ReviewStatus.UNAVAILABLE)

  const download = createDownloader({ download: (path) => downloadVisitMedia(event, path) })
  const notes = visit.media.filter((media) => media.kind === MediaKind.AUDIO)
  const transcripts = await ensureTranscripts(event, notes, download, {
    saveTranscript: (mediaId, text) => saveVisitTranscript(event, mediaId, text),
  })
  const typedText = visit.text?.body ?? null

  const outcome = (reply: VisitReply | null) => buildVisitReviewOutcome({ reply, transcripts, typedText })
  // Nothing was reviewed, so nothing is marked: the failure is what is recorded.
  const failed = async () => {
    await recordVisitReviewFailure(event, visitId, elapsedMs())
    return unreviewedVisit(ReviewStatus.UNAVAILABLE)
  }

  // A note Groq could not read this time may hold just what is missing: better no review than
  // one that marks what was already said as missing.
  if (transcripts.length < notes.length) return failed()
  // Nothing worth reading: the answer marks all five points missing, and nothing is recorded.
  const unheard = outcome(null)
  if (unheard.inaudible) return unheard

  const config = useRuntimeConfig(event)
  const access = await modelAccess(
    event,
    { anthropic: config.reviewModel, gateway: config.reviewGatewayModel },
    { timeout: REVIEW_TIMEOUT_MS, maxRetries: REVIEW_MAX_RETRIES },
  )
  if (!access) {
    logger.error('visit-review', new Error('Claude is not configured'))
    return failed()
  }

  const reply = await extract(access, {
    farmLabel: `${visit.farm.code} ${visit.farm.name}`,
    openedAt: visit.visit.openedAt,
    // A silent note has nothing to tell Claude.
    transcripts: transcripts.filter(Boolean),
    typedText,
    photoCount: visit.media.filter((media) => media.kind === MediaKind.PHOTO).length,
  })
  if (!reply) return failed()
  // Noise, or what Whisper invented over it: answered as nothing heard, and nothing is recorded.
  if (reply === 'sin_reporte') return outcome(reply)

  await saveVisitReview(event, visitId, reply.extraction, outcome(reply).covered, elapsedMs())
  return outcome(reply)
}

/**
 * Something in it has not been read: never reviewed, last review failed, a voice note never
 * transcribed, or a text written after the last review.
 */
function needsReading(visit: VisitForReview): boolean {
  if (visit.review === null || visit.review.failed) return true
  if (visit.media.some((media) => media.kind === MediaKind.AUDIO && media.transcript === null)) return true
  return visit.text !== null && new Date(visit.text.writtenAt) > new Date(visit.review.createdAt)
}

/**
 * Before a visit is posted: reads it again if it still needs it, once. Never throws: a review that
 * cannot be done leaves the visit as it is, and the visit is posted anyway (with the transcripts
 * it has, or «solo audio»).
 */
export async function ensureVisitReviewed(event: H3Event, visitId: string): Promise<void> {
  try {
    const visit = await findVisitForReview(event, visitId)
    if (hasNothingToRead(visit) || !needsReading(visit)) return
    await reviewVisit(event, visitId)
  } catch (err) {
    logger.error('visit-review', err)
  }
}
