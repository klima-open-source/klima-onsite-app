/**
 * What the phone sends about a visit, one schema for both sides. None of these
 * carries a position: where the phone is never travels, only the fact the phone
 * derived from it (`place`). Keys the schema does not name are dropped silently
 * (zod's default), so a client that sends a coordinate leaves no trace of it.
 *
 * What the phone only claims (its own clock, its version, which phone) never
 * refuses a visit: when it cannot be read it is left out.
 */
import { z } from 'zod'
import { MAX_VOICE_NOTE_SECONDS } from '~/features/reports/media'
import { MediaKind } from '~/features/reports/types'
import { ClientPlatform } from '~/features/terms/types'
import {
  MAX_FIXES_PER_REQUEST,
  MAX_VISIT_TEXT_CHARS,
  OM_MAX_RADIUS_M,
  OM_MIN_RADIUS_M,
} from '~/features/visits/rules'
import { FixKind, FixStatus, PlaceStatus } from '~/features/visits/types'

const Guid = z.guid('Identificador inválido.')
const IsoDateTime = z.iso.datetime({ offset: true, message: 'Hora inválida.' })

/** The shape of a version the database keeps (1.2, 1.2.3, 1.2.3-beta.2, 1.2.3+45); anything else it calls «desconocida». */
const APP_VERSION_PATTERN = /^[0-9]+(\.[0-9]+){1,3}(-[A-Za-z][0-9A-Za-z.]*)?(\+[0-9A-Za-z]+)?$/

/** The time the phone believes it is as it sends: it corrects the other times, and its absence leaves them as they are. */
const ClientNow = IsoDateTime.optional().catch(undefined)

/** An optional claim of a reading: empty (null) when it is missing or unreadable, never a refusal. */
function claim<T extends z.ZodType>(schema: T) {
  return schema
    .nullish()
    .catch(null)
    .transform((value) => value ?? null)
}

export const VisitOpenRequestSchema = z.object({
  /** Minted by the phone, so that sending the same visit again saves nothing twice. */
  id: Guid,
  projectId: Guid,
  openedAt: IsoDateTime,
  clientNow: ClientNow,
  platform: z.enum(ClientPlatform, 'Plataforma inválida.'),
  appVersion: z.string().max(40).regex(APP_VERSION_PATTERN).optional().catch(undefined),
  deviceId: Guid.optional().catch(undefined),
})

export const VisitFixSchema = z.object({
  id: Guid,
  kind: z.enum(FixKind, 'Datos inválidos.'),
  // The database reads an unknown status as «no reading» and an unknown place as «unknown»: so does the schema.
  status: z.enum(FixStatus).catch(FixStatus.NO_READING),
  capturedAt: IsoDateTime,
  place: z.enum(PlaceStatus).catch(PlaceStatus.UNKNOWN),
  otherProjectId: claim(Guid),
  radiusM: claim(z.number().int().min(OM_MIN_RADIUS_M).max(OM_MAX_RADIUS_M)),
  mocked: claim(z.boolean()),
  elapsedMs: claim(z.number().int().min(0)),
  bootCount: claim(z.number().int()),
  autoTime: claim(z.boolean()),
})

/**
 * The elements are read one by one by the handler with `VisitFixSchema`: one that cannot be
 * read is dropped and counted, never a reason to lose the rest of the batch.
 */
export const VisitFixesRequestSchema = z.object({
  fixes: z.array(z.unknown()).min(1, 'Datos inválidos.').max(MAX_FIXES_PER_REQUEST, 'Datos inválidos.'),
  clientNow: ClientNow,
})

export const VisitCloseRequestSchema = z.object({
  /** Missing or unreadable, the database closes at its own now. */
  closedAt: IsoDateTime.optional().catch(undefined),
  clientNow: ClientNow,
})

/**
 * The fields that ride alongside a photo or voice note of a visit (they arrive as text, in a form).
 * There is no place for where the phone is: a `location` or any other key sent is not read.
 */
export const VisitMediaUploadSchema = z.object({
  /** Minted by the phone, so that sending the same file again saves nothing twice. */
  id: Guid,
  kind: z.enum(MediaKind, 'Datos inválidos.'),
  /** When it was taken, by the phone's clock: missing or unreadable, the database says now. */
  capturedAt: IsoDateTime.optional().catch(undefined),
  clientNow: ClientNow,
  /** Seconds of a voice note; what is not a plausible duration is left out, never a reason to refuse it. */
  durationS: z
    .string()
    .regex(/^\d{1,3}$/)
    .transform(Number)
    .pipe(z.number().max(MAX_VOICE_NOTE_SECONDS))
    .optional()
    .catch(undefined),
})

/** What the technician typed. Each save is a new text: the last one counts, and an empty one clears it. */
export const VisitTextRequestSchema = z.object({
  id: Guid,
  text: z.string('Datos inválidos.').max(MAX_VISIT_TEXT_CHARS, 'El texto es demasiado largo.'),
  writtenAt: IsoDateTime.optional().catch(undefined),
  clientNow: ClientNow,
})

export type VisitOpenRequest = z.infer<typeof VisitOpenRequestSchema>
export type VisitFix = z.infer<typeof VisitFixSchema>
export type VisitMediaUpload = z.infer<typeof VisitMediaUploadSchema>
export type VisitTextRequest = z.infer<typeof VisitTextRequestSchema>
