/**
 * The review of a voice report: what the resident has said and typed so far,
 * read by Claude, saved as the report's data, and answered with which of the
 * five points it covers. An SST's or a storekeeper's report is reviewed the
 * same way, with the reader of its type (`READERS`): its own points and
 * prompt, the same model, parameters and guard. The photos are not part of
 * it: nothing is read from them.
 *
 * The decisions are pure and live in `~/features/reports/` — the prompt and
 * the parser in `extraction.ts`, the answer in `review.ts`. This file fetches,
 * calls and saves. A review never holds a report back: when a voice note cannot
 * be transcribed or Claude cannot be used, the review is recorded as failed,
 * the answer is "unavailable", and the report is read again before it is posted.
 */
import type { H3Event } from 'h3'
import type { ExtractionInput, ExtractionReply, ReportReader } from '~/features/reports/extraction'
import type { ReviewOutcome } from '~/features/reports/review'
import type { ModelAccess } from '~~/server/utils/claude'
import type { PublishableReport } from '~~/server/utils/reports-repository'
import type { ErrorCode } from '~/core/errors'
import { normalizeError } from '~/core/errors'
import { logger } from '~/core/logger'
import { reasonsClosedBy } from '~/features/reports/checklist'
import { replyFault, SITE_READER } from '~/features/reports/extraction'
import { SAFETY_READER } from '~/features/reports/extraction-safety'
import { STORE_READER } from '~/features/reports/extraction-store'
import { buildReviewOutcome, isInaudible } from '~/features/reports/review'
import { MediaKind, ReportType } from '~/features/reports/types'
import { apiError } from '~~/server/utils/api-error'
import { modelAccess, replyText } from '~~/server/utils/claude'
import { createDownloader, ensureTranscripts } from '~~/server/utils/report-media'
import {
  downloadReportMedia,
  findOpenBlockers,
  findPublishableReport,
  recordReviewFailure,
  saveExtraction,
  saveResidentText,
  saveTranscript,
} from '~~/server/utils/reports-repository'

/**
 * The whole report as one line of JSON, thinking included. In the live test
 * (2026-11-29; synthetic Spanish voices through the real APIs) replies took
 * 20–1,600 tokens, the 2.5-minute closing 771 on Sonnet; the wait follows what
 * is written, not this cap. Generous, so a long day is never cut off
 * mid-answer, and still within what Sonnet writes before `REVIEW_TIMEOUT_MS`
 * (about 165 tokens a second).
 */
const MAX_TOKENS = 4000
/**
 * The resident is waiting: one try, and no longer than this. A review Claude
 * did not finish is recorded as failed, and tried again before the day is posted.
 */
const REVIEW_TIMEOUT_MS = 30_000
const REVIEW_MAX_RETRIES = 0
/**
 * A reply that cannot be read is asked for once more, right away — a second
 * review 36 s after a failed one worked — but only inside `REVIEW_TIMEOUT_MS`
 * counted from the first call, and not at all when less than this is left: a
 * typical reply takes 2–10 s, so a shorter window would only time out.
 */
const MAX_READ_ATTEMPTS = 2
const MIN_RETRY_MS = 8_000

/**
 * What the database answers when it will not take what a review would save (the
 * blockers' rule, SQLSTATE 22023). A refusal for lack of access (FORBIDDEN: the
 * author, the 15-day window) is not this, and goes up as any other error.
 */
const REFUSED: ErrorCode = 'BAD_REQUEST'

/** How each type of report is read: its points, its prompt and its parser. */
const READERS: Record<ReportType, ReportReader> = {
  [ReportType.SITE]: SITE_READER,
  [ReportType.SAFETY]: SAFETY_READER,
  [ReportType.STORE]: STORE_READER,
}

/** Claude's reading of the report, or null when there is none to be had. Never throws. */
async function extract(
  access: ModelAccess,
  reader: ReportReader,
  input: ExtractionInput,
): Promise<ExtractionReply | null> {
  const startedAt = performance.now()
  try {
    let timeout = REVIEW_TIMEOUT_MS
    for (let attempt = 1; attempt <= MAX_READ_ATTEMPTS; attempt++) {
      const response = await access.client.messages.create(
        {
          model: access.model,
          max_tokens: MAX_TOKENS,
          // Turning a few voice notes into a report is light work, and the resident is waiting.
          output_config: { effort: 'low' },
          system: reader.systemPrompt,
          messages: [{ role: 'user', content: reader.prompt(input) }],
        },
        { timeout },
      )

      const text = replyText(response)
      if (text === null) return null

      const reply = reader.parse(text, input, () => crypto.randomUUID())
      if (reply) return reply

      // What the log says about the reply is never the reply: it is the resident's speech.
      logger.error(
        'report-review',
        new Error(
          `Unreadable extraction reply (attempt ${attempt}, stage ${replyFault(text)}, ` +
            `stop_reason ${response.stop_reason}, ${text.length} chars, ` +
            `output_tokens ${response.usage.output_tokens}, ` +
            `thinking_tokens ${response.usage.output_tokens_details?.thinking_tokens ?? 'n/a'})`,
        ),
      )
      // A second try only within the time one call is allowed.
      // The SDK refuses a timeout that is not a whole number of milliseconds.
      timeout = Math.floor(REVIEW_TIMEOUT_MS - (performance.now() - startedAt))
      if (timeout < MIN_RETRY_MS) break
    }
    return null
  } catch (err) {
    logger.error('report-review', err)
    return null
  }
}

/**
 * Sent with the old form: its data was typed, not extracted, and a review would
 * replace it with whatever Claude hears — possibly nothing.
 */
function isFormReport(report: PublishableReport): boolean {
  return (
    report.extractedAt === null &&
    report.reviewCount === 0 &&
    (report.activities.length > 0 || report.crew.length > 0)
  )
}

/**
 * Nothing said or typed in it yet. Photos alone are not read: with nothing
 * said, the review could only answer with the whole list, before the resident
 * has begun to speak.
 */
function hasNothingToRead(report: PublishableReport): boolean {
  return (
    report.residentText === null && !report.media.some((media) => media.kind === MediaKind.AUDIO)
  )
}

/** Whether a review may read it at all. One that may not is never written to. */
function isReadable(report: PublishableReport): boolean {
  return !isFormReport(report) && !hasNothingToRead(report)
}

/** The answer when nothing is read: nothing heard, nothing marked, nothing written. */
function notReviewed(report: PublishableReport): ReviewOutcome {
  return buildReviewOutcome({
    reply: null,
    transcripts: [],
    residentText: null,
    moment: report.moment,
    type: report.reportType,
  })
}

/**
 * Reads everything the report holds, saves what Claude made of it, and says
 * which points it covers. `residentText`, when given, replaces what was typed
 * before — and is saved first, so it is kept even if nothing else works.
 */
export async function reviewReport(
  event: H3Event,
  reportId: string,
  userId: string,
  residentText?: string | null,
): Promise<ReviewOutcome> {
  const startedAt = performance.now()
  const elapsedMs = () => performance.now() - startedAt

  if (residentText !== undefined) {
    await saveResidentText(event, reportId, residentText?.trim() || null)
  }

  const report = await findPublishableReport(event, reportId)
  if (!report) throw apiError('NOT_FOUND', 'El reporte aún no está guardado.')
  if (report.authorId !== userId) {
    throw apiError('FORBIDDEN', 'Solo quien escribió el reporte puede revisarlo.')
  }

  // Not a failure: there is nothing to try again.
  if (!isReadable(report)) return notReviewed(report)

  const download = createDownloader({ download: (path) => downloadReportMedia(event, path) })
  const notes = report.media.filter((media) => media.kind === MediaKind.AUDIO)
  // Neither waits for the other: the notes are transcribed while the open blockers are read.
  const [transcripts, openBlockers] = await Promise.all([
    ensureTranscripts(event, notes, download, {
      saveTranscript: (mediaId, text) => saveTranscript(event, mediaId, text),
    }),
    findOpenBlockers(event, report.projectId, report.id, reasonsClosedBy(report.reportType)),
  ])

  const outcome = (reply: ExtractionReply | null) =>
    buildReviewOutcome({
      reply,
      transcripts,
      residentText: report.residentText,
      moment: report.moment,
      type: report.reportType,
    })
  // Nothing was reviewed, so nothing is marked — not even a note that came out
  // silent: the failure is what is reported.
  const failed = async () => {
    await recordReviewFailure(event, reportId, elapsedMs())
    return notReviewed(report)
  }

  // A note Groq could not read this time may hold just what is missing: better
  // no review than one that marks what was already said as missing. (One whose
  // file Groq refuses comes back empty, as a note with nothing heard.)
  if (transcripts.length < notes.length) return failed()
  // Nothing worth reading: the answer marks all five points missing, and nothing is recorded.
  if (isInaudible(transcripts, report.residentText)) return outcome(null)

  const config = useRuntimeConfig(event)
  const access = await modelAccess(
    event,
    { anthropic: config.reviewModel, gateway: config.reviewGatewayModel },
    { timeout: REVIEW_TIMEOUT_MS, maxRetries: REVIEW_MAX_RETRIES },
  )
  if (!access) {
    logger.error('report-review', new Error('Claude is not configured'))
    return failed()
  }

  const input: ExtractionInput = {
    moment: report.moment,
    projectName: report.projectName,
    reportDate: report.reportDate,
    // A silent note has nothing to tell Claude.
    transcripts: transcripts.filter(Boolean),
    residentText: report.residentText,
    openBlockers,
  }

  const reply = await extract(access, READERS[report.reportType], input)
  if (!reply) return failed()
  // Noise, or what Whisper invented over it: answered as nothing heard, and nothing is recorded.
  if (reply.noReport) return outcome(reply)

  try {
    await saveExtraction(event, reportId, reply.extraction, elapsedMs())
  } catch (err) {
    // The database refused what the review would write (the blockers' rule is the one way it can): a review
    // never holds a report back, so it is a failed review, and the report goes out as said. Anything else
    // (the database out of reach) is still an error the phone tries again.
    if (normalizeError(err).code !== REFUSED) throw err
    logger.error('report-review', err)
    return failed()
  }
  return outcome(reply)
}

/** Something in it has not been read: never reviewed, last review failed, or a voice note never transcribed. */
function needsReading(report: PublishableReport): boolean {
  return (
    report.extractedAt === null ||
    report.extractionFailed ||
    report.media.some((media) => media.kind === MediaKind.AUDIO && media.transcript === null)
  )
}

/**
 * Before a day is posted: reads each report that still needs it, once. Reports
 * that cannot be read (sent with the old form, or with nothing in them) are
 * left alone. Never throws: a review that cannot be done leaves the report as
 * it is, and the day is posted anyway. True when any review ran, so the day
 * must be loaded again.
 */
export async function ensureExtracted(
  event: H3Event,
  day: PublishableReport[],
  userId: string,
): Promise<boolean> {
  const pending = day.filter((report) => isReadable(report) && needsReading(report))

  for (const report of pending) {
    try {
      await reviewReport(event, report.id, userId)
    } catch (err) {
      logger.error('report-review', err)
    }
  }

  return pending.length > 0
}
