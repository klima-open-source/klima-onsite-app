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
 * to choose: the plan holds farms' points and radii, never the person's, and
 * comes out **sorted by farm id**, so that what the system keeps (and the
 * native module writes to disk) is the same whichever spot the same farms were
 * chosen from — never a ranking by distance. What remains is the set itself:
 * with more farms than slots, which farms were near (see the report).
 */
import type { LatLng } from '~/features/reports/types';
import type { PresenceFarm } from '~/features/visits/presence';
import { OM_FAR_MARGIN_M, OM_MAX_ACCURACY_M } from '~/features/visits/rules';
import { GeofenceWatch } from '../../platform/geofences';
import { judgedRadiusM, nearestFarms } from './catalog';
import { FarmPhase } from './tracker';
import type { TrackerState } from './tracker';

/** One circle for the system: a farm's point, a radius, and what it waits for. */
export interface GeofenceRegion {
  farmId: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  watch: GeofenceWatch;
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
  const chosen = [...kept, ...rest].sort((x, y) =>
    x.id < y.id ? -1 : x.id > y.id ? 1 : 0,
  );
  return chosen.flatMap(farm => {
    if (!farm.site) return [];
    const inside = entered(farm);
    return [
      {
        farmId: farm.id,
        latitude: farm.site.latitude,
        longitude: farm.site.longitude,
        radiusM: inside
          ? judgedRadiusM(farm) + OM_FAR_MARGIN_M + OM_MAX_ACCURACY_M
          : judgedRadiusM(farm),
        watch: inside ? GeofenceWatch.DEPARTURE : GeofenceWatch.ARRIVAL,
      },
    ];
  });
}
