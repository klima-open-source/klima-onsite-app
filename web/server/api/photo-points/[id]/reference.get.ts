import { PHOTO_MIME } from '~/features/reports/media'
import { apiError } from '~~/server/utils/api-error'
import { downloadPhoto, findReferencePath } from '~~/server/utils/photos-repository'
import { requireIdParam } from '~~/server/utils/request'

/**
 * A point's reference photo, for the ghost over the camera. Read with the caller's own session, twice over: the
 * point only shows to people of its obra and the office, and Storage hands the file to the same people. Never a
 * public link, and always served as a JPEG without metadata. The phone keeps it on its own disk (`reference-cache.ts`).
 */
export default defineEventHandler(async (event): Promise<Blob> => {
  event.context.requirePermission('photos:read')

  const path = await findReferencePath(event, requireIdParam(event))
  if (!path) throw apiError('NOT_FOUND', 'No encontramos este punto de foto.')

  const photo = await downloadPhoto(event, path)
  setResponseHeader(event, 'content-type', PHOTO_MIME)
  setResponseHeader(event, 'cache-control', 'private, no-store')
  setResponseHeader(event, 'x-content-type-options', 'nosniff')
  return photo
})
