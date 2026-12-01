import type { Project } from '~/features/reports/types'
import { listAssignedProjects } from '~~/server/utils/reports-repository'
import { requireUser } from '~~/server/utils/request'

/**
 * The projects the signed-in person is assigned to, with their open blockers.
 * Straight from the database: a resident must be able to start a report
 * whether Solarverso answers or not.
 */
export default defineEventHandler(async (event): Promise<Project[]> => {
  event.context.requirePermission('projects:read')

  return listAssignedProjects(event, requireUser(event).id)
})
