import { PhotoPointEditSchema } from '~/features/fotograma/schemas'
import { editPoint } from '~~/server/utils/photos-repository'
import { parseOrRefuse, requireIdParam } from '~~/server/utils/request'

/** Renames a photo point, changes its hint or retires it: the admin's. A retired point keeps its frames. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('photos:manage')

  await editPoint(event, requireIdParam(event), parseOrRefuse(PhotoPointEditSchema, await readBody(event)))

  setResponseStatus(event, 204)
  return null
})
