import type { Project } from '~/features/reports/types'
import { reasonsClosedBy, reportTypeOf } from '~/features/reports/checklist'
import { listAssignedProjects } from '~~/server/utils/reports-repository'
import { requireUser } from '~~/server/utils/request'

/**
 * The projects the signed-in person is assigned to, with the open blockers
 * their report may close (an SST's pending items are not a resident's to
 * close, and a store report closes none). Straight from the database: a
 * resident must be able to start a report whether Solarverso answers or not.
 */
export default defineEventHandler(async (event): Promise<Project[]> => {
  event.context.requirePermission('projects:read')

  const user = requireUser(event)
  return listAssignedProjects(event, user.id, reasonsClosedBy(reportTypeOf(user.role)))
})
