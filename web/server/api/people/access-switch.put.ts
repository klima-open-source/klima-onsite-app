import { AccessSwitchSchema } from '~/features/people/schemas'
import { setAccessEnabled } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

/**
 * Opens or closes the way in for everyone. Closed until the office opens it, and while it is closed nobody activates
 * or enters. Every change is kept, with who made it.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('people:settings')

  requireJson(event)
  const { enabled } = parseOrRefuse(AccessSwitchSchema, await readBody(event))
  await setAccessEnabled(event, enabled)

  setResponseStatus(event, 204)
  return null
})
