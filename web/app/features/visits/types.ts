import type { Region } from '~/features/assignments/types'
import type { LatLng } from '~/features/reports/types'

/** What kind of moment a reading was taken at. */
export enum FixKind {
  OPENING = 'apertura',
  DURING = 'durante',
  CLOSING = 'cierre',
}

/** Whether the phone could read where it is, and if not, why. */
export enum FixStatus {
  OK = 'ok',
  NO_PERMISSION = 'sin_permiso',
  GPS_OFF = 'gps_apagado',
  NO_READING = 'sin_lectura',
}

/**
 * What the phone says about where it is, as a fact and never as a position: on the
 * visit's own farm, in the doubtful band beyond it, on another farm, beyond all of
 * it, nowhere it can tell, or the visit's farm has no point to judge by.
 */
export enum PlaceStatus {
  ON_FARM = 'en_granja',
  NEAR = 'cerca',
  OTHER_FARM = 'otra_granja',
  FAR = 'fuera',
  UNKNOWN = 'sin_ubicacion',
  FARM_WITHOUT_POINT = 'granja_sin_punto',
}

/** A farm a technician may visit, as the phone keeps it to judge a reading by. */
export interface VisitableFarm {
  id: string
  code: string
  name: string
  region: Region | null
  inOperation: boolean
  underConstruction: boolean
  /** The farm's point (not a person's): null when it has none. */
  site: LatLng | null
  radiusM: number
  inMyRegions: boolean
}

/** The farms of the catalog and the version the server gave it (what the phone keeps to ask again cheaply). */
export interface FarmCatalog {
  version: string
  farms: VisitableFarm[]
}

/** What the database says of the readings it was given. */
export interface VisitFixesOutcome {
  stored: number
  dropped: number
  unknownFarms: number
}
