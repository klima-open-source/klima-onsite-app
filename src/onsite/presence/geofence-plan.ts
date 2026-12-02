/**
 * Which farms go to the system's geofences, and how big each circle is, so
 * that the system wakes the app only when a reading can change something —
 * and that reading, judged by `presenceOf`, is conclusive:
 *
 * - A farm the tracker does not hold as entered is watched for an **arrival**:
 *   a circle of the farm's radius, with the system's "still inside after the
 *   dwell" too, so the arrival can be confirmed without the app on screen.
 * - A farm the tracker holds as entered is watched for a **departure**: a
 *   circle past the doubtful band and the accuracy cap
 *   (`r + OM_FAR_MARGIN_M + OM_MAX_ACCURACY_M`). When the system says the
 *   phone left it, any reading it can use (accuracy within the cap) is «far»
 *   to `presenceOf`, never stuck in the band.
 *
 * Only the `slots` farms nearest to the phone fit (the system's limit); an
 * entered farm always keeps its place. The phone's position is only read here,
 * to rank: the plan holds farms' points and radii, never the person's.
 */
import type { LatLng } from '~/features/reports/types';
import type { PresenceFarm } from '~/features/visits/presence';
import {
  OM_DEFAULT_RADIUS_M,
  OM_FAR_MARGIN_M,
  OM_MAX_ACCURACY_M,
  OM_MAX_RADIUS_M,
  OM_MIN_RADIUS_M,
} from '~/features/visits/rules';
import { nearestFarms } from './catalog';
import { FarmPhase } from './tracker';
import type { TrackerState } from './tracker';

export enum GeofenceWatch {
  ARRIVAL = 'arrival',
  DEPARTURE = 'departure',
}

/** One circle for the system: a farm's point, a radius, and what it waits for. */
export interface GeofenceRegion {
  farmId: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  watch: GeofenceWatch;
}

/** The farm's radius as `presenceOf` judges it: out of bounds is the default. */
function radiusOf(farm: PresenceFarm): number {
  const radius = farm.radiusM;
  return Number.isFinite(radius) &&
    radius >= OM_MIN_RADIUS_M &&
    radius <= OM_MAX_RADIUS_M
    ? radius
    : OM_DEFAULT_RADIUS_M;
}

export function geofencePlan(
  farms: readonly PresenceFarm[],
  tracker: TrackerState,
  from: LatLng,
  slots: number,
): GeofenceRegion[] {
  const entered = (farm: PresenceFarm) =>
    tracker.farms[farm.id]?.phase === FarmPhase.INSIDE;
  const ranked = nearestFarms(farms, from, farms.length);
  const kept = ranked.filter(entered).slice(0, Math.max(0, slots));
  const rest = ranked
    .filter(farm => !entered(farm))
    .slice(0, Math.max(0, slots - kept.length));
  return [...kept, ...rest].flatMap(farm => {
    if (!farm.site) return [];
    const inside = entered(farm);
    return [
      {
        farmId: farm.id,
        latitude: farm.site.latitude,
        longitude: farm.site.longitude,
        radiusM: inside
          ? radiusOf(farm) + OM_FAR_MARGIN_M + OM_MAX_ACCURACY_M
          : radiusOf(farm),
        watch: inside ? GeofenceWatch.DEPARTURE : GeofenceWatch.ARRIVAL,
      },
    ];
  });
}
