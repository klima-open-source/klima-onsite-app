import type { Page } from '~/features/assignments/types'
import type { PersonOfProject } from '~/features/people/types'
import { PageQuerySchema } from '~/features/assignments/schemas'
import { listPeople } from '~~/server/utils/people-repository'
import { parseOrRefuse } from '~~/server/utils/request'

/**
 * The people of the caller's project — the office's, everyone — so that whoever may retire one has her id. Asked
 * with `people:retire`, which is what the list is for; the database decides which people the caller sees.
 */
export default defineEventHandler(async (event): Promise<Page<PersonOfProject>> => {
  event.context.requirePermission('people:retire')

  const { page } = parseOrRefuse(PageQuerySchema, getQuery(event))

  return listPeople(event, page)
})
