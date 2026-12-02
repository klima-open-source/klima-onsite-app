import type { H3Event } from 'h3'
import type { Project } from '~/features/reports/types'
import type * as ReportsRepository from '~~/server/utils/reports-repository'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SITE_REASONS } from '~/features/reports/checklist'
import { VarianceReason } from '~/features/reports/types'
import { UserRole } from '~/types/user'
import projects from './projects.get'

// What a resident sees when the app asks for their projects. Solarverso is a
// stand-in that fails on any call: the answer must come from the database alone.

const repository = vi.hoisted(() => ({
  listAssignedProjects: vi.fn<typeof ReportsRepository.listAssignedProjects>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)

const solarverso = vi.hoisted(() => {
  const refuse = () => {
    throw new Error('Solarverso must not be asked for the projects list')
  }
  return new Proxy({}, { get: () => refuse })
})
vi.mock('~~/server/utils/solarverso', () => solarverso)

const MAGANGUE: Project = {
  id: '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091',
  code: '0054',
  name: 'Magangué Occidente',
  region: null,
  openBlockers: [],
  site: { latitude: 9.24, longitude: -74.75 },
}

function eventAsResident(role = UserRole.RESIDENT) {
  return {
    context: {
      requirePermission: vi.fn(),
      user: { id: 'ana-id', role },
      accessToken: 'token',
      params: {},
    },
  } as unknown as H3Event
}

beforeEach(() => {
  repository.listAssignedProjects.mockReset()
  repository.listAssignedProjects.mockResolvedValue([MAGANGUE])
})

describe('GET /api/projects', () => {
  it('answers from the database alone', async () => {
    const answer = await projects(eventAsResident())

    expect(answer).toEqual([MAGANGUE])
    expect(answer[0]).not.toHaveProperty('schedule')
  })

  it('offers each person only the open blockers their report may close', async () => {
    await projects(eventAsResident())
    await projects(eventAsResident(UserRole.SAFETY_OFFICER))
    await projects(eventAsResident(UserRole.STOREKEEPER))

    expect(repository.listAssignedProjects.mock.calls.map(([, , reasons]) => reasons)).toEqual([
      SITE_REASONS,
      [VarianceReason.SAFETY_WORK],
      [],
    ])
  })
})
