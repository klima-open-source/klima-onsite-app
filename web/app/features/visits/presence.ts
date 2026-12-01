/**
 * Where the phone is, as a fact about a farm and never as a position. Pure, with
 * no framework in it: the native app imports it, and ONLY the phone runs it. The
 * server never receives where a person is, so nothing on the server calls this
 * with a reading (a test keeps it so).
 *
 * The rule, in the order it is judged (`d` = great-circle distance to a farm's
 * point, `r` = its radius, `a` = the reading's accuracy, all in metres):
 *   1. no usable reading (a hole, an accuracy missing or over 500 m, a position
 *      that cannot be one)                               → `sin_ubicacion`
 *   2. the visit's farm has no point to judge by         → `granja_sin_punto`
 *   3. `d ≤ r + a` for the visit's own farm              → `en_granja`
 *   4. `d' ≤ r' + a` for another farm (the nearest wins,
 *      a tie goes to the lower code)                     → `otra_granja`
 *   5. `d ≤ r + a + 250` for the visit's own farm        → `cerca` (doubtful, never an alarm)
 *   6. anything else                                     → `fuera`
 * The accuracy is added to the radius so that the drift of a GPS at the edge of a
 * farm is not read as «far».
 */
import type { LatLng } from '~/features/reports/types'
import {
  OM_DEFAULT_RADIUS_M,
  OM_FAR_MARGIN_M,
  OM_MAX_ACCURACY_M,
  OM_MAX_RADIUS_M,
  OM_MIN_RADIUS_M,
} from '~/features/visits/rules'
import { FixStatus, PlaceStatus } from '~/features/visits/types'

const EARTH_RADIUS_M = 6_371_000

/** A farm of the catalog, as the phone keeps it. The point is null when the farm has none. */
export interface PresenceFarm {
  id: string
  code: string
  latitude: number | null
  longitude: number | null
  radiusM: number
}

/** What the phone read: a position with its accuracy, or why it has none. */
export type PresenceReading =
  | { status: FixStatus.OK; latitude: number; longitude: number; accuracyM: number | null }
  | { status: Exclude<FixStatus, FixStatus.OK> }

/** The fact to send: nothing in it is a position. */
export interface PresenceFact {
  place: PlaceStatus
  /** Only with `otra_granja`. */
  otherProjectId: string | null
  /** The visit's farm's radius, as the phone had it; null when there was nothing to judge by. */
  radiusM: number | null
}

/** A position that can exist: finite, on the globe, and not (0, 0), which is how a missing one looks. */
function validPoint(latitude: number | null, longitude: number | null): LatLng | null {
  if (latitude === null || longitude === null) return null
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
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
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

export function presenceOf(
  reading: PresenceReading,
  farms: readonly PresenceFarm[],
  visitFarmId: string,
): PresenceFact {
  const unknown = fact(PlaceStatus.UNKNOWN, null, null)
  if (reading.status !== FixStatus.OK) return unknown

  const position = validPoint(reading.latitude, reading.longitude)
  const accuracy = reading.accuracyM
  if (position === null || accuracy === null) return unknown
  if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > OM_MAX_ACCURACY_M) return unknown

  const visitFarm = farms.find((farm) => farm.id === visitFarmId)
  const visitPoint = visitFarm ? validPoint(visitFarm.latitude, visitFarm.longitude) : null
  if (!visitFarm || visitPoint === null) return fact(PlaceStatus.FARM_WITHOUT_POINT, null, null)

  const radius = radiusOf(visitFarm)
  const distance = distanceM(position, visitPoint)
  if (distance <= radius + accuracy) return fact(PlaceStatus.ON_FARM, null, radius)

  let nearest: { distance: number; farm: PresenceFarm } | null = null
  for (const farm of farms) {
    if (farm.id === visitFarmId) continue
    const point = validPoint(farm.latitude, farm.longitude)
    if (point === null) continue
    const candidate = { distance: distanceM(position, point), farm }
    if (candidate.distance > radiusOf(farm) + accuracy) continue
    if (nearest === null || precedes(candidate, nearest)) nearest = candidate
  }
  if (nearest !== null) return fact(PlaceStatus.OTHER_FARM, nearest.farm.id, radius)

  if (distance <= radius + accuracy + OM_FAR_MARGIN_M) return fact(PlaceStatus.NEAR, null, radius)
  return fact(PlaceStatus.FAR, null, radius)
}
