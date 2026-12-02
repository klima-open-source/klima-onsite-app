/**
 * What a phone is told of its claim, from what the database answered. One place, so that it can be read whole.
 *
 * The rule that shapes it: nothing here may let a phone learn anything about a CÉDULA. The database answers
 * `recibido` whether the cédula exists, has a phone or is new, and this answers 204 to it, with no body, so there is
 * nothing to tell apart. What IS told is what the account already knows or can only learn by asking the
 * project's people: its own caps and a pending claim of its own, the project's code it typed wrong or its queue
 * being full (only whoever holds the code gets that far), and the state of the service (closed, no consent text yet).
 * `satisfies Record<…>` over the enum makes a new outcome a compile error until it has its words.
 */
import { ClaimOutcome } from '~/features/people/types'
import type { ApiError } from '~~/server/utils/api-error'
import { apiError, tooManyRequestsError, unavailableError } from '~~/server/utils/api-error'

type Refusal = Exclude<ClaimOutcome, ClaimOutcome.RECEIVED>

const REFUSALS = {
  [ClaimOutcome.UNKNOWN_PROJECT]: () =>
    apiError('BAD_REQUEST', 'Esa obra o ese código no existen. Revisa el código de la obra.'),
  [ClaimOutcome.CONSENT_NOT_PUBLISHED]: () =>
    unavailableError('La autorización de datos aún no está publicada. Intenta más adelante.'),
  [ClaimOutcome.CONSENT_OUTDATED]: () =>
    apiError('CONFLICT', 'La autorización de datos cambió. Actualiza la app y acéptala de nuevo.'),
  [ClaimOutcome.ALREADY_PENDING]: () =>
    apiError('CONFLICT', 'Ya tienes una solicitud esperando aprobación.'),
  [ClaimOutcome.TOO_MANY_CLAIMS]: () =>
    tooManyRequestsError('Ya enviaste varias solicitudes hoy. Intenta mañana.'),
  [ClaimOutcome.TOO_MANY_CODES]: () =>
    tooManyRequestsError('Escribiste varios códigos de obra incorrectos hoy. Intenta mañana.'),
  [ClaimOutcome.CLAIMS_CLOSED]: () =>
    unavailableError('Todavía no se reciben solicitudes. Intenta más adelante.'),
  [ClaimOutcome.QUEUE_FULL]: () =>
    tooManyRequestsError(
      'Hay muchas solicitudes en esa obra. Avisa al residente e intenta más tarde.',
    ),
} as const satisfies Record<Refusal, () => ApiError>

/** The answer to a claim: nothing (204) when it was received, a refusal in the table's words for anything else. */
export function respondToClaim(outcome: ClaimOutcome): void {
  if (outcome === ClaimOutcome.RECEIVED) return
  throw REFUSALS[outcome]()
}
