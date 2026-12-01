import type { Region } from '~/features/assignments/types'
import type { LatLng, MediaKind } from '~/features/reports/types'
import type { VisitPoint } from '~/features/visits/points'

/**
 * Why a visit ended: the technician closed it; opening another closed it; or it closed itself after
 * 12 hours. The last two are upper bounds, not a time anyone said (the database's `om_close_reason`).
 */
export enum VisitCloseReason {
  TECHNICIAN = 'tecnico',
  NEXT_VISIT = 'siguiente_visita',
  AUTOMATIC = 'automatico',
}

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

/** A file of the visit, with what it says if it is a voice note and heard, and where it was posted. */
export interface VisitMediaItem {
  id: string
  kind: MediaKind
  storagePath: string
  mime: string
  /** What the server measured of the exact bytes it stored (a photo: after its metadata was stripped). */
  contentSha256: string
  byteSize: number
  durationS: number | null
  capturedAt: string
  /** When the server received it, by its own clock: what is compared with the server's other times. */
  receivedAt: string
  /** Empty when nothing in it is speech; null when it was never transcribed. */
  transcript: string | null
  /** When the transcript was saved; null with none. */
  transcriptSavedAt: string | null
  /** The Discord message that carries it; null while it has not gone out. */
  postedMessageId: string | null
}

/** One review of the report, as the database kept it; `extraction` is null when it failed. */
export interface VisitReviewRecord {
  id: string
  createdAt: string
  failed: boolean
  extraction: Record<string, unknown> | null
  covered: VisitPoint[]
  removedItems: number
  reportedTheft: boolean
}

/** Everything the server reads of a visit to review it and, later, to post it. */
export interface VisitForReview {
  visit: { id: string; projectId: string; openedAt: string; technicianName: string }
  closing: { closedAt: string; reason: VisitCloseReason } | null
  farm: { id: string; code: string; name: string; discordThreadId: string | null }
  /** The last review, failed or not; and the last that did not fail. */
  review: VisitReviewRecord | null
  goodReview: VisitReviewRecord | null
  /**
   * What was typed, last; null when nothing was or it was cleared. `writtenAt` is the phone's
   * (corrected) time; `receivedAt` the server's, which is the one to compare with a review's.
   */
  text: { id: string; body: string; writtenAt: string; receivedAt: string } | null
  /**
   * When the server last received ANY text of the visit, a clearing included (`text` is null then):
   * the server's clock, to tell that something reached it after a review. Null with no text ever.
   */
  textsReceivedAt: string | null
  media: VisitMediaItem[]
  postedMessageId: string | null
}
