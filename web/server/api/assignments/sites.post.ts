import { SiteProjectsSchema } from '~/features/assignments/schemas'
import { setSiteGroup } from '~~/server/utils/assignments-repository'
import { parseOrRefuse } from '~~/server/utils/request'

/**
 * Puts these projects on one terrain of their own; one alone is separated from
 * its terrain. The database lets only an admin, and joins only running
 * projects that are not tests.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('assignments:manage')

  const { projectIds } = parseOrRefuse(SiteProjectsSchema, await readBody(event))
  await setSiteGroup(event, projectIds)

  setResponseStatus(event, 204)
  return null
})
