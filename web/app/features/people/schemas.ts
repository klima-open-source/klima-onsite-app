/**
 * What the approvers' screens send, as it travels to the server. The endpoint checks it again before anything
 * reaches the database, which then decides what each caller may do with it.
 */
import { z } from 'zod'
import { ClaimableRole, RejectReason } from '~/features/people/types'

/** «APROBAR»: the role the person ends up with, which the approver may change within what she may give. */
export const ApproveSchema = z.object({ role: z.enum(ClaimableRole, 'Elige el cargo.') })

/** «No es de aquí»: why. */
export const RejectSchema = z.object({ reason: z.enum(RejectReason, 'Elige el motivo.') })

/** Rotating a project's code: the office names the project, a resident rotates her own and sends none. */
export const RotateCodeSchema = z.object({ projectId: z.guid('Obra inválida.').optional() })

/** The two switches of the claims. */
export const ClaimSwitchesSchema = z.object({
  claimsOpen: z.boolean('Falta si se reciben solicitudes.'),
  claimRequiresCode: z.boolean('Falta si se exige el código.'),
})

const limit = z.number('Límite inválido.').int('Límite inválido.')

/** The named limits of the queue; the database holds the bounds of each and refuses what is out of them. */
export const ClaimLimitsSchema = z.object({
  approverWindow: limit,
  maxPendingPerProject: limit,
  maxClaimsPerProjectDay: limit,
  maxClaimsPerAccountDay: limit,
  maxClaimsPerDigestAccountDay: limit,
  pendingDays: limit,
  retentionDays: limit,
})
