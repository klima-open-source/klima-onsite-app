import type { AssignmentsService } from '~/features/assignments/services/assignments'
import type { PeopleService } from '~/features/people/services/people'
import { describe, expect, it, vi } from 'vitest'
import { useJoinCode } from '~/composables/useJoinCode'

function serviceWith(overrides: Record<string, unknown> = {}) {
  const service = {
    joinCodeStatus: vi.fn().mockResolvedValue({ rotatedAt: '2026-12-03T10:00:00Z' }),
    rotateJoinCode: vi.fn().mockResolvedValue({ code: 'K7P-2QX' }),
    ...overrides,
  }
  return { service, typed: service as unknown as PeopleService }
}

describe('useJoinCode', () => {
  it('puts no code until the approver confirms that the old one stops working', () => {
    const { service, typed } = serviceWith()
    const flow = useJoinCode(false, typed)

    flow.askRotate()

    expect(flow.rotation.target).toEqual({ project: null })
    expect(service.rotateJoinCode).not.toHaveBeenCalled()
    expect(flow.code).toBeNull()
  })

  it('keeps the code only while the dialog is open, and wipes it when it closes', async () => {
    const flow = useJoinCode(false, serviceWith().typed)
    flow.askRotate()

    await flow.rotate()
    expect(flow.code).toBe('K7P-2QX')
    expect(flow.rotation.target).toBeNull()

    flow.dismiss()
    expect(flow.code).toBeNull()
    expect(JSON.stringify(flow)).not.toContain('K7P-2QX')
  })

  it('shows the server’s refusal and no code', async () => {
    const { typed } = serviceWith({ rotateJoinCode: vi.fn().mockRejectedValue(new Error('No tienes una obra asignada.')) })
    const flow = useJoinCode(false, typed)
    flow.askRotate()

    await flow.rotate()

    expect(flow.code).toBeNull()
    expect(flow.rotation.error?.message).toBe('No tienes una obra asignada.')
  })

  it('reads again when the last code was put, and never keeps a code in that answer', async () => {
    const { service, typed } = serviceWith()
    const flow = useJoinCode(false, typed)
    flow.askRotate()

    await flow.rotate()

    expect(service.joinCodeStatus).toHaveBeenCalledTimes(1)
    expect(flow.status.data).toEqual({ rotatedAt: '2026-12-03T10:00:00Z' })
  })
})

describe('useJoinCode for the office', () => {
  const PROJECT = { id: '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091', name: 'Solé' }
  const assignments = {
    listProjects: vi
      .fn()
      .mockResolvedValueOnce({ items: [{ id: 'otra', name: 'Otra' }], hasMore: true })
      .mockResolvedValueOnce({ items: [PROJECT], hasMore: false }),
  }

  it('lists every project to choose from and puts the code on the one picked', async () => {
    const { service, typed } = serviceWith()
    const flow = useJoinCode(true, typed, assignments as unknown as AssignmentsService)
    await flow.load()

    expect(flow.projects.data).toHaveLength(2)
    flow.projectId = PROJECT.id
    flow.askRotate()
    expect(flow.rotation.target?.project?.name).toBe('Solé')
    await flow.rotate()

    expect(service.rotateJoinCode).toHaveBeenCalledExactlyOnceWith(PROJECT.id)
  })

  it('sends no project when «mi obra» stays chosen, and a resident never reads the projects', async () => {
    const { service, typed } = serviceWith()
    const resident = { listProjects: vi.fn() }
    const flow = useJoinCode(false, typed, resident as unknown as AssignmentsService)
    await flow.load()
    flow.askRotate()
    await flow.rotate()

    expect(resident.listProjects).not.toHaveBeenCalled()
    expect(service.rotateJoinCode).toHaveBeenCalledExactlyOnceWith(undefined)
  })
})
