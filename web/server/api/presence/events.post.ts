import type { PresenceReceipt } from '~/features/presence/types'
import type { PresenceEventToStore } from '~~/server/utils/presence-repository'
import { PresenceEventSchema, PresenceEventsRequestSchema } from '~/features/presence/schemas'
import { PresenceOutcome } from '~/features/presence/types'
import { correctedCapturedAt } from '~/features/reports/moments'
import { recordPresenceEvents } from '~~/server/utils/presence-repository'
import { parseOrRefuse } from '~~/server/utils/request'

/** The entry's own id when it has a readable one: the phone tells by it which entry an answer is about. */
function idOf(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null) return null
  const parsed = PresenceEventSchema.shape.id.safeParse((raw as { id?: unknown }).id)
  return parsed.success ? parsed.data : null
}

/**
 * Stores what the phone says about entering and leaving the company's farms: which farm, entered or left,
 * when — never where the person is. Each entry's time is corrected with the same `clientNow` and the phone's
 * own is kept. Every entry is answered in its place: one that cannot be read is `invalido` and the rest goes
 * in, so a bad entry never keeps a batch in the phone's queue. The body is never logged.
 */
export default defineEventHandler(async (event): Promise<PresenceReceipt> => {
  event.context.requirePermission('presence:write')

  const { events, clientNow } = parseOrRefuse(PresenceEventsRequestSchema, await readBody(event))

  const now = new Date()
  const read = events.map((raw) => PresenceEventSchema.safeParse(raw))
  const readable = read.flatMap((parsed): PresenceEventToStore[] => {
    if (!parsed.success) return []
    const occurredAt = correctedCapturedAt(parsed.data.occurredAt, clientNow ?? null, now)
    const clientOccurredAt = occurredAt === parsed.data.occurredAt ? null : parsed.data.occurredAt
    return [{ ...parsed.data, occurredAt, clientOccurredAt }]
  })

  // The database answers one outcome per entry it is given, in order (the repository checks it).
  const outcomes = (readable.length > 0 ? await recordPresenceEvents(event, readable) : []).values()

  return {
    results: read.map((parsed, index) => ({
      id: idOf(events[index]),
      outcome: parsed.success
        ? (outcomes.next().value ?? PresenceOutcome.INVALID)
        : PresenceOutcome.INVALID,
    })),
  }
})
