import type { OutboxEntry } from '~/features/reports/outbox'
import type { ReviewOutcome } from '~/features/reports/review'
import { describe, expect, it } from 'vitest'
import { AppError, normalizeError } from '~/core/errors'
import { CHECKLIST, checklistFor, ChecklistItem, SafetyPoint, StorePoint } from '~/features/reports/checklist'
import { MAX_PHOTOS_PER_REPORT, MicrophoneProblem } from '~/features/reports/media'
import { ABANDONED_AFTER_MINUTES, FileStorage, SyncStage } from '~/features/reports/outbox'
import {
  allowsLeaving,
  audioHint,
  canSend,
  CaptureFailure,
  captureFailureOf,
  leaveBlockReason,
  listTitle,
  missingStatus,
  marksOnScreen,
  NO_FILES_LINE,
  MicrophoneHelp,
  microphoneHelpOf,
  microphoneLine,
  PointState,
  pointState,
  PrimaryAction,
  primaryAction,
  reportDayFor,
  savedLine,
  ScreenBand,
  screenBand,
  screenStatus,
  SentCard,
  sentCard,
  storageFailureLine,
  stuckLine,
  typedUnsaved,
} from '~/features/reports/report-screen'
import { ReviewStatus } from '~/features/reports/review'
import { entryInProgress } from '~/features/reports/today'
import { MediaKind, ReportMoment, ReportType } from '~/features/reports/types'

function review(overrides: Partial<ReviewOutcome> = {}): ReviewOutcome {
  return {
    status: ReviewStatus.REVIEWED,
    covered: [],
    missing: [],
    prompt: null,
    inaudible: false,
    unusablePhotoIds: [],
    summary: [],
    plan: [],
    tomorrowPlan: [],
    ...overrides,
  }
}

describe('primaryAction', () => {
  it('sending never waits for a position', () => {
    // Neither the filled button nor whether ENVIAR works takes a location: there is none to wait for.
    expect(primaryAction({ said: true, review: null })).toBe(PrimaryAction.SEND)
    expect(canSend({ said: true, typed: '' })).toBe(true)
  })

  it('the filled button is AUDIO until something is said, then what is missing, then ENVIAR', () => {
    const missing = review({ missing: [ChecklistItem.DONE, ChecklistItem.SUPPLIES] })
    expect(primaryAction({ said: false, review: null })).toBe(PrimaryAction.RECORD)
    expect(primaryAction({ said: true, review: missing })).toBe(PrimaryAction.RECORD_MISSING)
    expect(primaryAction({ said: true, review: review() })).toBe(PrimaryAction.SEND)
  })

  it('is AUDIO until something is said, even with a photo taken', () => {
    expect(primaryAction({ said: false, review: null })).toBe(PrimaryAction.RECORD)
  })

  it('is recording again when nothing could be heard', () => {
    const inaudible = review({ inaudible: true, missing: [ChecklistItem.PEOPLE] })
    expect(primaryAction({ said: true, review: inaudible })).toBe(PrimaryAction.RECORD_MISSING)
  })

  it('agrees with the list: a silent last note after all four were said asks for nothing', () => {
    const allSaid = review({ covered: [...Object.values(ChecklistItem)], inaudible: true })
    expect(listTitle(allSaid)).toBe('Completo:')
    expect(primaryAction({ said: true, review: allSaid })).toBe(PrimaryAction.SEND)
  })

  it('asks to record again when nothing at all was heard, with nothing flagged', () => {
    const nothingHeard = review({ inaudible: true, missing: [...Object.values(ChecklistItem)] })
    expect(listTitle(nothingHeard)).toBe('Cuenta en el audio:')
    expect(primaryAction({ said: true, review: nothingHeard })).toBe(PrimaryAction.RECORD_MISSING)
  })

  it('is ENVIAR while the review is on its way, when it could not be done, or without signal', () => {
    const unavailable = review({
      status: ReviewStatus.UNAVAILABLE,
      missing: [ChecklistItem.SUPPLIES],
    })
    expect(primaryAction({ said: true, review: unavailable })).toBe(PrimaryAction.SEND)
    expect(primaryAction({ said: true, review: null })).toBe(PrimaryAction.SEND)
  })
})

describe('typedUnsaved', () => {
  it('is false while what is typed is what the report keeps', () => {
    expect(typedUnsaved('', null)).toBe(false)
    expect(typedUnsaved('', undefined)).toBe(false)
    expect(typedUnsaved('Hoy vinieron 6', 'Hoy vinieron 6')).toBe(false)
    // Saved trimmed: the spaces around it were never going to be kept.
    expect(typedUnsaved('  Hoy vinieron 6 ', 'Hoy vinieron 6')).toBe(false)
  })

  it('is true for text typed since the last save, or never saved', () => {
    expect(typedUnsaved('Hoy vinieron 6', null)).toBe(true)
    expect(typedUnsaved('Hoy vinieron 6 de Solé', 'Hoy vinieron 6')).toBe(true)
  })

  it('is true when the box was emptied and the report still has its text', () => {
    expect(typedUnsaved('   ', 'Hoy vinieron 6')).toBe(true)
  })
})

describe('canSend', () => {
  it('needs something said or written, nothing else', () => {
    expect(canSend({ said: false, typed: '' })).toBe(false)
    expect(canSend({ said: false, typed: '   ' })).toBe(false)
    expect(canSend({ said: false, typed: 'Hoy vinieron 6 de Solé' })).toBe(true)
  })
})

describe('listTitle', () => {
  it('asks what to tell until a review marks the points', () => {
    expect(listTitle(null)).toBe('Cuenta en el audio:')
    expect(listTitle(review({ status: ReviewStatus.UNAVAILABLE }))).toBe('Cuenta en el audio:')
  })

  it('says how many points are missing: none, one or several', () => {
    expect(listTitle(review({ covered: [...Object.values(ChecklistItem)] }))).toBe('Completo:')
    expect(listTitle(review({ missing: [ChecklistItem.PEOPLE] }))).toBe('Te faltó una cosa:')
    expect(
      listTitle(
        review({
          missing: [ChecklistItem.DONE, ChecklistItem.BLOCKERS, ChecklistItem.SUPPLIES],
        }),
      ),
    ).toBe('Te faltaron 3 cosas:')
  })

  it('counts nothing as missing when nothing at all was heard: the status asks to repeat', () => {
    const nothingHeard = review({ inaudible: true, missing: [...Object.values(ChecklistItem)] })
    expect(listTitle(nothingHeard)).toBe('Cuenta en el audio:')
  })
})

describe('the SST\'s and the storekeeper\'s lists on the screen', () => {
  const SAFETY = checklistFor(ReportType.SAFETY)
  const STORE = checklistFor(ReportType.STORE)

  it('a safety review that said everything is complete on its own list', () => {
    const allSaid = review({ covered: [...SAFETY] })
    expect(listTitle(allSaid, SAFETY)).toBe('Completo:')
    expect(primaryAction({ said: true, review: allSaid, points: SAFETY })).toBe(PrimaryAction.SEND)
    // Read against the resident's list it would never be complete: the list is the report's.
    expect(listTitle(allSaid)).toBe('Cuenta en el audio:')
  })

  it('counts and names what is missing of the report\'s own points', () => {
    const missing = review({ covered: [SafetyPoint.TALK], missing: [SafetyPoint.PROTECTION, SafetyPoint.PENDING] })
    expect(listTitle(missing, SAFETY)).toBe('Te faltaron 2 cosas:')
    expect(primaryAction({ said: true, review: missing, points: SAFETY })).toBe(PrimaryAction.RECORD_MISSING)
    expect(pointState(SafetyPoint.PROTECTION, missing)).toBe(PointState.MISSING)
    expect(pointState(SafetyPoint.TALK, missing)).toBe(PointState.COVERED)

    const one = review({ covered: [StorePoint.MOVEMENTS], missing: [StorePoint.RUNNING_LOW] })
    expect(missingStatus(one, ReportMoment.AFTERNOON, STORE)).toBe('Te faltó contar qué está por agotarse.')
    expect(listTitle(one, STORE)).toBe('Te faltó una cosa:')
  })

  it('a resident\'s screen is unchanged: her list is the default one', () => {
    const missing = review({ missing: [ChecklistItem.PEOPLE] })
    expect(listTitle(missing)).toBe(listTitle(missing, CHECKLIST))
    expect(missingStatus(missing, ReportMoment.MORNING)).toBe('Te faltó contar si está toda la gente.')
    expect(primaryAction({ said: true, review: missing })).toBe(PrimaryAction.RECORD_MISSING)
  })
})

describe('marksOnScreen', () => {
  const last = review({
    covered: [ChecklistItem.DONE, ChecklistItem.PEOPLE],
    missing: [ChecklistItem.BLOCKERS, ChecklistItem.SUPPLIES],
  })

  it('keeps what the last review found said while the next one is due, and flags nothing', () => {
    // A second audio is on its way to the review, or waits for signal: it may say what was missing.
    const marks = marksOnScreen(last, true)
    expect(pointState(ChecklistItem.DONE, marks)).toBe(PointState.COVERED)
    expect(pointState(ChecklistItem.PEOPLE, marks)).toBe(PointState.COVERED)
    expect(pointState(ChecklistItem.BLOCKERS, marks)).toBe(PointState.PENDING)
    expect(listTitle(marks)).toBe('Cuenta en el audio:')
    expect(primaryAction({ said: true, review: marks })).toBe(PrimaryAction.SEND)
  })

  it('never ticks a point the last review did not cover', () => {
    const marks = marksOnScreen(last, true)
    expect(marks?.covered).toEqual([ChecklistItem.DONE, ChecklistItem.PEOPLE])
    expect(marks?.inaudible).toBe(false)
  })

  it('is the review itself once it covers everything captured, and nothing without one', () => {
    expect(marksOnScreen(last, false)).toBe(last)
    expect(marksOnScreen(null, true)).toBeNull()
    expect(marksOnScreen(review({ status: ReviewStatus.UNAVAILABLE }), false)).toBeNull()
  })
})

describe('audioHint', () => {
  const hint = (primary: PrimaryAction, audios: number, listingToday = false) =>
    audioHint({ primary, audios, listingToday })

  it('tells what a tap on AUDIO does in each state', () => {
    expect(hint(PrimaryAction.RECORD, 0)).toBe('Toca y habla')
    expect(hint(PrimaryAction.SEND, 1)).toBe('Grabar segundo audio')
    expect(hint(PrimaryAction.SEND, 2)).toBe('Grabar otro audio')
    expect(hint(PrimaryAction.SEND, 5)).toBe('Grabar otro audio')
    expect(hint(PrimaryAction.RECORD_MISSING, 1)).toBe('Di lo que falta')
    expect(hint(PrimaryAction.RECORD, 0, true)).toBe('Nuevo reporte')
  })

  it('asks for the first audio when the report so far is only written', () => {
    expect(hint(PrimaryAction.SEND, 0)).toBe('Toca y habla')
  })
})

describe('screenBand', () => {
  const calm = {
    sessionExpired: false,
    reportFailed: false,
    fileSkipped: false,
    stuck: false,
    offline: false,
  }

  it('shows one band at a time: session, a report, a file, reports stuck, then no signal', () => {
    expect(screenBand(calm)).toBeNull()
    expect(screenBand({ ...calm, offline: true })).toBe(ScreenBand.OFFLINE)
    expect(screenBand({ ...calm, stuck: true, offline: true })).toBe(ScreenBand.STUCK)
    expect(screenBand({ ...calm, fileSkipped: true, stuck: true })).toBe(ScreenBand.FILE_SKIPPED)
    expect(screenBand({ ...calm, reportFailed: true, fileSkipped: true })).toBe(
      ScreenBand.REPORT_FAILED,
    )
    expect(
      screenBand({
        sessionExpired: true,
        reportFailed: true,
        fileSkipped: true,
        stuck: true,
        offline: true,
      }),
    ).toBe(ScreenBand.SESSION)
  })

  it('shows reports waiting with signal and not on their way: «Enviar ahora» is there', () => {
    expect(screenBand({ ...calm, stuck: true })).toBe(ScreenBand.STUCK)
  })
})

describe('stuckLine', () => {
  it('counts the reports waiting', () => {
    expect(stuckLine(1)).toBe('1 reporte por enviar.')
    expect(stuckLine(3)).toBe('3 reportes por enviar.')
  })
})

describe('sentCard', () => {
  const report = (waiting: boolean) => ({
    id: 'r1',
    capturedAt: '2026-11-30T15:00:00.000Z',
    moment: ReportMoment.MORNING,
    waiting,
  })

  it('says «Enviado» only once the report went out', () => {
    expect(sentCard(report(false), false)).toBe(SentCard.SENT)
    expect(sentCard(report(false), true)).toBe(SentCard.SENT)
  })

  it('says «Enviando…» while the send is under way, never «Guardado» with signal going', () => {
    expect(sentCard(report(true), true)).toBe(SentCard.SENDING)
  })

  it('says it is saved and goes by itself when nothing is sending it: no signal, or the last try failed', () => {
    expect(sentCard(report(true), false)).toBe(SentCard.WAITING)
  })

  it('shows nothing for a report that is not among today’s', () => {
    expect(sentCard(undefined, true)).toBeNull()
  })
})

describe('savedLine', () => {
  const audio = (durationS?: number) => ({ kind: MediaKind.AUDIO, durationS })

  it('counts the voice notes on the phone, with the length of a single one', () => {
    expect(savedLine([audio(42)])).toBe('Guardado: 1 audio (0:42)')
    expect(savedLine([audio(42), audio(53)])).toBe('Guardado: 2 audios')
  })

  it('says nothing before any voice note; photos are counted on FOTO', () => {
    expect(savedLine([])).toBe('')
    expect(savedLine([{ kind: MediaKind.PHOTO, durationS: undefined }])).toBe('')
  })
})

describe('screenStatus', () => {
  const quiet = {
    leaveNotice: null,
    problem: null,
    microphone: null,
    filesUnkept: false,
    nothingRecorded: false,
    reviewing: false,
    inaudible: false,
    missing: null,
    photosFull: false,
  }

  it('says why FOTO is off once the report holds as many photos as it takes', () => {
    expect(screenStatus({ ...quiet, photosFull: true }).text).toBe(
      `Ya tienes ${MAX_PHOTOS_PER_REPORT} fotos, el máximo por reporte.`,
    )
    // Anything going on with the report comes first.
    expect(screenStatus({ ...quiet, photosFull: true, reviewing: true }).text).toBe(
      'Revisando el audio…',
    )
  })

  it('is empty when there is nothing to say', () => {
    expect(screenStatus(quiet)).toEqual({ text: '', spins: false })
  })

  it('says each state in its own words', () => {
    expect(screenStatus({ ...quiet, reviewing: true })).toEqual({
      text: 'Revisando el audio…',
      spins: true,
    })
    expect(screenStatus({ ...quiet, inaudible: true }).text).toBe(
      'No te escuché bien. Acércate el teléfono y repítelo.',
    )
    expect(screenStatus({ ...quiet, nothingRecorded: true }).text).toBe(
      'No se grabó. Toca AUDIO y habla.',
    )
  })

  it('puts what needs doing before what is going on', () => {
    const blocked = microphoneLine(MicrophoneProblem.DENIED, MicrophoneHelp.ANDROID_SITE_SETTINGS)
    expect(screenStatus({ ...quiet, reviewing: true, microphone: blocked }).text).toBe(blocked)
    expect(
      screenStatus({
        ...quiet,
        microphone: blocked,
        leaveNotice: 'Termina la grabación antes de salir.',
      }).text,
    ).toBe('Termina la grabación antes de salir.')
  })

  it('says once, where it says everything, that this browser keeps no audio or photos', () => {
    expect(screenStatus({ ...quiet, filesUnkept: true }).text).toBe(
      'Este navegador no deja guardar audios ni fotos. Abre la app en una pestaña normal o instálala.',
    )
    // Under what needs doing now, over what is going on.
    expect(screenStatus({ ...quiet, filesUnkept: true, problem: 'x' }).text).toBe('x')
    expect(screenStatus({ ...quiet, filesUnkept: true, reviewing: true }).text).toBe(NO_FILES_LINE)
  })
})

describe('microphoneLine', () => {
  it('tells a Chrome tab to allow the microphone from the padlock', () => {
    expect(microphoneLine(MicrophoneProblem.DENIED, MicrophoneHelp.ANDROID_SITE_SETTINGS)).toBe(
      'El micrófono está bloqueado. Toca el candado de arriba y permítelo.',
    )
  })

  it('sends a phone inside another app to a real browser, whatever the browser said', () => {
    expect(microphoneLine(MicrophoneProblem.FAILED, MicrophoneHelp.OPEN_IN_CHROME)).toContain(
      'Ábrela en Chrome',
    )
  })

  it('never mentions where the phone is', () => {
    for (const problem of Object.values(MicrophoneProblem)) {
      for (const help of Object.values(MicrophoneHelp)) {
        expect(microphoneLine(problem, help)).not.toMatch(/ubicaci|GPS|en obra/i)
      }
    }
  })
})

describe('pointState', () => {
  const heardSome = review({
    covered: [ChecklistItem.PEOPLE, ChecklistItem.DONE],
    missing: [ChecklistItem.SUPPLIES, ChecklistItem.BLOCKERS],
  })

  it('ticks what was covered and flags what is missing', () => {
    expect(pointState(ChecklistItem.PEOPLE, heardSome)).toBe(PointState.COVERED)
    expect(pointState(ChecklistItem.SUPPLIES, heardSome)).toBe(PointState.MISSING)
  })

  it('flags nothing when nothing at all was heard: «No te escuché bien» asks to repeat', () => {
    const nothingHeard = review({
      inaudible: true,
      missing: [ChecklistItem.PEOPLE, ChecklistItem.SUPPLIES],
    })
    expect(pointState(ChecklistItem.PEOPLE, nothingHeard)).toBe(PointState.PENDING)
    expect(pointState(ChecklistItem.SUPPLIES, nothingHeard)).toBe(PointState.PENDING)
  })

  it('keeps the real marks when only the last note was silent', () => {
    const lastSilent = { ...heardSome, inaudible: true }
    expect(pointState(ChecklistItem.PEOPLE, lastSilent)).toBe(PointState.COVERED)
    expect(pointState(ChecklistItem.SUPPLIES, lastSilent)).toBe(PointState.MISSING)
  })

  it('marks nothing before a review, or when it could not be done', () => {
    expect(pointState(ChecklistItem.PEOPLE, null)).toBe(PointState.PENDING)
    expect(
      pointState(ChecklistItem.SUPPLIES, { ...heardSome, status: ReviewStatus.UNAVAILABLE }),
    ).toBe(PointState.PENDING)
  })
})

describe('leaveBlockReason', () => {
  const idle = {
    micOpen: false,
    savingAudio: false,
    addingPhoto: false,
    finishing: false,
    unsavedAudio: false,
  }

  it('holds the screen while a voice note just recorded is being saved', () => {
    // A recording that ran over midnight must be filed before the day can turn.
    expect(leaveBlockReason({ ...idle, savingAudio: true })).toBe(
      'Espera a que se guarde el audio antes de salir.',
    )
  })

  it('lets the resident leave when nothing is under way', () => {
    expect(leaveBlockReason(idle)).toBeNull()
  })

  it('says, in one line, what to do before leaving', () => {
    expect(leaveBlockReason({ ...idle, unsavedAudio: true })).toBe(
      'Guarda o descarta el audio antes de salir.',
    )
    expect(leaveBlockReason({ ...idle, micOpen: true })).toBe(
      'Termina la grabación antes de salir.',
    )
    expect(leaveBlockReason({ ...idle, addingPhoto: true })).toBe(
      'Espera a que se guarde la foto antes de salir.',
    )
    expect(leaveBlockReason({ ...idle, finishing: true })).toBe(
      'Espera a que termine de enviarse antes de salir.',
    )
  })

  it('names the recording first: it is what the resident is doing right now', () => {
    expect(leaveBlockReason({ ...idle, micOpen: true, unsavedAudio: true })).toBe(
      'Termina la grabación antes de salir.',
    )
  })

  it('holds the screen while a voice note the phone could not keep waits on it', () => {
    // Switching moment, project or day then would throw it away.
    expect(leaveBlockReason({ ...idle, unsavedAudio: true })).not.toBeNull()
  })
})

describe('allowsLeaving', () => {
  it('holds a navigation back while something on the report would be lost', () => {
    expect(allowsLeaving({ toSignIn: false, reason: 'Termina la grabación antes de salir.' })).toBe(
      false,
    )
    expect(allowsLeaving({ toSignIn: false, reason: null })).toBe(true)
  })

  it('never holds back the way to the sign-in page: the sign-out already happened', () => {
    expect(
      allowsLeaving({ toSignIn: true, reason: 'Guarda o descarta el audio antes de salir.' }),
    ).toBe(true)
  })
})

describe('reportDayFor', () => {
  // A closing recorded at 23:50 of the 29th, and the next capture after midnight.
  const AT_2350 = '2026-11-30T04:50:00.000Z'
  const closing: OutboxEntry = {
    ownerId: 'karla',
    media: [{ id: 'a1', kind: MediaKind.AUDIO, mime: 'audio/webm', uploaded: false }],
    stage: SyncStage.PENDING,
    lastError: null,
    capturing: true,
    lastCaptureAt: AT_2350,
    submission: {
      id: 'closing-29',
      projectId: 'giron',
      reportDate: '2026-11-29',
      capturedAt: AT_2350,
      weather: null,
      safetyTopic: null,
      onTrack: null,
      varianceReason: null,
      notes: null,
      tomorrowPlan: [],
      location: null,
      crew: [],
      activities: [],
      newBlockers: [],
      closedBlockerIds: [],
    },
  }
  /** Where a capture made at `now` goes: the day the screen is on, and that day's report in progress. */
  function captureAt(now: string, busy = false) {
    const report = entryInProgress([closing], 'giron', new Date(now))
    const day = reportDayFor({
      screenDay: '2026-11-29',
      today: '2026-11-30',
      busy,
      inProgress: report ?? null,
      now: new Date(now),
    })
    return { day, report }
  }

  it('files a capture at 00:05 into the closing recorded at 23:50: the same report', () => {
    const { day, report } = captureAt('2026-11-30T05:05:00.000Z')
    expect(day).toBe('2026-11-29')
    expect(report).toBe(closing)
  })

  it('starts the new day’s report for a capture at 00:45: the closing was left', () => {
    const { day, report } = captureAt('2026-11-30T05:45:00.000Z')
    expect(day).toBe('2026-11-30')
    expect(report).toBeUndefined()
  })

  it('keeps the day for a recording that runs over midnight, until it is saved', () => {
    expect(captureAt('2026-11-30T05:45:00.000Z', true).day).toBe('2026-11-29')
  })

  it('is today on a screen already on today', () => {
    expect(
      reportDayFor({
        screenDay: '2026-11-30',
        today: '2026-11-30',
        busy: false,
        inProgress: null,
        now: new Date('2026-11-30T12:00:00.000Z'),
      }),
    ).toBe('2026-11-30')
  })
})

describe('reportDayFor: the night, and when the day holds', () => {
  const NOW = new Date('2026-11-30T11:00:00.000Z') // 6:00 a. m. in Colombia
  const closing = (lastCaptureAt: string) =>
    ({ capturing: true, lastCaptureAt, submission: { capturedAt: lastCaptureAt } }) as const
  const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString()
  const dayWith = (busy: boolean, inProgress: ReturnType<typeof closing> | null) =>
    reportDayFor({ screenDay: '2026-11-29', today: '2026-11-30', busy, inProgress, now: NOW })

  it('turns to the new day over a closing captured last night and never sent', () => {
    // Round 2: the morning audio went into yesterday's closing.
    expect(dayWith(false, closing(minutesAgo(13 * 60)))).toBe('2026-11-30')
  })

  it('holds it for a report someone is still working on', () => {
    expect(dayWith(false, closing(minutesAgo(10)))).toBe('2026-11-29')
  })

  it('holds it for no longer than a report left half-way counts as abandoned', () => {
    expect(dayWith(false, closing(minutesAgo(ABANDONED_AFTER_MINUTES)))).toBe('2026-11-30')
  })

  it('holds it while something is being recorded, saved or sent, whatever the report', () => {
    expect(dayWith(true, null)).toBe('2026-11-29')
    expect(dayWith(false, null)).toBe('2026-11-30')
  })
})

describe('captureFailureOf', () => {
  it('passes on what the report cannot take: its message says what to do', () => {
    const refused = new AppError('BAD_REQUEST', 'Ya tienes 12 fotos, el máximo por reporte.')
    expect(captureFailureOf(refused)).toBe(CaptureFailure.REFUSED)
  })

  it('tells a phone without space from any other failure to save', () => {
    const full = new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    expect(captureFailureOf(normalizeError(full))).toBe(CaptureFailure.STORAGE_FULL)
    expect(captureFailureOf(full)).toBe(CaptureFailure.STORAGE_FULL)
    expect(captureFailureOf(normalizeError(new Error('Transaction aborted')))).toBe(
      CaptureFailure.STORAGE,
    )
  })
})

describe('storageFailureLine', () => {
  const FULL =
    'No se pudo guardar en el teléfono: no tiene espacio. Libera espacio (fotos o videos viejos) y toca «Reintentar».'

  it('says the phone is full when it is, whatever the failure said', () => {
    expect(storageFailureLine(CaptureFailure.STORAGE, FileStorage.FULL)).toBe(FULL)
    expect(storageFailureLine(CaptureFailure.STORAGE_FULL, FileStorage.KEEPS)).toBe(FULL)
  })

  it('sends to another tab or the app only a browser that keeps no files', () => {
    expect(storageFailureLine(CaptureFailure.STORAGE, FileStorage.NO_FILES)).toBe(NO_FILES_LINE)
    expect(storageFailureLine(CaptureFailure.STORAGE_FULL, FileStorage.NO_FILES)).toBe(
      NO_FILES_LINE,
    )
  })

  it('keeps the plain message while the phone keeps files, or before it was asked', () => {
    const plain = 'No se pudo guardar en el teléfono. Toca «Reintentar».'
    expect(storageFailureLine(CaptureFailure.STORAGE, FileStorage.KEEPS)).toBe(plain)
    expect(storageFailureLine(CaptureFailure.STORAGE, null)).toBe(plain)
  })
})

describe('microphoneHelpOf', () => {
  const UA = {
    androidChrome:
      'Mozilla/5.0 (Linux; Android 13; SM-A145M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    androidWhatsApp:
      'Mozilla/5.0 (Linux; Android 13; SM-A135M Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36',
    iphoneSafari:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    iphoneInstagram:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 315.0.0.29.109',
  }
  const android = { platform: 'Linux armv81', maxTouchPoints: 5, standalone: false }
  const iphone = { platform: 'iPhone', maxTouchPoints: 5, standalone: false }

  it('sends a phone inside WhatsApp or Gmail to Chrome: that browser has no padlock to tap', () => {
    expect(microphoneHelpOf({ ...android, userAgent: UA.androidWhatsApp })).toBe(
      MicrophoneHelp.OPEN_IN_CHROME,
    )
  })

  it('sends an iPhone inside another app to Safari', () => {
    expect(microphoneHelpOf({ ...iphone, userAgent: UA.iphoneInstagram })).toBe(
      MicrophoneHelp.OPEN_IN_SAFARI,
    )
  })

  it('points to the setting where the microphone is turned on, in each real browser', () => {
    expect(microphoneHelpOf({ ...android, userAgent: UA.androidChrome })).toBe(
      MicrophoneHelp.ANDROID_SITE_SETTINGS,
    )
    expect(microphoneHelpOf({ ...android, userAgent: UA.androidChrome, standalone: true })).toBe(
      MicrophoneHelp.ANDROID_APP_SETTINGS,
    )
    expect(microphoneHelpOf({ ...iphone, userAgent: UA.iphoneSafari })).toBe(
      MicrophoneHelp.IPHONE_SETTINGS,
    )
  })
})

/** A review as the outbox kept it: JSON, so its points are whatever the phone that saved it knew. */
function savedPoints(json: string): ChecklistItem[] {
  return JSON.parse(json)
}

describe('the status line after a review', () => {
  const quietStatus = {
    leaveNotice: null,
    problem: null,
    microphone: null,
    filesUnkept: false,
    nothingRecorded: false,
    reviewing: false,
    inaudible: false,
    missing: null,
    photosFull: false,
  }
  const MIDDAY = ReportMoment.MIDDAY

  it('says what is missing after a review, in one sentence', () => {
    const marks = review({ covered: [ChecklistItem.DONE], missing: [ChecklistItem.PLAN] })

    expect(missingStatus(marks, MIDDAY)).toBe('Te faltó contar qué harán en la tarde.')
    expect(screenStatus({ ...quietStatus, missing: missingStatus(marks, MIDDAY) }).text).toBe(
      'Te faltó contar qué harán en la tarde.',
    )
    expect(
      missingStatus(review({ missing: [ChecklistItem.PLAN, ChecklistItem.PEOPLE] }), MIDDAY),
    ).toBe('Te faltó contar 2 cosas. Graba otro audio o envía así.')
  })

  it('says nothing when nothing is missing, nothing was heard or there is no review', () => {
    expect(missingStatus(review({ covered: [...CHECKLIST] }), MIDDAY)).toBeNull()
    expect(missingStatus(review({ inaudible: true, missing: [...CHECKLIST] }), MIDDAY)).toBeNull()
    expect(missingStatus(null, MIDDAY)).toBeNull()
    expect(missingStatus(review({ status: ReviewStatus.UNAVAILABLE }), MIDDAY)).toBeNull()
  })

  it('what the review found stays below what is going on', () => {
    const missing = 'Te faltó contar qué harán mañana.'
    expect(screenStatus({ ...quietStatus, missing, reviewing: true }).text).toBe(
      'Revisando el audio…',
    )
    expect(screenStatus({ ...quietStatus, missing, inaudible: true }).text).toBe(
      'No te escuché bien. Acércate el teléfono y repítelo.',
    )
  })

  it('ENVIAR is never disabled by a missing point', () => {
    const missingAll = review({ missing: [...CHECKLIST] })
    expect(canSend({ said: true, typed: '' })).toBe(true)
    expect(primaryAction({ said: true, review: missingAll })).toBe(PrimaryAction.RECORD_MISSING)
  })

  it('a review stored before the five points still reads: old values are ignored, old ones kept', () => {
    // From the outbox of a phone that reviewed under the four old points.
    const stored = review({
      covered: savedPoints('["trabajo", "asistencia"]'),
      missing: savedPoints('["problemas_logros", "horas_extra"]'),
    })

    expect(pointState(ChecklistItem.DONE, stored)).toBe(PointState.COVERED)
    expect(pointState(ChecklistItem.PEOPLE, stored)).toBe(PointState.COVERED)
    expect(pointState(ChecklistItem.BLOCKERS, stored)).toBe(PointState.MISSING)
    expect(pointState(ChecklistItem.PLAN, stored)).toBe(PointState.PENDING)
    expect(listTitle(stored)).toBe('Te faltó una cosa:')
    expect(missingStatus(stored, MIDDAY)).toBe('Te faltó contar si algo los frena o hubo accidentes.')

    const onlyOvertime = review({ covered: savedPoints('["trabajo"]'), missing: savedPoints('["horas_extra"]') })
    expect(missingStatus(onlyOvertime, MIDDAY)).toBeNull()
    expect(primaryAction({ said: true, review: onlyOvertime })).toBe(PrimaryAction.SEND)
  })
})
