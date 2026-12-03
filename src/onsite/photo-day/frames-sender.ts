/**
 * Sends the frames waiting on the phone for one person, oldest first, over the gateway of the run that is sending
 * for her (`photo-gateway.ts`: every call carries her token and nobody else's). A frame leaves the queue, and its
 * file the phone, once the server has it; the same frame sent twice is one frame there.
 *
 * Failures that say something about the connection or the session (no network, the server failing, a token that is
 * not hers, anything unknown) stop the pass and keep everything: the same frame goes later. What the server refuses
 * for good (too old, a point retired, no access to the obra) is dropped, with its file — it would be refused
 * every time — and counted. Never throws: a frame is optional and must never hold back a report.
 */
import { normalizeError } from '~/core/errors';
import type { ErrorCode } from '~/core/errors';
import { logger } from '~/core/logger';
import type { OnsiteFiles } from '../outbox/sqlite-store';
import type { FramesOwnerQueue, QueuedFrame } from './frames-queue';
import type { FrameGateway } from './photo-gateway';

const LOG_SCOPE = 'photo-day';
/** A pass sends this many at most: the next trigger sends the rest. */
export const FRAMES_PER_PASS = 20;

const RETRY_LATER: readonly ErrorCode[] = [
  'NETWORK',
  'SERVER_ERROR',
  'UNAUTHORIZED',
  'UNKNOWN',
];

export interface FramesSendResult {
  sent: number;
  /** Refused for good by the server and let go. */
  dropped: number;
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
  const result: FramesSendResult = { sent: 0, dropped: 0, stoppedBy: null };
  try {
    for (const frame of deps.queue.pending(FRAMES_PER_PASS)) {
      try {
        await deps.gateway.uploadFrame(frame, {
          uri: deps.files.uriOf(frame.relPath),
          mime: frame.mime,
          size: frame.size,
        });
      } catch (err) {
        const error = normalizeError(err);
        if (RETRY_LATER.includes(error.code)) {
          result.stoppedBy = error.code;
          return result;
        }
        logger.error(LOG_SCOPE, error);
        result.dropped += 1;
        await letGo(deps, frame);
        continue;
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
