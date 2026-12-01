import { AssignedProjectSchema } from '~/features/assignments/schemas'
import { assignProject } from '~~/server/utils/assignments-repository'
import { parseOrRefuse, requireIdParam } from '~~/server/utils/request'

/** Gives the person their project, ending the one they had; null leaves them without one. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('assignments:manage')

  const userId = requireIdParam(event)
  const { projectId } = parseOrRefuse(AssignedProjectSchema, await readBody(event))
  await assignProject(event, userId, projectId)

  setResponseStatus(event, 204)
  return null
})
