import type { NoticeAudience } from '~/features/notices/types'
import { loadNoticeAudience } from '~~/server/utils/notices-repository'

/**
 * The projects a notice can go to, with the residents each would reach: what
 * the office picks from, and counts before confirming the send.
 */
export default defineEventHandler(async (event): Promise<NoticeAudience[]> => {
  event.context.requirePermission('notices:send')

  return loadNoticeAudience(event)
})
