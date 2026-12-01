import type { ManagedProject, Page } from '~/features/assignments/types'
import { PageQuerySchema } from '~/features/assignments/schemas'
import { listManagedProjects } from '~~/server/utils/assignments-repository'
import { parseOrRefuse } from '~~/server/utils/request'

/** The active projects with their region and who works there; those without a region come first. */
export default defineEventHandler(async (event): Promise<Page<ManagedProject>> => {
  event.context.requirePermission('assignments:manage')

  const { page } = parseOrRefuse(PageQuerySchema, getQuery(event))

  return listManagedProjects(event, page)
})
