import type { NativeSessionResponse } from '~/features/auth/types'
import { ActivateSchema } from '~/features/auth/schemas'
import { Door } from '~~/server/utils/access-outcome'
import { activateAccount, precheckActivation } from '~~/server/utils/access-repository'
import { cedulaDigest, refuseEasyPin } from '~~/server/utils/cedula'
import { enterWithCedula } from '~~/server/utils/native-entry'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

/**
 * The first entry of a registered person: her cédula, the one-time key she was handed and a PIN of her own. Open to
 * the internet, so nothing is trusted and the order is fixed (`native-entry.ts`): the PIN is refused here if it is easy
 * to guess (before anything is counted against the key), the key is pre-checked by a function that binds nothing,
 * and only then is the account of the phone made and the database asked again. Every failure of the credential
 * is the same 401.
 */
export default defineEventHandler(async (event): Promise<NativeSessionResponse> => {
  requireJson(event)
  const body = parseOrRefuse(ActivateSchema, await readBody(event))
  const { digest } = cedulaDigest(event, body.cedula)
  refuseEasyPin(body.cedula, body.pin)

  return enterWithCedula(event, {
    door: Door.KEY,
    captchaToken: body.captchaToken,
    precheck: () => precheckActivation(event, digest, body.key, body.consentVersion),
    bind: (accessToken) =>
      activateAccount(event, accessToken, {
        digest,
        key: body.key,
        pin: body.pin,
        consentVersion: body.consentVersion,
      }),
  })
})
