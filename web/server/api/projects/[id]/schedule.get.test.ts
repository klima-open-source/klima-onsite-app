import type { H3Event } from 'h3'
import type * as ReportsRepository from '~~/server/utils/reports-repository'
import { isError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MilestoneStatus } from '~/features/schedule/types'
import schedule from './schedule.get'

// The route hands over what the repository read for the caller: the permission it asks for, the obra she names, and
// that an obra she does not follow is a 404 and not an empty answer.

const repository = vi.hoisted(() => ({
  loadProjectSchedule: vi.fn<typeof ReportsRepository.loadProjectSchedule>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)

const PROJECT = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'

function eventFor(id: string) {
  const requirePermission = vi.fn()
  const event = { context: { requirePermission, params: { id } } } as unknown as H3Event
  return { event, requirePermission }
}

beforeEach(() => repository.loadProjectSchedule.mockReset())

describe('GET /api/projects/:id/schedule', () => {
  it('asks for schedule:read before anything, and answers what was read for that obra', async () => {
    const answer = {
      projectId: PROJECT,
      progress: 61,
      syncedAt: '2026-12-02T09:00:00+00:00',
      activities: [{ name: 'Cimentaciones', edt: '6.1.6', progress: 39 }],
      plannedOperationDate: '2027-03-04',
      supplies: [{ name: 'Paneles', text: 'En zona franca' }],
      milestones: [
        { name: 'Cableado', progress: 20, expected: 60, delta: -40, status: MilestoneStatus.BEHIND, plannedEnd: null, projectedEnd: null, delayed: false },
        { name: 'Hincado', progress: 80, expected: 60, delta: 20, status: MilestoneStatus.AHEAD, plannedEnd: null, projectedEnd: null, delayed: false },
      ],
    }
    repository.loadProjectSchedule.mockResolvedValue(answer)
    const { event, requirePermission } = eventFor(PROJECT)

    await expect(schedule(event)).resolves.toEqual(answer)
    expect(requirePermission).toHaveBeenCalledWith('schedule:read')
    expect(repository.loadProjectSchedule).toHaveBeenCalledWith(event, PROJECT)
  })

  it('refuses an obra the person does not follow as not found: the database showed her no row', async () => {
    repository.loadProjectSchedule.mockResolvedValue(null)

    await expect(schedule(eventFor(PROJECT).event)).rejects.toSatisfy(
      (err: unknown) => isError(err) && err.statusCode === 404,
    )
  })

  it('refuses an id that is not one before reaching the database', async () => {
    await expect(schedule(eventFor('no-es-un-id').event)).rejects.toSatisfy(
      (err: unknown) => isError(err) && err.statusCode === 400,
    )
    expect(repository.loadProjectSchedule).not.toHaveBeenCalled()
  })
})
