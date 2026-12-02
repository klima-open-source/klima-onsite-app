import { AppError, normalizeError } from '~/core/errors';

/** Why the phone's own account could not be created, as far as the screen has a different thing to say. */
export enum DeviceFailure {
  /** The security check is missing or failed: asking again with the same answer is useless. */
  CAPTCHA = 'captcha',
  /** Too many phones, or too many tries: wait the time the server said. */
  RATE_LIMITED = 'rate_limited',
  /** The server is not receiving claims yet (it says so, and creates nothing). */
  CLOSED = 'closed',
  /** The feature is off, or the server cannot do it now. */
  UNAVAILABLE = 'unavailable',
  /** No signal, or the server could not be reached. */
  OFFLINE = 'offline',
  /** Anything else: said as «later». */
  OTHER = 'other',
}

export interface DeviceProblem {
  failure: DeviceFailure;
  /** Only for RATE_LIMITED: how long to wait before asking again. */
  retryAfterSeconds: number | null;
}

const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVICE_UNAVAILABLE = 503;
/** The sentence of `device.post.ts` for claims that are closed; a test reads that file and fails if it changes. */
export const DEVICE_CLOSED_PHRASE = 'Todavía no se reciben solicitudes';

/** When the server gave no wait (or an odd one), the phone waits this long: never a retry storm. */
export const DEFAULT_RETRY_AFTER_SECONDS = 60;

function waitOf(err: AppError): number {
  const seconds = err.context?.payload?.retryAfterSeconds;
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
    ? Math.ceil(seconds)
    : DEFAULT_RETRY_AFTER_SECONDS;
}

/**
 * Reads what `/api/auth/native/device` refused with. Its 400 is always the
 * security check (the body of this route has nothing else to get wrong); 404 is
 * the feature being off and 503 the server unable; a 429 carries the wait.
 */
export function deviceProblemOf(err: unknown): DeviceProblem {
  const error = err instanceof AppError ? err : normalizeError(err);
  const status = error.context?.httpStatus;
  if (status === HTTP_BAD_REQUEST) {
    return { failure: DeviceFailure.CAPTCHA, retryAfterSeconds: null };
  }
  if (status === HTTP_TOO_MANY_REQUESTS) {
    return {
      failure: DeviceFailure.RATE_LIMITED,
      retryAfterSeconds: waitOf(error),
    };
  }
  if (
    status === HTTP_SERVICE_UNAVAILABLE &&
    error.message.includes(DEVICE_CLOSED_PHRASE)
  ) {
    return { failure: DeviceFailure.CLOSED, retryAfterSeconds: null };
  }
  if (error.code === 'NETWORK') {
    return { failure: DeviceFailure.OFFLINE, retryAfterSeconds: null };
  }
  if (status === HTTP_NOT_FOUND || status === HTTP_SERVICE_UNAVAILABLE) {
    return { failure: DeviceFailure.UNAVAILABLE, retryAfterSeconds: null };
  }
  return { failure: DeviceFailure.OTHER, retryAfterSeconds: null };
}
