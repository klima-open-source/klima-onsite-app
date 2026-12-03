import type { H3Event } from 'h3'
import type { InventoryConnector, MovementToPush, PushResult } from '~~/server/utils/inventory-connector'
import type * as Repository from '~~/server/utils/inventory-repository'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { MAX_PUSH_ATTEMPTS, PUSH_BATCH_SIZE, PUSH_SWEEP_BUDGET_MS } from '~/features/inventory/rules'
import { ExternalSyncState, InventoryUnit, MovementKind, MovementStatus } from '~/features/inventory/types'
import { PushOutcome } from '~~/server/utils/inventory-connector'
import { pushPendingMovements } from '~~/server/utils/inventory-sync'

// What happens to the confirmed movements after an answer: the sweep takes EVERYONE's backlog as the robot, gives each
// to the connector, keeps what it says on the movement, retries up to the cap, does nothing at all while no platform is
// connected, and nothing a connector does can break anything. The platform is never real here: `fakeConnector` is the
// double to copy (docs/inventario-conector.md).

const { listPendingPushes, recordPush, inventoryConnector, robotToken } = vi.hoisted(() => ({
  listPendingPushes: vi.fn<typeof Repository.listPendingPushes>(),
  recordPush: vi.fn<typeof Repository.recordPush>(),
  inventoryConnector: vi.fn<(event: H3Event) => InventoryConnector>(),
  robotToken: vi.fn<() => Promise<string | null>>(),
}))
vi.mock('~~/server/utils/inventory-repository', () => ({ listPendingPushes, recordPush }))
vi.mock('~~/server/utils/robot-session', () => ({
  withRobot: async (_event: H3Event, _scope: string, work: (robot: { token: () => Promise<string | null> }) => Promise<unknown>) =>
    work({ token: robotToken }),
}))
vi.mock('~~/server/utils/inventory-connector', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~~/server/utils/inventory-connector')>()),
  inventoryConnector,
}))

const event = { context: {} } as unknown as H3Event
const FIRST = '60000000-0000-4000-8000-000000000001'
const SECOND = '60000000-0000-4000-8000-000000000002'

/**
 * THE DOUBLE TO COPY. A connector that answers what it is told to and remembers what it was given, so a test says
 * «the platform failed this once» without any network. The last answer repeats. `configured` is what the sweep asks first.
 */
function fakeConnector(configured: boolean, ...results: Array<PushResult | Error>) {
  const received: MovementToPush[] = []
  let call = 0
  const connector: InventoryConnector = {
    configured,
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
    id: FIRST,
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
    platformSku: null,
    externalSyncState: ExternalSyncState.PENDING,
    externalAttempts: 0,
    ...over,
  }
}

/** The repository answers each batch in turn, then nothing. */
function batches(...answers: Repository.PushableMovement[][]) {
  for (const answer of answers) listPendingPushes.mockResolvedValueOnce(answer)
  listPendingPushes.mockResolvedValue([])
}

beforeEach(() => {
  vi.resetAllMocks()
  robotToken.mockResolvedValue('robot-token')
  recordPush.mockResolvedValue(undefined)
  listPendingPushes.mockResolvedValue([])
  vi.spyOn(logger, 'error').mockImplementation(() => 'logged')
})

describe('the sweep of what waits for the platform', () => {
  it('asks for everyone\'s backlog as the robot, under the cap, and gives each movement to the connector with its SKU', async () => {
    const { connector, received } = fakeConnector(true, { outcome: PushOutcome.SENT, externalRef: 'PLAT-1' })
    inventoryConnector.mockReturnValue(connector)
    batches([pending({ platformSku: 'SKU-9' })])

    await pushPendingMovements(event)

    expect(listPendingPushes).toHaveBeenCalledWith(event, 'robot-token', {
      maxAttempts: MAX_PUSH_ATTEMPTS,
      limit: PUSH_BATCH_SIZE,
      exclude: [],
    })
    expect(received).toEqual([expect.objectContaining({ id: FIRST, quantity: 40, platformSku: 'SKU-9', projectCode: '0054' })])
  })

  it('what it writes is written with the robot\'s token, never a person\'s', async () => {
    inventoryConnector.mockReturnValue(fakeConnector(true, { outcome: PushOutcome.SENT, externalRef: 'PLAT-1' }).connector)
    batches([pending()])

    await pushPendingMovements(event)

    expect(recordPush.mock.calls[0]?.[1]).toBe('robot-token')
  })

  it('goes on batch after batch, never asking again for what it already tried', async () => {
    inventoryConnector.mockReturnValue(fakeConnector(true, { outcome: PushOutcome.RETRY_LATER, error: 'sin red' }).connector)
    batches([pending()], [pending({ id: SECOND })])

    await pushPendingMovements(event)

    expect(listPendingPushes.mock.calls.map(([, , filter]) => filter.exclude)).toEqual([[], [FIRST], [FIRST, SECOND]])
    expect(recordPush).toHaveBeenCalledTimes(2)
  })

  it('stops when its time is up: what is left waits for the next sweep', async () => {
    inventoryConnector.mockReturnValue(fakeConnector(true, { outcome: PushOutcome.SENT, externalRef: 'x' }).connector)
    batches([pending(), pending({ id: SECOND })])
    let clock = 0
    const now = () => {
      clock += PUSH_SWEEP_BUDGET_MS / 2
      return clock
    }

    await pushPendingMovements(event, now)

    expect(recordPush.mock.calls.length).toBeLessThan(2)
  })

  it('the movement id is what identifies it to the platform, the same on every try', async () => {
    const { connector, received } = fakeConnector(true, { outcome: PushOutcome.RETRY_LATER, error: 'sin red' })
    inventoryConnector.mockReturnValue(connector)
    batches([pending({ externalSyncState: ExternalSyncState.FAILED, externalAttempts: 1 })])
    await pushPendingMovements(event)
    batches([pending({ externalSyncState: ExternalSyncState.FAILED, externalAttempts: 2 })])
    await pushPendingMovements(event)

    expect(received.map((movement) => movement.id)).toEqual([FIRST, FIRST])
  })

  it('a movement the platform accepted is kept as sent, with its reference and one more attempt', async () => {
    inventoryConnector.mockReturnValue(fakeConnector(true, { outcome: PushOutcome.SENT, externalRef: 'PLAT-1' }).connector)
    batches([pending({ externalAttempts: 1, externalSyncState: ExternalSyncState.FAILED })])

    await pushPendingMovements(event)

    expect(recordPush).toHaveBeenCalledWith(event, 'robot-token', FIRST, {
      state: ExternalSyncState.SENT,
      ref: 'PLAT-1',
      error: null,
      attempts: 2,
    })
  })

  it('a failure to try again is kept as failed, with its short reason and one more attempt', async () => {
    inventoryConnector.mockReturnValue(
      fakeConnector(true, { outcome: PushOutcome.RETRY_LATER, error: `sin red\n${'x'.repeat(400)}` }).connector,
    )
    batches([pending()])

    await pushPendingMovements(event)

    const record = recordPush.mock.calls[0]?.[3]
    expect(record).toMatchObject({ state: ExternalSyncState.FAILED, ref: null, attempts: 1 })
    expect(record?.error?.length).toBeLessThanOrEqual(300)
    expect(record?.error).not.toContain('\n')
  })

  it('a refusal for good reaches the cap at once, so it is never tried again', async () => {
    inventoryConnector.mockReturnValue(fakeConnector(true, { outcome: PushOutcome.REJECTED, error: 'artículo desconocido' }).connector)
    batches([pending()])

    await pushPendingMovements(event)

    expect(recordPush).toHaveBeenCalledWith(event, 'robot-token', FIRST, {
      state: ExternalSyncState.FAILED,
      ref: null,
      error: 'artículo desconocido',
      attempts: MAX_PUSH_ATTEMPTS,
    })
  })

  it('the fifth failure is the last: it is recorded with five attempts', async () => {
    inventoryConnector.mockReturnValue(fakeConnector(true, { outcome: PushOutcome.RETRY_LATER, error: 'sin red' }).connector)
    batches([pending({ externalAttempts: MAX_PUSH_ATTEMPTS - 1, externalSyncState: ExternalSyncState.FAILED })])

    await pushPendingMovements(event)

    expect(recordPush.mock.calls[0]?.[3].attempts).toBe(MAX_PUSH_ATTEMPTS)
  })

  it('a connector that throws is a failure to try again, and the rest still go', async () => {
    const { connector, received } = fakeConnector(true, new Error('socket hang up'), { outcome: PushOutcome.SENT, externalRef: 'PLAT-2' })
    inventoryConnector.mockReturnValue(connector)
    batches([pending(), pending({ id: SECOND })])

    await expect(pushPendingMovements(event)).resolves.toBeUndefined()

    expect(received).toHaveLength(2)
    expect(recordPush.mock.calls.map(([, , , record]) => record.state)).toEqual([ExternalSyncState.FAILED, ExternalSyncState.SENT])
  })

  it('one movement whose answer cannot be written does not stop the next', async () => {
    inventoryConnector.mockReturnValue(fakeConnector(true, { outcome: PushOutcome.SENT, externalRef: 'PLAT-3' }).connector)
    batches([pending(), pending({ id: SECOND })])
    recordPush.mockRejectedValueOnce(new Error('base caída'))

    await pushPendingMovements(event)

    expect(recordPush).toHaveBeenCalledTimes(2)
  })

  it('a movement with no quantity is never sent as zero', async () => {
    const { connector, received } = fakeConnector(true, { outcome: PushOutcome.SENT, externalRef: 'x' })
    inventoryConnector.mockReturnValue(connector)
    batches([pending({ quantity: null })])

    await pushPendingMovements(event)

    expect(received).toEqual([])
    expect(recordPush).not.toHaveBeenCalled()
  })

  it('never throws, whatever fails', async () => {
    inventoryConnector.mockReturnValue(fakeConnector(true, { outcome: PushOutcome.SENT, externalRef: 'x' }).connector)
    listPendingPushes.mockRejectedValue(new Error('sin base'))

    await expect(pushPendingMovements(event)).resolves.toBeUndefined()
    expect(recordPush).not.toHaveBeenCalled()
  })

  it('does nothing when the robot cannot sign in', async () => {
    inventoryConnector.mockReturnValue(fakeConnector(true, { outcome: PushOutcome.SENT, externalRef: 'x' }).connector)
    robotToken.mockResolvedValue(null)

    await pushPendingMovements(event)

    expect(listPendingPushes).not.toHaveBeenCalled()
  })

  it('a real connector picks up what was waiting as not configured', async () => {
    const { connector, received } = fakeConnector(true, { outcome: PushOutcome.SENT, externalRef: 'PLAT-4' })
    inventoryConnector.mockReturnValue(connector)
    batches([pending({ externalSyncState: ExternalSyncState.NOT_CONFIGURED })])

    await pushPendingMovements(event)

    expect(received).toHaveLength(1)
    expect(recordPush.mock.calls[0]?.[3].state).toBe(ExternalSyncState.SENT)
  })
})

describe('with no platform connected (today)', () => {
  it('the sweep does nothing at all: it asks the database nothing, calls nobody and marks nothing', async () => {
    const { connector, received } = fakeConnector(false)
    inventoryConnector.mockReturnValue(connector)
    batches([pending()])

    await pushPendingMovements(event)

    expect(listPendingPushes).not.toHaveBeenCalled()
    expect(received).toEqual([])
    expect(recordPush).not.toHaveBeenCalled()
    expect(robotToken).not.toHaveBeenCalled()
  })

  it('the factory returns a connector that says it is not configured, never throws and says so in the log once', async () => {
    const real = await vi.importActual<typeof import('~~/server/utils/inventory-connector')>('~~/server/utils/inventory-connector')
    const connector = real.inventoryConnector(event)

    expect(connector.configured).toBe(false)
    await expect(connector.pushMovement({} as MovementToPush)).resolves.toEqual({ outcome: PushOutcome.NOT_CONFIGURED })
    await connector.pushMovement({} as MovementToPush)
    expect(connector.findItem).toBeUndefined()
    expect(vi.mocked(logger.error).mock.calls.filter(([scope]) => scope === 'inventory-connector').length).toBeLessThanOrEqual(1)
  })
})
