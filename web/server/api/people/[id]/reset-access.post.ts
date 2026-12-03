import { noStore } from '~~/server/utils/native-client'
import { resetAccess } from '~~/server/utils/people-repository'
import { requireIdParam } from '~~/server/utils/request'

/**
 * Gives a person back her way in: her PIN and any key outstanding stop working, the phone she was bound to loses its
 * role at once, and a new one-time key is answered, ONCE, to hand over in person. The same reach as retiring: the
 * office anyone, a resident her own project's storekeepers. Never kept, logged or cached.
 */
export default defineEventHandler(async (event): Promise<{ activationKey: string }> => {
  event.context.requirePermission('people:reset')

  const activationKey = await resetAccess(event, requireIdParam(event))

  noStore(event)
  return { activationKey }
})
