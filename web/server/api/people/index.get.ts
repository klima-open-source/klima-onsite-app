import type { Page } from '~/features/assignments/types'
import type { RegisteredPerson } from '~/features/people/types'
import { PeopleQuerySchema } from '~/features/people/schemas'
import { listPeople } from '~~/server/utils/people-repository'
import { parseOrRefuse } from '~~/server/utils/request'

/**
 * The people of the caller's project — the office's, everyone — each with where her access stands, the last thing
 * worth reading and what the caller may do with her (reset, retire, reinstate, move: the database decides). Asked with
 * `people:retire`, which is what the list is for; the database decides which people the caller sees.
 */
export default defineEventHandler(async (event): Promise<Page<RegisteredPerson>> => {
  event.context.requirePermission('people:retire')

  const { page, ...filter } = parseOrRefuse(PeopleQuerySchema, getQuery(event))

  return listPeople(event, page, filter)
})
