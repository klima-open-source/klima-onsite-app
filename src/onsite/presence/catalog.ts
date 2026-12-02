/**
 * The farm catalog on the phone: when it is asked for again, how a refresh
 * lands in the store, which farms the record judges by, and which of them go
 * to the system's geofences. The farms' points are company data (the server
 * sends every active farm's); a person's position only ever reaches
 * `nearestFarms`, in memory, to rank them.
 */
import { normalizeError } from '~/core/errors';
import type { LatLng } from '~/features/reports/types';
import type { PresenceFarm } from '~/features/visits/presence';
import {
  OM_DEFAULT_RADIUS_M,
  OM_MAX_RADIUS_M,
  OM_MIN_RADIUS_M,
} from '~/features/visits/rules';
import { CatalogAnswerKind } from './gateway';
import type { PresenceGateway } from './gateway';
import type { CatalogMeta, PresenceOwnerStore } from './presence-store';

/** How old a catalog may be before the phone asks again (cheap: `If-None-Match`, usually a 304). */
export const CATALOG_REFRESH_AFTER_MS = 12 * 60 * 60_000;

/**
 * Past this the kept catalog is not used at all: farms come and go, and a
 * fact about a farm the server no longer has is refused anyway.
 */
export const CATALOG_MAX_AGE_MS = 30 * 24 * 60 * 60_000;

/** The geofences one app may register: Android's `GeofencingClient`, iOS's region monitoring. */
const ANDROID_GEOFENCE_LIMIT = 100;
const IOS_GEOFENCE_LIMIT = 20;

/** How many of them the record uses: a tenth left under the limit (the system and any later use). */
export const ANDROID_GEOFENCE_SLOTS = ANDROID_GEOFENCE_LIMIT - 10;
export const IOS_GEOFENCE_SLOTS = IOS_GEOFENCE_LIMIT - 2;

/** The farm's radius as `presenceOf` judges it (out of bounds is the default): what the phone judged by. */
export function judgedRadiusM(farm: PresenceFarm): number {
  const radius = farm.radiusM;
  return Number.isFinite(radius) &&
    radius >= OM_MIN_RADIUS_M &&
    radius <= OM_MAX_RADIUS_M
    ? radius
    : OM_DEFAULT_RADIUS_M;
}

const EARTH_RADIUS_M = 6_371_000;

/** Whether it is time to ask for the catalog again. A catalog from the future (a clock that went back) is asked for too. */
export function catalogDue(meta: CatalogMeta | null, now: number): boolean {
  if (meta === null) return true;
  const age = now - meta.fetchedAt;
  return age < 0 || age >= CATALOG_REFRESH_AFTER_MS;
}

/**
 * Asks for the catalog with the version the phone has and keeps the answer.
 * A refusal of the account (`FORBIDDEN`: its role does not record entries)
 * leaves it with no farms until the next refresh; any other failure keeps
 * what it had. Either way the error is thrown on to the caller.
 */
export async function refreshCatalog(
  store: PresenceOwnerStore,
  gateway: PresenceGateway,
  now: number,
): Promise<void> {
  const meta = store.catalogMeta();
  try {
    const answer = await gateway.farms(meta?.etag ?? null);
    if (answer.kind === CatalogAnswerKind.UNCHANGED) {
      store.touchCatalog(now);
    } else {
      store.replaceCatalog(answer.farms, answer.etag, now);
    }
  } catch (err) {
    const error = normalizeError(err);
    if (error.code === 'FORBIDDEN') store.replaceCatalog([], null, now);
    throw error;
  }
}

/** The farms to judge by: the kept catalog while it is young enough, else none. */
export function usableFarms(
  store: PresenceOwnerStore,
  now: number,
): PresenceFarm[] {
  const meta = store.catalogMeta();
  if (meta === null) return [];
  const age = now - meta.fetchedAt;
  if (age >= CATALOG_MAX_AGE_MS) return [];
  return store.farms();
}

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Great-circle distance in metres (haversine). */
function distanceM(from: LatLng, to: LatLng): number {
  const dLat = radians(to.latitude - from.latitude);
  const dLon = radians(to.longitude - from.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
      Math.cos(radians(to.latitude)) *
      Math.sin(dLon / 2) ** 2;
  const clamped = Math.min(1, h);
  return (
    2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(clamped), Math.sqrt(1 - clamped))
  );
}

/** A farm point that can be one: finite, on the globe, and not (0, 0), which is how a missing one looks. */
function hasPoint(farm: PresenceFarm): farm is PresenceFarm & { site: LatLng } {
  const site = farm.site;
  if (site === null) return false;
  const { latitude, longitude } = site;
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    !(latitude === 0 && longitude === 0)
  );
}

/**
 * The `limit` farms nearest to `from`, nearest first (a tie: the lower code,
 * then the lower id). `from` is only read here, to rank: it is not kept.
 */
export function nearestFarms(
  farms: readonly PresenceFarm[],
  from: LatLng,
  limit: number,
): PresenceFarm[] {
  return farms
    .filter(hasPoint)
    .map(farm => ({ farm, distance: distanceM(from, farm.site) }))
    .sort((x, y) => {
      if (x.distance !== y.distance) return x.distance - y.distance;
      if (x.farm.code !== y.farm.code) return x.farm.code < y.farm.code ? -1 : 1;
      return x.farm.id < y.farm.id ? -1 : x.farm.id > y.farm.id ? 1 : 0;
    })
    .slice(0, Math.max(0, limit))
    .map(({ farm }) => farm);
}
