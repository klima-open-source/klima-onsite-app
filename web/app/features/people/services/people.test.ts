import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeError } from '~/core/errors'
import { PeopleService } from '~/features/people/services/people'
import { ClaimableRole, RejectReason } from '~/features/people/types'

// Every call of the approvers' screen, as the server receives it. `$fetch` is a stand-in.

const request = vi.fn()
const ID = '3f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d'

beforeEach(() => {
  request.mockReset().mockResolvedValue(null)
  vi.stubGlobal('$fetch', { create: () => request })
})

describe('PeopleService', () => {
  it('reads the claims a page at a time', async () => {
    await new PeopleService().listClaims(2)
    expect(request).toHaveBeenCalledExactlyOnceWith('/api/people/claims', { query: { page: 2 } })
  })

  it('approves with the role the approver chose', async () => {
    await new PeopleService().approve(ID, ClaimableRole.SAFETY_OFFICER)
    expect(request).toHaveBeenCalledExactlyOnceWith(`/api/people/claims/${ID}/approve`, {
      method: 'POST',
      body: { role: 'sst' },
    })
  })

  it('rejects with the reason', async () => {
    await new PeopleService().reject(ID, RejectReason.NOT_KNOWN)
    expect(request).toHaveBeenCalledExactlyOnceWith(`/api/people/claims/${ID}/reject`, {
      method: 'POST',
      body: { reason: 'no_lo_conozco' },
    })
  })

  it('reads the people of the project, retires and reinstates', async () => {
    const service = new PeopleService()
    await service.listPeople(1)
    await service.retire(ID)
    await service.reinstate(ID)
    expect(request.mock.calls).toEqual([
      ['/api/people', { query: { page: 1 } }],
      [`/api/people/${ID}/retire`, { method: 'POST' }],
      [`/api/people/${ID}/reinstate`, { method: 'POST' }],
    ])
  })

  it('asks when the code was put, and puts a new one on the caller’s own project (no project id is sent)', async () => {
    const service = new PeopleService()
    await service.joinCodeStatus()
    await service.rotateJoinCode()
    await service.rotateJoinCode(ID)
    expect(request.mock.calls).toEqual([
      ['/api/people/join-code'],
      ['/api/people/join-code', { method: 'POST', body: {} }],
      ['/api/people/join-code', { method: 'POST', body: { projectId: ID } }],
    ])
  })

  it('reads and saves the switches and the limits', async () => {
    const service = new PeopleService()
    const limits = {
      approverWindow: 25,
      maxPendingPerProject: 100,
      maxClaimsPerProjectDay: 40,
      maxClaimsPerAccountDay: 5,
      maxClaimsPerDigestAccountDay: 3,
      pendingDays: 14,
      retentionDays: 30,
    }
    await service.loadSettings()
    await service.saveSwitches({ claimsOpen: true, claimRequiresCode: true })
    await service.saveLimits(limits)
    expect(request.mock.calls).toEqual([
      ['/api/people/settings'],
      ['/api/people/settings', { method: 'PUT', body: { claimsOpen: true, claimRequiresCode: true } }],
      ['/api/people/limits', { method: 'PUT', body: limits }],
    ])
  })

  it('lets a refusal through, and it reads as a typed error with the server’s words', async () => {
    const refusal = new FetchError('403')
    refusal.response = { status: 403 } as Response
    refusal.data = { status: 'FORBIDDEN', message: 'Solo puedes decidir almacenistas de tu obra.' }
    request.mockRejectedValue(refusal)

    const caught = await new PeopleService().approve(ID, ClaimableRole.RESIDENT).catch(normalizeError)

    expect(caught).toMatchObject({ code: 'FORBIDDEN', message: 'Solo puedes decidir almacenistas de tu obra.' })
  })
})
