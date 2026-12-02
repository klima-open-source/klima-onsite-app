/**
 * The farm-entry record in the foreground, for the runtime: «Antes de
 * empezar», the permission, the readings and the server passes.
 *
 * - **Only with a person.** Without a signed-in person whose role records
 *   entries (`ownerId`), nothing is opened, asked, read or shown.
 * - **Asked once, after it is explained.** «Antes de empezar» is shown to a
 *   person who has not answered it. «ENTENDIDO, CONTINUAR» keeps the answer
 *   first, then shows the system's dialog. «Ahora no» is kept and respected:
 *   not shown again, nothing asked, nothing read — until the person asks for
 *   it again on purpose (`offerAgain`, for a row in settings). A permission
 *   denied or taken back is never asked for again: no reading, that is all.
 * - **One reading at a time.** When the app starts with the person and when it
 *   comes back to the front (unless a reading was taken in the last
 *   `PRESENCE_RESUME_GAP_MS`), and every `PRESENCE_FIX_EVERY_MS` while it stays
 *   on screen. Never in the background, never a continuous watch. A reading is
 *   judged against the catalog the moment it lands and dropped; a reading
 *   that lands after the person changed is dropped unjudged.
 * - **Passes.** After a reading, when the network comes back and at start
 *   with facts waiting; a pass that has to be tried again is retried with the
 *   outbox's waits while the app is on screen. An account the server refuses
 *   stops everything until the next session.
 * - **Terms.** A fact refused because the person has not accepted the terms
 *   pauses the record for `PRESENCE_TERMS_PAUSE_MS`, quietly: no reading, no
 *   new fact, nothing on screen. Then it tries again — at most one refused
 *   batch a day until the terms are accepted, never a storm.
 * - **With the app closed** (Android: `geofences.available`): after each
 *   reading the nearest farms go to the system's geofences
 *   (`geofencePlan`), and «all the time» is asked right after the permission
 *   while in use. A transition is judged by `background.ts`. Anything that
 *   stops the record — no person, «Ahora no», a permission taken back, an
 *   account refused, the terms pause — removes them.
 * - **Sign-out** stops the timers and forgets what the tracker remembered;
 *   the person's facts wait in the queue for their return.
 */
import { logger } from '~/core/logger';
import { createCoalescingRunner } from '~/features/reports/sync-lock';
import { retryWaitMs, RETRY_MAX_TRIES } from '../outbox/outbox-controller';
import { usableFarms } from './catalog';
import { geofencePlan } from './geofence-plan';
import type { GeofenceRegion } from './geofence-plan';
import { PresenceConsent } from './presence-store';
import type { PresenceOwnerStore, PresenceStore } from './presence-store';
import type { PresenceSyncOutcome } from './presence-sync';
import { trackFix } from './tracker';
import type { Fix } from './tracker';

const LOG_SCOPE = 'presence';

/** While the app stays on screen, a reading at most this often. */
export const PRESENCE_FIX_EVERY_MS = 10 * 60_000;
/** Coming back to the front this soon after a reading takes no new one. */
export const PRESENCE_RESUME_GAP_MS = 60_000;
/** How long the record stays quiet after the server said the person has not accepted the terms. */
export const PRESENCE_TERMS_PAUSE_MS = 24 * 60 * 60_000;

/** The phone's position, as the controller needs it (`src/platform/location.ts`). */
export interface PresenceLocation {
  /** Whether the app may read the position. Only asked after the person accepted «Antes de empezar». */
  granted(): Promise<boolean>;
  /** The system's dialog. Only right after «ENTENDIDO, CONTINUAR». */
  ask(): Promise<boolean>;
  /** One reading, or null. */
  fix(): Promise<Fix | null>;
}

/** The system's geofences, as the controller needs them (`src/platform/geofences.ts`). */
export interface PresenceGeofences {
  /** Whether this build can watch farms with the app closed. */
  available: boolean;
  /** How many farms fit (`ANDROID_GEOFENCE_SLOTS`, `IOS_GEOFENCE_SLOTS`). */
  slots: number;
  /** The system's «all the time». Only right after the permission while in use was granted. */
  askBackground(): Promise<boolean>;
  replace(regions: readonly GeofenceRegion[]): Promise<boolean>;
  clear(): Promise<boolean>;
}

/** Whether a pause kept at `pausedAt` (terms not accepted) still holds at `now`. */
export function termsPauseHolds(pausedAt: number | null, now: number): boolean {
  if (pausedAt === null) return false;
  const age = now - pausedAt;
  return age >= 0 && age < PRESENCE_TERMS_PAUSE_MS;
}

export interface PresenceSnapshot {
  /** «Antes de empezar» is to be shown. */
  intro: boolean;
}

export interface PresenceControllerDeps {
  /** `onsite.db`'s presence store; throws when it cannot be opened. Called only with a person. */
  open: () => PresenceStore;
  /** This runtime's server pass (`createPresenceSync(…).run`). Never rejects. */
  sync: () => Promise<PresenceSyncOutcome>;
  location: PresenceLocation;
  /** The system's geofences; without them the record works with the app on screen only. */
  geofences?: PresenceGeofences;
  /** The signed-in person whose role records entries, or null. */
  ownerId: () => string | null;
  /** Whether the app is on screen. */
  isActive: () => boolean;
  /** A fresh id for each fact queued. */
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
  /** «Ahora no». */
  decline(): void;
  /** Shows «Antes de empezar» again, for a person who asks for it (a row in settings). */
  offerAgain(): void;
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
  let current: PresenceSnapshot = { intro: false };
  /** The person this controller last set up for. */
  let owner: string | null = null;
  /** Whether `onsite.db` was opened for `owner`: only then is there anything to forget. */
  let openedForOwner = false;
  let consent: PresenceConsent | null = null;
  /** The person's answer could not be read: «Antes de empezar» is not shown (it could not be kept either). */
  let consentUnknown = false;
  let reoffered = false;
  let forbidden = false;
  /** Bumped when the person changes: whatever was started before is about someone else. */
  let generation = 0;
  let lastFixAt: number | null = null;
  let attached = true;
  let fixTimer: ReturnType<typeof setInterval> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let tries = 0;

  function publish(): void {
    const next: PresenceSnapshot = {
      intro:
        owner !== null &&
        !forbidden &&
        !consentUnknown &&
        (consent === null || reoffered),
    };
    if (next.intro === current.intro) return;
    current = next;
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

  /** Removes the record's geofences, if this build has them. Never waited for, never throws. */
  function clearFences(): void {
    if (!deps.geofences?.available) return;
    deps.geofences.clear().catch(err => logger.error(LOG_SCOPE, err));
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
    if (!attached || !deps.isActive() || owner === null || forbidden) return;
    if (consent !== PresenceConsent.ACCEPTED) return;
    fixTimer = setInterval(() => {
      check().catch(() => undefined);
    }, PRESENCE_FIX_EVERY_MS);
  }

  async function runSync(asked: number): Promise<void> {
    const outcome = await deps.sync();
    if (asked !== generation) return;
    if (outcome.forbidden) {
      forbidden = true;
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

  /** One reading, if the person said yes and the system allows it; judged at once and dropped. Then a pass. */
  async function readAndSend(): Promise<void> {
    const ownerId = deps.ownerId();
    if (ownerId === null || ownerId !== owner || forbidden) return;
    const asked = generation;
    const store = storeOf(ownerId);
    if (!store) return;
    const accepted = consent === PresenceConsent.ACCEPTED;
    const recording =
      accepted && !paused(store) && (await deps.location.granted());
    if (asked !== generation) return;
    if (!recording) clearFences();
    if (recording) {
      if (usableFarms(store, now()).length === 0) await runSync(asked);
      const farms = usableFarms(store, now());
      if (asked !== generation || forbidden || farms.length === 0) return;
      lastFixAt = now();
      const fix = await deps.location.fix();
      if (!fix || asked !== generation || deps.ownerId() !== ownerId) return;
      try {
        store.track(state => trackFix(state, fix, farms), deps.newId);
        if (deps.geofences?.available) {
          // The reading ranks the farms here, and is dropped with this call.
          const plan = geofencePlan(
            farms,
            store.tracker(),
            fix,
            deps.geofences.slots,
          );
          deps.geofences
            .replace(plan)
            .catch(err => logger.error(LOG_SCOPE, err));
        }
      } catch (err) {
        logger.error(LOG_SCOPE, err);
      }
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
      if (owner !== null && owner !== next && openedForOwner) {
        // What the tracker remembered is about a session that is over.
        try {
          deps.open().forOwner(owner).forgetTracker();
        } catch (err) {
          logger.error(LOG_SCOPE, err);
        }
      }
      generation += 1;
      stopTimers();
      owner = next;
      openedForOwner = false;
      consent = null;
      consentUnknown = false;
      reoffered = false;
      forbidden = false;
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
      publish();
      if (next === null) {
        // No person: nothing of the record may keep waking the app.
        clearFences();
        return;
      }
      startFixTimer();
      check().catch(() => undefined);
    },

    setActive(active) {
      if (!active) {
        stopTimers();
        tries = 0;
        return;
      }
      if (owner === null || forbidden) return;
      startFixTimer();
      const recent =
        lastFixAt !== null && now() - lastFixAt < PRESENCE_RESUME_GAP_MS;
      if (!recent) check().catch(() => undefined);
    },

    networkBack() {
      if (owner === null || forbidden) return;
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
      reoffered = false;
      publish();
      const asked = generation;
      const granted = await deps.location.ask();
      if (!granted || asked !== generation) return;
      // Still the flow «Antes de empezar» opened: «all the time», separately, as Android 11+ requires.
      if (deps.geofences?.available) await deps.geofences.askBackground();
      if (asked !== generation) return;
      startFixTimer();
      await check();
    },

    decline() {
      if (owner === null) return;
      const store = storeOf(owner);
      if (!store) return;
      try {
        store.saveConsent(PresenceConsent.DECLINED);
      } catch (err) {
        logger.error(LOG_SCOPE, err);
        return;
      }
      consent = PresenceConsent.DECLINED;
      reoffered = false;
      clearFences();
      if (fixTimer) clearInterval(fixTimer);
      fixTimer = null;
      publish();
    },

    offerAgain() {
      if (owner === null) return;
      reoffered = true;
      publish();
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
