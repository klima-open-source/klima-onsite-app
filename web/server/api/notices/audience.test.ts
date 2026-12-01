import type { H3Event } from 'h3'
import type { NoticeAudience } from '~/features/notices/types'
import type * as NoticesRepository from '~~/server/utils/notices-repository'
import type * as ReportsRepository from '~~/server/utils/reports-repository'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import audience from './audience.get'

const notices = vi.hoisted(() => ({
  loadNoticeAudience: vi.fn<typeof NoticesRepository.loadNoticeAudience>(),
}))
vi.mock('~~/server/utils/notices-repository', () => notices)
const repository = vi.hoisted(() => ({
  listOperatingFarmIds: vi.fn<typeof ReportsRepository.listOperatingFarmIds>(),
  listOperatingFarmCodes: vi.fn<typeof ReportsRepository.listOperatingFarmCodes>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)

const project = (projectId: string, residentIds: string[]): NoticeAudience => ({
  projectId,
  name: projectId,
  inAll: true,
  residentIds,
})

beforeEach(() => {
  notices.loadNoticeAudience.mockResolvedValue([
    project('works', ['r1']),
    project('farm-idle', []),
    project('farm-staffed', ['r2']),
    project('works-empty', []),
  ])
  repository.listOperatingFarmIds.mockResolvedValue(new Set(['farm-idle', 'farm-staffed']))
})

describe('GET /api/notices/audience', () => {
  it('drops the farms in operation without residents, and nothing else', async () => {
    const requirePermission = vi.fn()
    const event = { context: { requirePermission } } as unknown as H3Event

    const rows = await audience(event)

    expect(rows.map((row) => row.projectId)).toEqual(['works', 'farm-staffed', 'works-empty'])
    expect(requirePermission).toHaveBeenCalledWith('notices:send')
  })
})
