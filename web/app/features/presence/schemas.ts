/**
 * What the phone sends about entering and leaving the company's farms, one schema for both sides. Nothing
 * here is a position: the phone decides inside itself that it entered or left a farm's area and sends only
 * that fact. Keys the schema does not name are dropped silently (zod's default), so a client that sends a
 * coordinate, an accuracy, a distance or an author leaves no trace of it.
 *
 * What the phone only claims (its clock signals, the geofence's radius, whether the position was simulated)
 * never makes an entry unreadable: when it cannot be read it is left empty.
 */
import { z } from 'zod'
import { PRESENCE_MAX_EVENTS_PER_REQUEST } from '~/features/presence/rules'
import { PresenceKind } from '~/features/presence/types'
import { OM_MAX_RADIUS_M, OM_MIN_RADIUS_M } from '~/features/visits/rules'

const INVALID = 'Datos inválidos.'

const Guid = z.guid('Identificador inválido.')
const IsoDateTime = z.iso.datetime({ offset: true, message: 'Hora inválida.' })

/** An optional claim of an entry: empty (null) when it is missing or unreadable, never a refusal. */
function claim<T extends z.ZodType>(schema: T) {
  return schema
    .nullish()
    .catch(null)
    .transform((value) => value ?? null)
}

export const PresenceEventSchema = z.object({
  /** Minted by the phone, once per fact, so that sending it again saves nothing twice. */
  id: Guid,
  projectId: Guid,
  kind: z.enum(PresenceKind, INVALID),
  occurredAt: IsoDateTime,
  /** The random id of this phone for the app (the one the visits carry). */
  deviceId: Guid,
  radiusM: claim(z.number().int().min(OM_MIN_RADIUS_M).max(OM_MAX_RADIUS_M)),
  mocked: claim(z.boolean()),
  elapsedMs: claim(z.number().int().min(0)),
  bootCount: claim(z.number().int()),
  autoTime: claim(z.boolean()),
})

/**
 * The batch. Its elements are read one by one with `PresenceEventSchema`: one that cannot be read is answered
 * `invalido` in its place, never a reason to lose the rest.
 */
export const PresenceEventsRequestSchema = z.object(
  {
    events: z
      .array(z.unknown(), INVALID)
      .min(1, INVALID)
      .max(PRESENCE_MAX_EVENTS_PER_REQUEST, INVALID),
    /** The time the phone believes it is as it sends: it corrects the entries' times. Unreadable, it is left out. */
    clientNow: IsoDateTime.optional().catch(undefined),
  },
  INVALID,
)

export type PresenceEvent = z.infer<typeof PresenceEventSchema>
