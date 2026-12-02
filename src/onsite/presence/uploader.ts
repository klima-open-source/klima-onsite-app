/**
 * Sends one person's farm-entry facts, oldest first, in batches the server
 * takes. The contract makes every answered outcome final — kept, repeated or
 * refused, the fact leaves the queue — so only a call that fails keeps a batch
 * for later. Idempotent by the fact's id: a batch sent twice (an answer lost,
 * two runtimes) is kept once by the server.
 *
 * - A failure stops the run (retry later); the account refused (`FORBIDDEN`:
 *   its role does not record entries) stops it for good, keeping the facts.
 * - A batch the server cannot read (`BAD_REQUEST`) is sent again one fact at a
 *   time; a single fact it cannot read is dropped, with a log line.
 * - Facts older than the server keeps are dropped first, with a log line.
 * - `stillOn` is asked before every call: the person changed, the run stops.
 *
 * What is logged is how many and why, never which farm or when.
 */
import { AppError, normalizeError } from '~/core/errors';
import { logger } from '~/core/logger';
import {
  PRESENCE_EVENTS_PER_REQUEST,
  PresenceOutcome,
} from './gateway';
import type { OutgoingPresenceEvent, PresenceGateway } from './gateway';
import type {
  PresenceOwnerStore,
  QueuedPresenceEvent,
} from './presence-store';

const LOG_SCOPE = 'presence';

/** The server refuses a fact older than this (`PRESENCE_MAX_AGE_DAYS = 15`): the phone does not keep it longer. */
export const PRESENCE_EVENT_MAX_AGE_MS = 15 * 24 * 60 * 60_000;

/** Why a run stopped before the queue was empty. */
export enum UploadStop {
  /** A call failed, or the person changed: the facts wait for the next run. */
  RETRY_LATER = 'retry_later',
  /** The account does not record entries: no more runs for this session. */
  FORBIDDEN = 'forbidden',
}

export interface UploadResult {
  /** Facts the server answered for. */
  sent: number;
  /** Facts dropped without an answer: too old, or unreadable to the server. */
  dropped: number;
  stoppedBy: UploadStop | null;
}

export interface UploadDeps {
  store: PresenceOwnerStore;
  gateway: PresenceGateway;
  now: () => number;
  /** False once the run's person is no longer the signed-in one. */
  stillOn: () => boolean;
}

const KEPT: ReadonlySet<PresenceOutcome> = new Set([
  PresenceOutcome.SAVED,
  PresenceOutcome.REPEATED,
]);

const MESSAGE_UNREADABLE_DROPPED =
  'El servidor no pudo leer un ingreso; se descarta.';
const MESSAGE_NOT_REMOVED =
  'Un ingreso enviado sigue en la bandeja; se intenta en la próxima corrida.';

/** «El servidor no guardó 3 ingresos: no_terms 2, other 1.», or null when it kept them all. */
function notKeptMessage(outcomes: readonly PresenceOutcome[]): string | null {
  const counts = new Map<PresenceOutcome, number>();
  outcomes
    .filter(outcome => !KEPT.has(outcome))
    .forEach(outcome => counts.set(outcome, (counts.get(outcome) ?? 0) + 1));
  if (counts.size === 0) return null;
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
  const detail = [...counts]
    .map(([outcome, n]) => `${outcome} ${n}`)
    .join(', ');
  return `El servidor no guardó ${total} ingresos: ${detail}.`;
}

export async function uploadPresence(deps: UploadDeps): Promise<UploadResult> {
  const { store, gateway } = deps;
  let dropped = store.dropOlderThan(deps.now() - PRESENCE_EVENT_MAX_AGE_MS);
  let sent = 0;
  const radius = new Map(store.farms().map(farm => [farm.id, farm.radiusM]));
  const outgoing = (event: QueuedPresenceEvent): OutgoingPresenceEvent => ({
    ...event,
    radiusM: radius.get(event.farmId) ?? null,
  });
  /** One at a time after the server could not read a batch. */
  let size = PRESENCE_EVENTS_PER_REQUEST;
  /** Ids already taken out in this run: seeing one again means the store did not take it out. */
  const answered = new Set<string>();
  const stop = (stoppedBy: UploadStop): UploadResult => ({
    sent,
    dropped,
    stoppedBy,
  });

  for (;;) {
    if (!deps.stillOn()) return stop(UploadStop.RETRY_LATER);
    const batch = store.pending(size);
    if (batch.length === 0) return { sent, dropped, stoppedBy: null };
    if (batch.some(event => answered.has(event.id))) {
      logger.error(LOG_SCOPE, new AppError('UNKNOWN', MESSAGE_NOT_REMOVED));
      return stop(UploadStop.RETRY_LATER);
    }
    const ids = batch.map(event => event.id);
    try {
      const outcomes = await gateway.sendEvents(batch.map(outgoing));
      store.remove(ids);
      ids.forEach(id => answered.add(id));
      sent += batch.length;
      const message = notKeptMessage(outcomes);
      if (message) logger.error(LOG_SCOPE, new AppError('UNKNOWN', message));
    } catch (err) {
      const error = normalizeError(err);
      if (error.code === 'FORBIDDEN') return stop(UploadStop.FORBIDDEN);
      if (error.code !== 'BAD_REQUEST') {
        logger.error(LOG_SCOPE, error);
        return stop(UploadStop.RETRY_LATER);
      }
      if (batch.length > 1) {
        size = 1;
        continue;
      }
      store.remove(ids);
      ids.forEach(id => answered.add(id));
      dropped += 1;
      logger.error(
        LOG_SCOPE,
        new AppError('BAD_REQUEST', MESSAGE_UNREADABLE_DROPPED),
      );
    }
  }
}
