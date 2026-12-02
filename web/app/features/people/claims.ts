import type { PendingClaim } from '~/features/people/types'
import { ClaimKind } from '~/features/people/types'

/**
 * A person who already exists (a phone change, a move, an account that lost its phone) keeps the role she has:
 * the database ignores the one an approver picks. So nothing here offers a choice, and the confirmation says the
 * role the card carries (`effectiveRole`).
 */
export function claimKeepsRole(claim: PendingClaim): boolean {
  return claim.cedulaLinked || claim.personOrphaned || claim.kind !== ClaimKind.NEW
}
