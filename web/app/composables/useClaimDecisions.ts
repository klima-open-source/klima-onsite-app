import type { PendingClaim , RejectReason } from '~/features/people/types'
import { useConfirmation } from '~/composables/useConfirmation'
import { usePagedList } from '~/composables/usePagedList'
import { usePendingClaimsCount } from '~/composables/usePendingClaimsCount'
import { claimKeepsRole } from '~/features/people/claims'
import { PeopleService } from '~/features/people/services/people'
import { ClaimableRole } from '~/features/people/types'
import { PEOPLE_TEXTS } from '~/features/people/labels'

/**
 * «Por aprobar»: the claims the caller may see, and the two decisions on them. Each decision goes through a
 * confirmation that restates who and what; the card leaves only when the server has said yes (the list is read
 * again), and a refusal is shown with the server's words.
 *
 * `isOffice` lets the approver choose the role (the office gives resident and SST); a resident gives only what
 * the server says approving gives, and the database refuses anything else.
 */
export function useClaimDecisions(isOffice: boolean, service: PeopleService = new PeopleService()) {
  const { total } = usePendingClaimsCount(service)
  const claims = usePagedList<PendingClaim>(
    async (page) => {
      const answer = await service.listClaims(page)
      total.value = answer.total
      return answer
    },
    (claim) => claim.id,
  )
  const approval = useConfirmation<PendingClaim>()
  const rejection = useConfirmation<PendingClaim>()
  const role = ref<ClaimableRole>(ClaimableRole.STOREKEEPER)
  const reason = ref<RejectReason | null>(null)
  /** What the last decision was, to tell the approver; cleared by the next question. */
  const notice = ref<string | null>(null)

  const roleChoices = computed<ClaimableRole[]>(() => {
    const claim = approval.target
    if (claim === null) return []
    return isOffice && !claimKeepsRole(claim) ? Object.values(ClaimableRole) : [claim.effectiveRole]
  })
  const canReject = computed(() => reason.value !== null)

  function askApprove(claim: PendingClaim) {
    if (!claim.canDecide) return
    notice.value = null
    role.value = claim.effectiveRole
    approval.ask(claim)
  }

  function askReject(claim: PendingClaim) {
    if (!claim.canDecide) return
    notice.value = null
    reason.value = null
    rejection.ask(claim)
  }

  async function approve() {
    const claim = approval.target
    const accepted = await approval.confirm((target) => service.approve(target.id, role.value))
    if (!accepted || claim === null) return
    notice.value = PEOPLE_TEXTS.approvedNotice(claim.claimedName)
    await claims.reload()
  }

  async function reject() {
    const chosen = reason.value
    if (chosen === null) return
    const claim = rejection.target
    const accepted = await rejection.confirm((target) => service.reject(target.id, chosen))
    if (!accepted || claim === null) return
    notice.value = PEOPLE_TEXTS.rejectedNotice(claim.claimedName)
    await claims.reload()
  }

  return reactive({
    claims,
    total,
    approval,
    rejection,
    role,
    reason,
    notice,
    roleChoices,
    canReject,
    askApprove,
    askReject,
    approve,
    reject,
  })
}
