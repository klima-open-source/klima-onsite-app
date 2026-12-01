/**
 * Errors an endpoint sends to the browser, in the `{ status, message }` body
 * that `normalizeError` reads on the other side — so the phone gets a typed
 * `AppError` with a message that is safe to show, in the user's language.
 */
import type { ErrorCode } from '~/core/errors'

const HTTP_STATUS: Record<ErrorCode, number> = {
  NETWORK: 503,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  BAD_REQUEST: 400,
  SERVER_ERROR: 500,
  UNKNOWN: 500,
}

/** `cause`, when given, is what went wrong underneath: for the server's own reading, never sent. */
export function apiError(code: ErrorCode, message: string, cause?: unknown) {
  return createError({
    statusCode: HTTP_STATUS[code],
    statusMessage: code,
    // The body carries the real message: an HTTP status line is ASCII-only.
    data: { status: code, message },
    cause,
  })
}

/**
 * 503 for something that is not there yet, and not the caller's doing. `ErrorCode`
 * has no code for it, so the body says `SERVER_ERROR` and the status is the real one.
 */
export function unavailableError(message: string) {
  return createError({
    statusCode: 503,
    statusMessage: 'SERVER_ERROR',
    data: { status: 'SERVER_ERROR', message },
  })
}
