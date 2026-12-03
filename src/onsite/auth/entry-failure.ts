import { AppError, normalizeError } from '~/core/errors';

/** Why entering with a cédula did not work, as far as the screen has a different thing to say. */
export enum EntryFailure {
  /** Whatever is wrong with the cédula, the PIN or the key: one answer, never which. */
  CREDENTIALS = 'credentials',
  /** Too many failed attempts: wait the time the server said. */
  LOCKED = 'locked',
  /** The feature is off, or the consent text is not published: not yet. */
  UNAVAILABLE = 'unavailable',
  /** No signal. The first entry on a phone needs it; afterwards nothing does. */
  OFFLINE = 'offline',
  /** The server finds the new PIN too easy to guess. */
  WEAK_PIN = 'weak_pin',
  /** The published authorization changed: it must be accepted again. */
  CONSENT_REQUIRED = 'consent_required',
  OTHER = 'other',
}

export interface EntryProblem {
  failure: EntryFailure;
  /** Only for LOCKED: how long to wait before trying again. */
  retryAfterSeconds: number | null;
}

const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVICE_UNAVAILABLE = 503;

/** The server's own sentence for a PIN it will not take; a test of the contract should compare it with the server's. */
export const WEAK_PIN_PHRASE = 'menos fácil de adivinar';
/** The first lockout of the server (3 failures: 15 min), used when it names no wait: the phone never asks sooner. */
export const DEFAULT_LOCK_SECONDS = 15 * 60;

function waitOf(err: AppError): number {
  const seconds = err.context?.payload?.retryAfterSeconds;
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
    ? Math.ceil(seconds)
    : DEFAULT_LOCK_SECONDS;
}

/** Whole minutes to show for a wait: never zero. */
export function minutesOf(seconds: number): number {
  return Math.max(1, Math.ceil(seconds / 60));
}

/**
 * Reads what the entry routes refused with. A wrong cédula, PIN or key all
 * come back the same (and so are read the same); a 429 carries the wait; a
 * typed 409 with the version of the authorization asks to accept it again; a
 * 503 or 404 is «not yet».
 */
export function entryProblemOf(err: unknown): EntryProblem {
  const error = err instanceof AppError ? err : normalizeError(err);
  const status = error.context?.httpStatus;
  const problem = (failure: EntryFailure): EntryProblem => ({
    failure,
    retryAfterSeconds: null,
  });
  if (status === HTTP_TOO_MANY_REQUESTS) {
    return { failure: EntryFailure.LOCKED, retryAfterSeconds: waitOf(error) };
  }
  if (
    status === HTTP_CONFLICT &&
    typeof error.context?.payload?.requiredConsent === 'string'
  ) {
    return problem(EntryFailure.CONSENT_REQUIRED);
  }
  if (error.code === 'NETWORK' && status !== HTTP_SERVICE_UNAVAILABLE) {
    return problem(EntryFailure.OFFLINE);
  }
  if (status === HTTP_SERVICE_UNAVAILABLE || status === HTTP_NOT_FOUND) {
    return problem(
      error.code === 'NETWORK'
        ? EntryFailure.OFFLINE
        : EntryFailure.UNAVAILABLE,
    );
  }
  if (status === HTTP_BAD_REQUEST && error.message.includes(WEAK_PIN_PHRASE)) {
    return problem(EntryFailure.WEAK_PIN);
  }
  if (
    status === HTTP_BAD_REQUEST ||
    status === HTTP_UNAUTHORIZED ||
    status === HTTP_FORBIDDEN
  ) {
    return problem(EntryFailure.CREDENTIALS);
  }
  return problem(EntryFailure.OTHER);
}
