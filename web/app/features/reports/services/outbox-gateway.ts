/**
 * How the outbox reaches the server: the four calls that send one report.
 *
 * Shared by the page and by the service worker, which sends queued reports in
 * the background when signal returns even with the app closed. So it uses only
 * what both have — `fetch` with the session cookie, through ofetch so a failure
 * becomes the same `FetchError` that `normalizeError` understands — and nothing
 * from Nuxt, which does not exist inside a service worker.
 */
import type { OutboxMedia, ReportsGateway } from '~/features/reports/outbox'
import type { ReviewOutcome } from '~/features/reports/review'
import type { ReportSubmission } from '~/features/reports/schemas'
import { FetchError, ofetch } from 'ofetch'
import { AppError } from '~/core/errors'
import {
  ReportsEndpoint,
  reportMediaPath,
  reportPublishPath,
  reportReviewPath,
} from '~/features/reports/endpoints'
import { mediaExtension } from '~/features/reports/media'

/**
 * How long the phone waits for a review: more than the server's own budget for
 * transcribing, downloading and asking Claude. Past it, this run gives up on
 * the review and goes on; the next sync, or the publish, reviews it again.
 */
export const REVIEW_REQUEST_TIMEOUT_MS = 45_000

/**
 * How long the other calls may take before the phone gives up on them.
 * Without a limit, one request that never answers holds the whole queue, with
 * nothing on screen, until the app is closed. A request that runs out of time
 * fails like a lost connection (`NETWORK`): the entry stays as it was and the
 * next run sends it again — saving, uploading and posting are all repeatable
 * (a file or a post the server already has is answered, not duplicated).
 */

/** A report is a few KB of JSON. */
export const SUBMIT_REQUEST_TIMEOUT_MS = 30_000

/**
 * An upload's limit is a deadline for the whole request, and a file that needs
 * longer is cut and restarted from zero on every run, holding the queue behind
 * it. So it grows with the file: a minute plus 1 ms per 2 bytes (a floor of about
 * 16 kbit/s), never under 240 s (a 4 MB file at about 130 kbit/s) and never
 * over 15 min, so a dead connection cannot hold the queue longer than that.
 * (The server's 300 s function limit does not bound it: the platform receives
 * the body before it runs the function.)
 */
const UPLOAD_BASE_TIMEOUT_MS = 60_000
const UPLOAD_MS_PER_BYTE = 0.5
export const UPLOAD_MIN_TIMEOUT_MS = 240_000
export const UPLOAD_MAX_TIMEOUT_MS = 900_000

export function uploadTimeoutMs(bytes: number): number {
  const wanted = Math.round(UPLOAD_BASE_TIMEOUT_MS + bytes * UPLOAD_MS_PER_BYTE)
  return Math.min(UPLOAD_MAX_TIMEOUT_MS, Math.max(UPLOAD_MIN_TIMEOUT_MS, wanted))
}

/**
 * Posting reviews what still needs it (each review up to 30 s of Claude plus
 * transcription) and uploads the files to Discord, within the server's 300 s
 * function limit. The phone waits as long, so it rarely retries while the
 * first attempt still runs; the overlap left (about the network latency) is
 * covered by the Discord nonce and the idempotent publish.
 */
export const PUBLISH_REQUEST_TIMEOUT_MS = 300_000

/**
 * How a cut-short request fails. ofetch aborts with a `TimeoutError`; a browser
 * that does not pass the reason on rejects with a plain `AbortError`. Nothing
 * else here aborts a request, so either one means the time ran out.
 */
const TIMED_OUT: readonly string[] = ['TimeoutError', 'AbortError']

function timedOut(err: unknown): boolean {
  return (
    err instanceof FetchError && err.cause instanceof Error && TIMED_OUT.includes(err.cause.name)
  )
}

export function createOutboxGateway(): ReportsGateway {
  // Same origin, so the session cookie goes along on its own.
  const api = ofetch.create({ credentials: 'same-origin' })

  return {
    async submit(submission: ReportSubmission) {
      // What time the phone thinks it is as it sends: the server uses it to
      // correct a capture time written by a wrong clock. It is the time of
      // sending, so it is not saved with the entry.
      await api(ReportsEndpoint.REPORTS, {
        method: 'POST',
        body: { ...submission, clientNow: new Date().toISOString() },
        timeout: SUBMIT_REQUEST_TIMEOUT_MS,
      })
    },

    async uploadMedia(reportId: string, media: OutboxMedia, blob: Blob) {
      const form = new FormData()
      form.append('id', media.id)
      form.append('kind', media.kind)
      if (media.location) form.append('location', JSON.stringify(media.location))
      form.append(
        'file',
        new Blob([blob], { type: media.mime }),
        `${media.id}.${mediaExtension(media.kind, media.mime) ?? 'bin'}`,
      )
      await api(reportMediaPath(reportId), {
        method: 'POST',
        body: form,
        timeout: uploadTimeoutMs(blob.size),
      })
    },

    async review(reportId: string, residentText: string | null) {
      try {
        return await api<ReviewOutcome>(reportReviewPath(reportId), {
          method: 'POST',
          body: { residentText },
          timeout: REVIEW_REQUEST_TIMEOUT_MS,
        })
      } catch (err) {
        // The server is slow, not out of reach: as a lost connection it would
        // stop the whole queue, and the post does not need the review.
        if (timedOut(err)) {
          throw new AppError('SERVER_ERROR', 'La revisión tardó demasiado.', { cause: err })
        }
        throw err
      }
    },

    async publish(reportId: string) {
      await api(reportPublishPath(reportId), {
        method: 'POST',
        timeout: PUBLISH_REQUEST_TIMEOUT_MS,
      })
    },
  }
}
