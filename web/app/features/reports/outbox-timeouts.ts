/**
 * How long each of the outbox's four calls may take before the phone gives up
 * on it. Pure numbers, shared by every client that sends the outbox: the
 * browser's gateway (`services/outbox-gateway.ts`, also run by the service
 * worker) and the native app's. One source, so both give up at the same time.
 *
 * Without a limit, one request that never answers holds the whole queue, with
 * nothing on screen, until the app is closed. A request that runs out of time
 * fails like a lost connection (`NETWORK`): the entry stays as it was and the
 * next run sends it again — saving, uploading and posting are all repeatable
 * (a file or a post the server already has is answered, not duplicated). The
 * review is the exception: see `REVIEW_REQUEST_TIMEOUT_MS`.
 */

/**
 * How long the phone waits for a review: more than the server's own budget for
 * transcribing, downloading and asking Claude. Past it, this run gives up on
 * the review and goes on; the next sync, or the publish, reviews it again.
 */
export const REVIEW_REQUEST_TIMEOUT_MS = 45_000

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
