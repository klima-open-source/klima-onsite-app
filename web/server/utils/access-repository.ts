/**
 * The way in with cédula and PIN: every call to the functions that check a one-time key or a PIN, bind a device account
 * to a person and change the PIN. The only file that knows them.
 *
 * Every call carries the token of the DEVICE ACCOUNT that is going to be hers (the phone got it from the device route
 * before it tried anything), never a service key and never the public key: the database counts every failure against
 * that device first. What goes in the body is a digest — the server's HMAC of the key, of the PIN, of the cédula —
 * and never the secret: a key or a PIN does not reach the database, a URL, a header or a log line.
 */
import type { H3Event } from 'h3'
import { z } from 'zod'
import { AccessOutcome } from '~/features/people/types'
import { apiError, forbiddenError } from '~~/server/utils/api-error'
import {
  databaseRefusal,
  isMissingFunction,
  SupabaseApi,
  supabaseRequest,
} from '~~/server/utils/supabase'

enum Rpc {
  ACTIVATE_ACCOUNT = '/rpc/activate_account',
  SIGN_IN_WITH_CEDULA = '/rpc/sign_in_with_cedula',
  CHANGE_PIN = '/rpc/change_pin',
  ACCESS_OPEN = '/rpc/cedula_access_open',
  CHECK_PEPPER = '/rpc/access_check_pepper',
  REQUEST_MY_DELETION = '/rpc/request_my_deletion',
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
 * The SQLSTATEs the entry functions raise on purpose (`raise exception … using errcode`): an account that is not a
 * device account (42501), a request built wrong (22023). Nothing else the database says — a statement timeout, a lock
 * timeout, a check that failed, an expired token — is a refusal of the credential: it is an outage and is told as one.
 */
const RAISED_ON_PURPOSE: readonly string[] = ['42501', '22023']

/**
 * Calls one of the entry functions and reads its outcome. A database without the function (the migration is not
 * applied) is «no disponible»; what the function RAISES on purpose is the neutral failure — nothing it says is for the
 * person; and anything else throws, to be told as an outage.
 */
async function enter(event: H3Event, rpc: Rpc, body: Record<string, unknown>): Promise<AccessResult> {
  const refusal = { raised: false }
  const answer = await supabaseRequest(event, SupabaseApi.REST, rpc, {
    method: 'POST',
    body,
    tolerate: (err) => {
      if (isMissingFunction(err)) return true
      const raised = databaseRefusal(err)
      refusal.raised = raised !== null && RAISED_ON_PURPOSE.includes(raised.code)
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

/** The first entry: binds the device account of the session to the person, with her PIN and her consent. */
export function activateAccount(
  event: H3Event,
  input: { digest: string; keyMac: string; pinMac: string; consentVersion: string },
): Promise<AccessResult> {
  return enter(event, Rpc.ACTIVATE_ACCOUNT, {
    p_cedula_hmac: input.digest,
    p_key_mac: input.keyMac,
    p_pin_mac: input.pinMac,
    p_consent_version: input.consentVersion,
  })
}

/** A new phone: moves the person's binding to the device account of the session. */
export function signInWithCedula(
  event: H3Event,
  input: { digest: string; pinMac: string; consentVersion: string | null },
): Promise<AccessResult> {
  return enter(event, Rpc.SIGN_IN_WITH_CEDULA, {
    p_cedula_hmac: input.digest,
    p_pin_mac: input.pinMac,
    p_consent_version: input.consentVersion,
  })
}

const MESSAGE_NO_PIN = 'Esta cuenta no tiene un PIN que cambiar.'

/** The signed-in person changes her PIN: the current one is checked as at the door, under the same gates and lock. */
export async function changePin(
  event: H3Event,
  input: { currentMac: string; newMac: string },
): Promise<AccessResult> {
  const result = await enter(event, Rpc.CHANGE_PIN, {
    p_current_mac: input.currentMac,
    p_new_mac: input.newMac,
  })
  // «Neutral» here is the database refusing: the account has no PIN to change. It is not a wrong PIN.
  if (result === NEUTRAL) throw apiError('FORBIDDEN', MESSAGE_NO_PIN)
  return result
}

/**
 * Whether the way in is on (the office's switch), asked with the public key because there is no session yet: the
 * route that makes a device account asks it before it makes one. A database without the function says no.
 */
export async function isCedulaAccessOpen(event: H3Event): Promise<boolean> {
  const answer = await supabaseRequest(event, SupabaseApi.REST, Rpc.ACCESS_OPEN, {
    method: 'POST',
    body: {},
    accessToken: useRuntimeConfig(event).supabaseKey,
    tolerate: isMissingFunction,
  })
  return answer === true
}

/** Whether the database's canary agrees with this server's pepper (`ok`), says it is another one (`mismatch`), or has none yet that this caller may write (`sin_canario`). */
export async function checkPepper(event: H3Event, canary: string): Promise<'ok' | 'mismatch' | 'sin_canario'> {
  const answer = await supabaseRequest(event, SupabaseApi.REST, Rpc.CHECK_PEPPER, {
    method: 'POST',
    body: { p_mac: canary },
    // A database that does not have it yet has no people to mismatch.
    tolerate: isMissingFunction,
  })
  if (answer === 'mismatch' || answer === 'sin_canario') return answer
  return 'ok'
}

const MESSAGE_NOT_BOUND = 'Esta cuenta no está ligada a una persona activa.'

/**
 * The person asks, from her own bound account, for her account to be deleted: the first time stamped and the same on
 * every repeat. Nothing is deleted by this. An account that is no active person's is a 403 with its own reason.
 */
export async function requestMyDeletion(event: H3Event): Promise<string> {
  const refusal = { raised: false }
  const answer = await supabaseRequest(event, SupabaseApi.REST, Rpc.REQUEST_MY_DELETION, {
    method: 'POST',
    body: {},
    tolerate: (err) => {
      refusal.raised = databaseRefusal(err)?.code === '42501'
      return refusal.raised
    },
  })
  if (refusal.raised) throw forbiddenError(MESSAGE_NOT_BOUND, { reason: 'not_bound' })
  return new Date(z.string().parse(answer)).toISOString()
}
