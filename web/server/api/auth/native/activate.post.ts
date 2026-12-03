import type { NativeEntryResponse } from '~/features/auth/types'
import { normalizeActivationKey } from '~/features/auth/activation-key'
import { ActivateSchema } from '~/features/auth/schemas'
import { Door } from '~~/server/utils/access-outcome'
import { activateAccount } from '~~/server/utils/access-repository'
import { cedulaDigest, credentialMac, refuseEasyPin, SecretKind } from '~~/server/utils/cedula'
import { enterAsDevice } from '~~/server/utils/native-entry'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

/**
 * The first entry of a registered person: her cédula, the one-time key she was handed and a PIN of her own, from the
 * session of the DEVICE account the phone got from `/device` (`AUTH_SESSION_ROUTES`: the session is resolved for it).
 * Nothing is trusted and nothing but a digest reaches the database: the cédula, the key and the PIN go in as the
 * server's HMACs. The PIN is refused here if it is easy to guess, before anything is counted. The database counts
 * every failure against the device and against the cédula; every failure of the credential is the same 401. The
 * account the phone already holds becomes hers: no new session is made, and none is answered.
 */
export default defineEventHandler(async (event): Promise<NativeEntryResponse> => {
  requireJson(event)
  const body = parseOrRefuse(ActivateSchema, await readBody(event))
  const { digest } = cedulaDigest(event, body.cedula)
  refuseEasyPin(body.cedula, body.pin)

  return enterAsDevice(event, Door.KEY, () =>
    activateAccount(event, {
      digest,
      // A key that is not even eight digits still goes to the database as what it is: it can match nothing, and it counts.
      keyMac: credentialMac(event, SecretKind.KEY, normalizeActivationKey(body.key) ?? body.key),
      pinMac: credentialMac(event, SecretKind.PIN, body.pin),
      consentVersion: body.consentVersion,
    }),
  )
})
