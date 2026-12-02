import { reinstatePerson } from '~~/server/utils/people-repository'
import { requireIdParam } from '~~/server/utils/request'

/** Gives a retired person her role back: the office only. Her project does not come back; the office assigns it. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('people:reinstate')

  await reinstatePerson(event, requireIdParam(event))

  setResponseStatus(event, 204)
  return null
})
