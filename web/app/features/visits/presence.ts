/**
 * Where the phone is, as a fact about a farm and never as a position. Pure, with
 * no framework in it: the native app imports it, and ONLY the phone runs it. The
 * server never receives where a person is, so nothing on the server calls this
 * with a reading (a test keeps it so).
 *
 * The rule, in the order it is judged (`d` = great-circle distance to a farm's
 * point, `r` = its radius, `a` = the reading's accuracy, all in metres):
 *   1. no usable reading (a hole, an accuracy missing or over 500 m, a position
 *      that cannot be one)                               -> `sin_ubicacion`
 *   2. the visit's farm has no point to judge by         -> `granja_sin_punto`
 *   3. `d <= r + a` for the visit's own farm             -> `en_granja`
 *   4. `d' <= r' + a` for another farm (the nearest wins,
 *      a tie goes to the lower code, then the lower id)  -> `otra_granja` (its id and radius)
 *   5. `d <= r + a + 250` for the visit's own farm       -> `cerca`
 *   6. `d' <= r' + a + 250` for another farm (same rule) -> `cerca`, naming that farm and its radius
 *   7. anything else                                     -> `fuera` (the visit's farm's radius)
 * `cerca` is the doubtful band and never raises an alarm by itself. The accuracy is
 * added to the radius so that the drift of a GPS at the edge of a farm is not read
 * as «far».
 */
import type { LatLng } from '~/features/reports/types'
import {
  OM_DEFAULT_RADIUS_M,
  OM_FAR_MARGIN_M,
  OM_MAX_ACCURACY_M,
  OM_MAX_RADIUS_M,
  OM_MIN_RADIUS_M,
} from '~/features/visits/rules'
import type { VisitableFarm } from '~/features/visits/types'
import { FixStatus, PlaceStatus } from '~/features/visits/types'

const EARTH_RADIUS_M = 6_371_000

/** A farm of the catalog, as the phone keeps it. The point is null when the farm has none. */
export type PresenceFarm = Pick<VisitableFarm, 'id' | 'code' | 'site' | 'radiusM'>

/** What the phone read: a position with its accuracy, or why it has none. */
export type PresenceReading =
  | { status: FixStatus.OK; latitude: number; longitude: number; accuracyM: number | null }
  | { status: Exclude<FixStatus, FixStatus.OK> }

/** The fact to send: nothing in it is a position. */
export interface PresenceFact {
  place: PlaceStatus
  /** With `otra_granja`, and with `cerca` when the reading is near another farm rather than the visit's. */
  otherProjectId: string | null
  /** The radius of the farm judged against, as the phone had it; null when there was nothing to judge by. */
  radiusM: number | null
}

/** A position that can exist: finite, on the globe, and not (0, 0), which is how a missing one looks. */
function validPoint(site: LatLng | null): LatLng | null {
  if (site === null) return null
  const { latitude, longitude } = site
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null
  if (latitude === 0 && longitude === 0) return null
  return { latitude, longitude }
}

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180
}

/** Great-circle distance in metres (haversine). */
function distanceM(from: LatLng, to: LatLng): number {
  const dLat = radians(to.latitude - from.latitude)
  const dLon = radians(to.longitude - from.longitude)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(dLon / 2) ** 2
  // Rounding may take `h` a hair past 1 (antipodal points): never a NaN.
  const clamped = Math.min(1, h)
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(clamped), Math.sqrt(1 - clamped))
}

function radiusOf(farm: PresenceFarm): number {
  const radius = farm.radiusM
  return Number.isFinite(radius) && radius >= OM_MIN_RADIUS_M && radius <= OM_MAX_RADIUS_M
    ? radius
    : OM_DEFAULT_RADIUS_M
}

function fact(place: PlaceStatus, otherProjectId: string | null, radiusM: number | null): PresenceFact {
  return { place, otherProjectId, radiusM }
}

/** Whether `candidate` goes before `best`: nearer, or as near and with the lower code (then id). */
function precedes(
  candidate: { distance: number; farm: PresenceFarm },
  best: { distance: number; farm: PresenceFarm },
): boolean {
  if (candidate.distance !== best.distance) return candidate.distance < best.distance
  if (candidate.farm.code !== best.farm.code) return candidate.farm.code < best.farm.code
  return candidate.farm.id < best.farm.id
}

type Candidate = { distance: number; farm: PresenceFarm }

/** The nearest of the other farms the reading is within `margin` metres past the radius and accuracy of, if any. */
function nearestOther(
  position: LatLng,
  farms: readonly PresenceFarm[],
  visitFarmId: string,
  accuracy: number,
  margin: number,
): Candidate | null {
  let nearest: Candidate | null = null
  for (const farm of farms) {
    if (farm.id === visitFarmId) continue
    const point = validPoint(farm.site)
    if (point === null) continue
    const candidate = { distance: distanceM(position, point), farm }
    // Written so that a distance that is not a number can never pass.
    if (!(candidate.distance <= radiusOf(farm) + accuracy + margin)) continue
    if (nearest === null || precedes(candidate, nearest)) nearest = candidate
  }
  return nearest
}

export function presenceOf(
  reading: PresenceReading,
  farms: readonly PresenceFarm[],
  visitFarmId: string,
): PresenceFact {
  const unknown = fact(PlaceStatus.UNKNOWN, null, null)
  if (reading.status !== FixStatus.OK) return unknown

  const position = validPoint({ latitude: reading.latitude, longitude: reading.longitude })
  const accuracy = reading.accuracyM
  if (position === null || accuracy === null) return unknown
  if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > OM_MAX_ACCURACY_M) return unknown

  const visitFarm = farms.find((farm) => farm.id === visitFarmId)
  const visitPoint = visitFarm ? validPoint(visitFarm.site) : null
  if (!visitFarm || visitPoint === null) return fact(PlaceStatus.FARM_WITHOUT_POINT, null, null)

  const radius = radiusOf(visitFarm)
  const distance = distanceM(position, visitPoint)
  if (distance <= radius + accuracy) return fact(PlaceStatus.ON_FARM, null, radius)

  const inside = nearestOther(position, farms, visitFarmId, accuracy, 0)
  if (inside !== null) return fact(PlaceStatus.OTHER_FARM, inside.farm.id, radiusOf(inside.farm))

  if (distance <= radius + accuracy + OM_FAR_MARGIN_M) return fact(PlaceStatus.NEAR, null, radius)

  const near = nearestOther(position, farms, visitFarmId, accuracy, OM_FAR_MARGIN_M)
  if (near !== null) return fact(PlaceStatus.NEAR, near.farm.id, radiusOf(near.farm))

  return fact(PlaceStatus.FAR, null, radius)
}
