/**
 * How the app is used, as events the phone records and the office counts on
 * «Uso». Never what a resident said or typed, nor where they were: an event is
 * its name plus numbers, yes/no answers, fixed choices and at most the id of a
 * project — the schema below refuses anything else, text included.
 *
 * Pure rules, shared by both sides: the phone's is `useUsage`, the server's
 * `server/api/usage.post.ts`.
 */
import type { ErrorCode } from '~/core/errors'
import type { OutboxEntry } from '~/features/reports/outbox'
import { z } from 'zod'
import { InstallMode } from '~/features/install/types'
import type { ReportPoint } from '~/features/reports/checklist'
import { CHECKLIST, ChecklistItem } from '~/features/reports/checklist'
import { momentOf } from '~/features/reports/moments'
import { ReviewStatus } from '~/features/reports/review'
import { MediaKind, ReportMoment } from '~/features/reports/types'
import { Platform } from '~/features/usage/types'

export enum UsageEvent {
  /** The app was opened, or brought back after a while. Starts a new session. */
  APP_OPEN = 'app_open',
  INSTALL_SHOWN = 'install_shown',
  INSTALL_ACCEPTED = 'install_accepted',
  INSTALL_DISMISSED = 'install_dismissed',
  APP_INSTALLED = 'app_installed',
  /** Whether the phone lets the app read the location: told once each time the app is opened. */
  LOCATION_CONSENT = 'location_consent',
  /** The phone would not open the microphone because permission was refused. */
  MIC_DENIED = 'mic_denied',
  /** No longer recorded: the app stopped reading the list aloud. Older phones may still send it. */
  CHECKLIST_LISTENED = 'checklist_listened',
  AUDIO_RECORDED = 'audio_recorded',
  PHOTO_ADDED = 'photo_added',
  /** Typed text saved into the report, each time it changed. */
  TEXT_SAVED = 'text_saved',
  /** A review's answer reached the screen after a capture. */
  REVIEW_SHOWN = 'review_shown',
  /** ENVIAR went through: the report is finished, sent now or when there is signal. */
  REPORT_SENT = 'report_sent',
  /** A photo or voice note the report could not take (too many, empty, too big…). */
  CAPTURE_REFUSED = 'capture_refused',
  NOTICE_ACKNOWLEDGED = 'notice_acknowledged',
  REMINDER_OPT_IN = 'reminder_opt_in',
  /**
   * No longer recorded: a reminder's notification now only brings the app
   * forward, and the app cannot tell it opened it. Older phones may still send it.
   */
  REMINDER_OPENED = 'reminder_opened',
  /** Something failed and the resident was told. */
  ERROR_SHOWN = 'error_shown',
}

/** A phone without signal for days keeps this many, the newest. */
export const USAGE_QUEUE_MAX = 500
/** The most the server takes in one request. */
export const USAGE_BATCH = 100
/** Per person, so the next one to pick up the phone never sends someone else's. */
export const USAGE_STORAGE_PREFIX = 'klima:usage:'
/** Away from the app for less than this, coming back is still the same opening. */
export const OPENING_GAP_MS = 60_000

const SECOND_MS = 1000
const MINUTE_MS = 60 * SECOND_MS
const DAY_MS = 24 * 60 * MINUTE_MS

/**
 * The database takes events from the last 15 days and up to 10 minutes ahead
 * of its clock. The server keeps inside that, so a phone with a wrong clock
 * costs its own events and never the batch they came in.
 */
const MAX_AGE_MS = 14 * DAY_MS
const MAX_AHEAD_MS = 5 * MINUTE_MS

/** Longer than any of these can honestly be; past it, the value is clamped. */
const MAX_ELAPSED_MS = 7 * DAY_MS

// ─── What each event may carry ───────────────────────────────────────────────

/**
 * Which points of the list the review found missing: the points' own values,
 * never what was said. Optional: events from before the five points have none.
 */
const MissingPoints = z.array(z.enum(ChecklistItem)).max(CHECKLIST.length).optional()

/** The part of the day the report belongs to, as the server names it. */
const Moment = z.enum(ReportMoment)
const Count = z.number().int().min(0).max(10_000)
const Elapsed = (unitMs: number) =>
  z
    .number()
    .int()
    .min(0)
    .max(MAX_ELAPSED_MS / unitMs)
const NoProps = z.strictObject({})

/** Every code, so a new one cannot be left out: the type asks for all of them. */
const ERROR_CODES: Record<ErrorCode, true> = {
  NETWORK: true,
  UNAUTHORIZED: true,
  FORBIDDEN: true,
  NOT_FOUND: true,
  CONFLICT: true,
  BAD_REQUEST: true,
  SERVER_ERROR: true,
  UNKNOWN: true,
}
const ErrorCodeSchema = z.custom<ErrorCode>(
  (value) => typeof value === 'string' && Object.hasOwn(ERROR_CODES, value),
)

/** Strict objects: a key that is not listed — a transcript, a note — fails the event. */
const PROPS = {
  [UsageEvent.APP_OPEN]: z.strictObject({ online: z.boolean() }),
  /** Which way the install card offered it: the button, the menu steps, Safari's… */
  [UsageEvent.INSTALL_SHOWN]: z.strictObject({ mode: z.enum(InstallMode) }),
  [UsageEvent.INSTALL_ACCEPTED]: NoProps,
  [UsageEvent.INSTALL_DISMISSED]: NoProps,
  [UsageEvent.APP_INSTALLED]: NoProps,
  [UsageEvent.LOCATION_CONSENT]: z.strictObject({ allowed: z.boolean() }),
  [UsageEvent.MIC_DENIED]: NoProps,
  [UsageEvent.CHECKLIST_LISTENED]: z.strictObject({
    moment: Moment,
    /** It was still the highlighted «Escucha qué contar»: the first listen of the day. */
    firstToday: z.boolean(),
  }),
  [UsageEvent.AUDIO_RECORDED]: z.strictObject({
    moment: Moment,
    seconds: Elapsed(SECOND_MS),
    /** False when the limit, a call or leaving the app ended it. */
    endedByTap: z.boolean(),
  }),
  [UsageEvent.PHOTO_ADDED]: z.strictObject({ moment: Moment }),
  [UsageEvent.TEXT_SAVED]: z.strictObject({ moment: Moment }),
  [UsageEvent.REVIEW_SHOWN]: z.strictObject({
    moment: Moment,
    status: z.enum(ReviewStatus),
    missing: Count,
    missingPoints: MissingPoints,
    inaudible: z.boolean(),
    /** From the last capture until the answer was on screen. */
    waitMs: Elapsed(1),
  }),
  [UsageEvent.REPORT_SENT]: z.strictObject({
    moment: Moment,
    projectId: z.guid(),
    audios: Count,
    photos: Count,
    typed: z.boolean(),
    /** The review had read it; otherwise `missing` says nothing. */
    reviewed: z.boolean(),
    missing: Count,
    missingPoints: MissingPoints,
    secondsFromFirstCapture: Elapsed(SECOND_MS),
    online: z.boolean(),
  }),
  [UsageEvent.CAPTURE_REFUSED]: z.strictObject({ moment: Moment }),
  [UsageEvent.NOTICE_ACKNOWLEDGED]: z.strictObject({ minutesSinceSent: Elapsed(MINUTE_MS) }),
  [UsageEvent.REMINDER_OPT_IN]: z.strictObject({
    /** Said «Sí, avísame» and the phone let reminders through. */
    accepted: z.boolean(),
  }),
  [UsageEvent.REMINDER_OPENED]: z.strictObject({ moment: Moment.nullable() }),
  [UsageEvent.ERROR_SHOWN]: z.strictObject({ code: ErrorCodeSchema }),
} satisfies Record<UsageEvent, z.ZodType>

export type UsageProps = { [E in UsageEvent]: z.infer<(typeof PROPS)[E]> }

const UsageBaseSchema = z.object({
  /** Minted on the phone: an event sent twice is saved once. */
  id: z.guid(),
  sessionId: z.guid(),
  occurredAt: z.iso.datetime({ offset: true }),
  platform: z.enum(Platform),
  /** Opened from the home-screen icon. */
  standalone: z.boolean(),
  appVersion: z.string().min(1).max(40),
})

function variant<E extends UsageEvent>(name: E) {
  return UsageBaseSchema.extend({ name: z.literal(name), props: PROPS[name] })
}

const [firstVariant, ...otherVariants] = Object.values(UsageEvent).map(variant)

/** One event as the phone sends it, its props checked against its own name. */
export const UsageEventSchema = z.discriminatedUnion('name', [firstVariant!, ...otherVariants])

export type UsageRecord = z.infer<typeof UsageEventSchema>

// ─── On the phone ────────────────────────────────────────────────────────────

/** Appends an event, dropping the oldest when the queue is over its cap. */
export function enqueueUsage<T>(queue: readonly T[], event: T): T[] {
  return [...queue, event].slice(-USAGE_QUEUE_MAX)
}

/** The events of a stored queue the server would take; anything else is left behind. */
export function validUsage(queue: readonly unknown[]): UsageRecord[] {
  return queue.flatMap((item) => {
    const parsed = UsageEventSchema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
}

/** Where the queue is kept and where it goes, for `sendQueuedUsage`. */
interface UsageQueuePort {
  read: () => unknown[]
  write: (queue: UsageRecord[]) => void
  send: (batch: UsageRecord[]) => Promise<unknown>
  /** Still signed in as the person who recorded them, and with signal. */
  stillOwner: () => boolean
}

/**
 * Sends the queue in batches, oldest first, removing only what the server
 * took: anything recorded while a batch was on its way stays for the next.
 * Before each batch it checks that whoever recorded them is still the one
 * signed in — the server saves an event in the name of the session sending
 * it. A failed batch throws and leaves the queue as it was.
 */
export async function sendQueuedUsage(port: UsageQueuePort): Promise<void> {
  while (port.stillOwner()) {
    const queue = port.read()
    const pending = validUsage(queue)
    // What the server could never take is let go, not sent forever.
    if (pending.length !== queue.length) port.write(pending)

    const batch = pending.slice(0, USAGE_BATCH)
    if (batch.length === 0) return
    await port.send(batch)

    const sent = new Set(batch.map(({ id }) => id))
    port.write(validUsage(port.read()).filter(({ id }) => !sent.has(id)))
  }
}

/**
 * The kind of device, from its user agent. An iPad says it is a Mac; its touch
 * screen (`navigator.maxTouchPoints`) gives it away.
 */
export function platformOf(userAgent: string, maxTouchPoints = 0): Platform {
  if (/Android/i.test(userAgent)) return Platform.ANDROID
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) {
    return Platform.IOS
  }
  if (/Windows NT|Macintosh|CrOS|X11/.test(userAgent)) return Platform.DESKTOP
  return Platform.OTHER
}

/**
 * Whether coming back to the app is a new opening: only after being away for
 * at least `OPENING_GAP_MS`. FOTO hides the page on Android while the camera is
 * open; coming back from it is the same opening, however long ago that began.
 */
export function isNewOpening(hiddenAt: number | null, now: number): boolean {
  return hiddenAt !== null && now - hiddenAt >= OPENING_GAP_MS
}

/** Whole units from `sinceMs` to `now`, kept within what the schema takes. */
function elapsed(sinceMs: number, now: Date, unitMs: number): number {
  const ms = now.getTime() - sinceMs
  if (!Number.isFinite(ms)) return 0
  return Math.round(Math.min(Math.max(ms, 0), MAX_ELAPSED_MS) / unitMs)
}

/**
 * REPORT_SENT for a report just finished: what it carries, how the review
 * left it, and how long it took from the start of its first capture to ENVIAR.
 */
export function reportSentProps(
  entry: OutboxEntry,
  online: boolean,
  now: Date,
): UsageProps[UsageEvent.REPORT_SENT] {
  // ENVIAR does not wait for a review: one that predates the last capture says
  // nothing about what was sent.
  const reviewed = entry.review?.status === ReviewStatus.REVIEWED && entry.needsReview !== true
  const count = (kind: MediaKind) => entry.media.filter((item) => item.kind === kind).length
  return {
    moment: momentOf(entry.submission.capturedAt),
    projectId: entry.submission.projectId,
    audios: count(MediaKind.AUDIO),
    photos: count(MediaKind.PHOTO),
    typed: Boolean(entry.residentText?.trim()),
    reviewed,
    missing: reviewed ? (entry.review?.missing.length ?? 0) : 0,
    ...(reviewed && entry.review ? { missingPoints: knownPoints(entry.review.missing) } : {}),
    // The report carries when its first capture began: the tap on AUDIO, the camera opening.
    secondsFromFirstCapture: elapsed(Date.parse(entry.submission.capturedAt), now, SECOND_MS),
    online,
  }
}

/**
 * The points of the site's list among `points`: a review saved before it held others the server
 * would refuse, and the SST's and the storekeeper's points are not counted here.
 */
function knownPoints(points: readonly ReportPoint[]): ChecklistItem[] {
  return CHECKLIST.filter((item) => points.includes(item))
}

/** REVIEW_SHOWN for the review now on screen; null while there is none. */
export function reviewShownProps(
  entry: OutboxEntry,
  now: Date,
): UsageProps[UsageEvent.REVIEW_SHOWN] | null {
  const review = entry.review
  if (!review) return null
  return {
    moment: momentOf(entry.submission.capturedAt),
    status: review.status,
    missing: review.missing.length,
    missingPoints: knownPoints(review.missing),
    inaudible: review.inaudible,
    waitMs: elapsed(Date.parse(entry.lastCaptureAt ?? entry.submission.capturedAt), now, 1),
  }
}

/** NOTICE_ACKNOWLEDGED: how long the notice waited for its «Entendido». */
export function noticeAckProps(
  createdAt: string,
  now: Date,
): UsageProps[UsageEvent.NOTICE_ACKNOWLEDGED] {
  return { minutesSinceSent: elapsed(Date.parse(createdAt), now, MINUTE_MS) }
}

// ─── On the server ───────────────────────────────────────────────────────────

/**
 * Splits a batch into the events to save and a count of the ones left out:
 * malformed, carrying something they should not, or stamped by a clock that
 * is off. Each is judged alone; a bad one never costs the others.
 */
export function splitUsageBatch(
  events: readonly unknown[],
  now: Date,
): { valid: UsageRecord[]; dropped: number } {
  const earliest = now.getTime() - MAX_AGE_MS
  const latest = now.getTime() + MAX_AHEAD_MS
  const valid: UsageRecord[] = []

  for (const item of events) {
    const parsed = UsageEventSchema.safeParse(item)
    if (!parsed.success) continue
    const at = Date.parse(parsed.data.occurredAt)
    if (at >= earliest && at <= latest) valid.push(parsed.data)
  }
  return { valid, dropped: events.length - valid.length }
}
