/**
 * The one flow of the two ways in — the first entry with a one-time key and the entry on a new phone with a PIN —
 * which differ only in what they ask the database. The routes are open to the internet, so the order is the point:
 *
 * 1. a CAPTCHA answer is asked for only when the server says so (it is no longer needed: no account is made without a
 *    valid key or PIN), and is only passed through;
 * 2. the credential is PRE-CHECKED by a function that binds nothing, counts every failure against the cédula and
 *    answers the same for every kind of failure: a wrong attempt creates NO account;
 * 3. only then is the anonymous account of the phone created, through `auth-api.ts`;
 * 4. the database checks the credential AGAIN with that account's session and binds it — the pre-check is not trusted;
 *    if that fails, the orphan session is closed (best effort) and the phone is told the neutral failure;
 * 5. the session comes back in the native session shape, with her role and the state of her account.
 *
 * Nothing the phone sent is forwarded to the auth API but the CAPTCHA answer, and no key, PIN, cédula or token is logged.
 */
import type { H3Event } from 'h3'
import type { NativeSessionResponse } from '~/features/auth/types'
import type { AccessResult } from '~~/server/utils/access-repository'
import { logger } from '~/core/logger'
import { AccessOutcome } from '~/features/people/types'
import { accountOf } from '~~/server/utils/account-repository'
import { apiError, tooManyRequestsError, unavailableError } from '~~/server/utils/api-error'
import type { Door} from '~~/server/utils/access-outcome';
import { refuseUnlessOk } from '~~/server/utils/access-outcome'
import {
  readSignUpFailure,
  revokeSession,
  signUpAnonymous,
  SignUpFailure,
} from '~~/server/utils/auth-api'
import {
  MESSAGE_SERVER_UNREACHABLE,
  nativeClientConfig,
  noStore,
} from '~~/server/utils/native-client'

const MESSAGE_CAPTCHA_REQUIRED = 'Falta la verificación de seguridad.'
const MESSAGE_CAPTCHA_INVALID = 'La verificación de seguridad no es válida. Intenta con una nueva.'
const MESSAGE_RATE_LIMITED = 'Hay muchos teléfonos activándose. Intenta en unos minutos.'
const MESSAGE_SIGN_UP_OFF =
  'La activación de cuentas no está disponible por ahora. Intenta más tarde.'

export interface EntryFlow {
  door: Door
  captchaToken?: string
  /** Asks the database, as a visitor, whether the credential is good. Binds nothing. */
  precheck: () => Promise<AccessResult>
  /** Asks it again with the new account's token, and binds it. */
  bind: (accessToken: string) => Promise<AccessResult>
}

/** Creates the account of the phone, telling a CAPTCHA that failed, a limit and a setting that is off from an outage. */
async function createAccount(event: H3Event, captchaToken?: string) {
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

/** Closes the session of an account that was made for nothing. Best effort: the account stays a role-less orphan. */
async function closeOrphan(event: H3Event, accessToken: string) {
  try {
    await revokeSession(event, accessToken)
  } catch (err) {
    logger.error('auth', err)
  }
}

export async function enterWithCedula(
  event: H3Event,
  flow: EntryFlow,
): Promise<NativeSessionResponse> {
  const captchaRequired: unknown = useRuntimeConfig(event).deviceCaptchaRequired
  if (captchaRequired === true && !flow.captchaToken) {
    throw apiError('BAD_REQUEST', MESSAGE_CAPTCHA_REQUIRED)
  }

  let checked: AccessResult
  try {
    checked = await flow.precheck()
  } catch (err) {
    logger.error('auth', err)
    throw apiError('NETWORK', MESSAGE_SERVER_UNREACHABLE)
  }
  refuseUnlessOk(flow.door, checked)

  const { user: created, session } = await createAccount(event, flow.captchaToken)

  let bound: AccessResult
  try {
    bound = await flow.bind(session.accessToken)
  } catch (err) {
    logger.error('auth', err)
    await closeOrphan(event, session.accessToken)
    throw apiError('NETWORK', MESSAGE_SERVER_UNREACHABLE)
  }
  if (bound.outcome !== AccessOutcome.OK) {
    await closeOrphan(event, session.accessToken)
    refuseUnlessOk(flow.door, bound)
  }

  const { user, account } = await accountOf(event, created, session.accessToken)
  noStore(event)
  return { user, session, client: nativeClientConfig(event, user, account) }
}
