import type { NativeSessionResponse } from '~/features/auth/types'
import { CedulaLoginSchema } from '~/features/auth/schemas'
import { Door } from '~~/server/utils/access-outcome'
import { precheckSignIn, signInWithCedula } from '~~/server/utils/access-repository'
import { cedulaDigest } from '~~/server/utils/cedula'
import { enterWithCedula } from '~~/server/utils/native-entry'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

/**
 * A person with a PIN enters on a new phone, or after a reinstall: cédula and PIN. Open to the internet, with the same
 * order as the first entry (`native-entry.ts`): pre-check that binds nothing, then the account of the phone, then the
 * database asked again, which moves her binding here and takes the role from the phone she had. A retired person, a
 * wrong PIN and an unknown cédula are the same 401; three failures lock her (a 429 with the seconds to wait).
 */
export default defineEventHandler(async (event): Promise<NativeSessionResponse> => {
  requireJson(event)
  const body = parseOrRefuse(CedulaLoginSchema, await readBody(event))
  const { digest } = cedulaDigest(event, body.cedula)
  const consentVersion = body.consentVersion ?? null

  return enterWithCedula(event, {
    door: Door.PIN,
    captchaToken: body.captchaToken,
    precheck: () => precheckSignIn(event, digest, body.pin, consentVersion),
    bind: (accessToken) =>
      signInWithCedula(event, accessToken, { digest, pin: body.pin, consentVersion }),
  })
})
