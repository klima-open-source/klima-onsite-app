/**
 * What a failed send of a frame means, as a typed verdict — the outbox's rule for a report, for a frame:
 *
 * - `RETRY`: the connection or the session, not the frame (no network, the server failing, a token that is not hers,
 *   anything unknown). It goes again later, as the reports do.
 * - `ALREADY_THERE`: the server says the frame is already stored (a send that raced with its own retry after a lost
 *   answer). That is success: the id the phone made is how the server recognises it.
 * - `REFUSED`: the server said no for good — the point was retired, the person is no longer on the obra, the photo is
 *   too old or cannot be read. The photo is never thrown away for it: it waits, with the reason, for the person.
 */
import { normalizeError } from '~/core/errors';
import type { ErrorCode } from '~/core/errors';
import { PhotoRefusal } from '~/features/fotograma/rules';

export enum FrameVerdict {
  RETRY = 'retry',
  ALREADY_THERE = 'already_there',
  REFUSED = 'refused',
}

export type FrameFailure =
  | { verdict: FrameVerdict.RETRY; code: ErrorCode }
  | { verdict: FrameVerdict.ALREADY_THERE }
  | { verdict: FrameVerdict.REFUSED; reason: PhotoRefusal };

const RETRY_LATER: readonly ErrorCode[] = [
  'NETWORK',
  'SERVER_ERROR',
  'UNAUTHORIZED',
  'UNKNOWN',
];

/** What each code says when the server gave no reason of its own. */
const REASON_OF_CODE: Partial<Record<ErrorCode, PhotoRefusal>> = {
  FORBIDDEN: PhotoRefusal.NOT_ALLOWED,
  NOT_FOUND: PhotoRefusal.NOT_FOUND,
  BAD_REQUEST: PhotoRefusal.INVALID_PHOTO,
};

const REASONS: ReadonlySet<string> = new Set(Object.values(PhotoRefusal));

export function frameFailureOf(err: unknown): FrameFailure {
  const error = normalizeError(err);
  if (RETRY_LATER.includes(error.code)) {
    return { verdict: FrameVerdict.RETRY, code: error.code };
  }
  if (error.code === 'CONFLICT') return { verdict: FrameVerdict.ALREADY_THERE };
  const said = error.context?.payload?.reason;
  const reason =
    typeof said === 'string' && REASONS.has(said)
      ? (said as PhotoRefusal)
      : REASON_OF_CODE[error.code] ?? PhotoRefusal.INVALID_PHOTO;
  return { verdict: FrameVerdict.REFUSED, reason };
}
