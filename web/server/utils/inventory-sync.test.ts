import type { H3Event } from 'h3'
import type { InventoryConnector, MovementToPush, PushResult } from '~~/server/utils/inventory-connector'
import type * as Repository from '~~/server/utils/inventory-repository'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { MAX_PUSH_ATTEMPTS, MAX_PUSHES_PER_CONFIRMATION } from '~/features/inventory/rules'
import { ExternalSyncState, InventoryUnit, MovementKind, MovementStatus } from '~/features/inventory/types'
import { PushOutcome } from '~~/server/utils/inventory-connector'
import { pushPendingMovements } from '~~/server/utils/inventory-sync'

// What happens to a confirmed movement after the answer: it is given to the connector, whatever the connector says is
// kept on the movement, a retry is tried on the next confirmation up to the cap, and nothing a connector does can break
// the confirmation. The platform is never real here: `fakeConnector` is the double to copy (docs/inventario-conector.md).

const { listMyAccountIds, listPushable, findPlatformSkus, recordPush, inventoryConnector } = vi.hoisted(() => ({
  listMyAccountIds: vi.fn<(event: H3Event) => Promise<string[]>>(),
  listPushable: vi.fn<typeof Repository.listPushable>(),
  findPlatformSkus: vi.fn<typeof Repository.findPlatformSkus>(),
  recordPush: vi.fn<typeof Repository.recordPush>(),
  inventoryConnector: vi.fn<(event: H3Event) => InventoryConnector>(),
}))
vi.mock('~~/server/utils/reports-repository', () => ({ listMyAccountIds }))
vi.mock('~~/server/utils/inventory-repository', () => ({ listPushable, findPlatformSkus, recordPush }))
vi.mock('~~/server/utils/inventory-connector', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~~/server/utils/inventory-connector')>()),
  inventoryConnector,
}))

const event = { context: { accessToken: 'token' } } as unknown as H3Event

/**
 * THE DOUBLE TO COPY. A connector that answers what it is told to and remembers what it was given, so a test says
 * «the platform failed this once» without any network. Replace `results` per call; the last one repeats.
 */
function fakeConnector(...results: Array<PushResult | Error>) {
  const received: MovementToPush[] = []
  let call = 0
  const connector: InventoryConnector = {
    pushMovement: async (movement) => {
      received.push(movement)
      const result = results[Math.min(call++, results.length - 1)] ?? { outcome: PushOutcome.NOT_CONFIGURED }
      if (result instanceof Error) throw result
      return result
    },
  }
  return { connector, received }
}

function pending(over: Partial<Repository.PushableMovement> = {}): Repository.PushableMovement {
  return {
    id: '60000000-0000-4000-8000-000000000001',
    status: MovementStatus.CONFIRMED,
    spokenAt: '2026-12-03T15:00:00Z',
    confirmedAt: '2026-12-03T15:01:00Z',
    kind: MovementKind.IN,
    adjustDirection: null,
    itemName: 'paneles',
    itemKey: 'panel',
    quantity: 40,
    unit: InventoryUnit.UNIT,
    unitOther: null,
    place: null,
    note: null,
    projectId: 'p1',
    projectCode: '0054',
    projectName: 'Magangué',
    externalSyncState: ExternalSyncState.PENDING,
    externalAttempts: 0,
    ...over,
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  listMyAccountIds.mockResolvedValue(['acc-1'])
  findPlatformSkus.mockResolvedValue(new Map())
  recordPush.mockResolvedValue(undefined)
})

describe('after a confirmation, the platform is told', () => {
  it('asks for her own unsent movements under the cap, and gives each one to the connector with its SKU', async () => {
    const { connector, received } = fakeConnector({ outcome: PushOutcome.SENT, externalRef: 'PLAT-1' })
    inventoryConnector.mockReturnValue(connector)
    listPushable.mockResolvedValue([pending()])
    findPlatformSkus.mockResolvedValue(new Map([['panel', 'SKU-9']]))

    await pushPendingMovements(event)

    expect(listPushable).toHaveBeenCalledWith(event, ['acc-1'], {
      maxAttempts: MAX_PUSH_ATTEMPTS,
      limit: MAX_PUSHES_PER_CONFIRMATION,
    })
    expect(received).toEqual([
      expect.objectContaining({ id: '60000000-0000-4000-8000-000000000001', quantity: 40, platformSku: 'SKU-9', projectCode: '0054' }),
    ])
  })

  it('the movement id is what identifies it to the platform, the same on every try', async () => {
    const { connector, received } = fakeConnector({ outcome: PushOutcome.RETRY_LATER, error: 'sin red' })
    inventoryConnector.mockReturnValue(connector)
    listPushable.mockResolvedValue([pending({ externalSyncState: ExternalSyncState.FAILED, externalAttempts: 1 })])

    await pushPendingMovements(event)
    await pushPendingMovements(event)

    expect(received.map((movement) => movement.id)).toEqual([
      '60000000-0000-4000-8000-000000000001',
      '60000000-0000-4000-8000-000000000001',
    ])
  })

  it('a movement the platform accepted is kept as sent, with its reference and one more attempt', async () => {
    inventoryConnector.mockReturnValue(fakeConnector({ outcome: PushOutcome.SENT, externalRef: 'PLAT-1' }).connector)
    listPushable.mockResolvedValue([pending({ externalAttempts: 1, externalSyncState: ExternalSyncState.FAILED })])

    await pushPendingMovements(event)

    expect(recordPush).toHaveBeenCalledWith(event, '60000000-0000-4000-8000-000000000001', {
      state: ExternalSyncState.SENT,
      ref: 'PLAT-1',
      error: null,
      attempts: 2,
    })
  })

  it('a failure to try again is kept as failed, with its short reason and one more attempt', async () => {
    inventoryConnector.mockReturnValue(
      fakeConnector({ outcome: PushOutcome.RETRY_LATER, error: `sin red\n${'x'.repeat(400)}` }).connector,
    )
    listPushable.mockResolvedValue([pending()])

    await pushPendingMovements(event)

    const [, , record] = recordPush.mock.calls[0] ?? []
    expect(record).toMatchObject({ state: ExternalSyncState.FAILED, ref: null, attempts: 1 })
    expect(record?.error?.length).toBeLessThanOrEqual(300)
    expect(record?.error).not.toContain('\n')
  })

  it('a refusal for good reaches the cap at once, so it is never tried again', async () => {
    inventoryConnector.mockReturnValue(fakeConnector({ outcome: PushOutcome.REJECTED, error: 'artículo desconocido' }).connector)
    listPushable.mockResolvedValue([pending()])

    await pushPendingMovements(event)

    expect(recordPush).toHaveBeenCalledWith(event, expect.any(String), {
      state: ExternalSyncState.FAILED,
      ref: null,
      error: 'artículo desconocido',
      attempts: MAX_PUSH_ATTEMPTS,
    })
  })

  it('a connector that throws is a failure to try again, and the rest still go', async () => {
    const { connector, received } = fakeConnector(new Error('socket hang up'), { outcome: PushOutcome.SENT, externalRef: 'PLAT-2' })
    inventoryConnector.mockReturnValue(connector)
    listPushable.mockResolvedValue([pending(), pending({ id: '60000000-0000-4000-8000-000000000002' })])
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined)

    await expect(pushPendingMovements(event)).resolves.toBeUndefined()

    expect(received).toHaveLength(2)
    expect(recordPush.mock.calls.map(([, , record]) => record.state)).toEqual([ExternalSyncState.FAILED, ExternalSyncState.SENT])
    expect(logged).toHaveBeenCalled()
  })

  it('one movement whose answer cannot be written does not stop the next', async () => {
    inventoryConnector.mockReturnValue(fakeConnector({ outcome: PushOutcome.SENT, externalRef: 'PLAT-3' }).connector)
    listPushable.mockResolvedValue([pending(), pending({ id: '60000000-0000-4000-8000-000000000002' })])
    recordPush.mockRejectedValueOnce(new Error('base caída'))
    vi.spyOn(logger, 'error').mockImplementation(() => undefined)

    await pushPendingMovements(event)

    expect(recordPush).toHaveBeenCalledTimes(2)
  })

  it('never throws, whatever fails', async () => {
    listMyAccountIds.mockRejectedValue(new Error('sin base'))
    vi.spyOn(logger, 'error').mockImplementation(() => undefined)

    await expect(pushPendingMovements(event)).resolves.toBeUndefined()
    expect(recordPush).not.toHaveBeenCalled()
  })

  it('does nothing, and does not even build the connector, when nothing waits', async () => {
    listPushable.mockResolvedValue([])

    await pushPendingMovements(event)

    expect(inventoryConnector).not.toHaveBeenCalled()
  })
})

describe('the retry cap', () => {
  it('only movements under the cap are asked for: the database filter is the cap', async () => {
    inventoryConnector.mockReturnValue(fakeConnector({ outcome: PushOutcome.SENT, externalRef: 'x' }).connector)
    listPushable.mockResolvedValue([])

    await pushPendingMovements(event)

    expect(listPushable.mock.calls[0]?.[2]).toEqual({ maxAttempts: 5, limit: 20 })
  })

  it('the fifth failure is the last: it is recorded with five attempts', async () => {
    inventoryConnector.mockReturnValue(fakeConnector({ outcome: PushOutcome.RETRY_LATER, error: 'sin red' }).connector)
    listPushable.mockResolvedValue([pending({ externalAttempts: MAX_PUSH_ATTEMPTS - 1, externalSyncState: ExternalSyncState.FAILED })])

    await pushPendingMovements(event)

    expect(recordPush.mock.calls[0]?.[2].attempts).toBe(MAX_PUSH_ATTEMPTS)
  })
})

describe('with no platform connected (today)', () => {
  it('the real connector marks the movement as not configured, spends no attempt, and says so in the log once', async () => {
    const { inventoryConnector: real } = await vi.importActual<typeof import('~~/server/utils/inventory-connector')>(
      '~~/server/utils/inventory-connector',
    )
    inventoryConnector.mockImplementation(real)
    listPushable.mockResolvedValue([pending({ externalAttempts: 2, externalSyncState: ExternalSyncState.FAILED })])
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined)

    await pushPendingMovements(event)
    await pushPendingMovements(event)

    expect(recordPush).toHaveBeenCalledWith(event, expect.any(String), {
      state: ExternalSyncState.NOT_CONFIGURED,
      ref: null,
      error: null,
      attempts: 2,
    })
    expect(logged.mock.calls.filter(([scope]) => scope === 'inventory-connector').length).toBeLessThanOrEqual(1)
  })

  it('what was already not configured is not written again', async () => {
    const { inventoryConnector: real } = await vi.importActual<typeof import('~~/server/utils/inventory-connector')>(
      '~~/server/utils/inventory-connector',
    )
    inventoryConnector.mockImplementation(real)
    listPushable.mockResolvedValue([pending({ externalSyncState: ExternalSyncState.NOT_CONFIGURED })])
    vi.spyOn(logger, 'error').mockImplementation(() => undefined)

    await pushPendingMovements(event)

    expect(recordPush).not.toHaveBeenCalled()
  })

  it('never throws, and the factory returns a connector whose only answer is «not configured»', async () => {
    const real = await vi.importActual<typeof import('~~/server/utils/inventory-connector')>('~~/server/utils/inventory-connector')
    const connector = real.inventoryConnector(event)
    vi.spyOn(logger, 'error').mockImplementation(() => undefined)

    await expect(connector.pushMovement({} as MovementToPush)).resolves.toEqual({ outcome: PushOutcome.NOT_CONFIGURED })
    expect(connector.findItem).toBeUndefined()
  })
})
