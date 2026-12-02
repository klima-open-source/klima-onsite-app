import type { PeopleService } from '~/features/people/services/people'
import type { ClaimSettings } from '~/features/people/types'
import { describe, expect, it, vi } from 'vitest'
import { ClaimSwitch } from '~/features/people/types'
import { useClaimSettings } from '~/composables/useClaimSettings'

const SETTINGS: ClaimSettings = {
  claimsOpen: false,
  claimRequiresCode: true,
  limits: {
    approverWindow: 25,
    maxPendingPerProject: 100,
    maxClaimsPerProjectDay: 40,
    maxClaimsPerAccountDay: 5,
    maxClaimsPerDigestAccountDay: 3,
    pendingDays: 14,
    retentionDays: 30,
  },
}

function serviceWith(overrides: Record<string, unknown> = {}) {
  const service = {
    loadSettings: vi.fn().mockResolvedValue(SETTINGS),
    saveSwitches: vi.fn().mockResolvedValue(null),
    saveLimits: vi.fn().mockResolvedValue(null),
    ...overrides,
  }
  return { service, typed: service as unknown as PeopleService }
}

describe('useClaimSettings', () => {
  it('changes a switch only after the confirmation, and sends both of them', async () => {
    const { service, typed } = serviceWith()
    const flow = useClaimSettings(typed)
    await flow.load()

    flow.askSwitch(ClaimSwitch.CLAIMS_OPEN, true)
    expect(service.saveSwitches).not.toHaveBeenCalled()
    await flow.applySwitch()

    expect(service.saveSwitches).toHaveBeenCalledExactlyOnceWith({ claimsOpen: true, claimRequiresCode: true })
    expect(service.loadSettings).toHaveBeenCalledTimes(3)
    expect(flow.notice).toBe('Ajuste guardado.')
  })

  it('shows the server’s refusal of a switch and leaves it as it was', async () => {
    const { typed } = serviceWith({ saveSwitches: vi.fn().mockRejectedValue(new Error('Solo la oficina cambia esto.')) })
    const flow = useClaimSettings(typed)
    await flow.load()
    flow.askSwitch(ClaimSwitch.REQUIRES_CODE, false)

    await flow.applySwitch()

    expect(flow.change.error?.message).toBe('Solo la oficina cambia esto.')
    expect(flow.settings.data?.claimRequiresCode).toBe(true)
  })

  it('does not send limits outside the ranges the database accepts', async () => {
    const { service, typed } = serviceWith()
    const flow = useClaimSettings(typed)
    await flow.load()

    if (flow.limitsDraft) flow.limitsDraft.approverWindow = 4
    expect(flow.outOfRange).toEqual(['approverWindow'])
    await flow.saveLimits()

    expect(service.saveLimits).not.toHaveBeenCalled()
  })

  it('saves valid limits and reads the settings again', async () => {
    const { service, typed } = serviceWith()
    const flow = useClaimSettings(typed)
    await flow.load()

    if (flow.limitsDraft) flow.limitsDraft.approverWindow = 30
    await flow.saveLimits()

    expect(service.saveLimits).toHaveBeenCalledExactlyOnceWith({ ...SETTINGS.limits, approverWindow: 30 })
    expect(flow.notice).toBe('Límites guardados.')
  })

  it('saves only the switch asked and keeps the other as the server has it now', async () => {
    const { service, typed } = serviceWith()
    const flow = useClaimSettings(typed)
    await flow.load()

    flow.askSwitch(ClaimSwitch.CLAIMS_OPEN, true)
    await flow.applySwitch()

    expect(service.loadSettings).toHaveBeenCalledTimes(3)
    expect(service.saveSwitches).toHaveBeenCalledExactlyOnceWith({ claimsOpen: true, claimRequiresCode: true })
  })

  it('saves nothing over a change another office account made, says so and shows the settings as they are', async () => {
    const { service, typed } = serviceWith()
    const flow = useClaimSettings(typed)
    await flow.load()
    service.loadSettings.mockResolvedValue({ ...SETTINGS, claimRequiresCode: false })

    flow.askSwitch(ClaimSwitch.CLAIMS_OPEN, true)
    await flow.applySwitch()

    expect(service.saveSwitches).not.toHaveBeenCalled()
    expect(flow.change.error?.message).toContain('Otra persona cambió los ajustes')
    expect(flow.settings.data?.claimRequiresCode).toBe(false)
  })

  it('does not save limits over a stale snapshot either', async () => {
    const { service, typed } = serviceWith()
    const flow = useClaimSettings(typed)
    await flow.load()
    service.loadSettings.mockResolvedValue({ ...SETTINGS, limits: { ...SETTINGS.limits, pendingDays: 20 } })

    if (flow.limitsDraft) flow.limitsDraft.approverWindow = 30
    await flow.saveLimits()

    expect(service.saveLimits).not.toHaveBeenCalled()
    expect(flow.limitsSave.error?.message).toContain('Otra persona cambió los ajustes')
  })
})
