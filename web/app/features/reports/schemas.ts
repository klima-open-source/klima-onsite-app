/**
 * The shape of a report as it travels from the phone to the server. One schema,
 * used on both sides: the form validates against it before queueing, the
 * endpoint validates against it again before touching the database.
 */
import { z } from 'zod'
import {
  ActivityStatus,
  MediaKind,
  SafetyObservationKind,
  VarianceReason,
  Weather,
} from '~/features/reports/types'

// `guid`, not `uuid`: ids come from the database as well as from the phone, and
// Postgres accepts any UUID-shaped value, not only the RFC versions.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const text = (max: number) => z.string().trim().max(max)
const requiredText = (max: number, message: string) => text(max).min(1, message)

export const CrewEntrySchema = z.object({
  company: requiredText(80, 'Falta la empresa.'),
  role: requiredText(80, 'Falta el cargo.'),
  count: z
    .number('Indica cuántas personas.')
    .int('Indica cuántas personas.')
    .min(1, 'Indica cuántas personas.')
    .max(500),
})

export const ReportActivitySchema = z.object({
  description: requiredText(200, 'Describe la actividad.'),
  company: text(80),
  status: z.enum(ActivityStatus),
  /** True when it was committed to in the morning. Only these count towards the plan. */
  planned: z.boolean(),
  progressPct: z.number('Indica el avance en %.').int().min(0).max(100).nullable(),
  varianceReason: z.enum(VarianceReason).nullable(),
  /** The Solarverso schedule item, e.g. `7.1.3`. Optional: not every task is one. */
  edt: z
    .string()
    .regex(/^\d+(\.\d+)*$/)
    .max(20)
    .nullable()
    .optional(),
})

export const NewBlockerSchema = z.object({
  id: z.guid('Identificador inválido.'),
  description: requiredText(300, 'Describe el bloqueo.'),
  category: z.enum(VarianceReason),
  owner: text(80).nullable(),
  dueDate: z.string().regex(ISO_DATE).nullable(),
})

/** Something an SST saw of protection, permits or hazards; the database's limits (`report_safety_observations`). */
export const SafetyObservationSchema = z.object({
  kind: z.enum(SafetyObservationKind),
  description: requiredText(300, 'Describe lo que viste.'),
  area: text(80).min(1).nullable(),
})

export const AbsenceSchema = z.object({
  company: requiredText(80, 'Falta la empresa.'),
  who: text(80),
  count: z.number().int().min(1).max(500),
  reason: text(200).nullable(),
})

export const OvertimeSchema = z.object({
  company: requiredText(80, 'Falta la empresa.'),
  who: text(80),
  people: z.number().int().min(1).max(500),
  hours: z.number().min(0.5).max(24),
  reason: text(200).nullable(),
})

export const GeoPointSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyM: z.number().min(0),
})

/** A position the phone saw while the resident was on the move, kept apart from any report. */
export const LocationPingSchema = GeoPointSchema.extend({
  id: z.guid('Identificador inválido.'),
  capturedAt: z.iso.datetime({ offset: true }),
})

/** The longest report a resident may type instead of saying it. */
export const MAX_RESIDENT_TEXT_CHARS = 4000

/** What the resident said, for the server to turn into a draft. */
export const ReviewRequestSchema = z.object({
  residentText: text(MAX_RESIDENT_TEXT_CHARS).nullable(),
})

/**
 * Not strict, on purpose: the app cached on a phone still sends `kind`, the
 * moment it picked. It is dropped here — the server names the moment itself
 * from the capture time — and never refuses the report.
 */
const ReportSubmissionSchema = z.object({
  /** Minted on the phone, so sending the same report twice saves it once. */
  id: z.guid('Identificador inválido.'),
  projectId: z.guid('Identificador inválido.'),
  /** Ignored by the server, which takes the day from `capturedAt`; kept for the app cached on phones. */
  reportDate: z.string().regex(ISO_DATE),
  capturedAt: z.iso.datetime({ offset: true }),
  weather: z.enum(Weather).nullable(),
  safetyTopic: text(200).nullable(),
  onTrack: z.boolean().nullable(),
  varianceReason: z.enum(VarianceReason).nullable(),
  notes: text(2000).nullable(),
  tomorrowPlan: z.array(requiredText(200, 'Describe la actividad.')).max(30),
  location: GeoPointSchema.nullable(),
  crew: z.array(CrewEntrySchema).max(40),
  activities: z.array(ReportActivitySchema).max(40),
  newBlockers: z.array(NewBlockerSchema).max(20),
  closedBlockerIds: z.array(z.guid('Identificador inválido.')).max(50),
})

/** What the phone sends: the report, plus what time it believes it is as it sends. */
export const ReportSubmissionRequestSchema = ReportSubmissionSchema.extend({
  clientNow: z.iso.datetime({ offset: true }).optional(),
})

export type CrewEntry = z.infer<typeof CrewEntrySchema>
export type ReportActivity = z.infer<typeof ReportActivitySchema>
export type NewBlocker = z.infer<typeof NewBlockerSchema>
export type SafetyObservation = z.infer<typeof SafetyObservationSchema>
export type GeoPoint = z.infer<typeof GeoPointSchema>
export type Absence = z.infer<typeof AbsenceSchema>
export type Overtime = z.infer<typeof OvertimeSchema>
export type LocationPing = z.infer<typeof LocationPingSchema>
export type ReportSubmission = z.infer<typeof ReportSubmissionSchema>

/** The fields that ride alongside an uploaded photo or voice note. */
export const MediaUploadSchema = z.object({
  id: z.guid('Identificador inválido.'),
  kind: z.enum(MediaKind),
  location: GeoPointSchema.nullable().default(null),
})

export type MediaUpload = z.infer<typeof MediaUploadSchema>

/**
 * Where a browser receives notifications, as `PushSubscription.toJSON()` gives
 * it: the push service's address for that browser, and the keys a
 * notification is encrypted with.
 */
export const PushSubscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/, error: 'Suscripción inválida.' }).max(1000),
  keys: z.object({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
})

export type PushTarget = z.infer<typeof PushSubscriptionSchema>

/**
 * What the phone sends to save its subscription. `replaces` comes only from
 * the service worker, for one the browser renewed on its own: the old one's
 * address, which must be the sender's own for the new one to be saved.
 */
export const PushSubscriptionRequestSchema = PushSubscriptionSchema.extend({
  replaces: PushSubscriptionSchema.shape.endpoint.optional(),
})

export type PushSubscriptionRequest = z.infer<typeof PushSubscriptionRequestSchema>

/**
 * What a notification shows, and where tapping it leads: a path inside this
 * app. Notifications with the same `tag` replace each other on the phone.
 */
/** The most a notification body may say. */
export const PUSH_BODY_MAX = 500

export const PushMessageSchema = z.object({
  title: z.string().min(1).max(100),
  body: z.string().max(PUSH_BODY_MAX),
  url: z.string().regex(/^\/(?![/\\])/),
  tag: z.string().max(100).optional(),
})

export type PushMessage = z.infer<typeof PushMessageSchema>
