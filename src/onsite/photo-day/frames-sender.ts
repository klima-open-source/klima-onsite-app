/**
 * Sends the frames waiting on the phone for one person, oldest first, over the gateway of the run that is sending
 * for her (`photo-gateway.ts`: every call carries her token and nobody else's). A frame leaves the queue, and its
 * file the phone, once the server has it; the same frame sent twice is one frame there — the id the phone made is
 * how the server recognises it, so a send that raced with its own retry is answered as stored, and counts as sent.
 *
 * What a failure means is `frame-verdict.ts`: the connection or the session stop the pass and keep everything; a
 * refusal for good keeps the frame AND its file, marked with the reason, for the person to read and let go
 * (`PhotoDayCard`): a photo someone took is never dropped without telling them. Never throws: a frame is optional
 * and must never hold back a report.
 */
import { logger } from '~/core/logger';
import type { ErrorCode } from '~/core/errors';
import type { OnsiteFiles } from '../outbox/sqlite-store';
import type { FramesOwnerQueue, QueuedFrame } from './frames-queue';
import { frameFailureOf, FrameVerdict } from './frame-verdict';
import type { FrameGateway } from './photo-gateway';

const LOG_SCOPE = 'photo-day';
/** A pass sends this many at most (the lease is held while it does): the next trigger sends the rest. */
export const FRAMES_PER_PASS = 5;

export interface FramesSendResult {
  sent: number;
  /** Refused for good by the server: kept, with the reason, for the person. */
  refused: number;
  /** Why the pass stopped early; null when it went through everything it took. */
  stoppedBy: ErrorCode | null;
}

/** The frame is out of the queue and its file out of the phone. */
async function letGo(
  deps: { queue: FramesOwnerQueue; files: Pick<OnsiteFiles, 'remove'> },
  frame: QueuedFrame,
): Promise<void> {
  deps.queue.remove(frame.id);
  await deps.files.remove(frame.relPath);
}

export async function sendQueuedFrames(deps: {
  queue: FramesOwnerQueue;
  files: Pick<OnsiteFiles, 'uriOf' | 'remove'>;
  gateway: FrameGateway;
}): Promise<FramesSendResult> {
  const result: FramesSendResult = { sent: 0, refused: 0, stoppedBy: null };
  try {
    for (const frame of deps.queue.pending(FRAMES_PER_PASS)) {
      try {
        await deps.gateway.uploadFrame(frame, {
          uri: deps.files.uriOf(frame.relPath),
          mime: frame.mime,
          size: frame.size,
        });
      } catch (err) {
        const failure = frameFailureOf(err);
        if (failure.verdict === FrameVerdict.RETRY) {
          result.stoppedBy = failure.code;
          return result;
        }
        if (failure.verdict === FrameVerdict.REFUSED) {
          logger.error(LOG_SCOPE, err);
          deps.queue.markRefused(frame.id, failure.reason);
          result.refused += 1;
          continue;
        }
        // Already stored: the same as sent.
      }
      await letGo(deps, frame);
      result.sent += 1;
    }
  } catch (err) {
    logger.error(LOG_SCOPE, err);
    result.stoppedBy = 'UNKNOWN';
  }
  return result;
}
