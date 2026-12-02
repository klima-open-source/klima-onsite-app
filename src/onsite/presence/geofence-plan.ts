/**
 * Which farms go to the system's geofences, and which circles, so that the
 * system wakes the app only when a reading can change something:
 *
 * - A farm the tracker does not hold as entered gets an **arrival** circle of
 *   its radius (enter, the system's "still inside after the dwell", exit), so
 *   an arrival can be confirmed, or cancelled, without the app on screen.
 * - A farm the tracker holds as entered gets two: an **inner** circle of its
 *   radius, whose exit is the observed crossing (and whose enter a quick
 *   return), and an **outer** one past the doubtful band and the accuracy cap
 *   (`r + OM_FAR_MARGIN_M + OM_MAX_ACCURACY_M`), whose exit says the phone is
 *   far even when the inner one was missed.
 *
 * Circles, not farms, count against the system's limit (`slots`): entered
 * farms come first, two circles each, and the arrival circles of the nearest
 * other farms fill what is left — with every farm entered, that halves how
 * many farms fit. A farm the tracker remembers (arriving, entered, just left)
 * is never left out for one that is merely near the grid point: its nearness
 * is already known, and dropping it would lose the end of what it started.
 *
 * What is chosen says as little as possible about where the phone was: the
 * farms are ranked from the reading **rounded to a `RANKING_GRID_DEG` grid**
 * (about 28 km), so the same cell always gives the same set; and the plan
 * comes out **sorted by circle id**, never by distance. The position is only
 * read here, rounded, to choose: the plan holds farms' points and radii only.
 */
import type { LatLng } from '~/features/reports/types';
import type { PresenceFarm } from '~/features/visits/presence';
import { OM_FAR_MARGIN_M, OM_MAX_ACCURACY_M } from '~/features/visits/rules';
import { circleId, GeofenceWatch } from '../../platform/geofences';
import { judgedRadiusM, nearestFarms } from './catalog';
import { FarmPhase } from './tracker';
import type { TrackerState } from './tracker';

/** The grid the reading is rounded to before ranking: a quarter of a degree, about 28 km. */
export const RANKING_GRID_DEG = 0.25;

/** Circles an entered farm takes: inner and outer. */
const CIRCLES_PER_ENTERED_FARM = 2;

/** One circle for the system: its id, a farm's point, a radius, and what it waits for. */
export interface GeofenceRegion {
  id: string;
  farmId: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  watch: GeofenceWatch;
}

function rounded(from: LatLng): LatLng {
  const snap = (degrees: number) =>
    Math.round(degrees / RANKING_GRID_DEG) * RANKING_GRID_DEG;
  return { latitude: snap(from.latitude), longitude: snap(from.longitude) };
}

function region(
  farm: PresenceFarm & { site: LatLng },
  watch: GeofenceWatch,
  radiusM: number,
): GeofenceRegion {
  return {
    id: circleId(watch, farm.id),
    farmId: farm.id,
    latitude: farm.site.latitude,
    longitude: farm.site.longitude,
    radiusM,
    watch,
  };
}

/** The circles to register, at most `slots`, sorted by id. */
export function geofencePlan(
  farms: readonly PresenceFarm[],
  tracker: TrackerState,
  from: LatLng,
  slots: number,
): GeofenceRegion[] {
  const budget = Math.max(0, slots);
  const remembered = (farm: PresenceFarm) =>
    Object.prototype.hasOwnProperty.call(tracker.farms, farm.id);
  const entered = (farm: PresenceFarm) =>
    tracker.farms[farm.id]?.phase === FarmPhase.INSIDE;
  const nearest = nearestFarms(farms, rounded(from), farms.length).filter(
    (farm): farm is PresenceFarm & { site: LatLng } => farm.site !== null,
  );
  // Remembered farms first (nearest first among them), then the nearest others.
  const ranked = [
    ...nearest.filter(remembered),
    ...nearest.filter(farm => !remembered(farm)),
  ];
  const kept = ranked
    .filter(entered)
    .slice(0, Math.floor(budget / CIRCLES_PER_ENTERED_FARM));
  const rest = ranked
    .filter(farm => !entered(farm))
    .slice(0, budget - kept.length * CIRCLES_PER_ENTERED_FARM);
  const circles = [
    ...kept.flatMap(farm => [
      region(farm, GeofenceWatch.INNER, judgedRadiusM(farm)),
      region(
        farm,
        GeofenceWatch.OUTER,
        judgedRadiusM(farm) + OM_FAR_MARGIN_M + OM_MAX_ACCURACY_M,
      ),
    ]),
    ...rest.map(farm =>
      region(farm, GeofenceWatch.ARRIVAL, judgedRadiusM(farm)),
    ),
  ];
  return circles.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

/** The entered farms the plan watches (inner and outer): the ones a registration confirms. */
export function watchedFarmIds(plan: readonly GeofenceRegion[]): string[] {
  return [
    ...new Set(
      plan
        .filter(circle => circle.watch === GeofenceWatch.INNER)
        .map(circle => circle.farmId),
    ),
  ];
}
