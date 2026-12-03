import { PHOTO_MIME } from '~/features/reports/media'
import { apiError } from '~~/server/utils/api-error'
import { downloadPhoto, findFramePath } from '~~/server/utils/photos-repository'
import { requireIdParam } from '~~/server/utils/request'

/** A frame's photo, for the fotograma. Read with the caller's own session, as a report's files are. */
export default defineEventHandler(async (event): Promise<Blob> => {
  event.context.requirePermission('photos:watch')

  const path = await findFramePath(event, requireIdParam(event))
  if (!path) throw apiError('NOT_FOUND', 'No encontramos esta foto.')

  const photo = await downloadPhoto(event, path)
  setResponseHeader(event, 'content-type', PHOTO_MIME)
  setResponseHeader(event, 'cache-control', 'private, no-store')
  setResponseHeader(event, 'x-content-type-options', 'nosniff')
  return photo
})
