/**
 * What sets the outbox going, and what the screens see of it (spec §5.3,
 * «Cuándo corre»). Every trigger — the app starting with a session, coming to
 * the front, the network coming back, a capture saved, «Enviar ahora», a
 * sign-in or a restored session — asks the one runner of this runtime for a
 * pass (they coalesce). Klima's triggers (not a capture, not the retry timer)
 * then ask attendance to publish its marks: after the reports, never waited
 * for, and never retried until the next one (amendments, T2.5).
 *
 * A pass that stopped for something passing (no answer, a server error, the
 * lease busy) is tried again on a timer while the app is on screen and this
 * person has something waiting: `RETRY_FIRST_MS`, doubling up to
 * `RETRY_MAX_MS`, with ± `RETRY_JITTER`, at most `RETRY_MAX_TRIES` times. No
 * signal sets no timer — the network coming back is the trigger — and the
 * background stops it. This is not a periodic run: a clean pass sets nothing.
 *
 * The snapshot holds counts of this person's reports and only a number of
 * anyone else's; when the person changes it is cleared at once, and anything
 * about the previous person that lands late is dropped.
 */
import { logger } from '~/core/logger';
import type {
  OnsiteRunner,
  OutboxCounts,
  RunnerEvents,
  RunOutcome,
} from './runner';
import { RunSkip } from './runner';
import { OUTBOX_TEXTS } from './texts';

/** The first wait after a pass that has to be tried again. */
export const RETRY_FIRST_MS = 30_000;
/** The longest wait: a dead connection is not tried more often than this. */
export const RETRY_MAX_MS = 15 * 60_000;
/** Each wait is moved by up to this fraction, either way, so phones that lost signal together do not come back together. */
export const RETRY_JITTER = 0.2;
/** After this many waits the timer gives up until the next trigger (the app coming to the front, a capture, the network back). */
export const RETRY_MAX_TRIES = 8;

/** The wait before try number `tries` (0 first): doubling from `RETRY_FIRST_MS` up to `RETRY_MAX_MS`, with ± `RETRY_JITTER`. `random` is [0, 1). */
export function retryWaitMs(tries: number, random: () => number): number {
  const wait = Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** tries);
  const jitter = 1 - RETRY_JITTER + 2 * RETRY_JITTER * random();
  return Math.round(wait * jitter);
}

const ATTENDANCE_SCOPE = 'attendance-sender';
const OUTBOX_SCOPE = 'outbox';

export enum OutboxProblemKind {
  /** Passing: the outbox tries again by itself. */
  RETRY_LATER = 'retry_later',
  /** A report is refused or waiting for access: a person has to look. */
  NEEDS_ATTENTION = 'needs_attention',
}

export interface OutboxProblem {
  kind: OutboxProblemKind;
  message: string;
}

/** What the screens show of the outbox. Never the content of anyone else's report. */
export interface OutboxSnapshot {
  /** This person's reports still to go out. */
  pendingMine: number;
  /** This runtime is sending right now. */
  sendingNow: boolean;
  /** What needs a person first; else why the last pass stopped. */
  lastError: OutboxProblem | null;
  /** Reports other people left waiting on this phone: only how many. */
  othersWaiting: number;
  /** The counts were read for this person: until then (or while the store does not answer) a 0 is unknown, not none. */
  countsKnown: boolean;
}

/** Where each pass is told, for `outbox_health` (T2.12). Nothing is sent from here today. */
export interface OutboxTelemetry {
  runEnded(outcome: RunOutcome): void;
}

export interface OutboxControllerDeps {
  /** Builds this runtime's one runner, telling these events. */
  runner: (events: RunnerEvents) => OnsiteRunner;
  /** The signed-in person, or null. */
  ownerId: () => string | null;
  /** Whether the app is on screen. */
  isActive: () => boolean;
  /** Asks attendance to publish; never awaited by a report run. */
  sendAttendance: () => Promise<unknown>;
  /** For the jitter: [0, 1). */
  random?: () => number;
  telemetry?: OutboxTelemetry;
}

export interface OutboxController {
  snapshot(): OutboxSnapshot;
  subscribe(listener: () => void): () => void;
  /** A trigger of Klima's (the network back): a pass of the outbox (coalesced), then the attendance publish. */
  trigger(): Promise<void>;
  /** A capture was saved: a pass of the outbox, for the reports only. */
  afterCapture(): Promise<void>;
  /** «Enviar ahora»: a trigger that also starts the waits between retries over. */
  sendNow(): Promise<void>;
  /** The app came to the front (a trigger) or went to the background (the retry timer stops). */
  setActive(active: boolean): void;
  /** The signed-in person changed, or the app started with one: the snapshot starts over and, with a person, a pass runs. */
  sessionChanged(): void;
  /** A provider is listening to the platform for it: the retry timer may run. */
  attach(): void;
  /**
   * The provider let go: unmounted, rehearsing an unmount (StrictMode) or
   * reloaded (Fast Refresh). The retry timer stops and none is set until a
   * provider attaches again. Never terminal: the controller outlives any one
   * mount, triggers keep working, and the screens' subscriptions are theirs
   * to drop.
   */
  detach(): void;
}

const EMPTY: OutboxSnapshot = {
  pendingMine: 0,
  sendingNow: false,
  lastError: null,
  othersWaiting: 0,
  countsKnown: false,
};

const quietTelemetry: OutboxTelemetry = { runEnded: () => undefined };

/** A pass that stopped for something passing. Another runtime sending is not a problem, but it may die: tried again too. */
function triesAgain(outcome: RunOutcome): boolean {
  return outcome.error !== null || outcome.skipped === RunSkip.LEASE_HELD;
}

export function createOutboxController(
  deps: OutboxControllerDeps,
): OutboxController {
  const random = deps.random ?? Math.random;
  const telemetry = deps.telemetry ?? quietTelemetry;
  const listeners = new Set<() => void>();
  let current: OutboxSnapshot = EMPTY;
  let counts: OutboxCounts | null = null;
  let countsKnown = false;
  let sending = false;
  let lastStop: OutboxSnapshot['lastError'] = null;
  /** Bumped when the person changes: whatever was asked before is about someone else. */
  let generation = 0;
  let countsAsked = 0;
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** A provider is listening for this controller: only then may a retry timer be set. */
  let attached = true;
  /** Pass endings are handled one after another, in order. */
  let settling: Promise<void> = Promise.resolve();

  function publish(): void {
    const next: OutboxSnapshot = {
      pendingMine: counts?.pendingMine ?? 0,
      othersWaiting: counts?.othersWaiting ?? 0,
      countsKnown,
      sendingNow: sending,
      lastError: counts?.needsAttention
        ? {
            kind: OutboxProblemKind.NEEDS_ATTENTION,
            message: counts.needsAttention,
          }
        : lastStop,
    };
    const same =
      next.pendingMine === current.pendingMine &&
      next.othersWaiting === current.othersWaiting &&
      next.countsKnown === current.countsKnown &&
      next.sendingNow === current.sendingNow &&
      next.lastError?.kind === current.lastError?.kind &&
      next.lastError?.message === current.lastError?.message;
    if (same) return;
    current = next;
    listeners.forEach(listener => {
      // A screen that fails to redraw must not stop the outbox.
      try {
        listener();
      } catch (err) {
        logger.error(OUTBOX_SCOPE, err);
      }
    });
  }

  const runner = deps.runner({
    sending(value) {
      sending = value;
      publish();
    },
    ended(outcome) {
      telemetry.runEnded(outcome);
      const asked = generation;
      // One failure here must not stop every later pass from being settled.
      settling = settling
        .then(() => settle(outcome, asked))
        .catch(err => {
          logger.error(OUTBOX_SCOPE, err);
        });
    },
  });

  async function refreshCounts(): Promise<void> {
    const asked = generation;
    countsAsked += 1;
    const order = countsAsked;
    const read = await runner.counts();
    // A newer read, or another person: this one is stale.
    if (asked !== generation || order !== countsAsked) return;
    counts = read ?? counts;
    countsKnown = countsKnown || read !== null;
    publish();
  }

  function stopTimer(): void {
    if (timer) clearTimeout(timer);
    timer = null;
  }

  function scheduleRetry(): void {
    stopTimer();
    const wait = retryWaitMs(tries, random);
    tries += 1;
    timer = setTimeout(() => {
      timer = null;
      pass(false).catch(() => undefined);
    }, wait);
  }

  async function settle(outcome: RunOutcome, asked: number): Promise<void> {
    if (asked !== generation) return;
    if (outcome.ownerId !== deps.ownerId()) return;
    await refreshCounts();
    if (asked !== generation) return;
    // Fixed words: an error's own message may be a library's (a path, a
    // SQLite text). The runner already logged it.
    lastStop = outcome.error
      ? { kind: OutboxProblemKind.RETRY_LATER, message: OUTBOX_TEXTS.retryLater }
      : null;
    publish();
    stopTimer();
    if (!triesAgain(outcome)) {
      if (outcome.skipped === null) tries = 0;
      return;
    }
    // Unknown counts (the store did not answer) are not "nothing waiting".
    const waiting = !countsKnown || (counts?.pendingMine ?? 0) > 0;
    if (attached && deps.isActive() && waiting && tries < RETRY_MAX_TRIES) {
      scheduleRetry();
    }
  }

  function askAttendance(): void {
    deps
      .sendAttendance()
      .catch(err => logger.error(ATTENDANCE_SCOPE, err));
  }

  /** A pass for the signed-in person; with `alsoAttendance`, the attendance publish after it. */
  async function pass(alsoAttendance: boolean): Promise<void> {
    if (!deps.ownerId()) return;
    // The screen shows a new capture at once, not when the pass ends.
    refreshCounts().catch(() => undefined);
    await runner.run();
    await settling;
    if (alsoAttendance && deps.ownerId()) askAttendance();
  }

  const trigger = () => pass(true);

  return {
    snapshot: () => current,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    trigger,

    afterCapture: () => pass(false),

    sendNow() {
      tries = 0;
      return trigger();
    },

    setActive(active) {
      if (!active) {
        stopTimer();
        tries = 0;
        return;
      }
      trigger().catch(() => undefined);
    },

    sessionChanged() {
      generation += 1;
      stopTimer();
      tries = 0;
      counts = null;
      countsKnown = false;
      lastStop = null;
      publish();
      trigger().catch(() => undefined);
    },

    attach() {
      attached = true;
    },

    detach() {
      attached = false;
      stopTimer();
      tries = 0;
    },
  };
}
