import { NewPhotoPointSchema } from '~/features/fotograma/schemas'
import { PhotoPointField } from '~/features/fotograma/rules'
import { createPoint } from '~~/server/utils/photos-repository'
import { readPhotoUpload } from '~~/server/utils/photo-upload'
import { parseOrRefuse } from '~~/server/utils/request'

/**
 * Creates a photo point of an obra, with its reference photo: the obra's resident (or an admin). The same request
 * sent again is the same point. The database refuses a fourth active point and a name already taken.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('photos:create')

  const upload = await readPhotoUpload(event, PhotoPointField.FILE)
  const point = parseOrRefuse(NewPhotoPointSchema, {
    id: upload.text(PhotoPointField.ID),
    projectId: upload.text(PhotoPointField.PROJECT_ID),
    name: upload.text(PhotoPointField.NAME),
    hint: upload.text(PhotoPointField.HINT) ?? null,
  })

  await createPoint(event, point, upload.photo)

  setResponseStatus(event, 204)
  return null
})
