/** What «Foto del día» allows. The database holds the same limits (`20261203020000_photo_of_the_day`). */
export const PHOTO_POINT_NAME_MAX = 40
export const PHOTO_POINT_HINT_MAX = 80
/** Frames and points listed per request. */
export const PHOTOS_PAGE_SIZE = 100

/** This app's own routes for «Foto del día». Shared by the phone, the page and the server. */
export enum PhotosEndpoint {
  TODAY = '/api/photo-points/today',
  POINTS = '/api/photo-points',
}

/** The fields of the multipart requests, as the server reads them and the phone writes them. */
export enum PhotoPointField {
  ID = 'id',
  PROJECT_ID = 'projectId',
  NAME = 'name',
  HINT = 'hint',
  FILE = 'file',
}

export enum PhotoFrameField {
  ID = 'id',
  FRAMING = 'framing',
  CAPTURED_AT = 'capturedAt',
  CLIENT_NOW = 'clientNow',
  /** The resident asked to make this frame the point's reference photo. */
  USE_AS_REFERENCE = 'useAsReference',
  FILE = 'file',
}

/**
 * Why the server refused a frame or a point for good, as `payload.reason` of its answer. The phone tells each in
 * plain words, and keeps the photo until the person lets it go.
 */
export enum PhotoRefusal {
  /** The point was retired. */
  POINT_RETIRED = 'point_retired',
  /** The person is no longer on the obra, or never was. */
  NOT_ALLOWED = 'not_allowed',
  /** The point is not there for her. */
  NOT_FOUND = 'not_found',
  /** Older than the server keeps. */
  TOO_OLD = 'too_old',
  /** The phone's clock says a time that has not come. */
  TIME_FUTURE = 'time_future',
  /** The file is not a photo the server can read, or was not stored. */
  INVALID_PHOTO = 'invalid_photo',
}

export function photoPointPath(pointId: string): string {
  return `${PhotosEndpoint.POINTS}/${encodeURIComponent(pointId)}`
}

export function photoPointFramesPath(pointId: string): string {
  return `${photoPointPath(pointId)}/frames`
}

/** The photo of one frame, served rewritten without metadata and kept by the browser (a frame's photo never changes). */
export function photoFrameImagePath(frameId: string): string {
  return `/api/photo-frames/${encodeURIComponent(frameId)}/image`
}

/** «Publicar de nuevo»: the admin reopens a frame that was set aside. */
export function photoFrameRepublishPath(frameId: string): string {
  return `/api/photo-frames/${encodeURIComponent(frameId)}/republish`
}

export function photoPointReferencePath(pointId: string): string {
  return `${photoPointPath(pointId)}/reference`
}

