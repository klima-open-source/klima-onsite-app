import type { NativeSessionResponse } from '~/features/auth/types'
import { logger } from '~/core/logger'
import { DeviceSchema } from '~/features/auth/schemas'
import { AccountStatus } from '~/features/people/types'
import { apiError, tooManyRequestsError, unavailableError } from '~~/server/utils/api-error'
import { readSignUpFailure, signUpAnonymous, SignUpFailure } from '~~/server/utils/auth-api'
import {
  MESSAGE_FEATURE_OFF,
  MESSAGE_SERVER_UNREACHABLE,
  nativeClientConfig,
  noStore,
} from '~~/server/utils/native-client'
import { loadClaimAvailability } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

const MESSAGE_CAPTCHA_REQUIRED = 'Falta la verificación de seguridad.'
const MESSAGE_CAPTCHA_INVALID = 'La verificación de seguridad no es válida. Intenta con una nueva.'
const MESSAGE_RATE_LIMITED = 'Hay muchos teléfonos activándose. Intenta en unos minutos.'
const MESSAGE_CLAIMS_CLOSED = 'Todavía no se reciben solicitudes. Intenta más adelante.'
const MESSAGE_DISABLED = 'La activación de cuentas no está disponible por ahora. Intenta más tarde.'

/**
 * The account of a phone that has not said who it is: an anonymous Supabase account with no role, which can do
 * nothing until a person is approved for it. The same session the native login answers, tokens in the body.
 *
 * It is open to the internet, so it is off unless `deviceAccountsEnabled` is a literal `true` (and answers as if the
 * route did not exist), and it refuses a request with no CAPTCHA answer unless `deviceCaptchaRequired` is a literal
 * `false`. The answer is only passed through to Supabase, whose own CAPTCHA checks it; there is no rate limit here
 * (the app has none to reuse): Supabase's limits and the WAF rule are what bound it. Nothing of the phone (its address
 * included) is forwarded: Supabase counts its own limit by this server's address.
 *
 * What Supabase refuses is told apart, because each has a different next step for the phone: a CAPTCHA that failed
 * is a 400 (solve another, do not retry this), a limit a 429 with the wait, anonymous sign-ins turned off a 503 whose
 * log line names the setting (so the owner can tell it from an outage), and anything else a 503 «sin conexión».
 * Never a 401 or a 403: the phone reads those as «no permission».
 *
 * While the claims are closed no account is made (503, the claim's own words): it would be an orphan, and the
 * phone can ask `GET /api/auth/native/config` first.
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

  // While claims are closed an account could do nothing and would wait for nothing: none is made, and the phone
  // is told so with the same words the claim itself uses.
  let claimsOpen: boolean
  try {
    claimsOpen = (await loadClaimAvailability(event)).claimsOpen
  } catch (err) {
    logger.error('auth', err)
    throw apiError('NETWORK', MESSAGE_SERVER_UNREACHABLE)
  }
  if (!claimsOpen) throw unavailableError(MESSAGE_CLAIMS_CLOSED)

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
    const { kind, retryAfterSeconds } = readSignUpFailure(err)
    switch (kind) {
      case SignUpFailure.CAPTCHA:
        throw apiError('BAD_REQUEST', MESSAGE_CAPTCHA_INVALID)
      case SignUpFailure.RATE_LIMITED:
        if (retryAfterSeconds !== null) {
          setResponseHeader(event, 'retry-after', retryAfterSeconds)
        }
        throw tooManyRequestsError(MESSAGE_RATE_LIMITED, retryAfterSeconds ?? undefined)
      case SignUpFailure.DISABLED:
        logger.error(
          'auth',
          new Error(
            'Supabase refused an anonymous sign-up because anonymous sign-ins are off: turn on «Allow anonymous sign-ins» or set NUXT_DEVICE_ACCOUNTS_ENABLED to false. This is a setting, not an outage.',
          ),
        )
        throw unavailableError(MESSAGE_DISABLED)
      case SignUpFailure.UNAVAILABLE:
        throw apiError('NETWORK', MESSAGE_SERVER_UNREACHABLE)
    }
  }
})
