/** What «Foto del día» allows. The database holds the same limits (`20261203010000_photo_of_the_day`). */
export const MAX_ACTIVE_PHOTO_POINTS = 3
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
  FILE = 'file',
}

export function photoPointPath(pointId: string): string {
  return `${PhotosEndpoint.POINTS}/${encodeURIComponent(pointId)}`
}

export function photoPointFramesPath(pointId: string): string {
  return `${photoPointPath(pointId)}/frames`
}

export function photoPointReferencePath(pointId: string): string {
  return `${photoPointPath(pointId)}/reference`
}

/** The photo of one frame. */
export function photoFrameImagePath(frameId: string): string {
  return `/api/photo-frames/${encodeURIComponent(frameId)}/image`
}
