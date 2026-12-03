import { newActivationKey } from '~~/server/utils/activation-key'
import { credentialMac, SecretKind } from '~~/server/utils/cedula'
import { noStore } from '~~/server/utils/native-client'
import { requirePepperCanary } from '~~/server/utils/pepper-canary'
import { resetAccess } from '~~/server/utils/people-repository'
import { requireIdParam } from '~~/server/utils/request'

/**
 * Gives a person back her way in: her PIN and any key outstanding stop working, the phone she was bound to loses its
 * role at once, every count of failures against her is cleared, and a new one-time key is answered, ONCE, to hand over
 * in person (the server makes it; the database only ever sees its digest). It works for a registered person who never
 * activated — it gives her the first key — and for one whose PIN was closed by ten failures. The same reach as
 * retiring: the office anyone, a resident her own project's storekeepers. Never kept, logged or cached.
 */
export default defineEventHandler(async (event): Promise<{ activationKey: string }> => {
  event.context.requirePermission('people:reset')

  const personId = requireIdParam(event)
  await requirePepperCanary(event)
  const activationKey = newActivationKey()
  await resetAccess(event, personId, credentialMac(event, SecretKind.KEY, activationKey))

  noStore(event)
  return { activationKey }
})
