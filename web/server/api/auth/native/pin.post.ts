import { ChangePinSchema } from '~/features/auth/schemas'
import { isEasyPin } from '~/features/auth/pin'
import { apiError } from '~~/server/utils/api-error'
import { Door, refuseUnlessOk } from '~~/server/utils/access-outcome'
import { changePin } from '~~/server/utils/access-repository'
import { credentialMac, SecretKind } from '~~/server/utils/cedula'
import { noStore } from '~~/server/utils/native-client'
import { parseOrRefuse, requireJson, requireUser } from '~~/server/utils/request'

/**
 * The signed-in person changes her PIN: the current one, and a new one that is not easy to guess. The current PIN is
 * checked as at the door — the same counting, the same lock — so this is no way to guess it. It needs a session and
 * asks for no permission (the session is resolved for it: `AUTH_SESSION_ROUTES`). The server cannot check the new PIN
 * against her cédula here (it holds only the digest); the database checks the rest.
 */
export default defineEventHandler(async (event) => {
  requireUser(event)
  requireJson(event)
  const { currentPin, newPin } = parseOrRefuse(ChangePinSchema, await readBody(event))
  if (isEasyPin(newPin)) throw apiError('BAD_REQUEST', 'Elige un PIN menos fácil de adivinar.')

  refuseUnlessOk(
    Door.PIN,
    await changePin(event, {
      currentMac: credentialMac(event, SecretKind.PIN, currentPin),
      newMac: credentialMac(event, SecretKind.PIN, newPin),
    }),
  )

  noStore(event)
  setResponseStatus(event, 204)
  return null
})
