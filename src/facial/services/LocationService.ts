import Geolocation, { type AuthorizationResult } from 'react-native-geolocation-service';
import { PermissionsAndroid, Platform } from 'react-native';
import type { Proyecto } from '../types';
import { getClockAnchor } from '../utils/timeIntegrity';
import { assertTrustedLocation } from '../utils/locationIntegrity';

export interface Coordinates {
  latitude: number;
  longitude: number;
  accuracy: number | null;
}

export interface LocationVerification {
  coordinates: Coordinates | null;
  distanceMeters: number | null;
  requiresVerification: boolean;
  withinRadius: boolean;
  message: string;
  /** The user must re-enable Location Services in Settings before retrying. */
  needsLocationSettings: boolean;
}

const DEFAULT_RADIUS_METERS = 1500;
// A watched fix older than this is treated as stale and re-fetched, so geofence
// never runs on a position from before the user arrived. Age is measured with the
// MONOTONIC clock (elapsedRealtime) so winding the wall clock can't fake freshness.
// 20 s ≫ the watch cadence (≈5 s), so a fix is normally always fresh → no
// "verificando ubicación" wait — yet far too short to travel anywhere meaningful,
// which closes the "leave the site with the app open, check in at home" hole.
const FIX_FRESH_MS = 20000;

// Raw position fields off a single fix, before the integrity signals are merged in.
interface RawFix {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  // Android mock-provider flag / iOS software-simulation flag.
  mocked: boolean | null;
}

// A watched fix plus the clocks captured when it arrived, for freshness checks.
interface CachedFix {
  fix: RawFix;
  elapsedMs: number | null; // monotonic stamp (preferred); null on iOS
  wallMs: number; // wall-clock stamp (iOS freshness fallback)
}

class LocationPermissionError extends Error {
  constructor(readonly status: AuthorizationResult) {
    super('Permiso de ubicación denegado.');
    this.name = 'LocationPermissionError';
  }
}

class LocationService {
  // Background position watch: reads GPS every few seconds while the app is in the
  // foreground so the latest fix is cached and check-in is instant. Stamped with
  // the monotonic clock so its freshness can't be spoofed by changing the wall clock.
  private watchId: number | null = null;
  /** Bumped by every stopWatch(): a startWatch() that began before it must not start. */
  private watchEpoch = 0;
  private cachedFix: CachedFix | null = null;
  // iOS has no non-prompting permission check in this dependency. Keep the
  // foreground watch off until the check-in flow has received authorization.
  private iosLocationPermissionGranted = false;
  async verifyForProject(proyecto: Proyecto | null): Promise<LocationVerification> {
    const requiresVerification = this.hasGeofence(proyecto);

    try {
      const coordinates = await this.getCurrentCoordinates();
      if (!requiresVerification || !proyecto) {
        return {
          coordinates,
          distanceMeters: null,
          requiresVerification: false,
          withinRadius: true,
          message: 'Ubicación registrada.',
          needsLocationSettings: false,
        };
      }

      const distanceMeters = this.distanceInMeters(
        coordinates.latitude,
        coordinates.longitude,
        proyecto.latitud as number,
        proyecto.longitud as number
      );
      const radius = (proyecto.radio_metros != null && proyecto.radio_metros > 0)
        ? proyecto.radio_metros
        : DEFAULT_RADIUS_METERS;
      const withinRadius = distanceMeters <= radius;

      return {
        coordinates,
        distanceMeters,
        requiresVerification,
        withinRadius,
        message: withinRadius
          ? 'Ubicación verificada.'
          : `Fuera del radio permitido (${Math.round(distanceMeters)} m).`,
        needsLocationSettings: false,
      };
    } catch (error) {
      const msg = (error instanceof Error) ? error.message : 'No se pudo obtener la ubicación.';
      const needsLocationSettings = error instanceof LocationPermissionError
        && (error.status === 'denied' || error.status === 'restricted' || error.status === 'disabled');
      // Always block when location is unavailable — null coordinates cause backend 400
      return {
        coordinates: null,
        distanceMeters: null,
        requiresVerification,
        withinRadius: false,
        message: msg,
        needsLocationSettings,
      };
    }
  }

  /**
   * Start a background position watch that reads GPS every few seconds while the
   * app is in the foreground, caching the latest fix so check-in doesn't cold-start
   * a fix. Idempotent; only starts when location permission is already granted
   * (does NOT prompt).
   */
  async startWatch(): Promise<void> {
    if (this.watchId !== null) return;
    const epoch = this.watchEpoch;
    if (Platform.OS === 'android') {
      const granted = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
      );
      if (!granted) return;
    }
    if (Platform.OS === 'ios' && !this.iosLocationPermissionGranted) return;
    // The permission check is asynchronous: a stopWatch() that ran meanwhile (the gate
    // unmounted, the app went to the background) must not be undone by a late start,
    // and a second start that got here first already holds the watch.
    if (epoch !== this.watchEpoch || this.watchId !== null) return;
    this.watchId = Geolocation.watchPosition(
      async position => {
        const fix: RawFix = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy ?? null,
          mocked: position.mocked ?? null,
        };
        // Stamp with the monotonic clock so freshness can't be spoofed by changing
        // the wall clock. wallMs is the iOS fallback (no monotonic source there).
        const anchor = await getClockAnchor();
        this.cachedFix = { fix, elapsedMs: anchor.elapsedMs, wallMs: anchor.wallMs };
      },
      () => { /* transient watch error — keep last cache, next tick recovers */ },
      {
        enableHighAccuracy: true,
        distanceFilter: 0,
        interval: 5000,
        fastestInterval: 2000,
        forceRequestLocation: Platform.OS !== 'ios',
        showLocationDialog: true,
      }
    );
  }

  /** Stop the background watch (e.g. on app background). Keeps the last cache. */
  stopWatch(): void {
    this.watchEpoch += 1;
    if (this.watchId !== null) {
      Geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
  }

  private getPosition(enableHighAccuracy: boolean, maximumAge: number): Promise<RawFix> {
    return new Promise((resolve, reject) => {
      Geolocation.getCurrentPosition(
        position => {
          const fix: RawFix = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy ?? null,
            mocked: position.mocked ?? null,
          };
          try {
            assertTrustedLocation(fix);
            resolve(fix);
          } catch (error) {
            reject(error);
          }
        },
        error => reject(new Error(error.message)),
        {
          enableHighAccuracy,
          timeout: 10000,
          maximumAge,
          forceRequestLocation: Platform.OS !== 'ios',
          showLocationDialog: true,
        }
      );
    });
  }

  /** True when the cached fix is recent by the monotonic clock (wall fallback on iOS). */
  private async isCacheFresh(cached: CachedFix): Promise<boolean> {
    const anchor = await getClockAnchor();
    if (anchor.elapsedMs != null && cached.elapsedMs != null) {
      return anchor.elapsedMs - cached.elapsedMs < FIX_FRESH_MS;
    }
    // iOS / no monotonic source: fall back to the wall clock for freshness.
    return Date.now() - cached.wallMs < FIX_FRESH_MS;
  }

  private async getFix(): Promise<RawFix> {
    // Prefer a fresh watched fix — instant, keeps the chip warm. Re-fetch when the
    // cache is missing or stale so geofence never uses a position from elsewhere.
    const cached = this.cachedFix;
    if (cached && (await this.isCacheFresh(cached))) {
      assertTrustedLocation(cached.fix);
      return cached.fix;
    }
    try {
      return await this.getPosition(true, Platform.OS === 'ios' ? 10000 : 0);
    } catch {
      // fallback: lower accuracy, accept older cache
      return await this.getPosition(false, 30000);
    }
  }

  private async getCurrentCoordinates(): Promise<Coordinates> {
    await this.requestPermission();

    const fix = await this.getFix();

    return {
      latitude: fix.latitude,
      longitude: fix.longitude,
      accuracy: fix.accuracy,
    };
  }

  private async requestPermission(): Promise<void> {
    if (Platform.OS === 'android') {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
      );
      if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
        throw new Error('Permiso de ubicación denegado.');
      }
      return;
    }

    if (Platform.OS === 'ios') {
      const auth = await Geolocation.requestAuthorization('whenInUse');
      if (auth !== 'granted') {
        throw new LocationPermissionError(auth);
      }
      this.iosLocationPermissionGranted = true;
      void this.startWatch();
    }
  }

  private hasGeofence(proyecto: Proyecto | null): boolean {
    const lat = proyecto?.latitud;
    const lon = proyecto?.longitud;
    return (
      lat !== null && lat !== undefined && lat !== -1 &&
      lon !== null && lon !== undefined && lon !== -1
    );
  }

  private distanceInMeters(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
  ): number {
    const earthRadiusMeters = 6371000;
    const deltaLat = this.toRadians(lat2 - lat1);
    const deltaLon = this.toRadians(lon2 - lon1);
    const a =
      Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
      Math.cos(this.toRadians(lat1)) *
        Math.cos(this.toRadians(lat2)) *
        Math.sin(deltaLon / 2) *
        Math.sin(deltaLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return earthRadiusMeters * c;
  }

  private toRadians(value: number): number {
    return (value * Math.PI) / 180;
  }
}

export const locationService = new LocationService();
