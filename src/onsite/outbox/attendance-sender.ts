/**
 * Publishes the attendance queue on Klima's triggers (amendments, T2.5): the
 * same moments that send the reports — start with a session, foreground,
 * network back, «Enviar ahora». It goes through the attendance module's own
 * door, `bridge.sendPending` (the very publish of «Sincronizar»), never shares
 * the reports' lease, and nothing about it can hold a report back: the caller
 * never waits for it, it never throws, and a failure is logged and left for
 * the next trigger (no retries of its own).
 *
 * One publish at a time: asked while one is under way, it joins it — the
 * attendance publish is single-flight itself, and a mark made meanwhile goes
 * with the next trigger.
 */
import { AppError } from '~/core/errors';
import { logger } from '~/core/logger';
import type {
  AttendanceBridge,
  AttendanceSendResult,
} from '../../facial/bridge';

const LOG_SCOPE = 'attendance-sender';
/** What happened, never to whom: no name, cédula or place. */
const MESSAGE_PUBLISH_FAILED =
  'No se pudieron publicar todas las marcaciones; se intenta en el próximo envío.';

export function createAttendanceSender(deps: {
  bridge: Pick<AttendanceBridge, 'sendPending'>;
  isConnected: () => Promise<boolean | null>;
}): () => Promise<AttendanceSendResult | null> {
  let inFlight: Promise<AttendanceSendResult | null> | null = null;

  async function publish(): Promise<AttendanceSendResult | null> {
    try {
      if ((await deps.isConnected()) === false) return null;
      const result = await deps.bridge.sendPending();
      if (result.failed) {
        logger.error(LOG_SCOPE, new AppError('UNKNOWN', MESSAGE_PUBLISH_FAILED));
      }
      return result;
    } catch (err) {
      logger.error(LOG_SCOPE, err);
      return null;
    }
  }

  return () => {
    inFlight =
      inFlight ??
      publish().finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
}
