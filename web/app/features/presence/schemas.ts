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

/** An offset written `±HHMM`, as Java and Kotlin formatters do: read as the `±HH:MM` the standard form uses. */
const COMPACT_OFFSET = /([+-]\d{2})(\d{2})$/

/**
 * `YYYY-MM-DDTHH:MM[:SS[.fraction]]` followed by `Z`, `±HH:MM` or `±HHMM` (what `Date.prototype.toISOString()`
 * writes is the safe choice). A time without an offset is not a moment, and is refused.
 */
const IsoDateTime = z.preprocess(
  (value) => (typeof value === 'string' ? value.replace(COMPACT_OFFSET, '$1:$2') : value),
  z.iso.datetime({ offset: true, message: 'Hora inválida.' }),
)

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
  /**
   * The account that was signed in when the phone recorded the fact. Never who the entry is about (that is the
   * session): the database only refuses an entry whose account is not the session's (`cuenta_distinta`). One
   * that is sent and cannot be read makes the entry unreadable; none sent is not checked.
   */
  accountId: Guid.nullish().transform((value) => value ?? null),
  /**
   * A departure: true when the phone saw the leaving (the system reported the exit under an unbroken watch, or
   * a sharp reading outside came shortly after); false when it only last saw the person on the farm at that
   * time. Not said or unreadable is empty here, and the database stores a departure without `true` as false:
   * a leaving is never assumed seen. An arrival's value is not kept.
   */
  exitObserved: claim(z.boolean()),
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
