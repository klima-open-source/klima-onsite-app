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

/** What these functions make: the error a handler throws, whatever its body says. */
export type ApiError = ReturnType<typeof createError>

/**
 * `cause`, when given, is what went wrong underneath: for the server's own reading, never sent. `payload`, when
 * given, travels in the body (`{ status, message, payload }`) for a client that has to tell refusals apart.
 */
export function apiError(
  code: ErrorCode,
  message: string,
  cause?: unknown,
  payload?: Record<string, unknown>,
) {
  return createError({
    statusCode: HTTP_STATUS[code],
    statusMessage: code,
    // The body carries the real message: an HTTP status line is ASCII-only.
    data: payload === undefined ? { status: code, message } : { status: code, message, payload },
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

/**
 * 429 for a limit the caller reached, with a message that says when to come back. `ErrorCode` has no code for it,
 * so the body says `CONFLICT` — the caller's own doing, which retrying right away does not fix — and the status
 * is the real one. When the wait is known the body says so in `payload.retryAfterSeconds`.
 */
export function tooManyRequestsError(message: string, retryAfterSeconds?: number) {
  return createError({
    statusCode: 429,
    statusMessage: 'CONFLICT',
    data: {
      status: 'CONFLICT',
      message,
      ...(retryAfterSeconds === undefined ? {} : { payload: { retryAfterSeconds } }),
    },
  })
}

/** 409 with something the caller needs to act on (the consent version to accept, say) in `payload`. */
export function conflictError(message: string, payload: Record<string, unknown>) {
  return createError({
    statusCode: 409,
    statusMessage: 'CONFLICT',
    data: { status: 'CONFLICT', message, payload },
  })
}

/** 403 with something the caller needs to act on (what to ask for) in `payload`. */
export function forbiddenError(message: string, payload: Record<string, unknown>) {
  return createError({
    statusCode: 403,
    statusMessage: 'FORBIDDEN',
    data: { status: 'FORBIDDEN', message, payload },
  })
}
