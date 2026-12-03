import type { ProjectSchedule } from '~/features/schedule/types'
import { apiError } from '~~/server/utils/api-error'
import { loadProjectSchedule } from '~~/server/utils/reports-repository'
import { requireIdParam } from '~~/server/utils/request'

/**
 * How an obra stands against its schedule: its overall progress and, per milestone, done against expected with
 * where that leaves it — the milestones most behind first — and when the app last read Solarverso. Read from the
 * copy the daily job keeps, so it never waits for Solarverso. The database decides which obra the caller follows:
 * one she does not is answered as one that does not exist.
 */
export default defineEventHandler(async (event): Promise<ProjectSchedule> => {
  event.context.requirePermission('schedule:read')

  const schedule = await loadProjectSchedule(event, requireIdParam(event))
  if (!schedule) throw apiError('NOT_FOUND', 'No encontramos esta obra.')
  return schedule
})
