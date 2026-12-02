/**
 * How the report screen reads: which action is the one filled button, what the
 * list, the status line and AUDIO say, and which day the screen is on. Pure:
 * the components read the screen and ask here. Nothing here takes a position:
 * where the phone is never decides what the resident may do.
 */
import type { InstallEnv } from '~/features/install/types'
import type { ReportPoint } from '~/features/reports/checklist'
import type { CaptureTimes, OutboxMedia } from '~/features/reports/outbox'
import type { ReviewOutcome } from '~/features/reports/review'
import type { TodayReport } from '~/features/reports/today'
import type { ReportMoment } from '~/features/reports/types'
import { normalizeError } from '~/core/errors'
import { installModeOf } from '~/features/install/install'
import { InstallMode } from '~/features/install/types'
import { CHECKLIST, missingLine } from '~/features/reports/checklist'
import { MicrophoneProblem, PHOTOS_FULL_LINE } from '~/features/reports/media'
import { FileStorage, isQuotaExceeded, isReadyToPublish } from '~/features/reports/outbox'
import { ReviewStatus } from '~/features/reports/review'
import { MAX_RESIDENT_TEXT_CHARS } from '~/features/reports/schemas'
import { MediaKind } from '~/features/reports/types'
import { isAppleMobile } from '~/utils/device'
import { formatClock } from '~/utils/duration'

/** The one action drawn as the filled button; everything else is outlined. */
export enum PrimaryAction {
  /** Nothing said yet: AUDIO. */
  RECORD = 'record',
  /** The review marked something missing: AUDIO, «Di lo que falta». */
  RECORD_MISSING = 'record_missing',
  SEND = 'send',
}

/**
 * What the screen reads of a review: the marks on the five points. Never the
 * keys kept for the app cached on old phones.
 */
export type ReviewMarks = Pick<ReviewOutcome, 'status' | 'covered' | 'missing' | 'inaudible'>

/**
 * `said`: there is a voice note or typed text on the phone. `review`: the
 * marks on the list (`marksOnScreen`); with none — before any review, or when
 * it could not be done — ENVIAR is the filled button: it never waits for one.
 * What is missing is what the list shows as missing, so the button and the
 * title never disagree. `points`: the list on the screen (`checklistFor`), the
 * resident's unless said.
 */
export function primaryAction(state: {
  said: boolean
  review: ReviewMarks | null
  points?: readonly ReportPoint[]
}): PrimaryAction {
  const { said, review, points = CHECKLIST } = state
  if (!said) return PrimaryAction.RECORD
  if (review?.status !== ReviewStatus.REVIEWED) return PrimaryAction.SEND
  if (nothingHeard(review) || missingPoints(review, points).length > 0) {
    return PrimaryAction.RECORD_MISSING
  }
  return PrimaryAction.SEND
}

/**
 * Whether ENVIAR takes a tap: once something was said or written. Nothing else
 * holds it back — not the review, not the signal, not the location.
 */
export function canSend(state: { said: boolean; typed: string }): boolean {
  return state.said || state.typed.trim() !== ''
}

/** What is kept of the text typed instead of speaking: trimmed, within the limit, null when empty. */
export function residentTextOf(typed: string): string | null {
  return typed.trim().slice(0, MAX_RESIDENT_TEXT_CHARS) || null
}

/**
 * Typed and not saved on the phone yet — it is saved a few seconds after the
 * last keystroke, or when the box loses focus. `saved`: the report's text.
 */
export function typedUnsaved(draft: string, saved: string | null | undefined): boolean {
  return residentTextOf(draft) !== (saved ?? null)
}

/** How a point of the list reads after a review: by its icon and weight, not only its colour. */
export enum PointState {
  PENDING = 'pending',
  COVERED = 'covered',
  MISSING = 'missing',
}

/** Nothing at all was heard: the recording is asked for again, not every point flagged. */
function nothingHeard(review: ReviewMarks): boolean {
  return review.inaudible && review.covered.length === 0
}

/**
 * A point's mark, in its own place on the list. When nothing at all was heard
 * the points stay as they were; when only the last note was silent, what the
 * earlier ones said keeps its marks.
 */
export function pointState(item: ReportPoint, review: ReviewMarks | null | undefined): PointState {
  if (review?.status !== ReviewStatus.REVIEWED) return PointState.PENDING
  if (review.covered.includes(item)) return PointState.COVERED
  if (!nothingHeard(review) && review.missing.includes(item)) return PointState.MISSING
  return PointState.PENDING
}

/** The points the list shows as missing. */
function missingPoints(review: ReviewMarks, points: readonly ReportPoint[]): ReportPoint[] {
  return points.filter((item) => pointState(item, review) === PointState.MISSING)
}

/**
 * The sentence for the status line when the review on screen found something
 * missing: null when nothing is missing, nothing was heard (that has its own
 * line) or there is no review.
 */
export function missingStatus(
  review: ReviewMarks | null,
  moment: ReportMoment,
  points: readonly ReportPoint[] = CHECKLIST,
): string | null {
  if (!review || review.status !== ReviewStatus.REVIEWED || nothingHeard(review)) return null
  return missingLine(missingPoints(review, points), moment)
}

/**
 * The marks the list shows. Once the review covers everything captured, its
 * own. While a newer one is due — on its way, or waiting for signal — only what
 * the last one found said: what it found missing may be in the new capture, so
 * nothing is flagged, and nothing is ticked that it did not tick.
 */
export function marksOnScreen(
  review: ReviewMarks | null | undefined,
  due: boolean,
): ReviewMarks | null {
  if (review?.status !== ReviewStatus.REVIEWED) return null
  if (!due) return review
  return { status: ReviewStatus.REVIEWED, covered: review.covered, missing: [], inaudible: false }
}

/**
 * The list's title, counted on the marks it shows: what to tell until every
 * point is said or something is flagged; then «Completo:» or how much is missing.
 */
export function listTitle(
  review: ReviewMarks | null,
  points: readonly ReportPoint[] = CHECKLIST,
): string {
  if (review?.status !== ReviewStatus.REVIEWED || nothingHeard(review)) {
    return 'Cuenta en el audio:'
  }
  const missing = missingPoints(review, points)
  if (missing.length === 1) return 'Te faltó una cosa:'
  if (missing.length > 1) return `Te faltaron ${missing.length} cosas:`
  const allSaid = points.every((item) => pointState(item, review) === PointState.COVERED)
  return allSaid ? 'Completo:' : 'Cuenta en el audio:'
}

/**
 * The line under «AUDIO»: what a tap does now. `audios`: the voice notes saved
 * on this report. `listingToday`: the screen shows today's reports instead of
 * the list — after ENVIAR, or opened with reports sent.
 */
export function audioHint(state: {
  primary: PrimaryAction
  audios: number
  listingToday: boolean
}): string {
  if (state.listingToday) return 'Nuevo reporte'
  if (state.primary === PrimaryAction.RECORD_MISSING) return 'Di lo que falta'
  if (state.audios === 0) return 'Toca y habla'
  if (state.audios === 1) return 'Grabar segundo audio'
  return 'Grabar otro audio'
}

/** «Guardado: 1 audio (0:42)», «Guardado: 2 audios»: the voice notes safe on the phone. */
export function savedLine(media: readonly Pick<OutboxMedia, 'kind' | 'durationS'>[]): string {
  const audios = media.filter((item) => item.kind === MediaKind.AUDIO)
  const [only] = audios
  if (!only) return ''
  if (audios.length > 1) return `Guardado: ${audios.length} audios`
  return only.durationS === undefined
    ? 'Guardado: 1 audio'
    : `Guardado: 1 audio (${formatClock(only.durationS)})`
}

/** The one band under the project, when something about the reports needs saying. */
export enum ScreenBand {
  /** The session expired: nothing leaves the phone until the resident signs in again. */
  SESSION = 'session',
  /** A report the server refused, or held back for lack of access. */
  REPORT_FAILED = 'report_failed',
  /** A report arrived without one of its files. */
  FILE_SKIPPED = 'file_skipped',
  /** Reports waiting with signal and not on their way: something holds them back. */
  STUCK = 'stuck',
  OFFLINE = 'offline',
}

/**
 * One band at a time, always in the same place: the session first, then a
 * report that did not go, a file that did not go, reports stuck with signal,
 * and no signal last. Stuck needs signal, so it never meets the last one.
 */
export function screenBand(state: {
  sessionExpired: boolean
  reportFailed: boolean
  fileSkipped: boolean
  stuck: boolean
  offline: boolean
}): ScreenBand | null {
  if (state.sessionExpired) return ScreenBand.SESSION
  if (state.reportFailed) return ScreenBand.REPORT_FAILED
  if (state.fileSkipped) return ScreenBand.FILE_SKIPPED
  if (state.stuck) return ScreenBand.STUCK
  if (state.offline) return ScreenBand.OFFLINE
  return null
}

/** «1 reporte por enviar.», «3 reportes por enviar.»: the band of reports stuck with signal. */
export function stuckLine(count: number): string {
  return count === 1 ? '1 reporte por enviar.' : `${count} reportes por enviar.`
}

/** What the confirmation after ENVIAR says about the report just sent. */
export enum SentCard {
  /** It went out: «Enviado». */
  SENT = 'sent',
  /** On its way right now: «Enviando…». */
  SENDING = 'sending',
  /**
   * Still on the phone with nothing sending it — no signal, or the last try
   * failed: «Guardado. Se envía solo cuando haya señal.»
   */
  WAITING = 'waiting',
}

/**
 * «Enviado» only for a report that went out; «Enviando…» while the outbox is
 * sending (`syncing`); otherwise it is saved and goes by itself. Nothing for a
 * report that is not among today's.
 */
export function sentCard(
  report: Pick<TodayReport, 'waiting'> | undefined,
  syncing: boolean,
): SentCard | null {
  if (!report) return null
  if (!report.waiting) return SentCard.SENT
  return syncing ? SentCard.SENDING : SentCard.WAITING
}

/**
 * A browser that keeps no files — a private tab of Safari — takes a typed
 * report, but never a voice note or a photo: said before one is lost.
 */
export const NO_FILES_LINE =
  'Este navegador no deja guardar audios ni fotos. Abre la app en una pestaña normal o instálala.'

/** What the status line may have to say, from the most to the least urgent. */
interface StatusState {
  /** Why the screen could not be left just now. */
  leaveNotice: string | null
  /** A capture that could not be kept, in words for its cause. */
  problem: string | null
  /** The microphone could not be opened: what to do about it (`microphoneLine`). */
  microphone: string | null
  /** This browser keeps no voice notes nor photos (`NO_FILES_LINE`). */
  filesUnkept: boolean
  /** The last tap on AUDIO recorded nothing worth keeping. */
  nothingRecorded: boolean
  reviewing: boolean
  /** The review on screen heard nothing in the last voice note. */
  inaudible: boolean
  /** What the review found missing, in one sentence (`missingStatus`). */
  missing: string | null
  /** The report holds as many photos as it takes: why FOTO is off. */
  photosFull: boolean
}

/**
 * The one status line above AUDIO, always the same height: what needs doing
 * before what is going on, and nothing when all is well. `spins` while the
 * review is on its way.
 */
export function screenStatus(state: StatusState): { text: string; spins: boolean } {
  const urgent = state.leaveNotice ?? state.problem ?? state.microphone
  if (urgent) return { text: urgent, spins: false }
  if (state.filesUnkept) return { text: NO_FILES_LINE, spins: false }
  if (state.nothingRecorded) return { text: 'No se grabó. Toca AUDIO y habla.', spins: false }
  if (state.reviewing) return { text: 'Revisando el audio…', spins: true }
  if (state.inaudible) {
    return { text: 'No te escuché bien. Acércate el teléfono y repítelo.', spins: false }
  }
  if (state.photosFull) return { text: PHOTOS_FULL_LINE, spins: false }
  if (state.missing) return { text: state.missing, spins: false }
  return { text: '', spins: false }
}

/** What is under way on the report screen. */
interface UnderWay {
  micOpen: boolean
  /** A voice note just recorded, being saved on the phone. */
  savingAudio: boolean
  addingPhoto: boolean
  finishing: boolean
  /** A voice note the phone could not keep, waiting on screen to be saved or discarded. */
  unsavedAudio: boolean
}

/**
 * Why the report screen cannot be left right now — the day turning, following
 * a link from the menu, signing out — in one line that says what to do;
 * null when it can. The recording comes first: it is what is happening.
 */
export function leaveBlockReason(state: UnderWay): string | null {
  if (state.micOpen) return 'Termina la grabación antes de salir.'
  if (state.savingAudio) return 'Espera a que se guarde el audio antes de salir.'
  if (state.addingPhoto) return 'Espera a que se guarde la foto antes de salir.'
  if (state.finishing) return 'Espera a que termine de enviarse antes de salir.'
  if (state.unsavedAudio) return 'Guarda o descarta el audio antes de salir.'
  return null
}

/**
 * Whether a navigation may go ahead. The way to the sign-in page is the end of
 * a sign-out that already happened: holding it back would leave a signed-out
 * person on the report — sign-out itself asks first.
 */
export function allowsLeaving(state: { toSignIn: boolean; reason: string | null }): boolean {
  return state.toSignIn || state.reason === null
}

/**
 * Whether midnight must wait: while something is being recorded, saved or
 * sent, or while the report in progress is still being worked on — its last
 * capture less than `ABANDONED_AFTER_MINUTES` ago. A report left last night is
 * abandoned: it goes out on its own, and the morning starts on today.
 */
function holdsDay(state: { busy: boolean; inProgress: CaptureTimes | null; now: Date }): boolean {
  const { busy, inProgress, now } = state
  return busy || (!!inProgress && !isReadyToPublish(inProgress, now))
}

/**
 * The one day the report screen is on, and so the day whose reports it lists:
 * the screen's own day while it is held (`holdsDay`) — a report recorded
 * across midnight stays on the day it began — and today once the hold ends.
 */
export function reportDayFor(state: {
  screenDay: string
  today: string
  busy: boolean
  inProgress: CaptureTimes | null
  now: Date
}): string {
  return dayOnScreen(state.screenDay, state.today, holdsDay(state))
}

/**
 * The day the report screen is on. At midnight it turns to the new day —
 * except while a report is under way (`underway`: being recorded, saved or
 * sent, or captured and not sent yet): it would vanish from under the resident.
 */
function dayOnScreen(shownDay: string, today: string, underway: boolean): string {
  return underway ? shownDay : today
}

/** Why a photo or voice note could not be added: each cause is told in its own words. */
export enum CaptureFailure {
  /** The report cannot take it (too many photos, an empty file…): the error's message says why. */
  REFUSED = 'refused',
  /** The phone has no space left to keep it. */
  STORAGE_FULL = 'storage_full',
  /** The phone could not keep it, for another reason. */
  STORAGE = 'storage',
}

export function captureFailureOf(err: unknown): CaptureFailure {
  const error = normalizeError(err)
  if (error.code === 'BAD_REQUEST') return CaptureFailure.REFUSED
  return isQuotaExceeded(err) || isQuotaExceeded(error.cause)
    ? CaptureFailure.STORAGE_FULL
    : CaptureFailure.STORAGE
}

/** A capture the phone itself could not keep. */
export type StorageFailure = Exclude<CaptureFailure, CaptureFailure.REFUSED>

const STORAGE_LINES: Record<StorageFailure, string> = {
  [CaptureFailure.STORAGE_FULL]:
    'No se pudo guardar en el teléfono: no tiene espacio. Libera espacio (fotos o videos viejos) y toca «Reintentar».',
  [CaptureFailure.STORAGE]: 'No se pudo guardar en el teléfono. Toca «Reintentar».',
}

/**
 * What to say when the phone could not keep a capture, by what the phone can
 * keep now (`storage`, probed again after the failure): a browser that keeps
 * no files sends to another tab or the app; a full phone, to free space —
 * never the other way round.
 */
export function storageFailureLine(failure: StorageFailure, storage: FileStorage | null): string {
  if (storage === FileStorage.NO_FILES) return NO_FILES_LINE
  if (storage === FileStorage.FULL) return STORAGE_LINES[CaptureFailure.STORAGE_FULL]
  return STORAGE_LINES[failure]
}

/** Where a resident whose microphone was refused is told to go. */
export enum MicrophoneHelp {
  /** Inside WhatsApp, Gmail…: that browser does not give the microphone, nor has a padlock. */
  OPEN_IN_CHROME = 'open_in_chrome',
  /** The same on an iPhone: Safari. */
  OPEN_IN_SAFARI = 'open_in_safari',
  /** Ajustes → Safari → Micrófono. */
  IPHONE_SETTINGS = 'iphone_settings',
  /** The installed app's permissions, from its icon. */
  ANDROID_APP_SETTINGS = 'android_app_settings',
  /** The padlock next to the address, in a Chrome tab. */
  ANDROID_SITE_SETTINGS = 'android_site_settings',
}

/** The way to a working microphone on this phone, read as the install card reads it. */
export function microphoneHelpOf(
  device: Pick<InstallEnv, 'userAgent' | 'platform' | 'maxTouchPoints' | 'standalone'>,
): MicrophoneHelp {
  const apple = isAppleMobile(device)
  const mode = installModeOf({
    ...device,
    hasPrompt: false,
    installedHere: false,
    hasWakeLock: false,
  })
  if (mode === InstallMode.IN_APP_BROWSER) {
    return apple ? MicrophoneHelp.OPEN_IN_SAFARI : MicrophoneHelp.OPEN_IN_CHROME
  }
  if (apple) return MicrophoneHelp.IPHONE_SETTINGS
  return device.standalone
    ? MicrophoneHelp.ANDROID_APP_SETTINGS
    : MicrophoneHelp.ANDROID_SITE_SETTINGS
}

/** Inside another app's browser: the microphone works only in a real one. */
export function opensElsewhere(help: MicrophoneHelp): boolean {
  return help === MicrophoneHelp.OPEN_IN_CHROME || help === MicrophoneHelp.OPEN_IN_SAFARI
}

const DENIED_LINES: Record<MicrophoneHelp, string> = {
  [MicrophoneHelp.OPEN_IN_CHROME]:
    'El navegador de WhatsApp u otra app no deja usar el micrófono. Ábrela en Chrome.',
  [MicrophoneHelp.OPEN_IN_SAFARI]:
    'El navegador de WhatsApp u otra app no deja usar el micrófono. Copia el enlace y ábrelo en Safari.',
  [MicrophoneHelp.IPHONE_SETTINGS]:
    'Sin permiso para el micrófono: abre Ajustes → Safari → Micrófono y elige «Permitir».',
  [MicrophoneHelp.ANDROID_APP_SETTINGS]:
    'Sin permiso para el micrófono: mantén presionado el ícono de la app → Información → Permisos → Micrófono.',
  [MicrophoneHelp.ANDROID_SITE_SETTINGS]:
    'El micrófono está bloqueado. Toca el candado de arriba y permítelo.',
}

/**
 * What to do when the microphone could not be opened, in one sentence for
 * this phone. Inside another app's browser, whatever the browser said, the
 * way out is a real one.
 */
export function microphoneLine(problem: MicrophoneProblem, help: MicrophoneHelp): string {
  if (opensElsewhere(help) || problem === MicrophoneProblem.DENIED) return DENIED_LINES[help]
  return problem === MicrophoneProblem.MISSING
    ? 'Este teléfono no tiene un micrófono disponible.'
    : 'No se pudo abrir el micrófono. Toca AUDIO otra vez.'
}
