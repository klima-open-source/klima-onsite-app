import type { NativeEntryResponse } from '~/features/auth/types'
import { CedulaLoginSchema } from '~/features/auth/schemas'
import { Door } from '~~/server/utils/access-outcome'
import { signInWithCedula } from '~~/server/utils/access-repository'
import { cedulaDigest, credentialMac, SecretKind } from '~~/server/utils/cedula'
import { enterAsDevice } from '~~/server/utils/native-entry'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

/**
 * A person with a PIN enters on a new phone, or after a reinstall: cédula and PIN, from the session of the device account
 * the phone got from `/device`. The database moves her binding to that account — the phone she had loses her role — after
 * counting every failure against the device and against the cédula: three failures lock the device on a ladder, ten in
 * all close her PIN until a resident or the office resets her (a 403 «pide que te lo restablezcan»). A retired person, a
 * wrong PIN and an unknown cédula are the same 401.
 */
export default defineEventHandler(async (event): Promise<NativeEntryResponse> => {
  requireJson(event)
  const body = parseOrRefuse(CedulaLoginSchema, await readBody(event))
  const { digest } = cedulaDigest(event, body.cedula)

  return enterAsDevice(event, Door.PIN, () =>
    signInWithCedula(event, {
      digest,
      pinMac: credentialMac(event, SecretKind.PIN, body.pin),
      consentVersion: body.consentVersion ?? null,
    }),
  )
})
