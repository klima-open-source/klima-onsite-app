/**
 * Hands the confirmed movements to the external inventory platform, after the person's confirmation has been answered.
 * The connector (`inventory-connector.ts`) is the only thing that talks to the platform; this is what asks it, and what
 * keeps its answer on the movement. See `docs/inventario-conector.md`.
 *
 * Never blocks and never throws: it runs after the response (`afterResponse`), with the person's own token, and nothing
 * it finds changes what she confirmed. It retries what was pending or failed on the NEXT confirmation, up to
 * `MAX_PUSH_ATTEMPTS`; a final refusal is not retried; a platform that is not connected leaves `no_configurado` and
 * spends no attempt.
 */
import type { H3Event } from 'h3'
import type { InventoryConnector, MovementToPush, PushResult } from '~~/server/utils/inventory-connector'
import type { PushableMovement, PushRecord } from '~~/server/utils/inventory-repository'
import { logger } from '~/core/logger'
import { MAX_PUSH_ATTEMPTS, MAX_PUSHES_PER_CONFIRMATION } from '~/features/inventory/rules'
import { ExternalSyncState } from '~/features/inventory/types'
import { clipReply } from '~/features/reports/prompt-text'
import { inventoryConnector, PushOutcome } from '~~/server/utils/inventory-connector'
import {
  findPlatformSkus,
  listPushable,
  recordPush,
} from '~~/server/utils/inventory-repository'
import { listMyAccountIds } from '~~/server/utils/reports-repository'

const LOG_SCOPE = 'inventory-sync'
/** What `external_error` holds at most. */
const ERROR_MAX = 300
const CONNECTOR_THREW = 'El conector falló antes de dar una respuesta.'

/** What the connector is given: the confirmed movement, with the platform's SKU if it is linked. */
function toPush(movement: PushableMovement, platformSku: string | null): MovementToPush {
  return {
    id: movement.id,
    kind: movement.kind,
    adjustDirection: movement.adjustDirection,
    // Confirmed movements always have their number (the database insists).
    quantity: movement.quantity ?? 0,
    unit: movement.unit,
    unitOther: movement.unitOther,
    itemName: movement.itemName,
    itemKey: movement.itemKey,
    platformSku,
    place: movement.place,
    note: movement.note,
    projectCode: movement.projectCode,
    projectName: movement.projectName,
    spokenAt: movement.spokenAt,
    confirmedAt: movement.confirmedAt ?? movement.spokenAt,
  }
}

/** What the movement keeps of an answer; null when there is nothing to write. */
function recordOf(movement: PushableMovement, result: PushResult): PushRecord | null {
  switch (result.outcome) {
    case PushOutcome.SENT:
      return { state: ExternalSyncState.SENT, ref: result.externalRef, error: null, attempts: movement.externalAttempts + 1 }
    case PushOutcome.RETRY_LATER:
      return {
        state: ExternalSyncState.FAILED,
        ref: null,
        error: clipReply(result.error, ERROR_MAX),
        attempts: movement.externalAttempts + 1,
      }
    case PushOutcome.REJECTED:
      // Final: the cap is reached at once, so it is never tried again.
      return {
        state: ExternalSyncState.FAILED,
        ref: null,
        error: clipReply(result.error, ERROR_MAX),
        attempts: Math.max(movement.externalAttempts + 1, MAX_PUSH_ATTEMPTS),
      }
    case PushOutcome.NOT_CONFIGURED:
      // Said already: nothing to write, and no attempt spent.
      return movement.externalSyncState === ExternalSyncState.NOT_CONFIGURED
        ? null
        : { state: ExternalSyncState.NOT_CONFIGURED, ref: null, error: null, attempts: movement.externalAttempts }
  }
}

async function pushOne(
  event: H3Event,
  connector: InventoryConnector,
  movement: PushableMovement,
  platformSku: string | null,
): Promise<void> {
  let result: PushResult
  try {
    result = await connector.pushMovement(toPush(movement, platformSku))
  } catch (err) {
    // A connector that throws is a failure to try again, not a reason to stop.
    logger.error(LOG_SCOPE, err)
    result = { outcome: PushOutcome.RETRY_LATER, error: CONNECTOR_THREW }
  }
  const record = recordOf(movement, result)
  if (record) await recordPush(event, movement.id, record)
}

/**
 * Pushes the person's confirmed movements that are still to go: the oldest first, `MAX_PUSHES_PER_CONFIRMATION` at most,
 * one after another (the platform is not asked in parallel). Never throws.
 */
export async function pushPendingMovements(event: H3Event): Promise<void> {
  try {
    const accountIds = await listMyAccountIds(event)
    const pending = await listPushable(event, accountIds, {
      maxAttempts: MAX_PUSH_ATTEMPTS,
      limit: MAX_PUSHES_PER_CONFIRMATION,
    })
    if (pending.length === 0) return

    const connector = inventoryConnector(event)
    // The SKUs of each obra's items, asked once per obra.
    const skus = new Map<string, Map<string, string>>()
    for (const projectId of new Set(pending.map((movement) => movement.projectId))) {
      const keys = pending.filter((movement) => movement.projectId === projectId).map((movement) => movement.itemKey)
      skus.set(projectId, await findPlatformSkus(event, projectId, [...new Set(keys)]))
    }

    for (const movement of pending) {
      try {
        await pushOne(event, connector, movement, skus.get(movement.projectId)?.get(movement.itemKey) ?? null)
      } catch (err) {
        // The answer could not be written down: it is tried again next time.
        logger.error(LOG_SCOPE, err)
      }
    }
  } catch (err) {
    logger.error(LOG_SCOPE, err)
  }
}
