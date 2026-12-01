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
 *
 * WHO WRITES WHAT. The author is proven first, with the technician's own token
 * (`findVisitForReview`: the visit is his; `canWriteVisit`: and under 15 days old). Everything the
 * SERVER derives from it — transcripts, the review, a failed review — is written with the reminders
 * robot's session, signed in once for the request (and only when something is to be derived) and
 * signed out at its end: the database refuses those rows to the technician's own token, so he cannot
 * plant a transcript or a clean review. When the robot cannot sign in nothing is derived: the report
 * was saved already, the failure is logged, and the answer is «unavailable».
 *
 * A review is asked for again only when something reached the server after the last good one (by the
 * server's clock: `hasNewSince`); otherwise that one is the answer and Claude is not paid again.
 *
 * ALERTS (TOyM.7): `goodReview` is for DISPLAY and POSTING. An alert about theft or material must NOT
 * read only the last good review: a later voice note can retract what an earlier one said, so it
 * reads ANY review of the visit that did not fail (`reportedTheft` / `removedItems` over all of them).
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
import {
  buildVisitReviewOutcome,
  hasNewSince,
  outcomeOfSavedReview,
  unreviewedVisit,
} from '~/features/visits/review'
import { apiError } from '~~/server/utils/api-error'
import { modelAccess, replyText } from '~~/server/utils/claude'
import { botSession, endBotSession } from '~~/server/utils/reminder-bot'
import { createDownloader, ensureTranscripts } from '~~/server/utils/report-media'
import {
  canWriteVisit,
  downloadVisitMedia,
  findVisitForReview,
  recordVisitReviewFailure,
  RobotRefusedError,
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
/**
 * The database adds no failed review while the last one is a failure of the last 10 minutes
 * (`record_visit_review_failure`); Claude is not asked either, for the same window, while nothing
 * new has reached the server. So a visit judged as noise (recorded as a failure) or a Claude that
 * is down costs one call every 10 minutes at most, however often the phone asks.
 */
const FAILURE_DEDUPE_MS = 10 * 60_000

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
 * The robot's session for this request, signed in the first time something needs it and signed out
 * when the work ends. `null` when it cannot sign in: logged here, and the caller derives nothing.
 */
interface Robot {
  token: () => Promise<string | null>
}

async function withRobot<T>(event: H3Event, work: (robot: Robot) => Promise<T>): Promise<T> {
  let pending: Promise<string | null> | undefined
  const robot: Robot = {
    token: () =>
      (pending ??= botSession(event).catch((err: unknown) => {
        logger.error('visit-review', err)
        return null
      })),
  }
  try {
    return await work(robot)
  } finally {
    const token = pending ? await pending : null
    if (token) await endBotSession(event, token)
  }
}

/** The words of a refusal for a visit that is not his or has passed its 15 days. */
function refuseUnwritable(): never {
  throw apiError('FORBIDDEN', 'Solo quien abrió la visita puede revisarla, y hasta 15 días después.')
}

/**
 * Reads everything the visit holds, saves what Claude made of it, and says which points it
 * covers. The author only (the database says so with his token); a visit older than 15 days is
 * refused before anything is read or paid for.
 */
export async function reviewVisit(event: H3Event, visitId: string): Promise<VisitReviewOutcome> {
  const visit = await findVisitForReview(event, visitId)
  if (!(await canWriteVisit(event, visitId))) refuseUnwritable()
  try {
    return await withRobot(event, (robot) => reviewReadVisit(event, visit, robot))
  } catch (err) {
    // The author was proven: a refusal of the ROBOT's session is the server's setup (already logged
    // by the repository), never something to tell him. It is retryable, and nothing is lost.
    if (err instanceof RobotRefusedError) return unreviewedVisit(ReviewStatus.UNAVAILABLE)
    throw err
  }
}

async function reviewReadVisit(event: H3Event, visit: VisitForReview, robot: Robot): Promise<VisitReviewOutcome> {
  const startedAt = performance.now()
  const elapsedMs = () => performance.now() - startedAt
  const visitId = visit.visit.id

  // Not a failure: there is nothing to try again.
  if (hasNothingToRead(visit)) return unreviewedVisit(ReviewStatus.UNAVAILABLE)
  // Nothing new since the last good review: that is the answer, and nothing is paid for again.
  if (visit.goodReview && !hasNewSince(visit, visit.goodReview.createdAt) && !hasUnheardNote(visit)) {
    return outcomeOfSavedReview(visit.goodReview)
  }
  // The last try failed a moment ago (or judged the visit as noise) and nothing is new: not again yet.
  if (isFailureStillFresh(visit)) return unreviewedVisit(ReviewStatus.UNAVAILABLE)
  // Without the robot nothing derived can be kept, so nothing is derived (and nothing is paid for).
  const token = await robot.token()
  if (token === null) return unreviewedVisit(ReviewStatus.UNAVAILABLE)

  const download = createDownloader({ download: (path) => downloadVisitMedia(event, path) })
  const notes = visit.media.filter((media) => media.kind === MediaKind.AUDIO)
  const transcripts = await ensureTranscripts(event, notes, download, {
    saveTranscript: (mediaId, text) => saveVisitTranscript(event, token, mediaId, text),
  })
  const typedText = visit.text?.body ?? null
  const outcome = (reply: VisitReply | null) => buildVisitReviewOutcome({ reply, transcripts, typedText })

  // Nothing was reviewed, so nothing is marked: the failure is what is recorded.
  const failed = async () => {
    await recordVisitReviewFailure(event, token, visitId, elapsedMs())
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
  // Noise, or what Whisper invented over it: answered as nothing heard. It is recorded as a failure
  // (the cause only here: the table has no column for it) so that the dedupe above caps the calls.
  if (reply === 'sin_reporte') {
    logger.error('visit-review', new Error('The visit was judged as noise (sin_reporte): recorded as a failed review'))
    await recordVisitReviewFailure(event, token, visitId, elapsedMs())
    return outcome(reply)
  }

  await saveVisitReview(event, token, visitId, reply.extraction, outcome(reply).covered, elapsedMs())
  return outcome(reply)
}

/**
 * The visit's last review is a failure from the last `FAILURE_DEDUPE_MS`, nothing reached the server
 * since, and every note was heard: Claude would be asked the same thing again.
 */
function isFailureStillFresh(visit: VisitForReview): boolean {
  const last = visit.review
  if (last === null || !last.failed || hasUnheardNote(visit)) return false
  if (Date.now() - new Date(last.createdAt).getTime() >= FAILURE_DEDUPE_MS) return false
  return !hasNewSince(visit, last.createdAt)
}

/** A voice note never transcribed: something in the visit has not been read yet. */
function hasUnheardNote(visit: VisitForReview): boolean {
  return visit.media.some((media) => media.kind === MediaKind.AUDIO && media.transcript === null)
}

/**
 * Something in it has not been read: never reviewed, last review failed, a voice note never
 * transcribed, or something that reached the server after the last review (by the server's clock:
 * the phone's own time of a text typed offline says nothing about when the server learned of it).
 */
function needsReading(visit: VisitForReview): boolean {
  if (visit.review === null || visit.review.failed) return true
  if (hasUnheardNote(visit)) return true
  return hasNewSince(visit, visit.review.createdAt)
}

/**
 * Before a visit is posted: reads it again if it still needs it, once. Never throws: a review that
 * cannot be done leaves the visit as it is, and the visit is posted anyway (with the transcripts
 * it has, or «solo audio»). A visit past its 15 days is left as it is, quietly.
 */
export async function ensureVisitReviewed(event: H3Event, visitId: string): Promise<void> {
  try {
    const visit = await findVisitForReview(event, visitId)
    if (hasNothingToRead(visit) || !needsReading(visit)) return
    if (!(await canWriteVisit(event, visitId))) return
    await withRobot(event, (robot) => reviewReadVisit(event, visit, robot))
  } catch (err) {
    // A robot refused is already logged where it was raised.
    if (!(err instanceof RobotRefusedError)) logger.error('visit-review', err)
  }
}
