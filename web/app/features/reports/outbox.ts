/**
 * The outbox: every report is written here first and sent from here, so the
 * resident's work is safe the moment they record it, signal or not.
 *
 * Sending is four steps, each one safe to repeat — the report itself, then
 * each photo or voice note, then the review of what was said, then the post to
 * Discord — and the entry records how far it got. A connection that drops
 * halfway resumes at the step that failed instead of starting over, which on a
 * weak rural signal is the difference between a report that eventually arrives
 * and one that never does.
 *
 * A voice report is sent while it is still being recorded: saved, uploaded and
 * reviewed after each capture, so the resident hears what is missing. Only the
 * post waits, until they tap "Enviar" — or until they leave it half-way for
 * `ABANDONED_AFTER_MINUTES`.
 *
 * This file is the decision logic only. Where entries are kept (IndexedDB in
 * the browser, SQLite in the native app) and how they reach the server (HTTP)
 * come in as the two ports below, so the logic is testable without a browser
 * and shared by both clients.
 */
import type { AppError, ErrorCode } from '~/core/errors'
import type { ReviewOutcome } from '~/features/reports/review'
import type { GeoPoint, ReportSubmission } from '~/features/reports/schemas'
import { normalizeError } from '~/core/errors'
import { MAX_MEDIA_BYTES } from '~/features/reports/media'
import { MediaKind } from '~/features/reports/types'

export enum SyncStage {
  /** Only on this phone. */
  PENDING = 'pendiente',
  /** The report is in the database; attachments or the Discord post are not done yet. */
  SAVED = 'guardado',
  DONE = 'enviado',
  /** The server refused the report itself. A person has to look; "Reintentar" queues it again. */
  REJECTED = 'rechazado',
}

/** Why a file was left out of a report that otherwise went through. */
export enum SkipReason {
  TOO_LARGE = 'demasiado-grande',
  UNSUPPORTED = 'tipo-no-admitido',
  /** The server said no, without saying why. */
  REFUSED = 'rechazado',
  /** The phone no longer had it: the browser may clear stored files to free space. */
  MISSING = 'no-esta-en-el-telefono',
}

export interface OutboxMedia {
  id: string
  kind: MediaKind
  mime: string
  uploaded: boolean
  /** Why this file was left out of the report for good: the server refused it, or the phone lost it. */
  skipped?: SkipReason
  /** Where the phone was when it was captured, if it knew. */
  location?: GeoPoint | null
  /** How long a voice note lasts. */
  durationS?: number
}

/** A photo or voice note just taken, before it is in the outbox. */
export interface CapturedMedia {
  meta: Omit<OutboxMedia, 'uploaded'>
  blob: Blob
}

export interface OutboxEntry {
  /**
   * Who wrote it. A phone can be shared — a relief resident signs in on the
   * same one — and the server credits a report to whoever's session sends it,
   * so only its author's session may send it.
   */
  ownerId: string
  /** Entries saved by the app before this one may also carry `kind`: the server ignores it. */
  submission: ReportSubmission
  media: OutboxMedia[]
  stage: SyncStage
  lastError: string | null
  /**
   * The server answered `FORBIDDEN`: the report waits where it is, and is tried
   * again, because the resident may be given access to the project later.
   * Cleared by the first step that works.
   */
  accessRefused?: boolean
  /**
   * True while the resident is still recording it. Missing on entries saved
   * before voice reports, which were finished when saved.
   */
  capturing?: boolean
  lastCaptureAt?: string
  /** What the resident typed instead of saying it. */
  residentText?: string | null
  /** Something was captured since the last review. Missing means never reviewed. */
  needsReview?: boolean
  review?: ReviewOutcome | null
  /** The resident read the notice about files that were left out. */
  skipsAcknowledged?: boolean
}

/**
 * A photo or voice note as the device keeps it: a `Blob` in the browser, a
 * file on disk in the native app. The logic only reads its size, to tell why
 * the server refused it; the gateway knows how to send it.
 */
export interface StoredFile {
  readonly size: number
}

export interface OutboxStore<F extends StoredFile = Blob> {
  list: () => Promise<OutboxEntry[]>
  save: (entry: OutboxEntry) => Promise<void>
  /**
   * Changes an entry where it is kept, read and written in one step. The
   * resident keeps recording while a report is being sent: writing back a copy
   * read before that would erase what they added. Does nothing if it is gone.
   */
  update: (reportId: string, change: (entry: OutboxEntry) => void) => Promise<void>
  remove: (reportId: string) => Promise<void>
  /** The stored file, or null when the phone no longer has it. */
  readBlob: (mediaId: string) => Promise<F | null>
  removeBlob: (mediaId: string) => Promise<void>
}

/** What this phone can keep in its outbox, tried with real writes (`DeviceOutboxStore.probeFiles`). */
export enum FileStorage {
  /** Text and files: voice notes and photos are kept. */
  KEEPS = 'keeps',
  /** Text, but no file: this browser refuses them (a private tab of Safari). */
  NO_FILES = 'no_files',
  /** Not even that, or no space for a file: the phone is full, or its storage is failing. */
  FULL = 'full',
}

/** The two probe writes: a bit of text, then a small file. */
export interface StorageProbe {
  textKept: boolean
  fileKept: boolean
  /** What the file write failed with, when it did. */
  fileError: unknown
}

const QUOTA_EXCEEDED = 'QuotaExceededError'

/** The phone has no space left: the error itself, or the one it wraps. */
export function isQuotaExceeded(err: unknown): boolean {
  const cause = err instanceof Error ? err.cause : undefined
  return [err, cause].some((value) => value instanceof Error && value.name === QUOTA_EXCEEDED)
}

/**
 * Reads the probe. Text refused, or a file refused for lack of space: the
 * storage is full or failing — freeing space is the way out. Text kept and the
 * file refused for any other reason: this browser keeps no files — another tab,
 * or the installed app, is.
 */
export function fileStorageOf(probe: StorageProbe): FileStorage {
  if (!probe.textKept) return FileStorage.FULL
  if (probe.fileKept) return FileStorage.KEEPS
  return isQuotaExceeded(probe.fileError) ? FileStorage.FULL : FileStorage.NO_FILES
}

export interface ReportsGateway<F extends StoredFile = Blob> {
  submit: (submission: ReportSubmission) => Promise<void>
  uploadMedia: (reportId: string, media: OutboxMedia, blob: F) => Promise<void>
  review: (reportId: string, residentText: string | null) => Promise<ReviewOutcome>
  publish: (reportId: string) => Promise<void>
}

export interface SyncResult {
  sent: number
  rejected: number
  /** Kept on the phone because the server said the resident has no access to that project. */
  blocked: number
  /** Saved, but Discord did not take the post; it is tried again next time. */
  unpublished: number
  /** Saved and uploaded, waiting for the resident to tap "Enviar". */
  held: number
  /** Why the run stopped early, or null when it worked through the whole queue. */
  stoppedBy: ErrorCode | null
}

/**
 * Failures that say something about the connection or the session, not about
 * the report. The same report will go through later, so the run stops and
 * everything stays queued.
 */
const RETRY_LATER: readonly ErrorCode[] = ['NETWORK', 'SERVER_ERROR', 'UNAUTHORIZED', 'UNKNOWN']

/**
 * When the review or the post to Discord fails, the report is already in the
 * database: only these stop the run. Anything else — a review that took too
 * long, a thread Discord refuses, an outage on its side — must not hold back
 * the reports behind it. The server reviews a report again when it publishes.
 */
const STOPS_AFTER_SAVING: readonly ErrorCode[] = ['NETWORK', 'UNAUTHORIZED']

/**
 * The server refused access to the project. Unlike a refusal of the report
 * itself, this can change — a coordinator assigns the project — so the report
 * stays queued where it is, and the run goes on with the others.
 */
const ACCESS_REFUSED: ErrorCode = 'FORBIDDEN'

/** How long after the last capture an unsent voice report is taken as finished. */
export const ABANDONED_AFTER_MINUTES = 30

/** How long a sent report stays on the phone, to pre-fill the next ones. */
export const OUTBOX_RETENTION_DAYS = 14

/** How one entry's turn in a run ended. */
enum Delivery {
  SENT = 'sent',
  UNPUBLISHED = 'unpublished',
  HELD = 'held',
}

/**
 * The report holds something said — a voice note or typed text. Photos alone
 * are not reviewed: there is nothing to check yet, and "Te faltó…" before the
 * resident spoke only gets in the way.
 */
export function hasSomethingSaid(entry: Pick<OutboxEntry, 'media' | 'residentText'>): boolean {
  return !!entry.residentText?.trim() || entry.media.some((item) => item.kind === MediaKind.AUDIO)
}

/** "Reintentar": a refused report goes back in the queue; saving a report is repeatable. */
export function retryEntry(entry: OutboxEntry): void {
  if (entry.stage !== SyncStage.REJECTED) return
  entry.stage = SyncStage.PENDING
  entry.lastError = null
}

export function isWaiting(entry: OutboxEntry): boolean {
  return entry.stage === SyncStage.PENDING || entry.stage === SyncStage.SAVED
}

/**
 * Whether the post may go out: the resident tapped "Enviar", or left the report
 * half-way long enough ago that nobody is coming back to it.
 */
/** What tells how long ago a report was last added to. */
export type CaptureTimes = Pick<OutboxEntry, 'capturing' | 'lastCaptureAt'> & {
  submission: Pick<ReportSubmission, 'capturedAt'>
}

export function isReadyToPublish(entry: CaptureTimes, now: Date): boolean {
  if (!entry.capturing) return true
  const lastCapture = Date.parse(entry.lastCaptureAt ?? entry.submission.capturedAt)
  return now.getTime() - lastCapture >= ABANDONED_AFTER_MINUTES * 60_000
}

/**
 * Records that something new was captured: it needs a review, and the half
 * hour before it counts as abandoned starts over. If the post already went out
 * — left half-way, it was posted while the screen still showed it open — the
 * entry goes back in the queue, so the new capture is not stranded on the phone.
 */
export function noteCapture(entry: OutboxEntry, now: Date): void {
  entry.needsReview = true
  entry.lastCaptureAt = now.toISOString()
  if (entry.stage === SyncStage.DONE) entry.stage = SyncStage.SAVED
}

/** What the refusal says about the file: the platform's own statuses, else the size on the phone. */
function skipReason(error: AppError, blob: StoredFile): SkipReason {
  const httpStatus = error.context?.httpStatus
  if (httpStatus === 413 || blob.size > MAX_MEDIA_BYTES) return SkipReason.TOO_LARGE
  if (httpStatus === 415) return SkipReason.UNSUPPORTED
  return SkipReason.REFUSED
}

/** A report that lost files the resident has not been told about yet. */
export interface SkippedNotice {
  reportId: string
  /** Its first capture: the report is named by the moment and the day of it. */
  capturedAt: string
  /** One per cause, in the order first met. */
  reasons: SkipReason[]
}

/** The reports to warn about: sent, but without some file, and not yet dismissed. */
export function skippedNotices(entries: readonly OutboxEntry[]): SkippedNotice[] {
  return entries.flatMap((entry) => {
    if (entry.skipsAcknowledged) return []
    const reasons = [
      ...new Set(entry.media.flatMap((item) => (item.skipped ? [item.skipped] : []))),
    ]
    if (reasons.length === 0) return []
    return [
      {
        reportId: entry.submission.id,
        capturedAt: entry.submission.capturedAt,
        reasons,
      },
    ]
  })
}

/** The resident read it: the notice goes away and stays away. */
export function acknowledgeSkips(entry: OutboxEntry): void {
  entry.skipsAcknowledged = true
}

function clearAccessRefusal(entry: OutboxEntry): void {
  if (entry.accessRefused) entry.accessRefused = false
}

async function readEntry<F extends StoredFile>(
  store: OutboxStore<F>,
  reportId: string,
): Promise<OutboxEntry | undefined> {
  return (await store.list()).find((entry) => entry.submission.id === reportId)
}

/**
 * Works on `entry` as it was when the run started. Anything the resident adds
 * meanwhile changes `lastCaptureAt`; this run then leaves it to the next one,
 * which `useOutbox` always asks for after a capture.
 */
async function sendEntry<F extends StoredFile>(
  entry: OutboxEntry,
  store: OutboxStore<F>,
  gateway: ReportsGateway<F>,
  now: Date,
): Promise<Delivery> {
  const reportId = entry.submission.id
  const isUnchanged = (current: OutboxEntry) => current.lastCaptureAt === entry.lastCaptureAt

  if (entry.stage === SyncStage.PENDING) {
    await gateway.submit(entry.submission)
    await store.update(reportId, (current) => {
      current.stage = SyncStage.SAVED
      clearAccessRefusal(current)
    })
  }

  for (const media of entry.media) {
    if (media.uploaded) continue

    const blob = await store.readBlob(media.id)
    // The browser may evict stored files under storage pressure. A report
    // missing a photo still has to arrive; one stuck forever helps nobody. But
    // it is left out like a refused one, so the resident is told.
    let skipped: SkipReason | null = blob ? null : SkipReason.MISSING
    if (blob) {
      try {
        await gateway.uploadMedia(reportId, media, blob)
      } catch (err) {
        const error = normalizeError(err)
        // A file the server refuses (too big, a type it does not take) will be
        // refused every time, and must not cost the resident the report. Any
        // other failure is about the connection or the session: stop and retry.
        if (error.code !== 'BAD_REQUEST') throw err
        skipped = skipReason(error, blob)
      }
    }

    await store.update(reportId, (current) => {
      const stored = current.media.find((item) => item.id === media.id)
      clearAccessRefusal(current)
      if (stored) {
        stored.uploaded = true
        if (skipped !== null) stored.skipped = skipped
      }
    })
    await store.removeBlob(media.id)
  }

  if (entry.needsReview && !hasSomethingSaid(entry)) {
    // Nothing to review yet; the first voice note or text asks for it again.
    await store.update(reportId, (current) => {
      if (isUnchanged(current)) current.needsReview = false
    })
  } else if (entry.needsReview) {
    try {
      const review = await gateway.review(reportId, entry.residentText ?? null)
      await store.update(reportId, (current) => {
        current.review = review
        current.lastError = null
        // A capture made during the review was not part of it.
        if (isUnchanged(current)) current.needsReview = false
      })
    } catch (err) {
      const error = normalizeError(err)
      if (STOPS_AFTER_SAVING.includes(error.code) || error.code === ACCESS_REFUSED) throw err
      await store.update(reportId, (current) => {
        current.lastError = error.message
      })
    }
  }

  const latest = (await readEntry(store, reportId)) ?? entry
  // Posting now would leave out whatever was captured after this run started.
  if (!isUnchanged(latest) || !isReadyToPublish(latest, now)) return Delivery.HELD

  try {
    await gateway.publish(reportId)
  } catch (err) {
    const error = normalizeError(err)
    if (STOPS_AFTER_SAVING.includes(error.code) || error.code === ACCESS_REFUSED) throw err
    await store.update(reportId, (current) => {
      current.lastError = error.message
    })
    return Delivery.UNPUBLISHED
  }

  await store.update(reportId, (current) => {
    // Captured while the post was going out: it stays queued, and the next run
    // sends the new file, which the server posts on its own.
    if (!isUnchanged(current)) return
    current.stage = SyncStage.DONE
    current.capturing = false
    current.lastError = null
    clearAccessRefusal(current)
  })
  return Delivery.SENT
}

/**
 * Sends everything `ownerId` has waiting, oldest first so the thread reads in
 * order. Other people's reports on the same phone are left for their own
 * session — never sent, never marked as refused.
 */
export async function syncOutbox<F extends StoredFile>(
  store: OutboxStore<F>,
  gateway: ReportsGateway<F>,
  ownerId: string,
  now = new Date(),
): Promise<SyncResult> {
  const waiting = (await store.list())
    .filter((entry) => entry.ownerId === ownerId && isWaiting(entry))
    .sort((a, b) => a.submission.capturedAt.localeCompare(b.submission.capturedAt))

  const result: SyncResult = {
    sent: 0,
    rejected: 0,
    blocked: 0,
    unpublished: 0,
    held: 0,
    stoppedBy: null,
  }

  for (const entry of waiting) {
    try {
      const delivery = await sendEntry(entry, store, gateway, now)
      if (delivery === Delivery.SENT) result.sent += 1
      else if (delivery === Delivery.HELD) result.held += 1
      else result.unpublished += 1
    } catch (err) {
      const error = normalizeError(err)
      const retryLater = RETRY_LATER.includes(error.code)
      // Only a report that never got in is waiting for access. Once it is
      // saved, a refusal means it is past the days it accepts changes: a
      // person has to look, and "Reintentar" is there.
      const refused =
        error.code === ACCESS_REFUSED &&
        (await readEntry(store, entry.submission.id))?.stage === SyncStage.PENDING

      await store.update(entry.submission.id, (current) => {
        current.lastError = error.message
        if (refused) current.accessRefused = true
        else if (!retryLater) current.stage = SyncStage.REJECTED
      })

      if (retryLater) {
        result.stoppedBy = error.code
        return result
      }
      if (refused) result.blocked += 1
      else result.rejected += 1
    }
  }

  return result
}

/** Drops sent reports older than the retention window. Unsent ones are never dropped. */
export async function pruneOutbox<F extends StoredFile>(
  store: OutboxStore<F>,
  today: string,
): Promise<void> {
  const cutoff = new Date(`${today}T00:00:00Z`)
  cutoff.setUTCDate(cutoff.getUTCDate() - OUTBOX_RETENTION_DAYS)
  const cutoffDate = cutoff.toISOString().slice(0, 10)

  for (const entry of await store.list()) {
    if (entry.stage === SyncStage.DONE && entry.submission.reportDate < cutoffDate) {
      await store.remove(entry.submission.id)
    }
  }
}
