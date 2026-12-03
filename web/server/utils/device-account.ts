/**
 * The account of a phone: an anonymous account with no role, which can do nothing, made through `auth-api.ts` and
 * handed to the phone BEFORE it tries to enter, so that every failed attempt is counted against that device. Telling a
 * CAPTCHA that failed, a limit and a setting that is off from an outage is this file's job: each has a different next
 * step for the phone. What bounds how many of these exist is Supabase's own limit on anonymous sign-ins (and the
 * CAPTCHA, if the project turns it on): the owner sets it.
 */
import type { H3Event } from 'h3'
import type { SignInResult } from '~~/server/utils/auth-api'
import { logger } from '~/core/logger'
import { apiError, tooManyRequestsError, unavailableError } from '~~/server/utils/api-error'
import { readSignUpFailure, signUpAnonymous, SignUpFailure } from '~~/server/utils/auth-api'
import { MESSAGE_SERVER_UNREACHABLE } from '~~/server/utils/native-client'

const MESSAGE_CAPTCHA_REQUIRED = 'Falta la verificación de seguridad.'
const MESSAGE_CAPTCHA_INVALID = 'La verificación de seguridad no es válida. Intenta con una nueva.'
const MESSAGE_RATE_LIMITED = 'Hay muchos teléfonos activándose. Intenta en unos minutos.'
const MESSAGE_SIGN_UP_OFF =
  'La activación de cuentas no está disponible por ahora. Intenta más tarde.'

export async function createDeviceAccount(
  event: H3Event,
  captchaToken: string | undefined,
): Promise<SignInResult> {
  const captchaRequired: unknown = useRuntimeConfig(event).deviceCaptchaRequired
  if (captchaRequired === true && !captchaToken) {
    throw apiError('BAD_REQUEST', MESSAGE_CAPTCHA_REQUIRED)
  }

  try {
    return await signUpAnonymous(event, captchaToken)
  } catch (err) {
    logger.error('auth', err)
    const { kind, retryAfterSeconds } = readSignUpFailure(err)
    switch (kind) {
      case SignUpFailure.CAPTCHA:
        throw apiError('BAD_REQUEST', MESSAGE_CAPTCHA_INVALID)
      case SignUpFailure.RATE_LIMITED:
        if (retryAfterSeconds !== null) setResponseHeader(event, 'retry-after', retryAfterSeconds)
        throw tooManyRequestsError(MESSAGE_RATE_LIMITED, retryAfterSeconds ?? undefined)
      case SignUpFailure.DISABLED:
        logger.error(
          'auth',
          new Error(
            'Supabase refused an anonymous sign-up because anonymous sign-ins are off: turn on «Allow anonymous sign-ins». The way in with cédula and PIN needs it. This is a setting, not an outage.',
          ),
        )
        throw unavailableError(MESSAGE_SIGN_UP_OFF)
      case SignUpFailure.UNAVAILABLE:
        throw apiError('NETWORK', MESSAGE_SERVER_UNREACHABLE)
    }
  }
}
