import { erasePerson } from '~~/server/utils/people-repository'
import { requireIdParam } from '~~/server/utils/request'

/**
 * Erases a person's record (the office only): her name, company, cédula and PIN and key go, she is retired and her phone
 * keeps no role. What she wrote — reports, photos, visit records — stays under the name it was signed with, and so does
 * the audit of what was done to her record. It ends a request to delete her account.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('people:erase')

  await erasePerson(event, requireIdParam(event))

  setResponseStatus(event, 204)
  return null
})
