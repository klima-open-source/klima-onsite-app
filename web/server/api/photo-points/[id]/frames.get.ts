import { FramesPageQuerySchema } from '~/features/fotograma/schemas'
import { listFrames } from '~~/server/utils/photos-repository'
import { parseOrRefuse, requireIdParam } from '~~/server/utils/request'

/**
 * The frames of a point, oldest first, a page at a time: `after` is the cursor the page before gave as `next`, never
 * a count (what a page shows and what it read can differ). The photos are read apart, by `imageUrl`.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('photos:watch')

  return listFrames(event, requireIdParam(event), parseOrRefuse(FramesPageQuerySchema, getQuery(event)))
})
