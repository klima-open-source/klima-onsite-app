import type { VisitFixesOutcome } from '~/features/visits/types'
import { correctedCapturedAt } from '~/features/reports/moments'
import type { VisitFix } from '~/features/visits/schemas'
import { VisitFixesRequestSchema, VisitFixSchema } from '~/features/visits/schemas'
import { parseOrRefuse, requireIdParam } from '~~/server/utils/request'
import { recordVisitFixes } from '~~/server/utils/visits-repository'

/**
 * Stores what the phone says about where it is during a visit: a fact about the farms
 * (`place`), never a position. Each reading's time is corrected with the same `clientNow`
 * and the phone's own is kept. A reading already stored saves nothing and is not an error;
 * one that cannot be read, or that the database could not store, is counted, and the rest goes in.
 */
export default defineEventHandler(async (event): Promise<VisitFixesOutcome> => {
  event.context.requirePermission('visits:create')

  const visitId = requireIdParam(event)
  const { fixes, clientNow } = parseOrRefuse(VisitFixesRequestSchema, await readBody(event))

  const readable: VisitFix[] = []
  for (const raw of fixes) {
    const parsed = VisitFixSchema.safeParse(raw)
    if (parsed.success) readable.push(parsed.data)
  }

  // Even with none left the database is asked, so that who may write to the visit is still checked.
  const now = new Date()
  const stored = await recordVisitFixes(
    event,
    visitId,
    readable.map((fix) => {
      const capturedAt = correctedCapturedAt(fix.capturedAt, clientNow ?? null, now)
      return { ...fix, capturedAt, clientCapturedAt: capturedAt === fix.capturedAt ? null : fix.capturedAt }
    }),
  )
  return { ...stored, dropped: stored.dropped + (fixes.length - readable.length) }
})
