import { PhotosPageQuerySchema } from '~/features/fotograma/schemas'
import { listFrames } from '~~/server/utils/photos-repository'
import { parseOrRefuse, requireIdParam } from '~~/server/utils/request'

/** The frames of a point, oldest first, a page at a time. The photos are read apart. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('photos:watch')

  return listFrames(event, requireIdParam(event), parseOrRefuse(PhotosPageQuerySchema, getQuery(event)))
})
