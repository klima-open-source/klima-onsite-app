/**
 * Sends one person's farm-entry facts, oldest first, in batches the server
 * takes, with that person's session only (one batch, one account). The
 * contract makes every answered outcome final — kept, repeated or refused,
 * the fact leaves the queue — so only a call that fails keeps a batch for
 * later. Idempotent by the fact's id: a batch sent twice (an answer lost, two
 * runtimes) is kept once by the server.
 *
 * What a failed call means is decided by its HTTP status, as the contract
 * says:
 *
 * - **403**: the account does not record entries (until its role changes):
 *   the run stops, the facts stay.
 * - **400**: the batch could not be read: sent again one fact at a time; a
 *   single fact the server cannot read is dropped, with a log line.
 * - **404, 409, 5xx** (and an answer that does not line up): passing, but a
 *   batch is never left to block the queue for ever — it is sent again one
 *   fact at a time, a fact that keeps failing is skipped for this run (it
 *   stays queued until it is too old), and after
 *   `SERVER_FAILURES_BEFORE_STOP` failures in a row the run stops.
 * - **401, no answer, no network**: the run stops; the next one tries again.
 *
 * `tope_diario` and `sin_terminos` are answers like any other: final, logged
 * by count, never sent again. The run says when the terms were missing
 * (`noTerms`), so the caller can pause the record quietly, and when a farm was
 * unknown (`unknownFarm`), so the catalog is asked for again.
 *
 * `cuenta_distinta` (the session is not the account the facts were recorded
 * for — it cannot happen while the phone's invariants hold) is the one answer
 * that is not taken out: those facts stay under their owner, the run stops
 * (`OTHER_ACCOUNT`), and the caller sends nothing more with this session — so
 * one broken invariant never drains the queue.
 * `stillOn` is asked before every call: the person changed, the run stops.
 * What is logged is how many and why, never which farm or when.
 */
import { AppError, normalizeError } from '~/core/errors';
import { logger } from '~/core/logger';
import { PRESENCE_MAX_EVENTS_PER_REQUEST } from '~/features/presence/rules';
import { PresenceOutcome } from '~/features/presence/types';
import type { BatchOutcome, PresenceGateway } from './gateway';
import type {
  PresenceOwnerStore,
  QueuedPresenceEvent,
} from './presence-store';

const LOG_SCOPE = 'presence';

/** Server failures in a row, one fact at a time, after which a run stops (the server is down, not one fact). */
export const SERVER_FAILURES_BEFORE_STOP = 3;

/** Why a run stopped before the queue was empty. */
export enum UploadStop {
  /** A call failed, or the person changed: the facts wait for the next run. */
  RETRY_LATER = 'retry_later',
  /** The account does not record entries (until its role changes). */
  FORBIDDEN = 'forbidden',
  /** The server says the session is not the facts' account: nothing more with this session. */
  OTHER_ACCOUNT = 'other_account',
}

export interface UploadResult {
  /** Facts the server answered for. */
  sent: number;
  /** Facts dropped without an answer: unreadable to the server. */
  dropped: number;
  stoppedBy: UploadStop | null;
  /** The server answered at least one fact `sin_terminos`: the person has no terms that cover it. */
  noTerms: boolean;
  /** The server answered at least one fact `granja_desconocida`: the catalog is out of date. */
  unknownFarm: boolean;
}

export interface UploadDeps {
  store: PresenceOwnerStore;
  gateway: PresenceGateway;
  /** False once the run's person is no longer the signed-in one. */
  stillOn: () => boolean;
}

/** What a failed call means, by its HTTP status (or, without one, its code). */
enum Failure {
  FORBIDDEN = 'forbidden',
  UNREADABLE = 'unreadable',
  SERVER = 'server',
  STOP = 'stop',
}

const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;
const HTTP_SERVER_ERROR_FROM = 500;

function failureOf(err: unknown): Failure {
  const error = normalizeError(err);
  const status = error.context?.httpStatus ?? 0;
  if (status === HTTP_FORBIDDEN) return Failure.FORBIDDEN;
  if (status === HTTP_BAD_REQUEST) return Failure.UNREADABLE;
  if (status === HTTP_UNAUTHORIZED) return Failure.STOP;
  if (
    status === HTTP_NOT_FOUND ||
    status === HTTP_CONFLICT ||
    status >= HTTP_SERVER_ERROR_FROM
  ) {
    return Failure.SERVER;
  }
  if (status !== 0) return Failure.STOP;
  // No HTTP answer: a refusal of the phone's own, or an answer that did not line up (the server's fault).
  switch (error.code) {
    case 'FORBIDDEN':
      return Failure.FORBIDDEN;
    case 'BAD_REQUEST':
      return Failure.UNREADABLE;
    case 'SERVER_ERROR':
      return Failure.SERVER;
    default:
      return Failure.STOP;
  }
}

const KEPT: ReadonlySet<BatchOutcome> = new Set([
  PresenceOutcome.STORED,
  PresenceOutcome.DUPLICATE,
]);
/** How an outcome this app does not know is named in the log. */
const UNKNOWN_OUTCOME = 'desconocido';

const MESSAGE_UNREADABLE_DROPPED =
  'El servidor no pudo leer un ingreso; se descarta.';
const MESSAGE_NOT_REMOVED =
  'Un ingreso enviado sigue en la bandeja; se intenta en la próxima corrida.';

function otherAccountMessage(count: number): string {
  return `El servidor dice que ${count} ingresos son de otra cuenta: se guardan a nombre de su dueño y no se envían con esta sesión.`;
}

/** «El servidor no guardó 3 ingresos: sin_terminos 2, desconocido 1.», or null when it kept them all. */
function notKeptMessage(outcomes: readonly BatchOutcome[]): string | null {
  const counts = new Map<string, number>();
  outcomes
    .filter(outcome => !KEPT.has(outcome))
    .map(outcome => outcome ?? UNKNOWN_OUTCOME)
    .forEach(name => counts.set(name, (counts.get(name) ?? 0) + 1));
  if (counts.size === 0) return null;
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
  const detail = [...counts]
    .map(([outcome, n]) => `${outcome} ${n}`)
    .join(', ');
  return `El servidor no guardó ${total} ingresos: ${detail}.`;
}

export async function uploadPresence(deps: UploadDeps): Promise<UploadResult> {
  const { store, gateway } = deps;
  let sent = 0;
  let dropped = 0;
  let noTerms = false;
  let unknownFarm = false;
  /** One at a time after a batch failed, so that one fact never holds back the rest. */
  let size = PRESENCE_MAX_EVENTS_PER_REQUEST;
  /** Facts that failed on their own in this run: left in the queue, not sent again now. */
  const skipped = new Set<string>();
  let serverFailures = 0;
  /** Ids already taken out in this run: seeing one again means the store did not take it out. */
  const answered = new Set<string>();
  const result = (stoppedBy: UploadStop | null): UploadResult => ({
    sent,
    dropped,
    stoppedBy,
    noTerms,
    unknownFarm,
  });

  const take = (events: readonly QueuedPresenceEvent[]) => {
    const ids = events.map(event => event.id);
    store.remove(ids);
    ids.forEach(id => answered.add(id));
  };

  for (;;) {
    if (!deps.stillOn()) return result(UploadStop.RETRY_LATER);
    const batch = store
      .pending(size + skipped.size)
      .filter(event => !skipped.has(event.id))
      .slice(0, size);
    if (batch.length === 0) return result(null);
    if (batch.some(event => answered.has(event.id))) {
      logger.error(LOG_SCOPE, new AppError('UNKNOWN', MESSAGE_NOT_REMOVED));
      return result(UploadStop.RETRY_LATER);
    }
    try {
      const outcomes = await gateway.sendEvents(batch);
      const otherAccount = batch.filter(
        (_, i) => outcomes[i] === PresenceOutcome.OTHER_ACCOUNT,
      );
      take(batch.filter((_, i) => outcomes[i] !== PresenceOutcome.OTHER_ACCOUNT));
      sent += batch.length - otherAccount.length;
      serverFailures = 0;
      // After a fact that failed on its own, back to whole batches: the skip set keeps it out.
      size = PRESENCE_MAX_EVENTS_PER_REQUEST;
      noTerms = noTerms || outcomes.includes(PresenceOutcome.NO_TERMS);
      unknownFarm =
        unknownFarm || outcomes.includes(PresenceOutcome.UNKNOWN_FARM);
      const message = notKeptMessage(
        outcomes.filter(outcome => outcome !== PresenceOutcome.OTHER_ACCOUNT),
      );
      if (message) logger.error(LOG_SCOPE, new AppError('UNKNOWN', message));
      if (otherAccount.length > 0) {
        logger.error(
          LOG_SCOPE,
          new AppError('UNKNOWN', otherAccountMessage(otherAccount.length)),
        );
        return result(UploadStop.OTHER_ACCOUNT);
      }
    } catch (err) {
      const failure = failureOf(err);
      if (failure === Failure.FORBIDDEN) return result(UploadStop.FORBIDDEN);
      if (failure === Failure.STOP) {
        logger.error(LOG_SCOPE, err);
        return result(UploadStop.RETRY_LATER);
      }
      if (batch.length > 1) {
        size = 1;
        continue;
      }
      if (failure === Failure.UNREADABLE) {
        take(batch);
        dropped += 1;
        logger.error(
          LOG_SCOPE,
          new AppError('BAD_REQUEST', MESSAGE_UNREADABLE_DROPPED),
        );
        continue;
      }
      // A server failure of one fact: it stays queued; the next ones go on.
      logger.error(LOG_SCOPE, err);
      skipped.add(batch[0].id);
      serverFailures += 1;
      if (serverFailures >= SERVER_FAILURES_BEFORE_STOP) {
        return result(UploadStop.RETRY_LATER);
      }
    }
  }
}
