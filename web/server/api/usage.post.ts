import type { UsageReceipt } from '~/features/usage/types'
import { z } from 'zod'
import { splitUsageBatch, USAGE_BATCH } from '~/features/usage/events'
import { parseOrRefuse } from '~~/server/utils/request'
import { saveUsageEvents } from '~~/server/utils/usage-repository'

const BodySchema = z.object({ events: z.array(z.unknown()).min(1).max(USAGE_BATCH) })

/**
 * How the app was used, as the phone queued it. Each event is checked on its
 * own: a malformed one is left out and counted, never a reason to refuse the
 * batch — the phone would otherwise keep sending the same batch forever.
 */
export default defineEventHandler(async (event): Promise<UsageReceipt> => {
  event.context.requirePermission('usage:write')

  const { events } = parseOrRefuse(BodySchema, await readBody(event))
  const { valid, dropped } = splitUsageBatch(events, new Date())
  if (valid.length > 0) await saveUsageEvents(event, valid)

  return { saved: valid.length, dropped }
})
