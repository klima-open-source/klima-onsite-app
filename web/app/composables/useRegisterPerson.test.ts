import type { usePeopleProjects } from '~/composables/usePeopleProjects'
import type { PeopleService } from '~/features/people/services/people'
import { describe, expect, it, vi } from 'vitest'
import { useRegisterPerson } from '~/composables/useRegisterPerson'
import { person } from '~/features/people/test-fixtures'
import { ClaimableRole } from '~/features/people/types'

const SOLE = { id: '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091', code: 'SOLE', name: 'Solé' }
const OTRA = { id: '5a5b5c5d-6f70-4812-9a3b-4c5d6e7f8091', code: 'OTRA', name: 'Otra' }

function choices(...projects: (typeof SOLE)[]) {
  return { projects: { data: projects } } as unknown as ReturnType<typeof usePeopleProjects>
}

function serviceWith(overrides: Record<string, unknown> = {}) {
  const service = {
    register: vi.fn().mockResolvedValue({ person: person(), activationKey: '48291637' }),
    ...overrides,
  }
  return { service, typed: service as unknown as PeopleService }
}

function fill(flow: ReturnType<typeof useRegisterPerson>) {
  flow.form.cedula = '1.234.567'
  flow.form.name = 'Juan Pérez'
  flow.form.company = 'Klima'
}

describe('useRegisterPerson', () => {
  it('does not open the confirmation, nor call the server, while the form has problems', () => {
    const { service, typed } = serviceWith()
    const flow = useRegisterPerson(false, choices(SOLE), typed)

    flow.ask()

    expect(flow.problems).toEqual(['cedula', 'name', 'company'])
    expect(flow.confirmation.target).toBeNull()
    expect(service.register).not.toHaveBeenCalled()
  })

  it('registers nothing until the confirmation, then sends the normalised cédula on the resident’s own project', async () => {
    const { service, typed } = serviceWith()
    const flow = useRegisterPerson(false, choices(SOLE), typed)
    fill(flow)

    flow.ask()
    expect(service.register).not.toHaveBeenCalled()
    await flow.register()

    expect(service.register).toHaveBeenCalledExactlyOnceWith({
      projectId: SOLE.id,
      cedula: '1234567',
      name: 'Juan Pérez',
      company: 'Klima',
      role: ClaimableRole.STOREKEEPER,
    })
  })

  it('lets a resident register only storekeepers, whatever the form says', () => {
    const flow = useRegisterPerson(false, choices(SOLE), serviceWith().typed)
    flow.form.role = ClaimableRole.RESIDENT
    fill(flow)

    flow.ask()

    expect(flow.roleChoices).toEqual([ClaimableRole.STOREKEEPER])
    expect(flow.confirmation.target?.role).toBe(ClaimableRole.STOREKEEPER)
  })

  it('lets the office choose the role and the project', () => {
    const flow = useRegisterPerson(true, choices(SOLE, OTRA), serviceWith().typed)
    fill(flow)
    flow.form.role = ClaimableRole.SAFETY_OFFICER
    flow.form.projectId = OTRA.id

    flow.ask()

    expect(flow.roleChoices).toEqual(Object.values(ClaimableRole))
    expect(flow.confirmation.target).toMatchObject({ role: 'sst', projectId: OTRA.id })
    expect(flow.projectName).toBe('Otra')
  })

  it('shows the key once, and wipes it and the form when the dialog closes', async () => {
    const flow = useRegisterPerson(false, choices(SOLE), serviceWith().typed)
    fill(flow)
    flow.ask()

    await flow.register()
    expect(flow.key).toBe('48291637')
    expect(flow.confirmation.target).toBeNull()

    flow.dismiss()
    expect(flow.key).toBeNull()
    expect(flow.form.cedula).toBe('')
    expect(JSON.stringify(flow)).not.toContain('48291637')
  })

  it('shows the server’s refusal (a cédula already registered), keeps the question and no key', async () => {
    const { typed } = serviceWith({
      register: vi.fn().mockRejectedValue(new Error('Esa cédula ya está registrada.')),
    })
    const flow = useRegisterPerson(false, choices(SOLE), typed)
    fill(flow)
    flow.ask()

    await flow.register()

    expect(flow.confirmation.error?.message).toBe('Esa cédula ya está registrada.')
    expect(flow.confirmation.target).not.toBeNull()
    expect(flow.key).toBeNull()
  })

  it('ignores a second tap while the first is on its way', async () => {
    let answer: (value: unknown) => void = () => {}
    const { service, typed } = serviceWith({
      register: vi.fn().mockReturnValue(new Promise((resolve) => (answer = resolve))),
    })
    const flow = useRegisterPerson(false, choices(SOLE), typed)
    fill(flow)
    flow.ask()

    const first = flow.register()
    await flow.register()
    answer({ person: person(), activationKey: '48291637' })
    await first

    expect(service.register).toHaveBeenCalledTimes(1)
  })
})
