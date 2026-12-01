import type { AssignablePerson, Page } from '~/features/assignments/types'
import { PageQuerySchema } from '~/features/assignments/schemas'
import { listAssignablePeople } from '~~/server/utils/assignments-repository'
import { parseOrRefuse } from '~~/server/utils/request'

/** Residents and regional leaders with the project each has; whoever has none comes first. */
export default defineEventHandler(async (event): Promise<Page<AssignablePerson>> => {
  event.context.requirePermission('assignments:manage')

  const { page } = parseOrRefuse(PageQuerySchema, getQuery(event))

  return listAssignablePeople(event, page)
})
