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

export function platformGeofences(): PresenceGeofences {
  return {
    available: geofencesAvailable(),
    slots: Platform.OS === 'ios' ? IOS_GEOFENCE_SLOTS : ANDROID_GEOFENCE_SLOTS,
    asksInSettings: backgroundAskOpensSettings(),
    askBackground: askBackgroundLocationAccess,
    canWatch: canWatchInBackground,
    // The system confirms an arrival after the same dwell the tracker asks for.
    replace: regions => replaceGeofences(regions, ARRIVAL_DWELL_MS),
    clear: clearGeofences,
    epoch: currentWatchEpoch,
  };
}
