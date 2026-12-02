import type { NativeSessionResponse } from '~/features/auth/types'
import { logger } from '~/core/logger'
import { DeviceSchema } from '~/features/auth/schemas'
import { AccountStatus } from '~/features/people/types'
import { apiError } from '~~/server/utils/api-error'
import { signUpAnonymous } from '~~/server/utils/auth-api'
import {
  MESSAGE_FEATURE_OFF,
  MESSAGE_SERVER_UNREACHABLE,
  nativeClientConfig,
  noStore,
} from '~~/server/utils/native-client'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

const MESSAGE_CAPTCHA_REQUIRED = 'Falta la verificación de seguridad.'

/**
 * The account of a phone that has not said who it is: an anonymous Supabase account with no role, which can do
 * nothing until a person is approved for it. The same session the native login answers, tokens in the body.
 *
 * It is open to the internet, so it is off unless `deviceAccountsEnabled` is a literal `true` (and answers as if the
 * route did not exist), and it refuses a request with no CAPTCHA answer unless `deviceCaptchaRequired` is a literal
 * `false`. The answer is only passed through to Supabase, whose own CAPTCHA checks it; there is no rate limit here
 * (the app has none to reuse): Supabase's limits and the WAF rule are what bound it. Whatever Supabase refuses,
 * limits or fails to do is a 503 the phone retries, never a «no permission».
 */
export default defineEventHandler(async (event): Promise<NativeSessionResponse> => {
  const config = useRuntimeConfig(event)
  const enabled: unknown = config.deviceAccountsEnabled
  const captchaRequired: unknown = config.deviceCaptchaRequired
  if (enabled !== true) throw apiError('NOT_FOUND', MESSAGE_FEATURE_OFF)

  requireJson(event)
  const { captchaToken } = parseOrRefuse(DeviceSchema, (await readBody(event)) ?? {})
  if (captchaRequired !== false && !captchaToken) {
    throw apiError('BAD_REQUEST', MESSAGE_CAPTCHA_REQUIRED)
  }

  try {
    const { user, session } = await signUpAnonymous(event, captchaToken)
    noStore(event)
    return {
      user,
      session,
      // A new account has claimed no one: no need to ask the database.
      client: nativeClientConfig(event, user, AccountStatus.UNCLAIMED),
    } satisfies NativeSessionResponse
  } catch (err) {
    logger.error('auth', err)
    throw apiError('NETWORK', MESSAGE_SERVER_UNREACHABLE)
  }
})
