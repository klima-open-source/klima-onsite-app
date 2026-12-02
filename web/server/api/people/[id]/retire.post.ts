import { retirePerson } from '~~/server/utils/people-repository'
import { requireIdParam } from '~~/server/utils/request'

/** Ends a person's role and her place on the project. A resident may only her own project's storekeepers. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('people:retire')

  await retirePerson(event, requireIdParam(event))

  setResponseStatus(event, 204)
  return null
})
