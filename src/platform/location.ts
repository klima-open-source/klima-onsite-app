/**
 * The phone's position, for the farm-entry record: whether the app may read
 * it, the system's own dialog to ask (only after «Antes de empezar», which
 * explains it first), and one reading at a time — never a watch, so the GPS is
 * on only for as long as one reading takes. Over
 * `react-native-geolocation-service`, already in the app for attendance
 * (`src/facial/services/LocationService.ts`, which stays as it is), and
 * React Native's `PermissionsAndroid`.
 *
 * A reading is handed to the caller and kept nowhere: not here, not in a log
 * (an error from the library carries a code and a message, never a position).
 *
 * - Android: the precise or the approximate permission both count (Android 12+
 *   lets the person choose); "ask" shows the system dialog for both.
 * - iOS: there is no way to read the state without asking, so both "check" and
 *   "ask" are `requestAuthorization('whenInUse')`, which shows the dialog the
 *   first time — and again after «Permitir una vez» (`LOCATION_CHECK_ASKS`).
 *   The caller only checks after the person accepted «Antes de empezar».
 * - No dialog to turn the location on (`showLocationDialog: false`): with the
 *   location off there is simply no reading. The app never insists.
 */
import { Linking, PermissionsAndroid, Platform } from 'react-native';
import Geolocation from 'react-native-geolocation-service';
import type {
  AuthorizationResult,
  GeoPosition,
} from 'react-native-geolocation-service';
import { FRESH_FIX_MAX_AGE_MS } from '~/features/reports/location';

/** One reading of the phone: memory only. */
export interface LocationReading {
  latitude: number;
  longitude: number;
  /** Metres; null when the system gave none. */
  accuracyM: number | null;
  /** When the phone took it (epoch ms), never later than when it arrived. */
  at: number;
  /** The system marked the position as simulated (Android's mock provider, iOS 15+ software); null when unknown. */
  mocked: boolean | null;
}

/** How long one reading may take before the app gives up on it. */
export const READING_DEADLINE_MS = 20_000;
/** The library's own timeout, inside the deadline so it normally answers first. */
const READING_TIMEOUT_MS = 15_000;

const IOS_WHEN_IN_USE = 'whenInUse';
const IOS_GRANTED: AuthorizationResult = 'granted';

const FOREGROUND_PERMISSIONS = [
  PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
  PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
];

async function iosWhenInUse(): Promise<boolean> {
  try {
    return (await Geolocation.requestAuthorization(IOS_WHEN_IN_USE)) === IOS_GRANTED;
  } catch {
    return false;
  }
}

/**
 * Whether checking can show the system's dialog: on iOS it is
 * `requestAuthorization`, and after «Permitir una vez» the dialog comes back.
 */
export const LOCATION_CHECK_ASKS = Platform.OS === 'ios';

/** Whether the app may read the position while it is in use. On Android never a dialog; on iOS see above. */
export async function hasLocationAccess(): Promise<boolean> {
  if (Platform.OS === 'ios') return iosWhenInUse();
  try {
    for (const permission of FOREGROUND_PERMISSIONS) {
      if (await PermissionsAndroid.check(permission)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** The system's dialog for the position while the app is in use. True when granted. */
export async function askLocationAccess(): Promise<boolean> {
  if (Platform.OS === 'ios') return iosWhenInUse();
  try {
    const answers = await PermissionsAndroid.requestMultiple(
      FOREGROUND_PERMISSIONS,
    );
    return FOREGROUND_PERMISSIONS.some(
      permission => answers[permission] === PermissionsAndroid.RESULTS.GRANTED,
    );
  } catch {
    return false;
  }
}

/** Android 10 (API 29) is where «all the time» became a permission of its own. */
const ANDROID_BACKGROUND_PERMISSION_FROM_API = 29;
/** From Android 11 (API 30) «all the time» is chosen on the app's settings page, not in a dialog. */
const ANDROID_BACKGROUND_IN_SETTINGS_FROM_API = 30;

/**
 * The app's page in the phone's settings, where the person can give the
 * location back (the attendance opens it the same way). Asks for nothing.
 * False when it could not be opened.
 */
export function openAppSettings(): Promise<boolean> {
  return Linking.openSettings().then(
    () => true,
    () => false,
  );
}

/** Whether «all the time» is chosen on a settings page (Android 11+), so the app says so first. */
export function backgroundAskOpensSettings(): boolean {
  return (
    Platform.OS === 'android' &&
    Number(Platform.Version) >= ANDROID_BACKGROUND_IN_SETTINGS_FROM_API
  );
}

/**
 * Whether the system can watch geofences with the app closed: Android with
 * the precise position and (Android 10+) «all the time». Never asks. Without
 * them a geofence would fail or fire only on screen.
 */
export async function canWatchInBackground(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const precise = await PermissionsAndroid.check(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    );
    if (!precise) return false;
    if (Number(Platform.Version) < ANDROID_BACKGROUND_PERMISSION_FROM_API) {
      return true;
    }
    return await PermissionsAndroid.check(
      PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION,
    );
  } catch {
    return false;
  }
}
const IOS_ALWAYS = 'always';

/**
 * The system's «all the time» (Android: «Permitir todo el tiempo», which
 * Android 11+ shows as its settings page; iOS: «Siempre»). Only after the
 * position while in use was granted, right after «Antes de empezar». True
 * when granted; below Android 10 the permission while in use already is.
 */
export async function askBackgroundLocationAccess(): Promise<boolean> {
  try {
    if (Platform.OS === 'ios') {
      return (await Geolocation.requestAuthorization(IOS_ALWAYS)) === IOS_GRANTED;
    }
    if (Number(Platform.Version) < ANDROID_BACKGROUND_PERMISSION_FROM_API) {
      return true;
    }
    return (
      (await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION,
      )) === PermissionsAndroid.RESULTS.GRANTED
    );
  } catch {
    return false;
  }
}

function readingOf(position: GeoPosition, arrivedAt: number): LocationReading {
  const { latitude, longitude, accuracy } = position.coords;
  return {
    latitude,
    longitude,
    accuracyM: typeof accuracy === 'number' ? accuracy : null,
    at: Math.min(position.timestamp, arrivedAt),
    mocked: typeof position.mocked === 'boolean' ? position.mocked : null,
  };
}

/** How long past a request's own timeout its answer is still waited for. */
const READING_GRACE_MS = 1_000;

/** What one request may wait, and how old a reading the system already has may be. */
export interface ReadingRequest {
  timeoutMs: number;
  maximumAgeMs: number;
}

const ON_SCREEN_REQUEST: ReadingRequest = {
  timeoutMs: READING_TIMEOUT_MS,
  maximumAgeMs: FRESH_FIX_MAX_AGE_MS,
};

/**
 * One reading, or null when there is none (no access, location off, no fix in
 * time). On screen by default; an arrival burst asks with its own request
 * (fresh, shorter). From a background job Android computes a new position for
 * the app only a few times an hour: there, more often than on screen, the
 * answer is null.
 */
export function currentReading(
  request: ReadingRequest = ON_SCREEN_REQUEST,
): Promise<LocationReading | null> {
  const deadlineMs =
    request === ON_SCREEN_REQUEST
      ? READING_DEADLINE_MS
      : request.timeoutMs + READING_GRACE_MS;
  return new Promise(resolve => {
    let settled = false;
    const settle = (reading: LocationReading | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      resolve(reading);
    };
    // The platform may never call back: the deadline answers for it.
    const deadline = setTimeout(() => settle(null), deadlineMs);
    try {
      Geolocation.getCurrentPosition(
        position => settle(readingOf(position, Date.now())),
        () => settle(null),
        {
          enableHighAccuracy: true,
          timeout: request.timeoutMs,
          maximumAge: request.maximumAgeMs,
          showLocationDialog: false,
          forceRequestLocation: false,
        },
      );
    } catch {
      settle(null);
    }
  });
}
