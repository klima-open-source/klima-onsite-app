import type { NoticeAudience } from '~/features/notices/types'
import { isIdleOperatingFarm } from '~/features/reports/board'
import { loadNoticeAudience } from '~~/server/utils/notices-repository'
import { operatingFarmIdsOrNone } from '~~/server/utils/operating-farms'

/**
 * The projects a notice can go to, with the residents each would reach: what
 * the office picks from, and counts before confirming the send. A farm that
 * already operates and has no residents is not on offer: nobody would read it.
 */
export default defineEventHandler(async (event): Promise<NoticeAudience[]> => {
  event.context.requirePermission('notices:send')

  const [audience, operating] = await Promise.all([
    loadNoticeAudience(event),
    operatingFarmIdsOrNone(event),
  ])

  return audience.filter(
    (project) => !isIdleOperatingFarm(operating.has(project.projectId), project.residentIds.length, 0),
  )
})
