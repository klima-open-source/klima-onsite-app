import { ProjectRegionSchema } from '~/features/assignments/schemas'
import { setProjectRegion } from '~~/server/utils/assignments-repository'
import { parseOrRefuse, requireIdParam } from '~~/server/utils/request'

/** Sets the project's region; null takes it away. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('assignments:manage')

  const projectId = requireIdParam(event)
  const { region } = parseOrRefuse(ProjectRegionSchema, await readBody(event))
  await setProjectRegion(event, projectId, region)

  setResponseStatus(event, 204)
  return null
})
