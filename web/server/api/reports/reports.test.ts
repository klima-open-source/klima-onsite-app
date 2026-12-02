import type { H3Event } from 'h3'
import type * as ReportsRepository from '~~/server/utils/reports-repository'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { VarianceReason } from '~/features/reports/types'
import { UserRole } from '~/types/user'
import submit from './index.post'

// What a report may do to the project's blockers: each type of report opens and closes only its own. A field
// report is worth more than a stale blocker reference, so what its type may not touch is dropped, said in the
// log, and the rest of the report is saved (the database refuses the rest too, for a call made by hand).

const repository = vi.hoisted(() => ({
  saveReport: vi.fn<typeof ReportsRepository.saveReport>(),
  findOpenBlockerReasons: vi.fn<typeof ReportsRepository.findOpenBlockerReasons>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)

let body: unknown = null
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('setResponseStatus', () => {})

const PROJECT_ID = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const SITE_BLOCKER = '6f1c2a7e-0d7b-4d8e-9a51-3c2f1b0e4a11'
const SAFETY_PENDING = '7a2d3b8f-1e8c-4e9f-8b62-4d3a2c1f5b22'
const ELSEWHERE = '8b3e4c9a-2f9d-4fa0-9c73-5e4b3d2a6c33'
const NEW_BLOCKER_ID = '0b9f3c1d-7e2a-4c5b-8d6e-1f2a3b4c5d6e'

function report(changes: Record<string, unknown> = {}) {
  return {
    id: '3c4d5e6f-7081-4923-ab4c-5d6e7f809102',
    projectId: PROJECT_ID,
    reportDate: '2026-11-30',
    capturedAt: '2026-11-30T12:00:00.000Z',
    weather: null,
    safetyTopic: null,
    onTrack: null,
    varianceReason: null,
    notes: null,
    tomorrowPlan: [],
    location: null,
    crew: [],
    activities: [],
    newBlockers: [],
    closedBlockerIds: [],
    ...changes,
  }
}

function newBlocker(category: VarianceReason, id = NEW_BLOCKER_ID) {
  return { id, description: 'algo', category, owner: null, dueDate: null }
}

function eventAs(role: UserRole): H3Event {
  return {
    context: {
      requirePermission: vi.fn(),
      user: { id: 'persona', role },
      accessToken: 'token',
      params: {},
    },
  } as unknown as H3Event
}

/** What was handed to the database to save. */
function saved() {
  const [, submission] = repository.saveReport.mock.calls.at(-1) ?? []
  return { newBlockers: submission?.newBlockers, closedBlockerIds: submission?.closedBlockerIds }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(logger, 'error').mockImplementation(() => '')
  repository.findOpenBlockerReasons.mockResolvedValue([
    { id: SITE_BLOCKER, category: VarianceReason.MATERIALS },
    { id: SAFETY_PENDING, category: VarianceReason.SAFETY_WORK },
  ])
})

describe('POST /api/reports: each type of report, its own blockers', () => {
  it("a resident's report listing an SST pending item is saved without it, and the rest as sent", async () => {
    body = report({ closedBlockerIds: [SITE_BLOCKER, SAFETY_PENDING], notes: 'Se resolvió todo' })

    await submit(eventAs(UserRole.RESIDENT))

    expect(repository.findOpenBlockerReasons).toHaveBeenCalledWith(expect.anything(), PROJECT_ID, [
      SITE_BLOCKER,
      SAFETY_PENDING,
    ])
    expect(saved().closedBlockerIds).toEqual([SITE_BLOCKER])
    expect(repository.saveReport.mock.calls[0]?.[1]).toMatchObject({ notes: 'Se resolvió todo' })
    expect(logger.error).toHaveBeenCalledWith('reports', expect.any(Error))
  })

  it('a resident never opens a pending item of safety: the report is saved without it', async () => {
    body = report({
      newBlockers: [
        newBlocker(VarianceReason.SAFETY_WORK),
        newBlocker(VarianceReason.MATERIALS, SITE_BLOCKER),
      ],
    })

    await submit(eventAs(UserRole.RESIDENT))

    expect(saved().newBlockers?.map((blocker) => blocker.category)).toEqual([
      VarianceReason.MATERIALS,
    ])
  })

  it('a storekeeper closes nothing and opens only what does not add up', async () => {
    body = report({
      closedBlockerIds: [SITE_BLOCKER],
      newBlockers: [
        newBlocker(VarianceReason.MATERIALS),
        newBlocker(VarianceReason.SECURITY, SITE_BLOCKER),
      ],
    })

    await submit(eventAs(UserRole.STOREKEEPER))

    expect(saved()).toEqual({
      closedBlockerIds: [],
      newBlockers: [newBlocker(VarianceReason.SECURITY, SITE_BLOCKER)],
    })
  })

  it("an SST closes her pending items and never a resident's blocker", async () => {
    body = report({
      closedBlockerIds: [SITE_BLOCKER, SAFETY_PENDING],
      newBlockers: [newBlocker(VarianceReason.SAFETY_WORK)],
    })

    await submit(eventAs(UserRole.SAFETY_OFFICER))

    expect(saved()).toEqual({
      closedBlockerIds: [SAFETY_PENDING],
      newBlockers: [newBlocker(VarianceReason.SAFETY_WORK)],
    })
  })

  it('an id that is no open blocker of the project goes through untouched, as before (the database ignores it)', async () => {
    body = report({ closedBlockerIds: [ELSEWHERE] })

    await submit(eventAs(UserRole.RESIDENT))

    expect(saved().closedBlockerIds).toEqual([ELSEWHERE])
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('a report that touches no blocker asks nothing more of the database, and logs nothing', async () => {
    body = report()
    await submit(eventAs(UserRole.STOREKEEPER))

    expect(repository.findOpenBlockerReasons).not.toHaveBeenCalled()
    expect(repository.saveReport).toHaveBeenCalledTimes(1)
    expect(logger.error).not.toHaveBeenCalled()
  })
})
