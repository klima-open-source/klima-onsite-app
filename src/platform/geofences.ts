/**
 * The system's geofences, for the farm-entry record: Android's
 * `GeofencingClient` through this app's own native module (`KlimaGeofence`,
 * `android/app/src/main/java/co/solenium/facial/KlimaGeofences.kt`). iOS has
 * no module yet: there, `geofencesAvailable()` is false and the record works
 * with the app on screen only.
 *
 * What crosses the bridge are farms' points and radii, never a person's
 * position. Never throws: a geofence that could not be set is a record that
 * works on screen only, never a reason to break the app.
 */
import { NativeModules } from 'react-native';

/** What a circle waits for. The native module reads these values (`KlimaGeofences.kt`). */
export enum GeofenceWatch {
  ARRIVAL = 'arrival',
  DEPARTURE = 'departure',
}

/** One circle: a farm's point and radius, and what it waits for. */
export interface GeofenceCircle {
  farmId: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  watch: GeofenceWatch;
}

interface KlimaGeofenceModule {
  replace(regions: readonly GeofenceCircle[], dwellMs: number): Promise<null>;
  clear(): Promise<null>;
}

function nativeModule(): KlimaGeofenceModule | null {
  const candidate: unknown = NativeModules.KlimaGeofence;
  if (
    typeof candidate === 'object' &&
    candidate !== null &&
    'replace' in candidate &&
    'clear' in candidate &&
    typeof candidate.replace === 'function' &&
    typeof candidate.clear === 'function'
  ) {
    return candidate as KlimaGeofenceModule;
  }
  return null;
}

/** Calls go to the module one after another: a plan never overtakes a removal asked before it. */
let lastCall: Promise<unknown> = Promise.resolve();

function inOrder<T>(call: () => Promise<T>): Promise<T> {
  const next = lastCall.then(call, call);
  lastCall = next.catch(() => undefined);
  return next;
}

/** Whether this build can watch farms with the app closed. */
export function geofencesAvailable(): boolean {
  return nativeModule() !== null;
}

/** Makes the system's geofences these (the module sends only what changed). False when it could not. */
export async function replaceGeofences(
  circles: readonly GeofenceCircle[],
  dwellMs: number,
): Promise<boolean> {
  const module = nativeModule();
  if (!module) return false;
  try {
    await inOrder(() => module.replace(circles, dwellMs));
    return true;
  } catch {
    return false;
  }
}

/** Removes every geofence of the record. False when it could not. */
export async function clearGeofences(): Promise<boolean> {
  const module = nativeModule();
  if (!module) return false;
  try {
    await inOrder(() => module.clear());
    return true;
  } catch {
    return false;
  }
}
