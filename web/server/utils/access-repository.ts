/**
 * The way in with cédula and PIN: every call to the functions that check a one-time key or a PIN, bind an account to a
 * person and change the PIN. The only file that knows them.
 *
 * The pre-checks are asked as a visitor — with the project's public key, since no account exists yet — and bind
 * nothing, so a wrong attempt makes no account at all. The two calls that bind are made with the session of the
 * account just created, which the database checks again: nothing here is trusted by it. A key and a PIN go only in the
 * body of the call: never in a URL, a header or a log line, and never back out.
 */
import type { H3Event } from 'h3'
import { z } from 'zod'
import { AccessOutcome } from '~/features/people/types'
import { apiError } from '~~/server/utils/api-error'
import {
  databaseRefusal,
  isMissingFunction,
  SupabaseApi,
  supabaseRequest,
} from '~~/server/utils/supabase'

enum Rpc {
  PRECHECK_ACTIVATION = '/rpc/precheck_activation',
  PRECHECK_SIGN_IN = '/rpc/precheck_sign_in',
  ACTIVATE_ACCOUNT = '/rpc/activate_account',
  SIGN_IN_WITH_CEDULA = '/rpc/sign_in_with_cedula',
  CHANGE_PIN = '/rpc/change_pin',
}

/** What every entry answers: an outcome, how long to wait when it is a lock, and the consent text to accept. */
export interface AccessResult {
  outcome: AccessOutcome
  retryAfterSeconds: number | null
  requiredConsent: string | null
}

const ResultRowSchema = z.object({
  outcome: z.enum(AccessOutcome),
  retry_after_seconds: z.number().nullable(),
  required_consent: z.string().nullable(),
})

const NEUTRAL: AccessResult = {
  outcome: AccessOutcome.INVALID_CREDENTIALS,
  retryAfterSeconds: null,
  requiredConsent: null,
}
const UNAVAILABLE: AccessResult = {
  outcome: AccessOutcome.UNAVAILABLE,
  retryAfterSeconds: null,
  requiredConsent: null,
}

/**
 * Calls one of the entry functions and reads its outcome. A database without the function (the migration is not
 * applied) is «no disponible»; what the function RAISES (an account that is already someone's, a token with a role)
 * is the neutral failure — nothing it says is for the person; and an outage throws, to be told as one.
 */
async function enter(
  event: H3Event,
  rpc: Rpc,
  body: Record<string, unknown>,
  accessToken: string,
): Promise<AccessResult> {
  const refusal = { raised: false }
  const answer = await supabaseRequest(event, SupabaseApi.REST, rpc, {
    method: 'POST',
    body,
    accessToken,
    tolerate: (err) => {
      if (isMissingFunction(err)) return true
      refusal.raised = databaseRefusal(err) !== null
      return refusal.raised
    },
  })
  if (answer === null) return refusal.raised ? NEUTRAL : UNAVAILABLE

  const [row] = z.tuple([ResultRowSchema]).parse(answer)
  return {
    outcome: row.outcome,
    retryAfterSeconds: row.retry_after_seconds,
    requiredConsent: row.required_consent,
  }
}

/** Checks a cédula and a key without binding anything, as a visitor; counts a failure like the real call does. */
export function precheckActivation(
  event: H3Event,
  digest: string,
  key: string,
  consentVersion: string,
): Promise<AccessResult> {
  return enter(
    event,
    Rpc.PRECHECK_ACTIVATION,
    { p_cedula_hmac: digest, p_key: key, p_consent_version: consentVersion },
    useRuntimeConfig(event).supabaseKey,
  )
}

/** Checks a cédula and a PIN without binding anything, as a visitor. */
export function precheckSignIn(
  event: H3Event,
  digest: string,
  pin: string,
  consentVersion: string | null,
): Promise<AccessResult> {
  return enter(
    event,
    Rpc.PRECHECK_SIGN_IN,
    { p_cedula_hmac: digest, p_pin: pin, p_consent_version: consentVersion },
    useRuntimeConfig(event).supabaseKey,
  )
}

/** The first entry: binds the account of `accessToken` to the person, with her PIN and her consent. */
export function activateAccount(
  event: H3Event,
  accessToken: string,
  input: { digest: string; key: string; pin: string; consentVersion: string },
): Promise<AccessResult> {
  return enter(
    event,
    Rpc.ACTIVATE_ACCOUNT,
    {
      p_cedula_hmac: input.digest,
      p_key: input.key,
      p_pin: input.pin,
      p_consent_version: input.consentVersion,
    },
    accessToken,
  )
}

/** A new phone: moves the person's binding to the account of `accessToken`. */
export function signInWithCedula(
  event: H3Event,
  accessToken: string,
  input: { digest: string; pin: string; consentVersion: string | null },
): Promise<AccessResult> {
  return enter(
    event,
    Rpc.SIGN_IN_WITH_CEDULA,
    { p_cedula_hmac: input.digest, p_pin: input.pin, p_consent_version: input.consentVersion },
    accessToken,
  )
}

const MESSAGE_NO_PIN = 'Esta cuenta no tiene un PIN que cambiar.'

/** The signed-in person changes her PIN: the current one is checked as at the door, under the same lock. */
export async function changePin(
  event: H3Event,
  currentPin: string,
  newPin: string,
): Promise<AccessResult> {
  const accessToken = event.context.accessToken
  if (!accessToken) throw apiError('UNAUTHORIZED', 'Tu sesión venció. Inicia sesión de nuevo.')
  const result = await enter(
    event,
    Rpc.CHANGE_PIN,
    { p_current: currentPin, p_new: newPin },
    accessToken,
  )
  // «Neutral» here is the database refusing: the account has no PIN to change. It is not a wrong PIN.
  if (result === NEUTRAL) throw apiError('FORBIDDEN', MESSAGE_NO_PIN)
  return result
}
