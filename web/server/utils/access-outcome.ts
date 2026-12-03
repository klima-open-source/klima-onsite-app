/**
 * What a phone is told of an entry, from what the database answered. One place, so that it can be read whole.
 *
 * The rule that shapes it: every credential failure — a wrong key, a used or expired one, a wrong PIN, an unknown cédula,
 * a retired person, a person with no PIN — is ONE status with ONE message, so nothing here says who exists. A lock
 * is told apart because the person has to wait (429 with the seconds), and it is the same for a cédula nobody
 * registered; so is a credential closed by ten failures in all (403, «pide que te lo restablezcan»): only a reset opens
 * it. `satisfies Record<…>` over the enum makes a new outcome a compile error until it has its words.
 */
import type { ApiError } from '~~/server/utils/api-error'
import type { AccessResult } from '~~/server/utils/access-repository'
import { AccessOutcome } from '~/features/people/types'
import {
  apiError,
  conflictError,
  forbiddenError,
  tooManyRequestsError,
  unavailableError,
} from '~~/server/utils/api-error'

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
  [AccessOutcome.INVALID_CREDENTIALS]: (door) => apiError('UNAUTHORIZED', NEUTRAL_MESSAGES[door]),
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
    forbiddenError('Acceso bloqueado. Pide que te lo restablezcan.', { reason: 'reset_required' }),
} as const satisfies Record<Refusal, (door: Door, result: AccessResult) => ApiError>

/** Nothing when the entry was a success; the refusal in the table's words for anything else. */
export function refuseUnlessOk(door: Door, result: AccessResult): void {
  if (result.outcome === AccessOutcome.OK) return
  throw REFUSALS[result.outcome](door, result)
}
