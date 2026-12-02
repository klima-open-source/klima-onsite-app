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
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logger } from '~/core/logger';
import { isConnected } from '../../platform/net-state';
import { secureRandomUuid } from '../../platform/polyfills';
import { SessionStatus } from '../auth/auth-service';
import { createProfileCache, OnsiteStorageKey } from '../auth/profile-cache';
import { createKeychainVault } from '../auth/session-store';
import { ONSITE_API_BASE_URLS, ONSITE_ENVIRONMENT } from '../config/api';
import { createOnsiteApi } from '../net/api';
import { jwtClaims } from '../net/jwt';
import { usableFarms } from './catalog';
import { geofencePlan } from './geofence-plan';
import { platformGeofences } from './platform-geofences';
import { termsPauseHolds } from './presence-controller';
import type { PresenceGeofences } from './presence-controller';
import { openPresenceStore } from './presence-db';
import { PresenceConsent } from './presence-store';
import type { PresenceStore } from './presence-store';
import { createPresenceSync } from './presence-sync';
import type { PresenceSyncOutcome } from './presence-sync';
import { factsOf } from './evidence';
import type { ReadingEvidence } from './evidence';
import { SystemTransition, trackFix } from './tracker';
import type { Fix } from './tracker';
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
  geofences: Pick<PresenceGeofences, 'replace' | 'clear' | 'slots'>;
  /** One server pass for this person. Never rejects. */
  sync(ownerId: string): Promise<PresenceSyncOutcome>;
  newId(): string;
  now(): number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

const TRANSITIONS: ReadonlySet<string> = new Set(Object.values(SystemTransition));

function numberOr(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function booleanOr(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

/**
 * The reading the system handed over (`KlimaGeofenceReceiver.kt`), with its
 * transition and signals, or null when it is not one. The system is watching
 * the departure circles: that is how this reading arrived.
 */
function transitionOf(
  payload: unknown,
  arrivedAt: number,
): { fix: Fix; evidence: ReadingEvidence } | null {
  if (!isRecord(payload)) return null;
  const { latitude, longitude, accuracyM, at, transition, farmIds } = payload;
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    typeof at !== 'number'
  ) {
    return null;
  }
  const trigger =
    typeof transition === 'string' &&
    TRANSITIONS.has(transition) &&
    Array.isArray(farmIds)
      ? {
          transition: transition as SystemTransition,
          farmIds: farmIds.filter((id): id is string => typeof id === 'string'),
        }
      : undefined;
  const elapsedMs = numberOr(payload.elapsedMs);
  return {
    fix: {
      latitude,
      longitude,
      accuracyM: numberOr(accuracyM),
      // Never later than it arrived: a clock that runs ahead cannot date it later.
      at: Math.min(at, arrivedAt),
      trigger,
      watched: true,
    },
    evidence: {
      mocked: booleanOr(payload.mocked),
      // The fix's own pair of clocks: its time and the monotonic time it was taken at.
      anchor: elapsedMs === null ? null : { wallMs: at, elapsedMs },
      bootCount: numberOr(payload.bootCount),
      autoTime: booleanOr(payload.autoTime),
    },
  };
}

async function handle(deps: TransitionDeps, payload: unknown): Promise<void> {
  const reading = transitionOf(payload, deps.now());
  if (!reading) return;
  const { fix, evidence } = reading;
  const ownerId = await deps.owner();
  if (ownerId === null) {
    await deps.geofences.clear();
    return;
  }
  const store = deps.open().forOwner(ownerId);
  const farms = usableFarms(store, deps.now());
  if (
    store.consent() !== PresenceConsent.ACCEPTED ||
    termsPauseHolds(store.pausedAt(), deps.now()) ||
    farms.length === 0
  ) {
    await deps.geofences.clear();
    return;
  }
  store.track(state => {
    const result = trackFix(state, fix, farms);
    return { state: result.state, facts: factsOf(result.events, farms, evidence) };
  }, deps.newId);
  await deps.geofences.replace(
    geofencePlan(farms, store.tracker(), fix, deps.geofences.slots),
  );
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

/** The real task, registered in `index.js`. */
export const handlePresenceTransition = createTransitionHandler({
  owner: keptOwner,
  open: openPresenceStore,
  geofences: platformGeofences(),
  sync: ownerId => {
    const vault = createKeychainVault();
    return createPresenceSync({
      open: openPresenceStore,
      api: createOnsiteApi({
        baseUrl: ONSITE_API_BASE_URLS[ONSITE_ENVIRONMENT],
        // Never renews: the app does that, and only the app.
        tokens: {
          accessToken: async () => (await vault.read())?.accessToken ?? null,
          refresh: async () => null,
          epoch: () => 0,
        },
      }),
      tokens: { epoch: () => 0 },
      ownerId: () => ownerId,
      isConnected,
      newId: secureRandomUuid,
    }).run();
  },
  newId: secureRandomUuid,
  now: Date.now,
});
