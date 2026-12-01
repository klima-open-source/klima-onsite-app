import { acknowledgeNotice } from '~~/server/utils/notices-repository'
import { requireIdParam } from '~~/server/utils/request'

/** «Entendido» on a notice sent to the caller. Sending it again changes nothing. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('notices:read')

  await acknowledgeNotice(event, requireIdParam(event))

  setResponseStatus(event, 204)
  return null
})
