/**
 * Hands the confirmed movements to the external inventory platform, after a confirmation has been answered. The
 * connector (`inventory-connector.ts`) is the only thing that talks to the platform; this is what asks it, and what keeps
 * its answer on the movement. See `docs/inventario-conector.md`.
 *
 * THE BACKLOG IS EVERYONE'S. It does not look at who confirmed: every confirmed movement still `pendiente`, `fallido` or
 * `no_configurado` with fewer than `MAX_PUSH_ATTEMPTS` tries, of every obra, oldest first, in bounded batches and within a
 * total time budget. It runs as the reminders robot (never `service_role`): the database lets only the robot and an admin
 * write the hand-off. A person who was withdrawn, or moved, or never confirms again, still has hers sent.
 *
 * With no platform connected (`connector.configured` false) it does nothing and marks nothing. The moment a real
 * connector is configured, everything waiting is picked up, `no_configurado` included. A final refusal reaches the cap at
 * once and is not retried: an admin reopens it from `/inventario`.
 *
 * Never blocks and never throws: it runs after the response (`afterResponse`), and nothing it finds changes what anyone
 * confirmed. A scheduled daily sweep was left out on purpose: no scheduled route of this repo fits (`oym-sweep` is the O&M
 * visits'); see the comment block of the connector for how to add one.
 */
import type { H3Event } from 'h3'
import type { InventoryConnector, MovementToPush, PushResult } from '~~/server/utils/inventory-connector'
import type { PushableMovement, PushRecord } from '~~/server/utils/inventory-repository'
import { logger } from '~/core/logger'
import {
  MAX_PUSH_ATTEMPTS,
  PUSH_BATCH_SIZE,
  PUSH_SWEEP_BUDGET_MS,
} from '~/features/inventory/rules'
import { ExternalSyncState } from '~/features/inventory/types'
import { clipReply } from '~/features/reports/prompt-text'
import { inventoryConnector, PushOutcome } from '~~/server/utils/inventory-connector'
import { listPendingPushes, recordPush } from '~~/server/utils/inventory-repository'
import { withRobot } from '~~/server/utils/robot-session'

const LOG_SCOPE = 'inventory-sync'
/** What `external_error` holds at most. */
const ERROR_MAX = 300
const CONNECTOR_THREW = 'El conector falló antes de dar una respuesta.'

/** What the connector is given: the confirmed movement, with the platform's SKU if it is linked. */
function toPush(movement: PushableMovement, quantity: number): MovementToPush {
  return {
    id: movement.id,
    kind: movement.kind,
    adjustDirection: movement.adjustDirection,
    quantity,
    unit: movement.unit,
    unitOther: movement.unitOther,
    itemName: movement.itemName,
    itemKey: movement.itemKey,
    platformSku: movement.platformSku,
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
  token: string,
  connector: InventoryConnector,
  movement: PushableMovement,
): Promise<void> {
  // A confirmed movement always has its number (the database insists): one without it is never sent as «0».
  if (movement.quantity === null) {
    logger.error(LOG_SCOPE, new Error(`Movement ${movement.id} has no quantity: left out.`))
    return
  }
  let result: PushResult
  try {
    result = await connector.pushMovement(toPush(movement, movement.quantity))
  } catch (err) {
    // A connector that throws is a failure to try again, not a reason to stop.
    logger.error(LOG_SCOPE, err)
    result = { outcome: PushOutcome.RETRY_LATER, error: CONNECTOR_THREW }
  }
  const record = recordOf(movement, result)
  if (record) await recordPush(event, token, movement.id, record)
}

/**
 * The sweep: batch after batch of what waits, until nothing is left, the time budget is spent, or what is left is only
 * what this sweep already tried. One movement after another (the platform is not asked in parallel). Never throws.
 */
export async function pushPendingMovements(event: H3Event, now: () => number = Date.now): Promise<void> {
  try {
    const connector = inventoryConnector(event)
    if (!connector.configured) return

    await withRobot(event, LOG_SCOPE, async (robot) => {
      const token = await robot.token()
      if (!token) return
      const startedAt = now()
      const tried = new Set<string>()
      while (now() - startedAt < PUSH_SWEEP_BUDGET_MS) {
        const batch = await listPendingPushes(event, token, {
          maxAttempts: MAX_PUSH_ATTEMPTS,
          limit: PUSH_BATCH_SIZE,
          exclude: [...tried],
        })
        if (batch.length === 0) return
        for (const movement of batch) {
          if (now() - startedAt >= PUSH_SWEEP_BUDGET_MS) return
          tried.add(movement.id)
          try {
            await pushOne(event, token, connector, movement)
          } catch (err) {
            // The answer could not be written down: it is tried again by the next sweep.
            logger.error(LOG_SCOPE, err)
          }
        }
      }
    })
  } catch (err) {
    logger.error(LOG_SCOPE, err)
  }
}
