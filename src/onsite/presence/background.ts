/**
 * A geofence transition with the app closed or in the background (Android:
 * `KlimaGeofenceReceiver` → `KlimaPresenceTaskService` → this headless task).
 * The system hands over the reading that triggered it; it is judged with the
 * same tracker and rules as a reading taken on screen, the facts are queued,
 * the geofences follow the new state, and one pass tries to send — all within
 * `BACKGROUND_TASK_DEADLINE_MS`, shorter than the task's own timeout. The
 * reading lives in this call only: never stored, logged or sent.
 *
 * Who it is for is read from what the phone keeps — the cached profile, the
 * session's tokens and the sign-out mark — never by renewing the session: two
 * renewals at once (this task and the app) could spend the refresh token
 * twice. An access token that expired leaves the facts in the queue for the
 * app's next pass. Without the person, their «yes», or with the terms pause,
 * the geofences are removed and nothing is kept.
 *
 * When the system says the phone came to a farm (ENTER or DWELL) with a
 * reading too vague to say it is inside, the arrival burst (`burst.ts`) asks
 * for a few fresh precise readings first — only with the precise «all the
 * time» (`canWatch`), never during a capture, within its caps. Android gives a
 * background job a new position only a few times an hour: when none comes in
 * time, the transition's own reading is all there is, as before.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logger } from '~/core/logger';
import { clockSignals } from '../../platform/clock';
import { circleOf } from '../../platform/geofences';
import { currentReading } from '../../platform/location';
import type { ReadingRequest } from '../../platform/location';
import { isConnected } from '../../platform/net-state';
import { secureRandomUuid } from '../../platform/polyfills';
import { SessionStatus } from '../auth/auth-service';
import { createProfileCache, OnsiteStorageKey } from '../auth/profile-cache';
import { createKeychainVault } from '../auth/session-store';
import { ONSITE_API_BASE_URLS, ONSITE_ENVIRONMENT } from '../config/api';
import { createOnsiteApi } from '../net/api';
import type { TokenSource } from '../net/api';
import { jwtClaims } from '../net/jwt';
import { usableFarms } from './catalog';
import { geofencePlan, watchedFarmIds } from './geofence-plan';
import {
  BURST_BACKGROUND_FIRST_FIX_TIMEOUT_MS,
  BURST_FIX_MAX_AGE_MS,
  burstAfter,
} from './burst';
import { captureUnderWay } from './capture-hold';
import { platformGeofences } from './platform-geofences';
import { signalsAt, termsPauseHolds } from './presence-controller';
import type {
  PresenceClock,
  PresenceGeofences,
  PresenceReading,
} from './presence-controller';
import { openPresenceStore } from './presence-db';
import { PresenceConsent } from './presence-store';
import type { PresenceOwnerStore, PresenceStore } from './presence-store';
import { createPresenceSync } from './presence-sync';
import type { PresenceSyncOutcome } from './presence-sync';
import { factsOf } from './evidence';
import {
  confirmWatch,
  settleTracker,
  SystemTransition,
  trackFix,
} from './tracker';
import type { Fix, PresenceEvent, TrackerState } from './tracker';
import { presenceOwner } from './usePresence';

const LOG_SCOPE = 'presence';

/** The headless task's name: `KlimaPresenceTaskService.TASK_NAME` on Android. */
export const PRESENCE_TRANSITION_TASK = 'KlimaPresenceTransition';

/** Everything a transition does, at most this long (the native task's timeout is 30 s). */
export const BACKGROUND_TASK_DEADLINE_MS = 25_000;

export interface TransitionDeps {
  /** The signed-in person the record is for, from what the phone keeps; null for anyone else. */
  owner(): Promise<string | null>;
  open(): PresenceStore;
  geofences: Pick<
    PresenceGeofences,
    'replace' | 'clear' | 'slots' | 'canWatch' | 'epoch'
  >;
  /** One server pass for this person. Never rejects. */
  sync(ownerId: string): Promise<PresenceSyncOutcome>;
  /** One fresh reading for the arrival burst (`src/platform/location.ts`), or null. */
  read(request: ReadingRequest): Promise<PresenceReading | null>;
  clock: PresenceClock;
  /** A capture is under way in this runtime (`capture-hold.ts`): no burst. */
  held(): boolean;
  newId(): string;
  now(): number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

const TRANSITIONS: ReadonlySet<string> = new Set(
  Object.values(SystemTransition),
);

function numberOr(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function booleanOr(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

/**
 * The reading the system handed over (`KlimaGeofenceReceiver.kt`): with its
 * transition, the circles that fired, the watch epoch it came under and its
 * own signals; or null when it is not one.
 */
function transitionOf(payload: unknown, arrivedAt: number): Fix | null {
  if (!isRecord(payload)) return null;
  const { latitude, longitude, accuracyM, at, transition, circleIds } = payload;
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    typeof at !== 'number'
  ) {
    return null;
  }
  const circles = Array.isArray(circleIds)
    ? circleIds.flatMap(id => {
        const circle = typeof id === 'string' ? circleOf(id) : null;
        return circle ? [circle] : [];
      })
    : [];
  const trigger =
    typeof transition === 'string' && TRANSITIONS.has(transition)
      ? { transition: transition as SystemTransition, circles }
      : undefined;
  const watchEpoch = numberOr(payload.watchEpoch);
  return {
    latitude,
    longitude,
    accuracyM: numberOr(accuracyM),
    // Never later than it arrived: a clock that runs ahead cannot date it later.
    at: Math.min(at, arrivedAt),
    trigger,
    ...(watchEpoch === null ? {} : { watchEpoch }),
    // Taken by the system with the reading itself (`elapsedMs`: the fix's own monotonic time).
    signals: {
      mocked: booleanOr(payload.mocked),
      elapsedMs: numberOr(payload.elapsedMs),
      bootCount: numberOr(payload.bootCount),
      autoTime: booleanOr(payload.autoTime),
    },
  };
}

/**
 * The arrival burst after the transition's reading, when it calls for one and
 * the precise «all the time» is there; the last reading it judged, if any.
 */
async function arrivalBurst(
  deps: TransitionDeps,
  store: PresenceOwnerStore,
  farms: ReturnType<typeof usableFarms>,
  fix: Fix,
  keep: (step: (state: TrackerState) => { state: TrackerState; events: PresenceEvent[] }) => void,
): Promise<Fix | null> {
  // Only a transition of the system's own calls for one (`burstFarmOf` reads which).
  if (!fix.trigger || deps.held() || !(await deps.geofences.canWatch())) {
    return null;
  }
  const result = await burstAfter(fix, farms, store, {
    firstFixTimeoutMs: BURST_BACKGROUND_FIRST_FIX_TIMEOUT_MS,
    read: async timeoutMs => {
      const reading = await deps.read({
        timeoutMs,
        maximumAgeMs: BURST_FIX_MAX_AGE_MS,
      });
      if (!reading) return null;
      const [signals, epoch] = await Promise.all([
        signalsAt(reading, deps.clock),
        deps.geofences.epoch(),
      ]);
      return {
        latitude: reading.latitude,
        longitude: reading.longitude,
        accuracyM: reading.accuracyM,
        // Never later than it arrived: a clock that runs ahead cannot date it later.
        at: Math.min(reading.at, deps.now()),
        signals,
        ...(epoch === null ? {} : { watchEpoch: epoch }),
      };
    },
    judge: burstFix => keep(state => trackFix(state, burstFix, farms)),
    stopped: deps.held,
    now: deps.now,
  });
  return result?.last ?? null;
}

async function handle(deps: TransitionDeps, payload: unknown): Promise<void> {
  const fix = transitionOf(payload, deps.now());
  if (!fix) return;
  const ownerId = await deps.owner();
  if (ownerId === null) {
    await deps.geofences.clear();
    return;
  }
  const store = deps.open().forOwner(ownerId);
  const farms = usableFarms(store, deps.now());
  const keep = (
    step: (state: TrackerState) => {
      state: TrackerState;
      events: PresenceEvent[];
    },
  ) =>
    store.track(state => {
      const result = step(state);
      return { state: result.state, facts: factsOf(result.events, farms) };
    }, deps.newId);
  keep(state => settleTracker(state, deps.now()));
  if (
    store.consent() !== PresenceConsent.ACCEPTED ||
    termsPauseHolds(store.pausedAt()) ||
    farms.length === 0
  ) {
    await deps.geofences.clear();
    return;
  }
  keep(state => trackFix(state, fix, farms));
  const latest = (await arrivalBurst(deps, store, farms, fix, keep)) ?? fix;
  // The latest reading chooses the farms (rounded), and is dropped with this call.
  const plan = geofencePlan(farms, store.tracker(), latest, deps.geofences.slots);
  const registered = await deps.geofences.replace(plan);
  if (registered !== null) {
    keep(state => ({
      state: confirmWatch(state, watchedFarmIds(plan), registered, latest.at),
      events: [],
    }));
  }
  const outcome = await deps.sync(ownerId);
  if (outcome.forbidden) await deps.geofences.clear();
  if (outcome.noTerms) {
    store.pause(deps.now());
    await deps.geofences.clear();
  }
}

/** The headless task over `deps`: never rejects, never outlives its deadline. */
export function createTransitionHandler(
  deps: TransitionDeps,
): (payload: unknown) => Promise<void> {
  return async payload => {
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<void>(resolve => {
      deadline = setTimeout(resolve, BACKGROUND_TASK_DEADLINE_MS);
    });
    try {
      await Promise.race([
        handle(deps, payload).catch(err => {
          logger.error(LOG_SCOPE, err);
        }),
        late,
      ]);
    } finally {
      clearTimeout(deadline);
    }
  };
}

/** Who is signed in, from what the phone keeps: no network, no renewal. */
async function keptOwner(): Promise<string | null> {
  if ((await AsyncStorage.getItem(OnsiteStorageKey.SIGNED_OUT)) !== null) {
    return null;
  }
  const profile = await createProfileCache(AsyncStorage).read();
  if (!profile) return null;
  const tokens = await createKeychainVault().read();
  // The kept session must be the profile's person's.
  if (!tokens || jwtClaims(tokens.accessToken)?.sub !== profile.user.id) {
    return null;
  }
  return presenceOwner({ status: SessionStatus.SIGNED_IN, profile });
}

/**
 * What the task sends with: the session the phone keeps, never renewed here (the app does that, and only the app), and
 * the same owner rule as the app (`ownerOf`): the account of a phone's own account is the person it holds, so the
 * request goes «as» the owner key. Only the kept profile's own account is translated; any other token is its own.
 */
export function backgroundTokens(
  vault: { read(): Promise<{ accessToken: string } | null> },
  accountId: string | null,
  ownerId: string,
): TokenSource {
  return {
    accessToken: async () => (await vault.read())?.accessToken ?? null,
    refresh: async () => null,
    epoch: () => 0,
    ownerOf: sub => (sub === accountId ? ownerId : sub),
  };
}

/** The real task, registered in `index.js`. */
export const handlePresenceTransition = createTransitionHandler({
  owner: keptOwner,
  open: openPresenceStore,
  geofences: platformGeofences(),
  sync: async ownerId => {
    const accountId =
      (await createProfileCache(AsyncStorage).read())?.user.id ?? null;
    return createPresenceSync({
      open: openPresenceStore,
      api: createOnsiteApi({
        baseUrl: ONSITE_API_BASE_URLS[ONSITE_ENVIRONMENT],
        tokens: backgroundTokens(createKeychainVault(), accountId, ownerId),
      }),
      tokens: { epoch: () => 0 },
      ownerId: () => ownerId,
      isConnected,
      newId: secureRandomUuid,
    }).run();
  },
  read: currentReading,
  clock: clockSignals,
  held: captureUnderWay,
  newId: secureRandomUuid,
  now: Date.now,
});
