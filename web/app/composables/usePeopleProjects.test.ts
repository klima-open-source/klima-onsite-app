import { describe, expect, it, vi } from 'vitest'
import { usePeopleProjects } from '~/composables/usePeopleProjects'

const project = (id: string) => ({ id, code: id, name: `Obra ${id}`, region: null, extra: 1 })

describe('usePeopleProjects', () => {
  it('gives the office every project, page after page', async () => {
    const assignments = {
      listProjects: vi
        .fn()
        .mockResolvedValueOnce({ items: [project('a')], hasMore: true })
        .mockResolvedValueOnce({ items: [project('b')], hasMore: false }),
    }
    const reports = { listProjects: vi.fn() }
    const flow = usePeopleProjects(true, assignments as never, reports as never)

    await flow.load()

    expect(flow.projects.data).toEqual([
      { id: 'a', code: 'a', name: 'Obra a' },
      { id: 'b', code: 'b', name: 'Obra b' },
    ])
    expect(reports.listProjects).not.toHaveBeenCalled()
  })

  it('gives a resident only her own, and never reads the office’s list', async () => {
    const assignments = { listProjects: vi.fn() }
    const reports = { listProjects: vi.fn().mockResolvedValue([project('a')]) }
    const flow = usePeopleProjects(false, assignments as never, reports as never)

    await flow.load()

    expect(flow.projects.data).toEqual([{ id: 'a', code: 'a', name: 'Obra a' }])
    expect(assignments.listProjects).not.toHaveBeenCalled()
  })
})
