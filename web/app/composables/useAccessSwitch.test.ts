import type { PeopleService } from '~/features/people/services/people'
import { describe, expect, it, vi } from 'vitest'
import { useAccessSwitch } from '~/composables/useAccessSwitch'

function serviceWith(overrides: Record<string, unknown> = {}) {
  const service = {
    loadAccessSwitch: vi.fn().mockResolvedValue({ enabled: false }),
    saveAccessSwitch: vi.fn().mockResolvedValue(null),
    ...overrides,
  }
  return { service, typed: service as unknown as PeopleService }
}

describe('useAccessSwitch', () => {
  it('changes the switch only after the confirmation, then reads what the server holds', async () => {
    const { service, typed } = serviceWith()
    const flow = useAccessSwitch(typed)
    await flow.load()

    flow.ask(true)
    expect(service.saveAccessSwitch).not.toHaveBeenCalled()
    await flow.apply()

    expect(service.saveAccessSwitch).toHaveBeenCalledExactlyOnceWith(true)
    expect(service.loadAccessSwitch).toHaveBeenCalledTimes(2)
    expect(flow.notice).toBe('Ajuste guardado.')
  })

  it('shows the server’s refusal and leaves the switch as it was', async () => {
    const { typed } = serviceWith({ saveAccessSwitch: vi.fn().mockRejectedValue(new Error('Solo la oficina.')) })
    const flow = useAccessSwitch(typed)
    await flow.load()
    flow.ask(true)

    await flow.apply()

    expect(flow.change.error?.message).toBe('Solo la oficina.')
    expect(flow.state.data?.enabled).toBe(false)
  })
})
