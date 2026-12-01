import { LeaderRegionsSchema } from '~/features/assignments/schemas'
import { setLeaderRegions } from '~~/server/utils/assignments-repository'
import { parseOrRefuse, requireIdParam } from '~~/server/utils/request'

/** Replaces the regions a regional leader follows; an empty list leaves none. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('assignments:manage')

  const userId = requireIdParam(event)
  const { regions } = parseOrRefuse(LeaderRegionsSchema, await readBody(event))
  await setLeaderRegions(event, userId, regions)

  setResponseStatus(event, 204)
  return null
})
