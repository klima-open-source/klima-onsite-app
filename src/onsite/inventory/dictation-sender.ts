/**
 * Sends the dictations waiting on the phone for one person, oldest first, over the gateway of the run that is sending
 * for her (`dictation-gateway.ts`: every call carries her token and nobody else's). A recording leaves the queue, and its
 * file the phone, once the server has read it; the same recording sent twice is one dictation there — the id the phone
 * made is how the server recognises it, so a send that raced with its own retry is read once.
 *
 * What a failure means is `dictation-verdict.ts`: the connection, the session or a server that cannot read it now stop the
 * pass and keep everything; a refusal for good keeps the recording AND its file, marked with the reason, for the person
 * to read and let go: something someone said is never dropped without telling them. Never throws: a dictation must never
 * hold back a report.
 */
import type { ErrorCode } from '~/core/errors';
import { logger } from '~/core/logger';
import type { OnsiteFiles } from '../outbox/sqlite-store';
import type { DictationsOwnerQueue } from './dictation-queue';
import type { DictationGateway } from './dictation-gateway';
import { dictationFailureOf, DictationVerdict } from './dictation-verdict';

const LOG_SCOPE = 'inventory';
/** A pass sends this many at most (the lease is held while it does): the next trigger sends the rest. */
export const DICTATIONS_PER_PASS = 3;

export interface DictationsSendResult {
  sent: number;
  /** Refused for good by the server: kept, with the reason, for the person. */
  refused: number;
  /** Why the pass stopped early; null when it went through everything it took. */
  stoppedBy: ErrorCode | null;
}

export async function sendQueuedDictations(deps: {
  queue: DictationsOwnerQueue;
  files: Pick<OnsiteFiles, 'uriOf' | 'remove'>;
  gateway: DictationGateway;
}): Promise<DictationsSendResult> {
  const result: DictationsSendResult = { sent: 0, refused: 0, stoppedBy: null };
  try {
    for (const dictation of deps.queue.pending(DICTATIONS_PER_PASS)) {
      try {
        await deps.gateway.uploadDictation(dictation, {
          uri: deps.files.uriOf(dictation.relPath),
          mime: dictation.mime,
          size: dictation.size,
        });
      } catch (err) {
        const failure = dictationFailureOf(err);
        if (failure.verdict === DictationVerdict.RETRY) {
          result.stoppedBy = failure.code;
          return result;
        }
        logger.error(LOG_SCOPE, err);
        deps.queue.markRefused(dictation.id, failure.reason);
        result.refused += 1;
        continue;
      }
      deps.queue.remove(dictation.id);
      await deps.files.remove(dictation.relPath);
      result.sent += 1;
    }
  } catch (err) {
    logger.error(LOG_SCOPE, err);
    result.stoppedBy = 'UNKNOWN';
  }
  return result;
}
