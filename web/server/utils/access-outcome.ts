/**
 * What a phone is told of an entry, from what the database answered. One place, so that it can be read whole.
 *
 * The rule that shapes it: every credential failure — a wrong key, a used or expired one, a wrong PIN, an unknown cédula,
 * a retired person, a person with no PIN — is ONE status (403, `reason: invalid_credentials`) with ONE message, so nothing here
 * says who exists. Never a 401: that stays «no valid session». A lock
 * is told apart because the person has to wait (429 with the seconds), and it is the same for a cédula nobody
 * registered; so is a credential closed by ten failures in all (403, «pide que te lo restablezcan»): only a reset opens
 * it. `satisfies Record<…>` over the enum makes a new outcome a compile error until it has its words.
 */
import type { ApiError } from '~~/server/utils/api-error'
import type { AccessResult } from '~~/server/utils/access-repository'
import { AccessOutcome } from '~/features/people/types'
import {
  conflictError,
  forbiddenError,
  tooManyRequestsError,
  unavailableError,
} from '~~/server/utils/api-error'

/** What `payload.reason` says in a 403: the credential is wrong (one answer for every way it can be), or closed until a reset. */
export const INVALID_CREDENTIALS_REASON = 'invalid_credentials'
export const RESET_REQUIRED_REASON = 'reset_required'
/** The device account is closed for good: the phone drops it and asks for a new one. */
export const DEVICE_CLOSED_REASON = 'device_closed'

/** The words of the failure, for the door the phone used: it names what it asked for. */
export enum Door {
  KEY = 'key',
  PIN = 'pin',
}

const NEUTRAL_MESSAGES: Record<Door, string> = {
  [Door.KEY]: 'La cédula o la clave no son correctas.',
  [Door.PIN]: 'La cédula o el PIN no son correctos.',
}

type Refusal = Exclude<AccessOutcome, AccessOutcome.OK>

const REFUSALS = {
  // 403, never 401: a 401 on an authenticated route means «no valid session», and a client that reads it so renews the
  // session and repeats the call — every mistake would count twice against the lock.
  [AccessOutcome.INVALID_CREDENTIALS]: (door) =>
    forbiddenError(NEUTRAL_MESSAGES[door], { reason: INVALID_CREDENTIALS_REASON }),
  [AccessOutcome.LOCKED]: (_door, result) =>
    tooManyRequestsError(
      'Demasiados intentos. Espera un momento e intenta de nuevo.',
      result.retryAfterSeconds ?? undefined,
    ),
  [AccessOutcome.UNAVAILABLE]: () =>
    unavailableError('Todavía no está disponible. Intenta más adelante.'),
  [AccessOutcome.CONSENT_REQUIRED]: (_door, result) =>
    conflictError('La autorización de datos cambió. Acéptala de nuevo.', {
      requiredConsent: result.requiredConsent,
    }),
  [AccessOutcome.RESET_REQUIRED]: () =>
    forbiddenError('Acceso bloqueado. Pide que te lo restablezcan.', { reason: RESET_REQUIRED_REASON }),
  [AccessOutcome.DEVICE_CLOSED]: () =>
    forbiddenError('Este teléfono quedó bloqueado por demasiados intentos. Vuelve a abrir la app.', {
      reason: DEVICE_CLOSED_REASON,
    }),
} as const satisfies Record<Refusal, (door: Door, result: AccessResult) => ApiError>

/** Nothing when the entry was a success; the refusal in the table's words for anything else. */
export function refuseUnlessOk(door: Door, result: AccessResult): void {
  if (result.outcome === AccessOutcome.OK) return
  throw REFUSALS[result.outcome](door, result)
}
