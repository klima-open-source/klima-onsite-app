import { reinstatePerson } from '~~/server/utils/people-repository'
import { requireIdParam } from '~~/server/utils/request'

/** Gives a retired person her role back: the office only. A person who was active gets her project back with it (and a phone that is hers again); one who never activated needs a new key. The assignments of a linked email account are not brought back: the office assigns them again. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('people:reinstate')

  await reinstatePerson(event, requireIdParam(event))

  setResponseStatus(event, 204)
  return null
})
