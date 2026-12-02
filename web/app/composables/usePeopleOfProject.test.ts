import type { PeopleService } from '~/features/people/services/people'
import { describe, expect, it, vi } from 'vitest'
import { usePeopleOfProject } from '~/composables/usePeopleOfProject'
import { person } from '~/features/people/test-fixtures'
import { PersonStatus } from '~/features/people/types'

function serviceWith(overrides: Record<string, unknown> = {}) {
  const service = {
    listPeople: vi.fn().mockResolvedValue({ items: [person()], hasMore: false }),
    retire: vi.fn().mockResolvedValue(null),
    reinstate: vi.fn().mockResolvedValue(null),
    ...overrides,
  }
  return { service, typed: service as unknown as PeopleService }
}

describe('usePeopleOfProject', () => {
  it('retires only after the confirmation, then reads the list again', async () => {
    const { service, typed } = serviceWith()
    const flow = usePeopleOfProject(typed)

    flow.askRetire(person())
    expect(service.retire).not.toHaveBeenCalled()
    await flow.retire()

    expect(service.retire).toHaveBeenCalledExactlyOnceWith(person().id)
    expect(service.listPeople).toHaveBeenCalledTimes(1)
    expect(flow.notice).toBe('Retirada: Luis Gómez.')
  })

  it('does not ask to retire someone the caller may not (a resident and a non-storekeeper) or who is retired', () => {
    const flow = usePeopleOfProject(serviceWith().typed)

    flow.askRetire(person({ canRetire: false }))
    flow.askRetire(person({ status: PersonStatus.RETIRED }))

    expect(flow.retirement.target).toBeNull()
  })

  it('reinstates a retired person only after the confirmation', async () => {
    const { service, typed } = serviceWith()
    const flow = usePeopleOfProject(typed)
    const retired = person({ status: PersonStatus.RETIRED, canRetire: false })

    flow.askReinstate(person())
    expect(flow.reinstatement.target).toBeNull()
    flow.askReinstate(retired)
    expect(service.reinstate).not.toHaveBeenCalled()
    await flow.reinstate()

    expect(service.reinstate).toHaveBeenCalledExactlyOnceWith(retired.id)
    expect(flow.notice).toBe('Reintegrada: Luis Gómez.')
  })

  it('shows the server’s refusal and keeps the person in the list', async () => {
    const { typed } = serviceWith({ retire: vi.fn().mockRejectedValue(new Error('No puedes retirar a esta persona.')) })
    const flow = usePeopleOfProject(typed)
    flow.askRetire(person())

    await flow.retire()

    expect(flow.retirement.error?.message).toBe('No puedes retirar a esta persona.')
    expect(flow.retirement.target).not.toBeNull()
    expect(flow.notice).toBeNull()
  })
})
