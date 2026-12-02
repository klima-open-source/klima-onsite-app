import type { H3Event } from 'h3'
import type { BoardMomentRow } from '~/features/reports/types'
import type * as OperatingFarms from '~~/server/utils/operating-farms'
import type * as ReportsRepository from '~~/server/utils/reports-repository'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import board from './board.get'

// The board as the server hands it over: the database's rows, with the farms
// that already operate and have nobody left out.

const repository = vi.hoisted(() => ({
  loadDayBoard: vi.fn<typeof ReportsRepository.loadDayBoard>(),
  listOperatingFarmCodes: vi.fn<typeof ReportsRepository.listOperatingFarmCodes>(),
  listOperatingFarmIds: vi.fn<typeof ReportsRepository.listOperatingFarmIds>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)
vi.mock('~~/server/utils/operating-farms', async (importOriginal) => importOriginal<typeof OperatingFarms>())

vi.stubGlobal('getQuery', () => ({ date: '2026-12-02' }))

const dbRow = (code: string, assignees: string[]): BoardMomentRow => ({
  projectId: `p-${code}`,
  code,
  name: `Obra ${code}`,
  region: null,
  assignees,
  moment: null,
  reports: 0,
  lastAt: null,
  lastBy: null,
  lastSiteStatus: null,
  openBlockers: [],
  siteCodes: [code],
  safetyPendings: [],
})

function eventAsCoordinator() {
  return { context: { requirePermission: vi.fn(), params: {} } } as unknown as H3Event & {
    context: { requirePermission: ReturnType<typeof vi.fn> }
  }
}

beforeEach(() => {
  repository.loadDayBoard.mockReset()
  repository.listOperatingFarmCodes.mockReset()
  vi.spyOn(logger, 'error').mockClear().mockImplementation(() => '')
  repository.loadDayBoard.mockResolvedValue([dbRow('0054', ['Ana']), dbRow('0071', [])])
})

describe('GET /api/board', () => {
  it('leaves out a farm in operation with nobody and no report, and asks for board:read first', async () => {
    repository.listOperatingFarmCodes.mockResolvedValue(new Set(['0071']))
    const event = eventAsCoordinator()

    const rows = await board(event)

    expect(rows.map((row) => row.code)).toEqual(['0054'])
    expect(event.context.requirePermission).toHaveBeenCalledWith('board:read')
  })

  it('never fails because of the farms: if that read fails it is logged and nothing is left out', async () => {
    repository.listOperatingFarmCodes.mockRejectedValue(new Error('down'))

    const rows = await board(eventAsCoordinator())

    expect(rows.map((row) => row.code)).toEqual(['0054', '0071'])
    expect(logger.error).toHaveBeenCalledWith('operating-farms', expect.any(Error))
  })
})
