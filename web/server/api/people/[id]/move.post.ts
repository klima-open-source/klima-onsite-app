import { MoveSchema } from '~/features/people/schemas'
import { movePerson } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireIdParam, requireJson } from '~~/server/utils/request'

/** Moves a person to another project: the office only. Her phone, if she has one, goes with her. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('people:move')

  requireJson(event)
  const personId = requireIdParam(event)
  const { projectId } = parseOrRefuse(MoveSchema, await readBody(event))
  await movePerson(event, personId, projectId)

  setResponseStatus(event, 204)
  return null
})
