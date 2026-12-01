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
import {
  PUBLISH_REQUEST_TIMEOUT_MS,
  REVIEW_REQUEST_TIMEOUT_MS,
  SUBMIT_REQUEST_TIMEOUT_MS,
  uploadTimeoutMs,
} from '~/features/reports/outbox-timeouts'

// The limits are pure numbers that the native app's gateway shares; this
// gateway still answers for them, as before they moved.
export {
  PUBLISH_REQUEST_TIMEOUT_MS,
  REVIEW_REQUEST_TIMEOUT_MS,
  SUBMIT_REQUEST_TIMEOUT_MS,
  UPLOAD_MAX_TIMEOUT_MS,
  UPLOAD_MIN_TIMEOUT_MS,
  uploadTimeoutMs,
} from '~/features/reports/outbox-timeouts'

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
