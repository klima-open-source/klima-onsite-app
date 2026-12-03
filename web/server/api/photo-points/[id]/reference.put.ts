import { PhotoReferenceChangeSchema } from '~/features/fotograma/schemas'
import { setReference } from '~~/server/utils/photos-repository'
import { parseOrRefuse, requireIdParam } from '~~/server/utils/request'

/** «Usar esta como referencia»: a frame of the point becomes its reference photo. The obra's resident or an admin. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('photos:create')

  const { frameId } = parseOrRefuse(PhotoReferenceChangeSchema, await readBody(event))
  await setReference(event, requireIdParam(event), frameId)

  setResponseStatus(event, 204)
  return null
})
