import type { H3Event } from 'h3'
import type * as ReportsRepository from '~~/server/utils/reports-repository'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { VarianceReason } from '~/features/reports/types'
import { UserRole } from '~/types/user'
import submit from './index.post'

// What a report may do to the project's blockers, said before anything is saved: each type of report opens
// and closes only its own (the database refuses the rest too; here the person gets a typed answer).

const repository = vi.hoisted(() => ({
  saveReport: vi.fn<typeof ReportsRepository.saveReport>(),
  findBlockerCategories: vi.fn<typeof ReportsRepository.findBlockerCategories>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)

let body: unknown = null
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('setResponseStatus', () => {})

const PROJECT_ID = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const BLOCKER_ID = '6f1c2a7e-0d7b-4d8e-9a51-3c2f1b0e4a11'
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

function newBlocker(category: VarianceReason) {
  return { id: NEW_BLOCKER_ID, description: 'algo', category, owner: null, dueDate: null }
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

beforeEach(() => {
  vi.resetAllMocks()
  repository.findBlockerCategories.mockResolvedValue([])
})

describe('POST /api/reports: each type of report, its own blockers', () => {
  it("a storekeeper cannot close a resident's blocker: refused, nothing saved", async () => {
    body = report({ closedBlockerIds: [BLOCKER_ID] })
    repository.findBlockerCategories.mockResolvedValue([VarianceReason.MATERIALS])

    await expect(submit(eventAs(UserRole.STOREKEEPER))).rejects.toMatchObject({
      data: { status: 'FORBIDDEN' },
    })
    expect(repository.findBlockerCategories).toHaveBeenCalledWith(expect.anything(), PROJECT_ID, [
      BLOCKER_ID,
    ])
    expect(repository.saveReport).not.toHaveBeenCalled()
  })

  it("a resident cannot close an SST's pending item, nor open one", async () => {
    body = report({ closedBlockerIds: [BLOCKER_ID] })
    repository.findBlockerCategories.mockResolvedValue([VarianceReason.SAFETY_WORK])
    await expect(submit(eventAs(UserRole.RESIDENT))).rejects.toMatchObject({
      data: { status: 'FORBIDDEN' },
    })

    body = report({ newBlockers: [newBlocker(VarianceReason.SAFETY_WORK)] })
    await expect(submit(eventAs(UserRole.RESIDENT))).rejects.toMatchObject({
      data: { status: 'BAD_REQUEST' },
    })
    expect(repository.saveReport).not.toHaveBeenCalled()
  })

  it("an SST cannot close a resident's blocker, nor open a missing material", async () => {
    body = report({ closedBlockerIds: [BLOCKER_ID] })
    repository.findBlockerCategories.mockResolvedValue([VarianceReason.MATERIALS])
    await expect(submit(eventAs(UserRole.SAFETY_OFFICER))).rejects.toMatchObject({
      data: { status: 'FORBIDDEN' },
    })

    body = report({ newBlockers: [newBlocker(VarianceReason.MATERIALS)] })
    await expect(submit(eventAs(UserRole.SAFETY_OFFICER))).rejects.toMatchObject({
      data: { status: 'BAD_REQUEST' },
    })
    expect(repository.saveReport).not.toHaveBeenCalled()
  })

  it("what each may open and close goes through: the SST her pending item, the resident the site's", async () => {
    body = report({
      newBlockers: [newBlocker(VarianceReason.SAFETY_WORK)],
      closedBlockerIds: [BLOCKER_ID],
    })
    repository.findBlockerCategories.mockResolvedValue([VarianceReason.SAFETY_WORK])
    await submit(eventAs(UserRole.SAFETY_OFFICER))

    body = report({
      newBlockers: [newBlocker(VarianceReason.MATERIALS)],
      closedBlockerIds: [BLOCKER_ID],
    })
    repository.findBlockerCategories.mockResolvedValue([VarianceReason.SECURITY])
    await submit(eventAs(UserRole.RESIDENT))

    expect(repository.saveReport).toHaveBeenCalledTimes(2)
  })

  it('a report that touches no blocker asks nothing more of the database', async () => {
    body = report()
    await submit(eventAs(UserRole.STOREKEEPER))

    expect(repository.findBlockerCategories).not.toHaveBeenCalled()
    expect(repository.saveReport).toHaveBeenCalledTimes(1)
  })
})
