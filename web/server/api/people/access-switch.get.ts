import type { AccessSwitch } from '~/features/people/types'
import { loadAccessSwitch } from '~~/server/utils/people-repository'

/** Whether the way in with cédula and PIN is open: the office. (Who changed it last is in `access_settings_log`.) */
export default defineEventHandler(async (event): Promise<AccessSwitch> => {
  event.context.requirePermission('people:settings')

  return loadAccessSwitch(event)
})
