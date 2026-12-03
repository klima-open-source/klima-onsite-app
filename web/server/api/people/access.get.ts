import type { AccessSwitch } from '~/features/people/types'
import { loadAccessSwitch } from '~~/server/utils/people-repository'

/** Whether the way in with cédula and PIN is open, and who changed it last: the office. */
export default defineEventHandler(async (event): Promise<AccessSwitch> => {
  event.context.requirePermission('people:settings')

  return loadAccessSwitch(event)
})
