import { listTodayPoints } from '~~/server/utils/photos-repository'

/**
 * What «Foto del día» asks of the caller today: the active points of her own obra, and which already have a frame
 * today. The obra comes from her assignment, never from the request.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('photos:read')

  return listTodayPoints(event)
})
