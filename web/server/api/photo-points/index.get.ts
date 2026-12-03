import { PhotosPageQuerySchema } from '~/features/fotograma/schemas'
import { listPoints } from '~~/server/utils/photos-repository'
import { parseOrRefuse } from '~~/server/utils/request'

/** The photo points of the obras the caller follows, active and retired, a page at a time. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('photos:watch')

  return listPoints(event, parseOrRefuse(PhotosPageQuerySchema, getQuery(event)))
})
