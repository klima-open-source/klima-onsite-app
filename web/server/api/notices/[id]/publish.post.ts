import type { NoticePublication } from '~/features/notices/types'
import { requireIdParam, requireUser } from '~~/server/utils/request'
import { publishNotice } from '~~/server/utils/send-notice'

/** «Reintentar»: posts a notice to the chosen projects' threads that do not have it yet. */
export default defineEventHandler(async (event): Promise<NoticePublication> => {
  event.context.requirePermission('notices:send')

  return publishNotice(event, requireIdParam(event), requireUser(event).id)
})
