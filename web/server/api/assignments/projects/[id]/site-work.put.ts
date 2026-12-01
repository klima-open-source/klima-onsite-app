import { KeepsSiteWorkSchema } from '~/features/assignments/schemas'
import { setKeepsSiteWork } from '~~/server/utils/assignments-repository'
import { parseOrRefuse, requireIdParam } from '~~/server/utils/request'

/**
 * «Sigue en obra»: keeps the project of the route in works whatever Solarverso
 * says — offered for choosing, its people reminded — or lets it go. The
 * database lets only an admin.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('assignments:manage')

  const projectId = requireIdParam(event)
  const { keepsSiteWork } = parseOrRefuse(KeepsSiteWorkSchema, await readBody(event))
  await setKeepsSiteWork(event, projectId, keepsSiteWork)

  setResponseStatus(event, 204)
  return null
})
