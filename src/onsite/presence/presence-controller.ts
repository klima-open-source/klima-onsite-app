/**
 * The farm-entry record in the foreground, for the runtime: «Antes de
 * empezar», the permission, the readings and the server passes.
 *
 * - **Only with a person.** Without a signed-in person whose role records
 *   entries (`ownerId`), nothing is opened, asked, read or shown.
 * - **Asked once, after it is explained.** «Antes de empezar» is shown to a
 *   person who has not answered it. «ENTENDIDO, CONTINUAR» keeps the answer
 *   first, then shows the system's dialog. «Ahora no» is kept and respected:
 *   not shown again, nothing asked, nothing read. A permission denied or taken
 *   back is never asked for again: no reading, that is all.
 * - **One reading at a time.** When the app starts with the person and when it
 *   comes back to the front (unless a reading was taken in the last
 *   `PRESENCE_RESUME_GAP_MS`), and every `PRESENCE_FIX_EVERY_MS` while it stays
 *   on screen. Never in the background, never a continuous watch. A reading is
 *   judged against the catalog the moment it lands and dropped; a reading
 *   that lands after the person changed is dropped unjudged. The clock and
 *   simulation signals read with it go with its facts (`factsOf`).
 * - **Passes.** After a reading, when the network comes back and at start
 *   with facts waiting; a pass that has to be tried again is retried with the
 *   outbox's waits while the app is on screen. An account the server refuses
 *   (403) stops everything for `PRESENCE_FORBIDDEN_RETRY_MS`: the role in the
 *   token can take up to an hour to change.
 * - **Terms.** A fact refused because the person has no terms that cover it
 *   pauses the record for `PRESENCE_TERMS_PAUSE_MS`, quietly: no reading, no
 *   new fact, nothing on screen. Then it tries again — at most one refused
 *   batch a day until the terms are accepted, never a storm.
 * - **With the app closed** (Android with `geofences.available`): «all the
 *   time» is asked right after the permission while in use — on Android 11+
 *   after a line that says what the settings page is for. After each reading
 *   the nearest farms go to the system's geofences (`geofencePlan`), only if
 *   the system can watch them (`canWatch`). A transition is judged by
 *   `background.ts`. Anything that stops the record for a person who had said
 *   yes — sign-out, a permission taken back, an account refused, the terms
 *   pause, a catalog too old — removes them. A phone with no person, and a
 *   person who said «Ahora no», never touch them: nothing is created or
 *   changed for them, not even a removal.
 * - **Sign-out** stops the timers and forgets what the tracker remembered;
 *   the person's facts wait in the queue for their return.
 * - **On and off again** («Qué registra la app»): `choice` is the person's
 *   answer. `offerAgain` shows «Antes de empezar» once more to a person who
 *   said no; turning it off (`decline` for a person who said yes) stops the
 *   readings, closes their stays at what is known, forgets the tracker and
 *   removes the geofences. Facts already queued are still sent.
 */
import { logger } from '~/core/logger';
import { createCoalescingRunner } from '~/features/reports/sync-lock';
import { retryWaitMs, RETRY_MAX_TRIES } from '../outbox/outbox-controller';
import { usableFarms } from './catalog';
import { factsOf } from './evidence';
import { geofencePlan, watchedFarmIds } from './geofence-plan';
import type { GeofenceRegion } from './geofence-plan';
import { PresenceConsent } from './presence-store';
import type { PresenceOwnerStore, PresenceStore } from './presence-store';
import type { PresenceSyncOutcome } from './presence-sync';
import {
  closeStays,
  confirmWatch,
  EMPTY_TRACKER,
  settleTracker,
  trackFix,
} from './tracker';
import type { Fix, ReadingSignals, TrackerState } from './tracker';

const LOG_SCOPE = 'presence';

/** While the app stays on screen, a reading at most this often. */
export const PRESENCE_FIX_EVERY_MS = 10 * 60_000;
/** Coming back to the front this soon after a reading takes no new one. */
export const PRESENCE_RESUME_GAP_MS = 60_000;
/** How long the record stays quiet after the server said the person has no terms that cover it. */
export const PRESENCE_TERMS_PAUSE_MS = 24 * 60 * 60_000;
/** After a 403, how long before trying again (the role in a token can take up to an hour to change). */
export const PRESENCE_FORBIDDEN_RETRY_MS = 60 * 60_000;

/** A reading as the controller takes it: the position (memory only) and whether the system marked it simulated. */
export type PresenceReading = Fix & { mocked: boolean | null };

/** The phone's position, as the controller needs it (`src/platform/location.ts`). */
export interface PresenceLocation {
  /** Whether the app may read the position. Only asked after the person accepted «Antes de empezar». */
  granted(): Promise<boolean>;
  /** The system's dialog. Only right after «ENTENDIDO, CONTINUAR». */
  ask(): Promise<boolean>;
  /** One reading, or null. */
  fix(): Promise<PresenceReading | null>;
}

/** The system's geofences, as the controller needs them (`src/platform/geofences.ts`). */
export interface PresenceGeofences {
  /** Whether this build can watch farms with the app closed. */
  available: boolean;
  /** How many farms fit (`ANDROID_GEOFENCE_SLOTS`, `IOS_GEOFENCE_SLOTS`). */
  slots: number;
  /** Whether «all the time» is chosen on a settings page (Android 11+): the app says what for, first. */
  asksInSettings: boolean;
  /** The system's «all the time». Only right after the permission while in use was granted. */
  askBackground(): Promise<boolean>;
  /** Whether the system can watch them now (precise position and «all the time»). Never asks. */
  canWatch(): Promise<boolean>;
  /** Resolves with the watch epoch the circles are registered under; null when it could not. */
  replace(regions: readonly GeofenceRegion[]): Promise<number | null>;
  clear(): Promise<boolean>;
  /** The trusted watch epoch now; null when none is (this process has not registered the circles itself yet). */
  epoch(): Promise<number | null>;
}

/** The phone's clock signals, read right after each reading (`src/platform/clock.ts`). */
export type PresenceClock = () => Promise<{
  anchor: { wallMs: number; elapsedMs: number } | null;
  bootCount: number | null;
  autoTime: boolean | null;
}>;

/**
 * The signals of one reading, taken at it: the monotonic clock at the
 * reading's own time (the snapshot is taken seconds after it), the boot
 * counter, the automatic time and whether the position was simulated.
 */
async function signalsAt(
  reading: PresenceReading,
  clock: PresenceClock,
): Promise<ReadingSignals> {
  const { anchor, bootCount, autoTime } = await clock();
  return {
    mocked: reading.mocked,
    elapsedMs: anchor ? anchor.elapsedMs - (anchor.wallMs - reading.at) : null,
    bootCount,
    autoTime,
  };
}

/** Whether a pause kept at `pausedAt` (terms not accepted) still holds at `now`. */
export function termsPauseHolds(pausedAt: number | null, now: number): boolean {
  if (pausedAt === null) return false;
  const age = now - pausedAt;
  return age >= 0 && age < PRESENCE_TERMS_PAUSE_MS;
}

/** Which screen of «Antes de empezar» is due, if any. */
export enum PresenceIntroStep {
  NONE = 'none',
  /** The three cards and «ENTENDIDO, CONTINUAR» / «Ahora no». */
  INTRO = 'intro',
  /** Android 11+: what the settings page that follows is for. */
  BACKGROUND = 'background',
}

/** The person's answer, as the row of «Qué registra la app» shows it. */
export enum PresenceChoice {
  /** Not for this phone now (no person, a role that records nothing, an answer that cannot be read): no row. */
  NONE = 'none',
  ON = 'on',
  /** Said «Ahora no», turned it off, or not answered yet. */
  OFF = 'off',
}

export interface PresenceSnapshot {
  step: PresenceIntroStep;
  choice: PresenceChoice;
}

export interface PresenceControllerDeps {
  /** `onsite.db`'s presence store; throws when it cannot be opened. Called only with a person. */
  open: () => PresenceStore;
  /** This runtime's server pass (`createPresenceSync(…).run`). Never rejects. */
  sync: () => Promise<PresenceSyncOutcome>;
  location: PresenceLocation;
  clock: PresenceClock;
  /** The system's geofences; without them the record works with the app on screen only. */
  geofences?: PresenceGeofences;
  /** The signed-in person whose role records entries, or null. */
  ownerId: () => string | null;
  /** Whether the app is on screen. */
  isActive: () => boolean;
  /** A fresh id for each fact queued (a CSPRNG v4 uuid). */
  newId: () => string;
  now?: () => number;
  /** For the retry jitter: [0, 1). */
  random?: () => number;
}

export interface PresenceController {
  snapshot(): PresenceSnapshot;
  subscribe(listener: () => void): () => void;
  /** The signed-in person changed, or the app started with one. */
  sessionChanged(): void;
  /** The app came to the front, or went to the background. */
  setActive(active: boolean): void;
  /** The network came back. */
  networkBack(): void;
  /** «ENTENDIDO, CONTINUAR». */
  accept(): Promise<void>;
  /** «Ahora no» on «Antes de empezar», or turning the record off on «Qué registra la app». */
  decline(): void;
  /** «Qué registra la app», for a person who said no: «Antes de empezar» once more. */
  offerAgain(): void;
  /** On the Android 11+ line: go on to the settings page («CONTINUAR») or not («Ahora no»). */
  answerBackground(goOn: boolean): void;
  /** A provider listens to the platform for it: timers may run. */
  attach(): void;
  /** The provider let go (unmount, StrictMode, Fast Refresh): timers stop. Never terminal. */
  detach(): void;
}

export function createPresenceController(
  deps: PresenceControllerDeps,
): PresenceController {
  const now = deps.now ?? Date.now;
  const random = deps.random ?? Math.random;
  const listeners = new Set<() => void>();
  let current: PresenceSnapshot = {
    step: PresenceIntroStep.NONE,
    choice: PresenceChoice.NONE,
  };
  /** The person this controller last set up for. */
  let owner: string | null = null;
  /** Whether `onsite.db` was opened for `owner`: only then is there anything to forget. */
  let openedForOwner = false;
  let consent: PresenceConsent | null = null;
  /** The person's answer could not be read: «Antes de empezar» is not shown (it could not be kept either). */
  let consentUnknown = false;
  /** Waiting for the answer on the Android 11+ line. */
  let backgroundAnswer: ((goOn: boolean) => void) | null = null;
  /** The person asked, on «Qué registra la app», to see «Antes de empezar» again. */
  let offered = false;
  let forbiddenAt: number | null = null;
  /** Bumped when the person changes: whatever was started before is about someone else. */
  let generation = 0;
  let lastFixAt: number | null = null;
  let attached = true;
  let fixTimer: ReturnType<typeof setInterval> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let tries = 0;
  /**
   * Whether the record's geofences may be registered: this process asked for
   * them, or the person had said yes (a process before may have). Only then is
   * there anything to remove.
   */
  let fencesMayExist = false;

  function forbidden(): boolean {
    if (forbiddenAt === null) return false;
    const age = now() - forbiddenAt;
    if (age >= 0 && age < PRESENCE_FORBIDDEN_RETRY_MS) return true;
    forbiddenAt = null;
    return false;
  }

  function stepNow(): PresenceIntroStep {
    if (owner === null || forbidden() || consentUnknown) {
      return PresenceIntroStep.NONE;
    }
    if (backgroundAnswer) return PresenceIntroStep.BACKGROUND;
    return consent === null || offered
      ? PresenceIntroStep.INTRO
      : PresenceIntroStep.NONE;
  }

  function choiceNow(): PresenceChoice {
    if (owner === null || consentUnknown) return PresenceChoice.NONE;
    return consent === PresenceConsent.ACCEPTED
      ? PresenceChoice.ON
      : PresenceChoice.OFF;
  }

  function publish(): void {
    const step = stepNow();
    const choice = choiceNow();
    if (step === current.step && choice === current.choice) return;
    current = { step, choice };
    listeners.forEach(listener => {
      try {
        listener();
      } catch (err) {
        logger.error(LOG_SCOPE, err);
      }
    });
  }

  /** The person's store, or null when it cannot be opened (logged). */
  function storeOf(ownerId: string) {
    try {
      const store = deps.open().forOwner(ownerId);
      if (ownerId === owner) openedForOwner = true;
      return store;
    } catch (err) {
      logger.error(LOG_SCOPE, err);
      return null;
    }
  }

  /** Removes the record's geofences, if this build has them and any may be there. Never waited for, never throws. */
  function clearFences(): void {
    if (!deps.geofences?.available || !fencesMayExist) return;
    fencesMayExist = false;
    deps.geofences.clear().catch(err => {
      fencesMayExist = true;
      logger.error(LOG_SCOPE, err);
    });
  }

  function stopTimers(): void {
    if (fixTimer) clearInterval(fixTimer);
    if (retryTimer) clearTimeout(retryTimer);
    fixTimer = null;
    retryTimer = null;
  }

  /** The reading timer runs only with a person who said yes, a provider attached and the app on screen. */
  function startFixTimer(): void {
    if (fixTimer) clearInterval(fixTimer);
    fixTimer = null;
    if (!attached || !deps.isActive() || owner === null || forbidden()) return;
    if (consent !== PresenceConsent.ACCEPTED) return;
    fixTimer = setInterval(() => {
      check().catch(() => undefined);
    }, PRESENCE_FIX_EVERY_MS);
  }

  async function runSync(asked: number): Promise<void> {
    const outcome = await deps.sync();
    if (asked !== generation) return;
    if (outcome.forbidden) {
      forbiddenAt = now();
      stopTimers();
      clearFences();
      publish();
      return;
    }
    if (outcome.noTerms && owner !== null) {
      try {
        deps.open().forOwner(owner).pause(now());
      } catch (err) {
        logger.error(LOG_SCOPE, err);
      }
      clearFences();
    }
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    if (!outcome.retryLater) {
      tries = 0;
      return;
    }
    if (!attached || !deps.isActive() || tries >= RETRY_MAX_TRIES) return;
    const wait = retryWaitMs(tries, random);
    tries += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      runSync(asked).catch(() => undefined);
    }, wait);
  }

  /** Whether the record is quiet because the terms were not accepted (see `PRESENCE_TERMS_PAUSE_MS`). */
  function paused(store: PresenceOwnerStore): boolean {
    try {
      return termsPauseHolds(store.pausedAt(), now());
    } catch (err) {
      logger.error(LOG_SCOPE, err);
      return false;
    }
  }

  async function canWatch(): Promise<boolean> {
    if (!deps.geofences?.available) return false;
    try {
      return await deps.geofences.canWatch();
    } catch {
      return false;
    }
  }

  /** Keeps what a step of the tracker gives (its state and its facts) in one transaction. */
  function keep(
    store: PresenceOwnerStore,
    farms: ReturnType<typeof usableFarms>,
    step: (state: TrackerState) => {
      state: TrackerState;
      events: Parameters<typeof factsOf>[0];
    },
  ): void {
    try {
      store.track(state => {
        const result = step(state);
        return { state: result.state, facts: factsOf(result.events, farms) };
      }, deps.newId);
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
  }

  /** Closes the person's stays at what is known (queued under them), then forgets what the tracker remembered. */
  function closeAndForget(ownerId: string): void {
    try {
      const store = deps.open().forOwner(ownerId);
      keep(store, usableFarms(store, now()), state => ({
        state: EMPTY_TRACKER,
        events: closeStays(state),
      }));
      store.forgetTracker();
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
  }

  /**
   * Judges one reading and keeps its facts; then the geofences follow the new
   * state. Asked under `asked`: once the person changed or turned the record
   * off, the reading is dropped unjudged and nothing is registered.
   */
  async function judge(
    store: PresenceOwnerStore,
    reading: PresenceReading,
    farms: ReturnType<typeof usableFarms>,
    asked: number,
  ): Promise<void> {
    const [signals, watching] = await Promise.all([
      signalsAt(reading, deps.clock),
      canWatch(),
    ]);
    const geofences = deps.geofences;
    const epoch = watching && geofences ? await geofences.epoch() : null;
    if (asked !== generation) return;
    const fix: Fix = {
      latitude: reading.latitude,
      longitude: reading.longitude,
      accuracyM: reading.accuracyM,
      at: reading.at,
      signals,
      ...(epoch === null ? {} : { watchEpoch: epoch }),
    };
    keep(store, farms, state => trackFix(state, fix, farms));
    if (!geofences?.available) return;
    if (!watching) {
      // Without the precise position or «all the time», a geofence fails or fires on screen only.
      clearFences();
      return;
    }
    // The reading chooses the farms here (rounded), and is dropped with this call.
    const plan = geofencePlan(farms, store.tracker(), fix, geofences.slots);
    fencesMayExist = true;
    const registered = await geofences.replace(plan).catch(err => {
      logger.error(LOG_SCOPE, err);
      return null;
    });
    if (asked !== generation) {
      // Turned off or signed out while the plan ran: what it registered goes again.
      clearFences();
      return;
    }
    if (registered === null) return;
    // The farms this reading saw are watched from now on, under that epoch.
    keep(store, farms, state => ({
      state: confirmWatch(state, watchedFarmIds(plan), registered, fix.at),
      events: [],
    }));
  }

  /** One reading, if the person said yes and the system allows it; judged at once and dropped. Then a pass. */
  async function readAndSend(): Promise<void> {
    const ownerId = deps.ownerId();
    if (ownerId === null || ownerId !== owner || forbidden()) return;
    const asked = generation;
    const store = storeOf(ownerId);
    if (!store) return;
    // What time alone settles: an inner exit past its flap window, memories no longer worth keeping.
    keep(store, usableFarms(store, now()), state => settleTracker(state, now()));
    const accepted = consent === PresenceConsent.ACCEPTED;
    const recording =
      accepted && !paused(store) && (await deps.location.granted());
    if (asked !== generation) return;
    if (!recording) clearFences();
    if (recording) {
      if (usableFarms(store, now()).length === 0) await runSync(asked);
      const farms = usableFarms(store, now());
      if (asked !== generation || forbidden()) return;
      if (farms.length === 0) {
        // No catalog, or one too old: nothing to judge by, and nothing to watch.
        clearFences();
        return;
      }
      lastFixAt = now();
      const reading = await deps.location.fix();
      if (!reading || asked !== generation || deps.ownerId() !== ownerId) {
        return;
      }
      await judge(store, reading, farms, asked);
    }
    if (asked !== generation) return;
    let waiting = false;
    try {
      waiting = store.pending(1).length > 0;
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
    if (accepted || waiting) await runSync(asked);
  }

  /** One check at a time: asked during one, it runs once more after it (an answer given meanwhile is seen). */
  const check = createCoalescingRunner(() =>
    readAndSend().catch(err => {
      logger.error(LOG_SCOPE, err);
    }),
  );

  /** Android 11+: the line before the settings page, and the person's answer to it. */
  function askAboutBackground(): Promise<boolean> {
    return new Promise(resolve => {
      backgroundAnswer = resolve;
      publish();
    });
  }

  return {
    snapshot: () => current,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    sessionChanged() {
      const next = deps.ownerId();
      const ended = owner !== next;
      if (owner !== null && ended && openedForOwner) {
        // A session that is over: its stays are closed at what is known (queued under
        // that person, never anyone else), then what the tracker remembered is forgotten.
        closeAndForget(owner);
      }
      generation += 1;
      stopTimers();
      backgroundAnswer?.(false);
      backgroundAnswer = null;
      offered = false;
      owner = next;
      openedForOwner = false;
      consent = null;
      consentUnknown = false;
      forbiddenAt = null;
      lastFixAt = null;
      tries = 0;
      if (next !== null) {
        const store = storeOf(next);
        if (store) {
          try {
            consent = store.consent();
          } catch (err) {
            logger.error(LOG_SCOPE, err);
            consentUnknown = true;
          }
        } else {
          consentUnknown = true;
        }
      }
      // A session that is over takes its geofences with it; a phone that never had one touches nothing.
      if (ended) clearFences();
      fencesMayExist = fencesMayExist || consent === PresenceConsent.ACCEPTED;
      publish();
      if (next === null) return;
      startFixTimer();
      check().catch(() => undefined);
    },

    setActive(active) {
      if (!active) {
        stopTimers();
        tries = 0;
        return;
      }
      if (owner === null || forbidden()) return;
      startFixTimer();
      const recent =
        lastFixAt !== null && now() - lastFixAt < PRESENCE_RESUME_GAP_MS;
      if (!recent) check().catch(() => undefined);
    },

    networkBack() {
      if (owner === null || forbidden()) return;
      runSync(generation).catch(() => undefined);
    },

    async accept() {
      const ownerId = owner;
      if (ownerId === null) return;
      const store = storeOf(ownerId);
      if (!store) return;
      try {
        store.saveConsent(PresenceConsent.ACCEPTED);
      } catch (err) {
        logger.error(LOG_SCOPE, err);
        return;
      }
      consent = PresenceConsent.ACCEPTED;
      offered = false;
      publish();
      const asked = generation;
      const granted = await deps.location.ask();
      if (!granted || asked !== generation) return;
      const geofences = deps.geofences;
      // Still the flow «Antes de empezar» opened: «all the time», separately, as Android 11+ requires.
      if (geofences?.available) {
        const goOn = geofences.asksInSettings ? await askAboutBackground() : true;
        if (asked !== generation) return;
        if (goOn) await geofences.askBackground();
        if (asked !== generation) return;
      }
      startFixTimer();
      await check();
    },

    decline() {
      if (owner === null) return;
      const store = storeOf(owner);
      if (!store) return;
      const wasOn = consent === PresenceConsent.ACCEPTED;
      try {
        store.saveConsent(PresenceConsent.DECLINED);
      } catch (err) {
        logger.error(LOG_SCOPE, err);
        return;
      }
      consent = PresenceConsent.DECLINED;
      offered = false;
      // Whatever was started before is not to judge anything any more.
      generation += 1;
      if (fixTimer) clearInterval(fixTimer);
      fixTimer = null;
      lastFixAt = null;
      if (wasOn) {
        // Turned off: no stay is left open, nothing keeps waking the app.
        closeAndForget(owner);
        clearFences();
      }
      publish();
    },

    offerAgain() {
      if (owner === null || consentUnknown) return;
      if (consent === PresenceConsent.ACCEPTED) return;
      offered = true;
      publish();
    },

    answerBackground(goOn) {
      const answer = backgroundAnswer;
      backgroundAnswer = null;
      publish();
      answer?.(goOn);
    },

    attach() {
      attached = true;
    },

    detach() {
      attached = false;
      stopTimers();
      tries = 0;
    },
  };
}
