import { ChangeRoleSchema } from '~/features/people/schemas'
import { changePersonRole } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireIdParam, requireJson } from '~~/server/utils/request'

/** Corrects the role of a person who has not activated yet (the office only, with the reach of moving people). */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('people:move')

  requireJson(event)
  const personId = requireIdParam(event)
  const { role } = parseOrRefuse(ChangeRoleSchema, await readBody(event))
  await changePersonRole(event, personId, role)

  setResponseStatus(event, 204)
  return null
})
