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
  ranges: {
    approverWindow: { min: 5, max: 100 },
    maxPendingPerProject: { min: 10, max: 1000 },
    maxClaimsPerProjectDay: { min: 10, max: 500 },
    maxClaimsPerAccountDay: { min: 1, max: 10 },
    maxClaimsPerDigestAccountDay: { min: 1, max: 10 },
    pendingDays: { min: 3, max: 60 },
    retentionDays: { min: 7, max: 365 },
  },
  updatedBy: 'Karol Domínguez',
  updatedAt: '2026-12-03T10:00:00Z',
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

  it('judges the form by the ranges the server sent', async () => {
    const served = { ...SETTINGS, ranges: { ...SETTINGS.ranges, approverWindow: { min: 26, max: 40 } } }
    const { typed } = serviceWith({ loadSettings: vi.fn().mockResolvedValue(served) })
    const flow = useClaimSettings(typed)
    await flow.load()

    expect(flow.outOfRange).toEqual(['approverWindow'])
    if (flow.limitsDraft) flow.limitsDraft.approverWindow = 26
    expect(flow.outOfRange).toEqual([])
  })

  it('does not save over a change that only moved who or when changed last', async () => {
    const { service, typed } = serviceWith()
    const flow = useClaimSettings(typed)
    await flow.load()
    service.loadSettings.mockResolvedValue({ ...SETTINGS, updatedBy: 'Otra', updatedAt: '2026-12-03T11:00:00Z' })

    flow.askSwitch(ClaimSwitch.CLAIMS_OPEN, true)
    await flow.applySwitch()

    expect(service.saveSwitches).not.toHaveBeenCalled()
  })
})
