import type { PeopleService } from '~/features/people/services/people'
import { FetchError } from 'ofetch'
import { describe, expect, it, vi } from 'vitest'
import { useClaimDecisions } from '~/composables/useClaimDecisions'
import { claim } from '~/features/people/test-fixtures'
import { ClaimableRole, ClaimKind, RejectReason } from '~/features/people/types'

vi.stubGlobal('useState', <T>(_key: string, init: () => T) => ref(init()))

// The approver's flow: ask, confirm, and only then does the server hear of it. Nothing happens on screen
// before the server says yes.

function serviceWith(overrides: Record<string, unknown> = {}) {
  const service = {
    listClaims: vi.fn().mockResolvedValue({ items: [claim()], hasMore: false, total: 7 }),
    approve: vi.fn().mockResolvedValue(null),
    reject: vi.fn().mockResolvedValue(null),
    ...overrides,
  }
  return { service, typed: service as unknown as PeopleService }
}

function refusal(status: number, message: string) {
  const error = new FetchError(String(status))
  error.response = { status } as Response
  error.data = { message }
  return error
}

describe('useClaimDecisions', () => {
  it('does not approve until the approver confirms', async () => {
    const { service, typed } = serviceWith()
    const flow = useClaimDecisions(false, typed)

    flow.askApprove(claim())

    expect(flow.approval.target).not.toBeNull()
    expect(service.approve).not.toHaveBeenCalled()
  })

  it('approves with the role the server says approving gives, then reads the list again', async () => {
    const { service, typed } = serviceWith()
    const flow = useClaimDecisions(false, typed)
    await flow.claims.reload()

    flow.askApprove(claim({ effectiveRole: ClaimableRole.STOREKEEPER }))
    await flow.approve()

    expect(service.approve).toHaveBeenCalledExactlyOnceWith(claim().id, ClaimableRole.STOREKEEPER)
    expect(service.listClaims).toHaveBeenCalledTimes(2)
    expect(flow.approval.target).toBeNull()
    expect(flow.notice).toBe('Aprobado: Juan Pérez.')
  })

  it('lets the office choose the role and a resident only the one the server gives', () => {
    const office = useClaimDecisions(true, serviceWith().typed)
    office.askApprove(claim({ effectiveRole: ClaimableRole.SAFETY_OFFICER }))
    expect(office.roleChoices).toEqual(Object.values(ClaimableRole))
    expect(office.role).toBe(ClaimableRole.SAFETY_OFFICER)

    const resident = useClaimDecisions(false, serviceWith().typed)
    resident.askApprove(claim())
    expect(resident.roleChoices).toEqual([ClaimableRole.STOREKEEPER])
  })

  it('waits for the server: while the call is on its way the card stays and a second tap does nothing', async () => {
    let answer: () => void = () => {}
    const { service, typed } = serviceWith({
      approve: vi.fn().mockReturnValue(new Promise<null>((resolve) => (answer = () => resolve(null)))),
    })
    const flow = useClaimDecisions(false, typed)
    flow.askApprove(claim())

    const first = flow.approve()
    await flow.approve()

    expect(flow.approval.busy).toBe(true)
    expect(flow.approval.target).not.toBeNull()
    expect(service.approve).toHaveBeenCalledTimes(1)
    answer()
    await first
    expect(flow.approval.busy).toBe(false)
  })

  it('shows the server’s refusal, keeps the question open and does not read the list again', async () => {
    const { service, typed } = serviceWith({
      approve: vi.fn().mockRejectedValue(refusal(403, 'Solo puedes decidir almacenistas de tu obra.')),
    })
    const flow = useClaimDecisions(false, typed)
    flow.askApprove(claim())

    await flow.approve()

    expect(flow.approval.error).toMatchObject({
      code: 'FORBIDDEN',
      message: 'Solo puedes decidir almacenistas de tu obra.',
    })
    expect(flow.approval.target).not.toBeNull()
    expect(flow.notice).toBeNull()
    expect(service.listClaims).not.toHaveBeenCalled()
  })

  it('never asks about a claim the caller cannot decide', () => {
    const flow = useClaimDecisions(false, serviceWith().typed)

    flow.askApprove(claim({ canDecide: false }))
    flow.askReject(claim({ canDecide: false }))

    expect(flow.approval.target).toBeNull()
    expect(flow.rejection.target).toBeNull()
  })

  it('does not reject without a reason', async () => {
    const { service, typed } = serviceWith()
    const flow = useClaimDecisions(false, typed)
    flow.askReject(claim())

    expect(flow.canReject).toBe(false)
    await flow.reject()

    expect(service.reject).not.toHaveBeenCalled()
    expect(flow.rejection.target).not.toBeNull()
  })

  it('rejects with the reason chosen, and asks for it again on the next card', async () => {
    const { service, typed } = serviceWith()
    const flow = useClaimDecisions(false, typed)
    flow.askReject(claim())
    flow.reason = RejectReason.WRONG_DATA

    await flow.reject()

    expect(service.reject).toHaveBeenCalledExactlyOnceWith(claim().id, RejectReason.WRONG_DATA)
    expect(flow.notice).toBe('No aprobado: Juan Pérez.')
    flow.askReject(claim())
    expect(flow.reason).toBeNull()
  })

  it('cancelling closes the question without calling the server', () => {
    const { service, typed } = serviceWith()
    const flow = useClaimDecisions(false, typed)
    flow.askApprove(claim())

    flow.approval.cancel()

    expect(flow.approval.target).toBeNull()
    expect(service.approve).not.toHaveBeenCalled()
  })

  it('offers the office no role for a phone change or a person without an account: the person keeps hers', async () => {
    const { service, typed } = serviceWith()
    const flow = useClaimDecisions(true, typed)
    const change = claim({
      kind: ClaimKind.PHONE_CHANGE,
      cedulaLinked: true,
      requestedRole: ClaimableRole.RESIDENT,
      effectiveRole: ClaimableRole.STOREKEEPER,
    })

    flow.askApprove(change)
    expect(flow.roleChoices).toEqual([ClaimableRole.STOREKEEPER])
    await flow.approve()

    expect(service.approve).toHaveBeenCalledExactlyOnceWith(change.id, ClaimableRole.STOREKEEPER)

    flow.askApprove(claim({ personOrphaned: true, effectiveRole: ClaimableRole.SAFETY_OFFICER }))
    expect(flow.roleChoices).toEqual([ClaimableRole.SAFETY_OFFICER])
  })

  it('keeps the pending count the server gave, and takes the new one after a decision', async () => {
    const { service, typed } = serviceWith()
    const flow = useClaimDecisions(false, typed)
    await flow.claims.reload()
    expect(flow.total).toBe(7)

    service.listClaims.mockResolvedValue({ items: [], hasMore: false, total: 6 })
    flow.askApprove(claim())
    await flow.approve()

    expect(flow.total).toBe(6)
  })

  it('gives a resident no path to a card the server says she cannot decide', () => {
    const flow = useClaimDecisions(false, serviceWith().typed)
    const move = claim({
      canDecide: false,
      cannotDecideReason: 'Esa persona ya está registrada. Lo resuelve la oficina.',
      kind: ClaimKind.TRANSFER,
    })

    flow.askApprove(move)
    flow.askReject(move)

    expect(flow.approval.target).toBeNull()
    expect(flow.rejection.target).toBeNull()
  })
})
