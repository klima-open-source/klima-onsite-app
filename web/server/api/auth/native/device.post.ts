import type { NativeSessionResponse } from '~/features/auth/types'
import { DeviceSchema } from '~/features/auth/schemas'
import { AccountStatus } from '~/features/people/types'
import { createDeviceAccount } from '~~/server/utils/device-account'
import { nativeClientConfig, noStore } from '~~/server/utils/native-client'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

/**
 * The account of a phone: an anonymous account with no role, which can do nothing, made BEFORE the phone tries to enter
 * so that every failed attempt is counted against that device. Open to the internet and cheap for the server, but each
 * one is a user of the project: what bounds them is Supabase's own limit on anonymous sign-ins (the owner sets it) and,
 * if the project turns it on, the CAPTCHA, which is passed through and required only when `deviceCaptchaRequired` is a
 * literal `true`. The same session shape as the native login; nothing of the phone is forwarded to the auth API.
 */
export default defineEventHandler(async (event): Promise<NativeSessionResponse> => {
  requireJson(event)
  const { captchaToken } = parseOrRefuse(DeviceSchema, (await readBody(event)) ?? {})

  const { user, session } = await createDeviceAccount(event, captchaToken)
  noStore(event)
  return {
    user,
    session,
    // A new account has claimed no one: no need to ask the database.
    client: nativeClientConfig(event, user, AccountStatus.UNCLAIMED),
  }
})
