import type { H3Event } from 'h3'
import type * as SyncSolarverso from '~~/server/utils/sync-solarverso'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import sync from './sync.post'

const { syncSolarverso } = vi.hoisted(() => ({
  syncSolarverso: vi.fn<typeof SyncSolarverso.syncSolarverso>(),
}))
vi.mock('~~/server/utils/sync-solarverso', () => ({ syncSolarverso }))
vi.mock('~~/server/utils/solarverso', () => ({ isSolarversoConfigured: () => true }))

const requirePermission = vi.fn()
const event = { context: { requirePermission } } as unknown as H3Event

beforeEach(() => {
  syncSolarverso.mockReset()
})

describe('POST /api/projects/sync', () => {
  it('answers what the copy did, and what it did with the farms that operate', async () => {
    syncSolarverso.mockResolvedValue({ updated: 3, added: 1, farms: { updated: 5, added: 2 } })

    await expect(sync(event)).resolves.toEqual({
      updated: 3,
      added: 1,
      farms: { updated: 5, added: 2 },
    })
    expect(requirePermission).toHaveBeenCalledWith('projects:manage')
    expect(syncSolarverso).toHaveBeenCalledWith(event)
  })

  it('says the farms did not go in when that second call failed, keeping the first', async () => {
    syncSolarverso.mockResolvedValue({ updated: 3, added: 1, farms: null })

    await expect(sync(event)).resolves.toMatchObject({ updated: 3, added: 1, farms: null })
  })
})
