/**
 * The record's geofences over this build's platform (`src/platform/geofences.ts`),
 * for the app (`usePresence.tsx`) and its headless task (`background.ts`) alike.
 */
import { Platform } from 'react-native';
import {
  clearGeofences,
  currentWatchEpoch,
  geofencesAvailable,
  replaceGeofences,
} from '../../platform/geofences';
import {
  askBackgroundLocationAccess,
  backgroundAskOpensSettings,
  canWatchInBackground,
} from '../../platform/location';
import { ANDROID_GEOFENCE_SLOTS, IOS_GEOFENCE_SLOTS } from './catalog';
import type { PresenceGeofences } from './presence-controller';
import { ARRIVAL_DWELL_MS } from './tracker';

/**
 * How long the system waits inside an arrival circle before its DWELL. A minute
 * more than the tracker's dwell: a burst dates the arrival a few seconds after
 * the ENTER, and the DWELL must land at least `ARRIVAL_DWELL_MS` after that to
 * confirm it — at the same delay it would land just under.
 */
export const GEOFENCE_LOITERING_MS = ARRIVAL_DWELL_MS + 60_000;

export function platformGeofences(): PresenceGeofences {
  return {
    available: geofencesAvailable(),
    slots: Platform.OS === 'ios' ? IOS_GEOFENCE_SLOTS : ANDROID_GEOFENCE_SLOTS,
    asksInSettings: backgroundAskOpensSettings(),
    askBackground: askBackgroundLocationAccess,
    canWatch: canWatchInBackground,
    replace: regions => replaceGeofences(regions, GEOFENCE_LOITERING_MS),
    clear: clearGeofences,
    epoch: currentWatchEpoch,
  };
}
