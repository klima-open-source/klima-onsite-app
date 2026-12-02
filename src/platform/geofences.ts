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
 *
 * The module keeps a **watch epoch**: a counter that moves whenever the
 * system's geofences may have stopped watching, or a transition may not be
 * judged in order (a registration from nothing, a reboot, a location toggle,
 * a clear, every transition delivered, a lost transition job). A plan answers
 * with it; a reading and a transition carry the **trusted** one, which is
 * none until the running process has registered the circles itself (a new
 * process inherits no trust: a force-stop or a reboot leaves nothing it could
 * read). An exit or a silence is only trusted under the epoch the farm's
 * circles were registered in.
 *
 * **What the watch file's modification time reveals (M2-e).** The epoch lives
 * in its own prefs file, `shared_prefs/klima_geofence_watch.xml`: two integers
 * (the counter, and the boot count it last moved in) — no time, no position,
 * no farm. Its mtime is the one thing in it that says *when*: the moment of the
 * last move, which is the latest of these (`KlimaGeofences.kt`,
 * `KlimaGeofenceReceiver.kt`, `KlimaPresenceJobService.kt`):
 *   - a plan from nothing: the first plan of each process (the app opened by a
 *     person who said yes, or the restore after a reboot or an app update),
 *     and the next one after a failed plan or after GEOFENCE_NOT_AVAILABLE;
 *   - a plan that failed, and a departure circle whose radius changed;
 *   - GEOFENCE_NOT_AVAILABLE itself (the system dropped every geofence);
 *   - a clear that had something to remove: a sign-out, the record turned
 *     off, the permission taken back, a refused account, the terms pause, a
 *     catalog too old;
 *   - every transition delivered: the phone crossing the circle of one of the
 *     farms then watched (entering, dwelling in or leaving its radius, or
 *     leaving its outer ring), whether or not the tracker turns it into a
 *     fact;
 *   - a transition whose job the system refused, lost or stopped.
 * So an examiner of the phone learns the time of the last of these, never
 * which one, never where. When the last one was a delivery, that time is when
 * the phone was at the edge of one of the farms watched then (which farms,
 * `klima_geofences.xml` lists by id; their entries and exits are facts in
 * `onsite.db` anyway). The file exists only on builds with the background half
 * (Gradle `klimaPresenceBackground`, off in release) and only once the record
 * handed geofences to the system: never for a phone without a Klima session,
 * nor after «Ahora no»; reading the epoch never creates it.
 */
import { NativeModules } from 'react-native';

/** What a circle waits for. The native module reads these values (`KlimaGeofences.kt`). */
export enum GeofenceWatch {
  /** A farm not entered: its radius, waiting for the arrival (enter, dwell, exit). */
  ARRIVAL = 'arrival',
  /** An entered farm's radius: its exit is the observed crossing (enter, exit). */
  INNER = 'inner',
  /** An entered farm's radius plus the band and the accuracy cap: a far exit (exit). */
  OUTER = 'outer',
}

/** The id of a circle: what it waits for and its farm (`arrival:<farm id>`). Company data, not a position. */
export function circleId(watch: GeofenceWatch, farmId: string): string {
  return `${watch}:${farmId}`;
}

const WATCHES: ReadonlySet<string> = new Set(Object.values(GeofenceWatch));

/** The farm and the watch of a circle id, or null when it is not one of the record's. */
export function circleOf(
  id: string,
): { farmId: string; watch: GeofenceWatch } | null {
  const separator = id.indexOf(':');
  if (separator < 0) return null;
  const watch = id.slice(0, separator);
  const farmId = id.slice(separator + 1);
  if (!WATCHES.has(watch) || farmId === '') return null;
  return { farmId, watch: watch as GeofenceWatch };
}

/** One circle: its id, a farm's point and radius, and what it waits for. */
export interface GeofenceCircle {
  id: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  watch: GeofenceWatch;
}

interface KlimaGeofenceModule {
  /** Resolves with the watch epoch the circles are now registered under; null when a transition was delivered meanwhile. */
  replace(regions: readonly GeofenceCircle[], dwellMs: number): Promise<number | null>;
  clear(): Promise<null>;
  /** The trusted epoch; null until this process registered the circles itself. */
  watchEpoch(): Promise<number | null>;
}

function nativeModule(): KlimaGeofenceModule | null {
  const candidate: unknown = NativeModules.KlimaGeofence;
  if (
    typeof candidate === 'object' &&
    candidate !== null &&
    'replace' in candidate &&
    'clear' in candidate &&
    'watchEpoch' in candidate &&
    typeof candidate.replace === 'function' &&
    typeof candidate.clear === 'function' &&
    typeof candidate.watchEpoch === 'function'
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

function epochOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

/** Whether this build can watch farms with the app closed. */
export function geofencesAvailable(): boolean {
  return nativeModule() !== null;
}

/**
 * Makes the system's geofences these (the module sends only what changed). The watch epoch, or null
 * when it could not, or when a transition was delivered while it ran (then nothing is confirmed).
 */
export async function replaceGeofences(
  circles: readonly GeofenceCircle[],
  dwellMs: number,
): Promise<number | null> {
  const module = nativeModule();
  if (!module) return null;
  try {
    return epochOf(await inOrder(() => module.replace(circles, dwellMs)));
  } catch {
    return null;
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

/** The trusted watch epoch now; null without the module, before this process registered the circles, or when it cannot be read. */
export async function currentWatchEpoch(): Promise<number | null> {
  const module = nativeModule();
  if (!module) return null;
  try {
    return epochOf(await inOrder(() => module.watchEpoch()));
  } catch {
    return null;
  }
}
