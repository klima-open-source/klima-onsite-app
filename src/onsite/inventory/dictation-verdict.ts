/**
 * What a failed send of a dictation means, as a typed verdict — the frames' rule, for a recording:
 *
 * - `RETRY`: the connection, the session or the server being busy (no network, a 5xx — the transcription or the
 *   reading could not be done now — a token that is not hers, anything unknown). It goes again later.
 * - `REFUSED`: the server said no for good — the person has no obra, or the recording cannot be accepted. The audio
 *   is never thrown away for it: it waits, with the reason, for the person.
 */
import { normalizeError } from '~/core/errors';
import type { ErrorCode } from '~/core/errors';

export enum DictationVerdict {
  RETRY = 'retry',
  REFUSED = 'refused',
}

/** Why the server will not take a recording, in a closed set. */
export enum DictationRefusal {
  /** She has no obra, or is not allowed to dictate there. */
  NOT_ALLOWED = 'not_allowed',
  /** The recording is not one the server can read. */
  INVALID_AUDIO = 'invalid_audio',
}

export type DictationFailure =
  | { verdict: DictationVerdict.RETRY; code: ErrorCode }
  | { verdict: DictationVerdict.REFUSED; reason: DictationRefusal };

const RETRY_LATER: readonly ErrorCode[] = [
  'NETWORK',
  'SERVER_ERROR',
  'UNAUTHORIZED',
  'UNKNOWN',
];

export function dictationFailureOf(err: unknown): DictationFailure {
  const error = normalizeError(err);
  if (RETRY_LATER.includes(error.code)) {
    return { verdict: DictationVerdict.RETRY, code: error.code };
  }
  return {
    verdict: DictationVerdict.REFUSED,
    reason:
      error.code === 'BAD_REQUEST'
        ? DictationRefusal.INVALID_AUDIO
        : DictationRefusal.NOT_ALLOWED,
  };
}
