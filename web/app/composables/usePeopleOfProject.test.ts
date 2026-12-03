import type { PeopleService } from '~/features/people/services/people'
import { describe, expect, it, vi } from 'vitest'
import { usePeopleOfProject } from '~/composables/usePeopleOfProject'
import { person } from '~/features/people/test-fixtures'

function serviceWith(overrides: Record<string, unknown> = {}) {
  const service = {
    listPeople: vi.fn().mockResolvedValue({ items: [person()], hasMore: false }),
    retire: vi.fn().mockResolvedValue(null),
    reinstate: vi.fn().mockResolvedValue(null),
    move: vi.fn().mockResolvedValue(null),
    resetAccess: vi.fn().mockResolvedValue({ activationKey: 'NUEVA-CLAVE' }),
    ...overrides,
  }
  return { service, typed: service as unknown as PeopleService }
}

describe('usePeopleOfProject', () => {
  it('restores access only after the confirmation, and shows the new key once', async () => {
    const { service, typed } = serviceWith()
    const flow = usePeopleOfProject(undefined, typed)

    flow.askReset(person())
    expect(service.resetAccess).not.toHaveBeenCalled()
    await flow.resetAccess()

    expect(service.resetAccess).toHaveBeenCalledExactlyOnceWith(person().id)
    expect(flow.key).toBe('NUEVA-CLAVE')
    expect(flow.keyOwner).toBe('Luis Gómez')
    flow.dismissKey()
    expect(flow.key).toBeNull()
    expect(JSON.stringify(flow)).not.toContain('NUEVA-CLAVE')
  })

  it('shows the server’s refusal of a reset and no key', async () => {
    const { typed } = serviceWith({ resetAccess: vi.fn().mockRejectedValue(new Error('No puedes hacer esto.')) })
    const flow = usePeopleOfProject(undefined, typed)
    flow.askReset(person())

    await flow.resetAccess()

    expect(flow.reset.error?.message).toBe('No puedes hacer esto.')
    expect(flow.key).toBeNull()
  })

  it('ignores a second tap on the reset while the first is on its way', async () => {
    let answer: (value: unknown) => void = () => {}
    const { service, typed } = serviceWith({
      resetAccess: vi.fn().mockReturnValue(new Promise((resolve) => (answer = resolve))),
    })
    const flow = usePeopleOfProject(undefined, typed)
    flow.askReset(person())

    const first = flow.resetAccess()
    await flow.resetAccess()
    answer({ activationKey: 'K' })
    await first

    expect(service.resetAccess).toHaveBeenCalledTimes(1)
  })

  it('retires only after the confirmation, then reads the list again', async () => {
    const { service, typed } = serviceWith()
    const flow = usePeopleOfProject(undefined, typed)

    flow.askRetire(person())
    expect(service.retire).not.toHaveBeenCalled()
    await flow.retire()

    expect(service.retire).toHaveBeenCalledExactlyOnceWith(person().id)
    expect(service.listPeople).toHaveBeenCalledTimes(1)
    expect(flow.notice).toBe('Retirada: Luis Gómez.')
  })

  it('offers only the actions the server’s flags allow', () => {
    const flow = usePeopleOfProject(undefined, serviceWith().typed)
    const none = person({ canReset: false, canRetire: false, canReinstate: false, canMove: false })

    flow.askReset(none)
    flow.askRetire(none)
    flow.askReinstate(none)
    flow.askMove(none)

    expect([flow.reset.target, flow.retirement.target, flow.reinstatement.target, flow.move.target]).toEqual([
      null,
      null,
      null,
      null,
    ])
  })

  it('reinstates after the confirmation', async () => {
    const { service, typed } = serviceWith()
    const flow = usePeopleOfProject(undefined, typed)
    const retired = person({ canReinstate: true, canRetire: false })

    flow.askReinstate(retired)
    await flow.reinstate()

    expect(service.reinstate).toHaveBeenCalledExactlyOnceWith(retired.id)
    expect(flow.notice).toBe('Reintegrada: Luis Gómez.')
  })

  it('moves only once a project is picked, and only after the confirmation', async () => {
    const { service, typed } = serviceWith()
    const flow = usePeopleOfProject(undefined, typed)
    flow.askMove(person({ canMove: true }))

    await flow.moveToProject()
    expect(service.move).not.toHaveBeenCalled()

    flow.moveProjectId = 'otra-obra'
    await flow.moveToProject()
    expect(service.move).toHaveBeenCalledExactlyOnceWith(person().id, 'otra-obra')
    expect(flow.notice).toBe('Movida de obra: Luis Gómez.')
  })
})
