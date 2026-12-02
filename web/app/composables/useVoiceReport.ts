/**
 * One voice report on the screen: what the resident has captured so far, what
 * the review made of it, and the actions that add to it and send it.
 *
 * The report lives in the outbox from its first capture — audio, photo or
 * typed text — so a call, a locked phone or a closed tab costs nothing already
 * captured: reopening the app finds the same report (`entryInProgress`). It
 * carries no moment and no day: the server names both from its first capture.
 *
 * Client-only: use it in a component rendered inside `<ClientOnly>`.
 */
import type { Ref } from 'vue'
import type { ReportPoint } from '~/features/reports/checklist'
import type { Project } from '~/features/reports/types'
import type { CapturedMedia } from '~/features/reports/outbox'
import type { GeoPoint } from '~/features/reports/schemas'
import type { RecordedAudio } from '~/composables/useRecorder'
import { useNow, useOnline } from '@vueuse/core'
import { AppError } from '~/core/errors'
import { captureProblem, MAX_PHOTOS_PER_REPORT, PHOTO_MIME } from '~/features/reports/media'
import { momentOf } from '~/features/reports/moments'
import { hasSomethingSaid, SyncStage } from '~/features/reports/outbox'
import { compressPhoto } from '~/features/reports/photo'
import { marksOnScreen, primaryAction, residentTextOf } from '~/features/reports/report-screen'
import { GeoPointSchema } from '~/features/reports/schemas'
import { entryInProgress, newReport } from '~/features/reports/today'
import { MediaKind } from '~/features/reports/types'
import { UsageEvent } from '~/features/usage/events'

const PHOTO_FAILED = 'No se pudo procesar la foto. Toma otra.'
/** How often the screen checks whether the report on it was left long enough to go out alone. */
const LEFT_CHECK_MS = 15_000

/** A reading the server would refuse is dropped rather than sinking the report. */
function validPoint(at: GeoPoint | null): GeoPoint | null {
  return at && GeoPointSchema.safeParse(at).success ? at : null
}

/** `points`: the list the person's report asks for (`checklistFor`), for the filled button to agree with it. */
export function useVoiceReport(project: Ref<Project>, points: Ref<readonly ReportPoint[]>) {
  const { entries, isSyncing, startReport, addCapture, setResidentText, finish } = useOutbox()
  const { current } = useSiteLocation()
  const online = useOnline()
  const { track } = useUsage()
  /** The clock the screen reads the outbox against: the report on it, and the ones finished today. */
  const now = useNow({ interval: LEFT_CHECK_MS })

  /** The report being recorded for this project; undefined until the first capture. */
  const entry = computed(() => entryInProgress(entries.value, project.value.id, now.value))
  /**
   * The same, read at this very moment: a capture made just after the half
   * hour opens a new report instead of reopening one already on its way out.
   */
  const inProgress = () => entryInProgress(entries.value, project.value.id, new Date())

  /**
   * Waiting on a review that is under way. One that failed is not "under way":
   * it waits for the next run, and the screen says so instead.
   */
  const isReviewing = computed(() => {
    const report = entry.value
    if (!online.value || !report?.needsReview || report.stage === SyncStage.REJECTED) return false
    return isSyncing.value || report.lastError === null
  })

  /** Something said — a voice note or typed text: what ENVIAR needs, and what a review reads. */
  const saidSomething = computed(() => !!entry.value && hasSomethingSaid(entry.value))
  const count = (kind: MediaKind) =>
    entry.value?.media.filter((item) => item.kind === kind).length ?? 0
  const photoCount = computed(() => count(MediaKind.PHOTO))
  const audioCount = computed(() => count(MediaKind.AUDIO))
  const photosFull = computed(() => photoCount.value >= MAX_PHOTOS_PER_REPORT)

  /**
   * The marks on the list: the review's, or — while a newer one is due, on its
   * way or waiting for signal — what the last one already found said.
   */
  const marks = computed(() => {
    const report = entry.value
    return report && saidSomething.value
      ? marksOnScreen(report.review, report.needsReview === true)
      : null
  })
  /** The one filled button: AUDIO, what is missing or ENVIAR. */
  const primary = computed(() =>
    primaryAction({ said: saidSomething.value, review: marks.value, points: points.value }),
  )

  /** The part of the day the report on screen belongs to: its first capture's, or now. */
  const moment = computed(() => momentOf(entry.value?.submission.capturedAt ?? now.value))

  /** True while the microphone is open: nothing may be said aloud into it. */
  const micOpen = ref(false)
  const isSending = ref(false)
  /**
   * Set once ENVIAR has finished the report. Anything still scheduled after
   * that — a photo being shrunk, typed text waiting to be saved — must not
   * start a second report with it. The screen starts afresh for the next one.
   */
  let closed = false

  /**
   * One change at a time, each seeing the report as the one before left it:
   * two captures saved at once would otherwise both start a report.
   */
  let queue: Promise<void> = Promise.resolve()
  function inTurn(task: () => Promise<void>): Promise<void> {
    const run = queue.then(task)
    queue = run.catch(() => undefined)
    return run
  }

  /** `startedAt`: when this capture began — the first one's is the report's own time. */
  async function add(media: CapturedMedia, at: GeoPoint | null, startedAt: number): Promise<void> {
    if (closed) return
    const report = inProgress()
    const photos = report?.media.filter((item) => item.kind === MediaKind.PHOTO).length ?? 0
    const problem = captureProblem(
      { kind: media.meta.kind, mime: media.meta.mime, size: media.blob.size },
      photos,
    )
    if (problem) throw new AppError('BAD_REQUEST', problem)

    if (report) await addCapture(report.submission.id, media)
    // The report takes the place, and the time, of its first capture.
    else await startReport(newReport(project.value.id, at, new Date(startedAt)), media, null)
  }

  /** `startedAt`: the tap on AUDIO. */
  function addAudio(audio: RecordedAudio, at: GeoPoint | null, startedAt: number): Promise<void> {
    const point = validPoint(at)
    return inTurn(() =>
      add(
        {
          meta: {
            id: crypto.randomUUID(),
            kind: MediaKind.AUDIO,
            mime: audio.mime,
            location: point,
            durationS: audio.durationS,
          },
          blob: audio.blob,
        },
        point,
        startedAt,
      ),
    )
  }

  /** `startedAt`: when the camera was opened. */
  async function addPhoto(file: File, at: GeoPoint | null, startedAt: number): Promise<void> {
    let blob: Blob
    try {
      // Outside the turn: shrinking a photo takes a moment and needs no report.
      blob = await compressPhoto(file)
    } catch (err) {
      throw new AppError('BAD_REQUEST', PHOTO_FAILED, { cause: err })
    }
    const point = validPoint(at)
    return inTurn(() =>
      add(
        {
          meta: {
            id: crypto.randomUUID(),
            kind: MediaKind.PHOTO,
            mime: PHOTO_MIME,
            location: point,
          },
          blob,
        },
        point,
        startedAt,
      ),
    )
  }

  /** What the resident typed instead of saying it. Unchanged text is not saved (nor reviewed) again. */
  function saveText(text: string): Promise<void> {
    return inTurn(async () => {
      if (closed) return
      const typed = residentTextOf(text)
      const report = inProgress()
      if (report) {
        if ((report.residentText ?? null) === typed) return
        await setResidentText(report.submission.id, typed)
      } else if (typed) {
        await startReport(
          newReport(project.value.id, validPoint(current.value), new Date()),
          null,
          typed,
        )
      }
      if (typed) track(UsageEvent.TEXT_SAVED, { moment: moment.value })
    })
  }

  /** "Enviar": the report on screen. A second tap while the first is going through does nothing. */
  async function send(): Promise<void> {
    if (isSending.value) return
    isSending.value = true
    try {
      await inTurn(async () => {
        const report = entry.value
        if (!report) return
        await finish(report.submission.id)
        closed = true
      })
    } finally {
      isSending.value = false
    }
  }

  return {
    now,
    entry,
    isReviewing,
    saidSomething,
    photoCount,
    audioCount,
    photosFull,
    marks,
    primary,
    moment,
    micOpen,
    addAudio,
    addPhoto,
    saveText,
    send,
  }
}
