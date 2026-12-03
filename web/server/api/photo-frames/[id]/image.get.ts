import { PHOTO_MIME } from '~/features/reports/media'
import { apiError } from '~~/server/utils/api-error'
import { downloadPhoto, findFramePath } from '~~/server/utils/photos-repository'
import { requireIdParam } from '~~/server/utils/request'

/**
 * A frame's photo, for the fotograma: read with the caller's own session and always rewritten without metadata —
 * whatever is stored, what the player draws carries none, as what the API and Discord get. The photo of an id never
 * changes, so the browser keeps it (private to the person): the player loads each frame once.
 */
export default defineEventHandler(async (event): Promise<Blob> => {
  event.context.requirePermission('photos:watch')

  const path = await findFramePath(event, requireIdParam(event))
  if (!path) throw apiError('NOT_FOUND', 'No encontramos esta foto.')

  const photo = await downloadPhoto(event, path)
  setResponseHeader(event, 'content-type', PHOTO_MIME)
  setResponseHeader(event, 'cache-control', 'private, max-age=31536000, immutable')
  setResponseHeader(event, 'x-content-type-options', 'nosniff')
  return photo
})
