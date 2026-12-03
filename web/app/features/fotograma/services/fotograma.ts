import type { Page } from '~/features/assignments/types'
import type { PhotoPointEdit } from '~/features/fotograma/schemas'
import type { FramePage, PhotoPoint } from '~/features/fotograma/types'
import { BaseService } from '~/core/service'
import {
  photoFrameRepublishPath,
  photoPointFramesPath,
  photoPointPath,
  photoPointReferencePath,
  PHOTOS_PAGE_SIZE,
  PhotosEndpoint,
} from '~/features/fotograma/rules'

/** Reads the points and frames of «Foto del día» for the office and the resident. Same-origin, with the session cookie. */
export class FotogramaService extends BaseService {
  // Empty base URL: these routes are served by this app, so requests stay relative.
  constructor() {
    super('', '')
  }

  /** One page of the points of the obras the caller follows. */
  listPoints(offset: number) {
    return this.api<Page<PhotoPoint>>(PhotosEndpoint.POINTS, {
      query: { limit: PHOTOS_PAGE_SIZE, offset },
    })
  }

  /** One page of a point's frames, oldest first, after the cursor the page before gave (none for the first). */
  listFrames(pointId: string, after: string | null) {
    return this.api<FramePage>(photoPointFramesPath(pointId), {
      query: after === null ? { limit: PHOTOS_PAGE_SIZE } : { limit: PHOTOS_PAGE_SIZE, after },
    })
  }

  /** «Publicar de nuevo»: the admin reopens a frame that was set aside, and it is posted now. */
  republish(frameId: string) {
    return this.api<unknown>(photoFrameRepublishPath(frameId), { method: 'POST' })
  }

  /** «Usar esta como referencia»: the resident of the obra or an admin. */
  useAsReference(pointId: string, frameId: string) {
    return this.api<unknown>(photoPointReferencePath(pointId), { method: 'PUT', body: { frameId } })
  }

  /** Renames a point, changes its hint, retires it or brings it back: the admin's. */
  editPoint(pointId: string, edit: PhotoPointEdit) {
    return this.api<unknown>(photoPointPath(pointId), { method: 'PUT', body: edit })
  }
}
