import { AppError, normalizeError } from '~/core/errors';

/** Why entering with a cédula did not work, as far as the screen has a different thing to say. */
export enum EntryFailure {
  /** Whatever is wrong with the cédula, the PIN or the key: one answer, never which. */
  CREDENTIALS = 'credentials',
  /** The credential is closed after ten failures in all: only a reset opens it. No timer. */
  RESET_REQUIRED = 'reset_required',
  /** Too many failed attempts FROM THIS PHONE: it waits the time the server said. The person is not blocked. */
  LOCKED = 'locked',
  /** The feature is off, or the consent text is not published: not yet. */
  UNAVAILABLE = 'unavailable',
  /** The phone's account could not be made: Supabase's limit on new ones (a wait). */
  DEVICE_BUSY = 'device_busy',
  /** The phone's account could not be made: anonymous sign-ins are off, or the server will not. */
  DEVICE_UNAVAILABLE = 'device_unavailable',
  /** No signal. The first entry on a phone needs it; afterwards nothing does. */
  OFFLINE = 'offline',
  /** The server answered, and what it answered is a 5xx: the service is not working. */
  SERVER_DOWN = 'server_down',
  /**
   * The phone has an interface and the call timed out or never answered: it may be the signal (a weak one passes for
   * «connected») or the service. Says neither.
   */
  UNREACHABLE = 'unreachable',
  /** The server finds the new PIN too easy to guess. */
  WEAK_PIN = 'weak_pin',
  /** The published authorization changed and this app holds its text: it must be accepted again. */
  CONSENT_REQUIRED = 'consent_required',
  /** The published authorization is another version than this app's text belongs to: only an update can show it. */
  UPDATE_REQUIRED = 'update_required',
  OTHER = 'other',
}

export interface EntryProblem {
  failure: EntryFailure;
  /** Only for LOCKED and DEVICE_BUSY: how long to wait before trying again. */
  retryAfterSeconds: number | null;
  /** Only for CONSENT_REQUIRED: the version of the authorization the server now asks for. */
  requiredConsent: string | null;
}

const HTTP_BAD_REQUEST = 400;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_SERVER_ERROR = 500;
const HTTP_CONFLICT = 409;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVICE_UNAVAILABLE = 503;

/** What the 403 of the server says in `payload.reason` when the credential is closed until a reset. */
export const RESET_REQUIRED_REASON = 'reset_required';
/** The server's own sentence for a PIN it will not take; a test of the contract compares it with the server's. */
export const WEAK_PIN_PHRASE = 'menos fácil de adivinar';
/** The first lockout of the server (3 failures: 15 min), used when it names no wait: the phone never asks sooner. */
export const DEFAULT_LOCK_SECONDS = 15 * 60;
/** The path of the call that makes the phone's account: its refusals are about the phone, not about the person. */
const DEVICE_PATH = '/api/auth/native/device';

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

/** Whether the error came from the call that makes the phone's account. */
function fromDeviceCall(err: AppError): boolean {
  return err.context?.url.endsWith(DEVICE_PATH) === true;
}

/**
 * Reads what the entry routes (and the call that makes the phone's account) refused with. A wrong cédula, PIN or key
 * all come back the same 403 (a 401 is only «no valid session»); a 403 that says `reset_required` is its own state;
 * a 429 of an entry is THIS PHONE locked, a 429 of the device call Supabase's limit on new accounts; a typed 409 with
 * the version of the authorization asks to accept it; a 503 or 404 is «not yet», and a 503 the server could not
 * answer is the service not answering, never «no signal».
 */
export function entryProblemOf(
  err: unknown,
  /**
   * What the phone says of its network when the call failed (`isConnected`). With NetInfo's reachability check off, true
   * only means an interface exists (a weak signal, no data, a captive portal all say true): a call that never answered
   * then is «unreachable» — the signal or the service, not told apart. false (or unknown) is «no signal». Only a server
   * that ANSWERED with a 5xx is «the service does not respond».
   */
  connected: boolean | null = null,
): EntryProblem {
  const error = err instanceof AppError ? err : normalizeError(err);
  const status = error.context?.httpStatus;
  const problem = (
    failure: EntryFailure,
    extra: Partial<Omit<EntryProblem, 'failure'>> = {},
  ): EntryProblem => ({
    failure,
    retryAfterSeconds: null,
    requiredConsent: null,
    ...extra,
  });
  const device = fromDeviceCall(error);
  if (status === HTTP_TOO_MANY_REQUESTS) {
    return problem(device ? EntryFailure.DEVICE_BUSY : EntryFailure.LOCKED, {
      retryAfterSeconds: waitOf(error),
    });
  }
  if (status === HTTP_CONFLICT) {
    const required = error.context?.payload?.requiredConsent;
    return typeof required === 'string'
      ? problem(EntryFailure.CONSENT_REQUIRED, { requiredConsent: required })
      : problem(EntryFailure.OTHER);
  }
  if (error.code === 'NETWORK' && status !== HTTP_SERVICE_UNAVAILABLE) {
    return problem(
      connected === true ? EntryFailure.UNREACHABLE : EntryFailure.OFFLINE,
    );
  }
  if (status === HTTP_SERVICE_UNAVAILABLE || status === HTTP_NOT_FOUND) {
    if (error.code === 'NETWORK') return problem(EntryFailure.SERVER_DOWN);
    return problem(
      device ? EntryFailure.DEVICE_UNAVAILABLE : EntryFailure.UNAVAILABLE,
    );
  }
  if (status !== undefined && status >= HTTP_SERVER_ERROR) {
    return problem(EntryFailure.SERVER_DOWN);
  }
  if (device) return problem(EntryFailure.DEVICE_UNAVAILABLE);
  if (status === HTTP_BAD_REQUEST && error.message.includes(WEAK_PIN_PHRASE)) {
    return problem(EntryFailure.WEAK_PIN);
  }
  if (
    status === HTTP_FORBIDDEN &&
    error.context?.payload?.reason === RESET_REQUIRED_REASON
  ) {
    return problem(EntryFailure.RESET_REQUIRED);
  }
  if (status === HTTP_BAD_REQUEST || status === HTTP_FORBIDDEN) {
    return problem(EntryFailure.CREDENTIALS);
  }
  // A 401 here is the phone's own session, not a credential (the service retries it once with a new one): «other».
  return problem(EntryFailure.OTHER);
}
