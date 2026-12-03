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
    linkAccount: vi.fn().mockResolvedValue(null),
    unlinkAccount: vi.fn().mockResolvedValue({ endedAssignments: 1 }),
    erase: vi.fn().mockResolvedValue(null),
    changeRole: vi.fn().mockResolvedValue(null),
    loadKeyQuota: vi.fn().mockResolvedValue({ used: 85, cap: 100 }),
    resetAccess: vi.fn().mockResolvedValue({ activationKey: '48291637' }),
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
    expect(flow.key).toBe('48291637')
    expect(flow.keyOwner).toBe('Luis Gómez')
    flow.dismissKey()
    expect(flow.key).toBeNull()
    expect(JSON.stringify(flow)).not.toContain('48291637')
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
    answer({ activationKey: '48291637' })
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

describe('joining an email account', () => {
  it('asks first, sends the email only after the confirmation, says so and reads the list again', async () => {
    const { service, typed } = serviceWith()
    const flow = usePeopleOfProject(undefined, typed)

    flow.askLink(person())
    flow.linkEmail = ' persona@prueba.test '
    expect(service.linkAccount).not.toHaveBeenCalled()
    await flow.linkAccount()

    expect(service.linkAccount).toHaveBeenCalledExactlyOnceWith(person().id, 'persona@prueba.test')
    expect(flow.link.target).toBeNull()
    expect(flow.linkEmail).toBe('')
    expect(flow.notice).toContain('Luis Gómez')
    expect(service.listPeople).toHaveBeenCalled()
  })

  it('does nothing with no email, and keeps the question open with the server’s words when it refuses', async () => {
    const { service, typed } = serviceWith({
      linkAccount: vi.fn().mockRejectedValue(new Error('No hay una cuenta con ese correo.')),
    })
    const flow = usePeopleOfProject(undefined, typed)
    flow.askLink(person())

    await flow.linkAccount()
    expect(service.linkAccount).not.toHaveBeenCalled()

    flow.linkEmail = 'nadie@prueba.test'
    await flow.linkAccount()
    expect(flow.link.error?.message).toBe('No hay una cuenta con ese correo.')
    expect(flow.link.target).not.toBeNull()
    expect(flow.notice).toBeNull()
  })
})

describe('taking an email account away', () => {
  it('asks first, sends the email and the reason only after the confirmation, and says so', async () => {
    const { service, typed } = serviceWith()
    const flow = usePeopleOfProject(undefined, typed)

    flow.askUnlink(person())
    flow.unlinkEmail = ' persona@prueba.test '
    flow.unlinkReason = ' Correo equivocado '
    expect(service.unlinkAccount).not.toHaveBeenCalled()
    await flow.unlinkAccount()

    expect(service.unlinkAccount).toHaveBeenCalledExactlyOnceWith(person().id, 'persona@prueba.test', 'Correo equivocado')
    expect(flow.unlink.target).toBeNull()
    expect(flow.notice).toContain('Luis Gómez')
    expect(flow.notice).toContain('Terminaron 1 obra(s)')
  })

  it('sends no reason when none was written, and keeps the question open with the server’s words when it refuses', async () => {
    const { service, typed } = serviceWith({
      unlinkAccount: vi.fn().mockRejectedValue(new Error('La persona ya activó su acceso: escribe el motivo.')),
    })
    const flow = usePeopleOfProject(undefined, typed)
    flow.askUnlink(person())
    flow.unlinkEmail = 'persona@prueba.test'

    await flow.unlinkAccount()

    expect(service.unlinkAccount).toHaveBeenCalledExactlyOnceWith(person().id, 'persona@prueba.test', undefined)
    expect(flow.unlink.error?.message).toBe('La persona ya activó su acceso: escribe el motivo.')
    expect(flow.unlink.target).not.toBeNull()
  })
})

describe('erasing, changing a role, the filters and the count of keys', () => {
  it('erases only after the confirmation, says so and keeps the page it was on', async () => {
    const { service, typed } = serviceWith()
    const flow = usePeopleOfProject(undefined, typed)
    await flow.people.reload()

    flow.askErase(person())
    expect(service.erase).not.toHaveBeenCalled()
    await flow.erase()

    expect(service.erase).toHaveBeenCalledExactlyOnceWith(person().id)
    expect(flow.notice).toContain('Luis Gómez')
    expect(service.listPeople).toHaveBeenLastCalledWith(1, {})
  })

  it('changes a role only after the confirmation, and not to nothing', async () => {
    const { service, typed } = serviceWith()
    const flow = usePeopleOfProject(undefined, typed)

    flow.askRoleChange(person())
    flow.newRole = null
    await flow.changeRole()
    expect(service.changeRole).not.toHaveBeenCalled()

    flow.newRole = 'sst' as never
    await flow.changeRole()
    expect(service.changeRole).toHaveBeenCalledExactlyOnceWith(person().id, 'sst')
    expect(flow.roleChange.target).toBeNull()
  })

  it('a filter starts from the first page and travels with every page asked for after it', async () => {
    const { service, typed } = serviceWith()
    const flow = usePeopleOfProject(undefined, typed)

    await flow.applyFilter({ q: '  gómez ', status: 'registrada' as never })
    expect(service.listPeople).toHaveBeenLastCalledWith(1, { q: 'gómez', status: 'registrada' })
    await flow.people.more()
    await flow.people.refresh()
    for (const call of service.listPeople.mock.calls) expect(call[1]).toMatchObject({ q: 'gómez', status: 'registrada' })
  })

  it('reads the keys handed out today, and does without when it cannot', async () => {
    const { typed } = serviceWith()
    const flow = usePeopleOfProject(undefined, typed)
    await flow.loadQuota()
    expect(flow.quota).toEqual({ used: 85, cap: 100 })

    const failing = serviceWith({ loadKeyQuota: vi.fn().mockRejectedValue(new Error('x')) })
    const without = usePeopleOfProject(undefined, failing.typed)
    await without.loadQuota()
    expect(without.quota).toBeNull()
  })
})
