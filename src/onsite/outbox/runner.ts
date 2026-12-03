/**
 * One run of the outbox on the phone (spec §5.3–5.4): the shared logic
 * (`pruneOutbox`, `syncOutbox`) over `onsite.db` and the native gateway, under
 * the lease, for one person. What it adds to the shared logic:
 *
 * - **Nothing without reason.** No signed-in person, no network, or (iOS) files
 *   that may be locked: nothing is opened, read or taken, not even the lease.
 *   `onsite.db` is opened by the first run that needs it; a failure to open is
 *   a skipped run, never a crash.
 * - **One sender per phone.** The run takes the lease or skips. It renews it
 *   before every call and every `LEASE_RENEW_EVERY_MS` while one is in flight;
 *   the moment it cannot, its request is aborted and it writes nothing more:
 *   its view is fenced by the lease and by the run itself.
 * - **One person per run.** The person is fixed when the run starts. A sign-out
 *   or another person signing in stops it within `SESSION_CHECK_EVERY_MS`, and
 *   every call checks its own token's `sub` (`sentAs`) before it goes out.
 * - **Everything is "retry later".** A sync that rejects (a fenced write refused
 *   inside the shared logic's own error path), a prune that fails, a store that
 *   cannot be read. Nothing here marks a report refused.
 *
 * Within a runtime runs go one at a time (`createCoalescingRunner`): asked
 * during a run, it runs once more after it, however many asked.
 */
import { AppError, normalizeError } from '~/core/errors';
import type { ErrorCode } from '~/core/errors';
import { logger } from '~/core/logger';
import type {
  OutboxEntry,
  ReportsGateway,
  SyncResult,
} from '~/features/reports/outbox';
import {
  isWaiting,
  pruneOutbox,
  SyncStage,
  syncOutbox,
} from '~/features/reports/outbox';
import { createCoalescingRunner } from '~/features/reports/sync-lock';
import type { OnsiteApi, TokenSource } from '../net/api';
import { createDictationGateway } from '../inventory/dictation-gateway';
import type { DictationGateway } from '../inventory/dictation-gateway';
import type { DictationQueue } from '../inventory/dictation-queue';
import { sendQueuedDictations } from '../inventory/dictation-sender';
import type { FramesQueue } from '../photo-day/frames-queue';
import { sendQueuedFrames } from '../photo-day/frames-sender';
import { createFrameGateway } from '../photo-day/photo-gateway';
import type { FrameGateway } from '../photo-day/photo-gateway';
import type { OutboxLease, WriteFence } from './lease';
import { createNativeGateway } from './native-gateway';
import type {
  FencedOutboxView,
  NativeFile,
  OnsiteFiles,
  SqliteOutboxStore,
} from './sqlite-store';

const LOG_SCOPE = 'outbox';

/** A third of the lease's 120 s: two renewals may be missed before it lapses. */
export const LEASE_RENEW_EVERY_MS = 40_000;
/** How soon a run notices that the person signed out or changed. */
export const SESSION_CHECK_EVERY_MS = 1_000;
/**
 * The longest a run may take, whatever holds it (a local call that never
 * answers): past it the run is stopped, its writes fenced off and the lease
 * given back; the entry resumes on the next run. Twice the longest single
 * call (an upload's 900 s), so a slow upload that is still going is never
 * cut short and started over forever.
 */
export const RUN_CEILING_MS = 30 * 60_000;

const MESSAGE_RUN_STOPPED =
  'El envío se detuvo: cambió la sesión u otro envío tomó el turno. Se intenta de nuevo.';
const MESSAGE_RUN_TOO_LONG =
  'El envío tardó demasiado y se detuvo. Se intenta de nuevo.';

/** Why a run attempted nothing. */
export enum RunSkip {
  /** Nobody is signed in: there is no one to send for. */
  NO_OWNER = 'no_owner',
  /** The phone says it has no network. */
  OFFLINE = 'offline',
  /** iOS, app not on screen: the files may be locked (before the first unlock). */
  FILES_LOCKED = 'files_locked',
  /** `onsite.db` did not open, or the lease could not be read or written. */
  STORAGE = 'storage',
  /** Another runtime is sending. */
  LEASE_HELD = 'lease_held',
}

/** What the outbox is kept in: one connection behind the store and the lease. */
export interface OutboxDb {
  store: SqliteOutboxStore;
  lease: OutboxLease;
  files: OnsiteFiles;
  /**
   * The frames of «Foto del día» waiting to go out. They ride this run — the same lease, the same person, the same
   * check before every call — after the reports, and never hold one back. Absent where nothing sends frames.
   */
  frames?: FramesQueue;
  /**
   * The recordings of «Inventario hablado» waiting to go out. They ride this run as the frames do — the same lease,
   * the same person, the same check before every call — and never hold a report back. Absent where nothing sends them.
   */
  dictations?: DictationQueue;
}

/** How a run ended. Whatever `error` says, it means "retry later". */
export interface RunOutcome {
  /** The person the run was for; null when there was none. */
  ownerId: string | null;
  skipped: RunSkip | null;
  result: SyncResult | null;
  /** Why the run stopped early or could not start; null when it went through the queue. */
  error: AppError | null;
}

/** What the screens show of the outbox: counts of this person's reports, and of others' only a number. */
export interface OutboxCounts {
  pendingMine: number;
  othersWaiting: number;
  /** The message of this person's first report that a person has to look at (refused, or waiting for access). */
  needsAttention: string | null;
}

export interface OnsiteRunnerDeps {
  /** `onsite.db` with its store and lease; throws when it cannot be opened. Called only when a run needs it. */
  open: () => OutboxDb;
  api: OnsiteApi;
  tokens: Pick<TokenSource, 'epoch'>;
  /** The signed-in person, or null. */
  ownerId: () => string | null;
  /** False only when the phone says it has no network. */
  isConnected: () => Promise<boolean | null>;
  /** False while the app's files may be locked (iOS, app not on screen). */
  filesReadable: () => boolean;
  /** The Bogotá day, for the retention of sent reports. */
  today: () => string;
  now?: () => Date;
  /** This runtime's id in the lease: one per runtime, never shared. */
  holder: string;
  events?: RunnerEvents;
}

/**
 * What a runner tells as it goes: for the screens (`OutboxController`) and for
 * the outbox's health report (`outbox_health`, T2.12). Called synchronously; a
 * listener that throws is logged and never breaks a run.
 */
export interface RunnerEvents {
  /** This runtime started (true) or stopped (false) sending: it took or gave back the lease. */
  sending(value: boolean): void;
  /** A pass ended, however it ended. Every pass, also each follow-up of a coalesced run. */
  ended(outcome: RunOutcome): void;
}

export interface OnsiteRunner {
  /** One pass over the queue: concurrent calls share it; one asked during it runs once more after. Never rejects. */
  run(): Promise<RunOutcome>;
  /** This person's counts, read from the store; null without a person, while the files may be locked, or when it cannot be read. */
  counts(): Promise<OutboxCounts | null>;
}

/** A report that will not go out until a person acts on it. */
function needsAPerson(entry: OutboxEntry): boolean {
  return (
    entry.stage === SyncStage.REJECTED ||
    (isWaiting(entry) && entry.accessRefused === true)
  );
}

/** The gateway, with a check before every call that may refuse it. */
function checkedBeforeEachCall(
  gateway: ReportsGateway<NativeFile>,
  check: () => void,
): ReportsGateway<NativeFile> {
  return {
    async submit(submission) {
      check();
      await gateway.submit(submission);
    },
    async uploadMedia(reportId, media, file) {
      check();
      await gateway.uploadMedia(reportId, media, file);
    },
    async review(reportId, residentText) {
      check();
      return gateway.review(reportId, residentText);
    },
    async publish(reportId) {
      check();
      await gateway.publish(reportId);
    },
  };
}

/** The frame gateway, with the same check before every call as the reports'. */
function checkedFramesBeforeEachCall(
  gateway: FrameGateway,
  check: () => void,
): FrameGateway {
  return {
    async uploadFrame(frame, file) {
      check();
      await gateway.uploadFrame(frame, file);
    },
  };
}

/** The dictation gateway, with the same check before every call as the reports'. */
function checkedDictationsBeforeEachCall(
  gateway: DictationGateway,
  check: () => void,
): DictationGateway {
  return {
    async uploadDictation(dictation, file) {
      check();
      await gateway.uploadDictation(dictation, file);
    },
  };
}

/**
 * Prunes, then sends. Takes the fenced view only: every write of a run must
 * check, in its own transaction, that the run still holds the lease.
 */
async function pruneAndSend(
  view: FencedOutboxView,
  gateway: ReportsGateway<NativeFile>,
  ownerId: string,
  today: string,
  now: Date,
): Promise<SyncResult> {
  try {
    await pruneOutbox(view, today);
  } catch (err) {
    // Dropping old sent reports is housekeeping: it never holds back a send.
    logger.error(LOG_SCOPE, err);
  }
  return syncOutbox(view, gateway, ownerId, now);
}

export function createOnsiteRunner(deps: OnsiteRunnerDeps): OnsiteRunner {
  const now = deps.now ?? (() => new Date());

  /** Tells a listener; whatever it does wrong stays out of the run. */
  function tell(event: (events: RunnerEvents) => void): void {
    if (!deps.events) return;
    try {
      event(deps.events);
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
  }

  const skipped = (
    skip: RunSkip,
    ownerId: string | null,
    error: AppError | null = null,
  ): RunOutcome => ({ ownerId, skipped: skip, result: null, error });

  /** Storage that did not answer: logged, and the run is skipped. */
  function storageFailed(ownerId: string, err: unknown): RunOutcome {
    const error = normalizeError(err);
    logger.error(LOG_SCOPE, error);
    return skipped(RunSkip.STORAGE, ownerId, error);
  }

  async function connected(): Promise<boolean | null> {
    try {
      return await deps.isConnected();
    } catch {
      return null;
    }
  }

  async function sendUnderLease(
    outbox: OutboxDb,
    ownerId: string,
  ): Promise<RunOutcome> {
    const { lease, store, files, frames, dictations } = outbox;
    const { holder } = deps;
    const epoch = deps.tokens.epoch();
    const run = new AbortController();
    const leaseFence = lease.fence(holder);
    // A stopped run writes nothing more, even before its lease is gone.
    const fence: WriteFence = {
      holds: () => !run.signal.aborted && leaseFence.holds(),
    };
    const view = store.forOwner(ownerId).fencedBy(fence);
    const samePerson = () =>
      deps.tokens.epoch() === epoch && deps.ownerId() === ownerId;
    const renewed = () => {
      try {
        return lease.renew(holder);
      } catch (err) {
        logger.error(LOG_SCOPE, err);
        return false;
      }
    };
    const heartbeat = setInterval(() => {
      if (!renewed()) run.abort();
    }, LEASE_RENEW_EVERY_MS);
    const watch = setInterval(() => {
      if (!samePerson()) run.abort();
    }, SESSION_CHECK_EVERY_MS);
    const beforeEachCall = () => {
      if (!run.signal.aborted && samePerson() && renewed()) return;
      run.abort();
      // NETWORK: the shared logic stops the run at any step, and keeps the report.
      throw new AppError('NETWORK', MESSAGE_RUN_STOPPED);
    };
    let ceiling: ReturnType<typeof setTimeout> | undefined;
    // Past the ceiling the run is over whatever it waits for: aborted, its
    // writes fenced off (the fence checks the abort), and whatever it was
    // waiting for, when it answers, writes nothing.
    const tooLong = new Promise<never>((_, reject) => {
      ceiling = setTimeout(() => {
        run.abort();
        reject(new AppError('NETWORK', MESSAGE_RUN_TOO_LONG));
      }, RUN_CEILING_MS);
    });
    tell(events => events.sending(true));
    try {
      const gateway = checkedBeforeEachCall(
        createNativeGateway({
          api: deps.api,
          sizeOfUri: uri => files.sizeOfUri(uri),
          signal: run.signal,
          sentAs: ownerId,
        }),
        beforeEachCall,
      );
      /** Why the spoken inventory stopped, when it did: it asks for another pass as a report that did not go does. */
      let dictationsStoppedBy: ErrorCode | null = null;
      const sendEverything = async (): Promise<SyncResult> => {
        const reports = await pruneAndSend(
          view,
          gateway,
          ownerId,
          deps.today(),
          now(),
        );
        // The photos of the day go after the reports, for this person only, and only while the connection holds.
        if (frames && reports.stoppedBy === null) {
          await sendQueuedFrames({
            queue: frames.forOwner(ownerId),
            files,
            gateway: checkedFramesBeforeEachCall(
              createFrameGateway({
                api: deps.api,
                sizeOfUri: uri => files.sizeOfUri(uri),
                signal: run.signal,
                sentAs: ownerId,
              }),
              beforeEachCall,
            ),
          });
        }
        // The spoken inventory goes last, for this person only, and only while the connection holds: it waits on a
        // server that reads the audio, and nothing else waits for it.
        if (dictations && reports.stoppedBy === null) {
          const sentDictations = await sendQueuedDictations({
            queue: dictations.forOwner(ownerId),
            files,
            gateway: checkedDictationsBeforeEachCall(
              createDictationGateway({
                api: deps.api,
                sizeOfUri: uri => files.sizeOfUri(uri),
                signal: run.signal,
                sentAs: ownerId,
              }),
              beforeEachCall,
            ),
          });
          dictationsStoppedBy = sentDictations.stoppedBy;
        }
        return reports;
      };
      const result = await Promise.race([sendEverything(), tooLong]);
      return {
        ownerId,
        skipped: null,
        result,
        error:
          result.stoppedBy ?? dictationsStoppedBy
            ? new AppError(result.stoppedBy ?? dictationsStoppedBy ?? 'UNKNOWN')
            : null,
      };
    } catch (err) {
      // The shared logic rejects when even its note of the failure could not
      // be written (the fence refused it): the report is as it was. Retry later.
      const error = normalizeError(err);
      logger.error(LOG_SCOPE, error);
      return { ownerId, skipped: null, result: null, error };
    } finally {
      clearTimeout(ceiling);
      clearInterval(heartbeat);
      clearInterval(watch);
      lease.release(holder);
      tell(events => events.sending(false));
    }
  }

  async function pass(): Promise<RunOutcome> {
    if (!deps.ownerId()) return skipped(RunSkip.NO_OWNER, null);
    if ((await connected()) === false) {
      return skipped(RunSkip.OFFLINE, deps.ownerId());
    }
    const ownerId = deps.ownerId();
    if (!ownerId) return skipped(RunSkip.NO_OWNER, null);
    if (!deps.filesReadable()) return skipped(RunSkip.FILES_LOCKED, ownerId);
    let outbox: OutboxDb;
    let acquired: boolean;
    try {
      outbox = deps.open();
      acquired = outbox.lease.acquire(deps.holder);
    } catch (err) {
      return storageFailed(ownerId, err);
    }
    if (!acquired) return skipped(RunSkip.LEASE_HELD, ownerId);
    return sendUnderLease(outbox, ownerId);
  }

  async function runOnce(): Promise<RunOutcome> {
    const outcome = await pass();
    tell(events => events.ended(outcome));
    return outcome;
  }

  return {
    run: createCoalescingRunner(runOnce),

    async counts() {
      const ownerId = deps.ownerId();
      if (!ownerId) return null;
      // As a run: onsite.db is not opened while the files may be locked.
      if (!deps.filesReadable()) return null;
      try {
        const { store } = deps.open();
        // Read-only: the person's own view, unfenced (the runs write; this only counts).
        const mine = await store.forOwner(ownerId).list();
        const attention = mine.find(needsAPerson);
        return {
          pendingMine: mine.filter(isWaiting).length,
          othersWaiting: await store.othersWaiting(ownerId),
          needsAttention: attention
            ? attention.lastError ??
              new AppError(attention.accessRefused ? 'FORBIDDEN' : 'UNKNOWN')
                .message
            : null,
        };
      } catch (err) {
        logger.error(LOG_SCOPE, err);
        return null;
      }
    },
  };
}
