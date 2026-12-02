<script setup lang="ts">
import type { Project } from '~/features/reports/types'
import type { GeoPoint } from '~/features/reports/schemas'
import type { RecordedAudio } from '~/composables/useRecorder'
import { CheckIcon, CloudOffIcon, LoaderCircleIcon, PencilIcon, SendIcon } from '@lucide/vue'
import { useEventListener, useOnline, usePermission, useTimeoutFn } from '@vueuse/core'
import { AUTH_LOGIN_PATH } from '~/config/app'
import { normalizeError } from '~/core/errors'
import { logger } from '~/core/logger'
import { siteMatesLine, siteSentLabel } from '~/features/assignments/site'
import FieldMenu from '~/features/reports/components/FieldMenu.vue'
import MicrophoneHelp from '~/features/reports/components/MicrophoneHelp.vue'
import OutboxStatus from '~/features/reports/components/OutboxStatus.vue'
import PhotoButton from '~/features/reports/components/PhotoButton.vue'
import PointsList from '~/features/reports/components/PointsList.vue'
import RecordButton from '~/features/reports/components/RecordButton.vue'
import TodayList from '~/features/reports/components/TodayList.vue'
import { checklistFor, reportTypeOf } from '~/features/reports/checklist'
import {
  audioHint,
  canSend,
  CaptureFailure,
  captureFailureOf,
  leaveBlockReason,
  microphoneHelpOf,
  microphoneLine,
  missingStatus,
  opensElsewhere,
  PrimaryAction,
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
import { FileStorage } from '~/features/reports/outbox'
import { MicrophoneProblem } from '~/features/reports/media'
import { MAX_RESIDENT_TEXT_CHARS } from '~/features/reports/schemas'
import { sentToday, whenLine } from '~/features/reports/today'
import { reportSentProps, reviewShownProps, UsageEvent } from '~/features/usage/events'

/**
 * The resident's one screen, the same for every report of the day. Top to
 * bottom, and nothing ever changes place: the project and ☰; when this is;
 * the five things to tell, marked by the review where they are; one status
 * line; AUDIO; what is saved; FOTO and ENVIAR. The SST and the storekeeper get
 * the same screen with the points of their own report (`checklistFor`). After ENVIAR, and when it opens
 * with reports already sent, today's reports take the list's place until AUDIO
 * starts the next one.
 *
 * ENVIAR never waits for the review, the signal or the location: it only needs
 * something said or written. Render it inside `<ClientOnly>`, keyed by project
 * and day, and anew after each report sent.
 */
const props = defineProps<{
  project: Project
  /** The day the screen is on (`reportDayFor`): its reports are the ones listed. */
  day: string
  /** The report just sent from this screen: shown as sent until the next one starts. */
  sentReportId: string | null
  /** Why the screen could not be left just now, from `useReportGuard`. */
  leaveNotice: string | null
}>()
const emit = defineEmits<{ sent: [reportId: string] }>()
/** Recording, saving or sending: the page around it must hold still. */
const busy = defineModel<boolean>('busy', { default: false })

const {
  entries,
  lastResult,
  rejected,
  blocked,
  skipped,
  stuck,
  waitingCount,
  othersWaiting,
  isSyncing,
  fileStorage,
  checkFiles,
  sync,
} = useOutbox()
const { user } = useAuth()
/** The points this person's report asks for: the server types the report by the same role. */
const points = computed(() => checklistFor(reportTypeOf(user.value?.role)))
const {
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
} = useVoiceReport(toRef(props, 'project'), points)
const { current, freshSince, requestFix } = useSiteLocation()
const online = useOnline()
const { track } = useUsage()
const guard = useReportGuard()
const microphonePermission = usePermission('microphone')

/** Wait this long after the last keystroke before saving: every save is reviewed. */
const TEXT_SAVE_DELAY_MS = 3000

/** Where a microphone that will not open is turned on, on this phone. */
const help = microphoneHelpOf({
  userAgent: navigator.userAgent,
  platform: navigator.platform,
  maxTouchPoints: navigator.maxTouchPoints,
  standalone: isStandalone(),
})

const projectLabel = computed(() => `${props.project.code} · ${props.project.name}`)
/** «y 0055, 0056»: the rest of the terrain the report also goes to; null for a project alone. */
const siteLine = computed(() => siteMatesLine(props.project))
/** «0054 · Magangué Occidente y 2 más»: where a report sent from here went. */
const sentTo = computed(() => siteSentLabel(props.project))

/** Writing instead of speaking, chosen in the menu. A report started by typing reopens on its text. */
const writing = ref(Boolean(entry.value?.residentText))
const draft = ref(entry.value?.residentText ?? '')
const isAddingPhoto = ref(false)
/** The camera is open for FOTO and its photo not back yet: a reload would lose it on the way. */
const pickingPhoto = ref(false)
/** A voice note just recorded, being saved: until it is, the day must not turn under it. */
const savingAudio = ref(false)
/** From the tap on ENVIAR until the report is marked finished: a second tap does nothing. */
const finishing = ref(false)
const problem = ref<string | null>(null)
/**
 * A voice note the phone could not keep: held here until it is saved, or the
 * resident discards it on purpose (two taps).
 */
const unsaved = ref<{ audio: RecordedAudio; startedAt: number } | null>(null)
const confirmingDiscard = ref(false)
const { settling: discardSettling, settle: settleDiscard } = useSettling()
const micProblem = ref<MicrophoneProblem | null>(null)
const nothingRecorded = ref(false)
/** AUDIO or FOTO was tapped on this screen: the list of what to tell is back, for the next report. */
const started = ref(false)
let photoOpenedAt = Date.now()

// ─── What the screen shows ───────────────────────────────────────────────────

const todayReports = computed(() =>
  sentToday(entries.value, props.project.id, props.day, now.value),
)
/** Today's reports in the list's place: nothing is being reported now, and some went out. */
const listingToday = computed(
  () =>
    !entry.value &&
    !started.value &&
    !writing.value &&
    !unsaved.value &&
    todayReports.value.length > 0,
)
/** The report just sent, as today's list has it: refused by the server, it is not «enviado». */
const sentReport = computed(() =>
  todayReports.value.find((report) => report.id === props.sentReportId),
)
/** «Enviado» once it went out, «Enviando…» while the outbox sends it; otherwise saved, and it goes by itself. */
const sentState = computed(() => sentCard(sentReport.value, isSyncing.value))
const sessionExpired = computed(() => lastResult.value?.stoppedBy === 'UNAUTHORIZED')
/**
 * The one band under the project. «Sin señal» once: right after ENVIAR, the
 * confirmation already says the report waits.
 */
const band = computed(() =>
  screenBand({
    sessionExpired: sessionExpired.value,
    reportFailed: rejected.value.length + blocked.value.length > 0,
    fileSkipped: skipped.value.length > 0,
    stuck: stuck.value,
    offline: !online.value && !(listingToday.value && sentState.value === SentCard.WAITING),
  }),
)
/** What `OutboxStatus` has to say, opened from a band's «Ver». */
const outboxOpen = ref(false)
/** Whether `OutboxStatus` has anything left to show. */
const outboxHasNews = computed(
  () =>
    sessionExpired.value ||
    stuck.value ||
    othersWaiting.value > 0 ||
    rejected.value.length + blocked.value.length + skipped.value.length > 0,
)
/** The report on screen belongs to its first capture's moment; before any, to now's. */
const when = computed(() =>
  whenLine(
    entry.value ? new Date(entry.value.submission.capturedAt) : now.value,
    todayReports.value,
  ),
)

/**
 * ENVIAR waits for whatever is still being captured: a recording that has not
 * stopped, a photo still being saved. Sent before them, they would be lost or
 * would start a second report on their own.
 */
const captureInFlight = computed(() => micOpen.value || isAddingPhoto.value)
const sendable = computed(() =>
  canSend({ said: saidSomething.value, typed: writing.value ? draft.value : '' }),
)
/** ENVIAR is the filled button only once something is said and nothing is missing. */
const sendFilled = computed(() => sendable.value && primary.value === PrimaryAction.SEND)
/** Writing, saving the text is the main action, as recording is when speaking. */
const textIsPrimary = computed(() => primary.value !== PrimaryAction.SEND)
const hint = computed(() =>
  audioHint({
    primary: primary.value,
    audios: audioCount.value,
    listingToday: listingToday.value,
  }),
)
const saved = computed(() => savedLine(entry.value?.media ?? []))
/** Inside another app's browser the microphone never opens: the way out takes AUDIO's place. */
const showsWayOut = computed(() => micProblem.value !== null && opensElsewhere(help))
/** Refused, or no microphone at all: writing instead is offered right under AUDIO. */
const blocksAudio = computed(
  () => micProblem.value !== null && micProblem.value !== MicrophoneProblem.FAILED,
)
/** A private tab of Safari: no voice note nor photo can be kept, a typed report can. */
const filesUnkept = computed(() => fileStorage.value === FileStorage.NO_FILES)
const status = computed(() =>
  screenStatus({
    leaveNotice: props.leaveNotice,
    // A voice note waiting to be saved says it beside its own buttons.
    problem: unsaved.value ? null : problem.value,
    microphone: micProblem.value ? microphoneLine(micProblem.value, help) : null,
    filesUnkept: filesUnkept.value,
    nothingRecorded: nothingRecorded.value,
    reviewing: isReviewing.value,
    inaudible: marks.value?.inaudible === true,
    missing: missingStatus(marks.value, moment.value, points.value),
    photosFull: photosFull.value,
  }),
)

// ─── Capturing ───────────────────────────────────────────────────────────────

/**
 * Call after any of what makes up `leaveBlockReason` changes: the page holds
 * still while it is busy, and anything that would leave says why it cannot.
 */
function updateBusy() {
  const reason = leaveBlockReason({
    micOpen: micOpen.value,
    savingAudio: savingAudio.value,
    addingPhoto: isAddingPhoto.value,
    finishing: finishing.value,
    unsavedAudio: unsaved.value !== null,
  })
  busy.value = reason !== null
  guard.reason.value = reason
  // Not a reason to hold the way out, but a reload would lose it: see `useReportGuard`.
  guard.unsaved.value = pickingPhoto.value || typedUnsaved(draft.value, entry.value?.residentText)
}

// Leaving the screen — the report was sent, the day turned — must not leave
// the page thinking something is still under way.
onBeforeUnmount(() => {
  busy.value = false
  guard.reason.value = null
  guard.unsaved.value = false
})

/** The best reading taken during the capture, else the latest one still current. */
function whereSince(startedAt: number): GeoPoint | null {
  return freshSince(startedAt) ?? current.value
}

/** Says what went wrong, in words for its cause, and logs what is not the resident's to fix. */
function showProblem(err: unknown) {
  const error = normalizeError(err)
  const failure = captureFailureOf(err)
  if (failure === CaptureFailure.REFUSED) {
    track(UsageEvent.CAPTURE_REFUSED, { moment: moment.value })
    problem.value = error.message
    return
  }
  logger.error('voice-report', error)
  track(UsageEvent.ERROR_SHOWN, { code: error.code })
  const shown = storageFailureLine(failure, fileStorage.value)
  problem.value = shown
  // The phone may have filled up, or never kept files: asked again, said in the words for that.
  void checkFiles().then((storage) => {
    if (problem.value === shown) problem.value = storageFailureLine(failure, storage)
  })
}

function onRecording(isOn: boolean) {
  if (isOn) {
    problem.value = null
    started.value = true
    // Where the phone is while this is being said, not where it was a while ago. Never waited for.
    void requestFix()
  }
  updateBusy()
}

/** Saves a voice note; one the phone could not keep stays here, to try again. */
async function keepAudio(audio: RecordedAudio, startedAt: number): Promise<boolean> {
  // Busy until it is saved: a recording that ran over midnight is filed under its own day.
  savingAudio.value = true
  updateBusy()
  try {
    await addAudio(audio, whereSince(startedAt), startedAt)
    unsaved.value = null
    return true
  } catch (err) {
    if (captureFailureOf(err) !== CaptureFailure.REFUSED) unsaved.value = { audio, startedAt }
    showProblem(err)
    return false
  } finally {
    savingAudio.value = false
    // Held on screen, it must not be lost to a turn of the day or a way out of the screen.
    updateBusy()
  }
}

function onRecorded(audio: RecordedAudio, startedAt: number) {
  void keepAudio(audio, startedAt)
}

async function retrySaving() {
  const pending = unsaved.value
  if (!pending) return
  problem.value = null
  confirmingDiscard.value = false
  await keepAudio(pending.audio, pending.startedAt)
}

/**
 * «Descartar audio» asks once more, on another button: the confirmation takes
 * no taps for a moment, so a double tap cannot throw the audio away.
 */
function askDiscard() {
  confirmingDiscard.value = true
  settleDiscard()
}

function discardAudio() {
  unsaved.value = null
  problem.value = null
  confirmingDiscard.value = false
  updateBusy()
}

function onPhotoOpen() {
  photoOpenedAt = Date.now()
  problem.value = null
  started.value = true
  pickingPhoto.value = true
  updateBusy()
  void requestFix()
}

/**
 * The camera closed without a photo: the browser said so, or the resident is
 * touching the screen again (older browsers say nothing).
 */
function onPhotoClosed() {
  if (!pickingPhoto.value) return
  pickingPhoto.value = false
  updateBusy()
}

async function onPhoto(file: File) {
  pickingPhoto.value = false
  isAddingPhoto.value = true
  updateBusy()
  try {
    await addPhoto(file, whereSince(photoOpenedAt), photoOpenedAt)
  } catch (err) {
    showProblem(err)
  } finally {
    isAddingPhoto.value = false
    updateBusy()
  }
}

// Allowed in the phone's settings meanwhile — even with AUDIO out of the way,
// inside another app's browser — and AUDIO is back.
watch(microphonePermission, (state) => {
  if (state && state !== 'denied' && micProblem.value === MicrophoneProblem.DENIED) {
    micProblem.value = null
  }
})

// ─── Typing instead ──────────────────────────────────────────────────────────

async function flushText() {
  try {
    await saveText(draft.value)
  } catch (err) {
    showProblem(err)
  } finally {
    updateBusy()
  }
}
/** Restarted on each keystroke; stopped with the screen, so nothing saves after it is gone. */
const textSave = useTimeoutFn(() => void flushText(), TEXT_SAVE_DELAY_MS, { immediate: false })

function onDraftInput() {
  problem.value = null
  updateBusy()
  textSave.start()
}

// Leaving the app with text typed: save it now, the phone may close the page.
useEventListener(document, 'visibilitychange', () => {
  if (document.visibilityState === 'hidden' && writing.value) void flushText()
})

function toggleWriting() {
  textSave.stop()
  if (writing.value) void flushText()
  // Start from what is saved: an empty box saved over it would erase it.
  else draft.value = entry.value?.residentText ?? draft.value
  writing.value = !writing.value
  problem.value = null
  updateBusy()
}

// ─── The outbox, from the band ───────────────────────────────────────────────

// The outbox emptied on its own (sent, retried, dismissed — written outside
// Vue): a «Ver» sheet with nothing left in it closes.
watch(outboxHasNews, (hasNews) => {
  if (!hasNews) outboxOpen.value = false
})

/** A full page load, so the server decides whether the session is still good. */
function signInAgain() {
  if (!guard.mayLeave()) return
  return navigateTo(AUTH_LOGIN_PATH, { external: true })
}

// ─── Sending ─────────────────────────────────────────────────────────────────

async function onSend() {
  if (finishing.value || captureInFlight.value) return
  finishing.value = true
  updateBusy()
  try {
    // A voice note the phone could not keep goes in first: sent without it, it would be lost.
    if (unsaved.value && !(await keepAudio(unsaved.value.audio, unsaved.value.startedAt))) return
    // What was typed and not saved yet goes in first, and only once.
    textSave.stop()
    if (writing.value) await saveText(draft.value)
    const reportId = entry.value?.submission.id
    await send()
    if (!reportId) return
    const report = entries.value.find((item) => item.submission.id === reportId)
    if (report) track(UsageEvent.REPORT_SENT, reportSentProps(report, online.value, new Date()))
    emit('sent', reportId)
  } catch (err) {
    showProblem(err)
  } finally {
    finishing.value = false
    updateBusy()
  }
}

// ─── Following the outbox ────────────────────────────────────────────────────

// The report the typed text belonged to was finished without this screen — left
// idle and sent on its own. The text went with it: keeping it here would send it
// a second time, as a new report.
watch(
  () => entry.value?.submission.id,
  (id, before) => {
    if (before === undefined || id === before) return
    textSave.stop()
    draft.value = ''
    writing.value = false
    updateBusy()
  },
)

// A review arrived for what was just captured (the outbox writes it, outside Vue).
watch(
  () => entry.value?.needsReview,
  (needsReview, before) => {
    const usage =
      entry.value && before === true && needsReview === false
        ? reviewShownProps(entry.value, new Date())
        : null
    if (usage) track(UsageEvent.REVIEW_SHOWN, usage)
  },
)
</script>

<template>
  <div class="flex h-dvh flex-col" @pointerdown.capture="onPhotoClosed">
    <header class="flex min-h-[60px] items-center gap-2 border-b-2 py-0.5 pr-2 pl-4">
      <!--
        The person's one project, never a choice, and under it the rest of its terrain. A name
        too long breaks instead of overflowing.
      -->
      <div class="min-w-0 flex-1 text-lg leading-6 wrap-anywhere text-foreground/80">
        <p class="font-semibold"><span class="sr-only">Obra: </span>{{ projectLabel }}</p>
        <p v-if="siteLine">{{ siteLine }}</p>
      </div>
      <FieldMenu :disabled="micOpen" on-report :writing="writing" @toggle-writing="toggleWriting" />
    </header>

    <!-- One band at a time, always here: the session, a report or a file that did not go, reports stuck, or no signal. -->
    <div
      v-if="band === ScreenBand.SESSION"
      role="alert"
      class="flex items-center gap-3 border-b-2 bg-warning/20 py-0.5 pr-2 pl-4"
    >
      <p class="flex-1 text-lg leading-6 font-semibold">
        Tu sesión se cerró. Entra otra vez para enviar.
      </p>
      <Button
        type="button"
        variant="outline"
        class="h-14 shrink-0 border-2 border-foreground px-5 text-lg font-bold"
        @click="signInAgain"
      >
        Entrar
      </Button>
    </div>
    <div
      v-else-if="band === ScreenBand.REPORT_FAILED || band === ScreenBand.FILE_SKIPPED"
      role="alert"
      class="flex items-center gap-3 border-b-2 bg-warning/20 py-0.5 pr-2 pl-4"
    >
      <p class="flex-1 text-lg leading-6 font-semibold">
        {{
          band === ScreenBand.REPORT_FAILED
            ? 'Un reporte no se pudo enviar.'
            : 'Un archivo no se pudo enviar.'
        }}
      </p>
      <Button
        type="button"
        variant="outline"
        class="h-14 shrink-0 border-2 border-foreground px-5 text-lg font-bold"
        :disabled="micOpen"
        @click="outboxOpen = true"
      >
        Ver
      </Button>
    </div>
    <div
      v-else-if="band === ScreenBand.STUCK"
      role="status"
      class="flex items-center gap-2 border-b-2 bg-muted py-0.5 pr-2 pl-4"
    >
      <p class="min-w-0 flex-1 text-lg leading-6 font-semibold">{{ stuckLine(waitingCount) }}</p>
      <Button
        type="button"
        variant="outline"
        class="h-14 shrink-0 border-2 border-foreground px-3 text-lg font-bold"
        @click="sync()"
      >
        Enviar ahora
      </Button>
      <Button
        type="button"
        variant="outline"
        class="h-14 min-w-14 shrink-0 border-2 border-foreground px-3 text-lg font-bold"
        :disabled="micOpen"
        @click="outboxOpen = true"
      >
        Ver
      </Button>
    </div>
    <p
      v-else-if="band === ScreenBand.OFFLINE"
      role="status"
      class="flex items-center gap-2 border-b-2 bg-muted px-4 py-2 text-lg leading-6 font-semibold tracking-tight"
    >
      <CloudOffIcon class="size-5 shrink-0" aria-hidden="true" />
      Sin señal. Se guarda y se envía solo.
    </p>

    <Sheet v-model:open="outboxOpen">
      <SheetContent
        side="bottom"
        :show-close-button="false"
        :aria-describedby="undefined"
        class="max-h-[90dvh] gap-0 overflow-y-auto rounded-t-[20px] px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      >
        <SheetTitle class="sr-only">Reportes de este teléfono</SheetTitle>
        <div class="mx-auto mb-3 h-1.5 w-11 shrink-0 rounded-full bg-border" aria-hidden="true" />
        <OutboxStatus />
      </SheetContent>
    </Sheet>

    <div class="flex min-h-0 flex-1 flex-col px-4 pt-1.5 pb-2">
      <!--
        The list of what to tell, or today's reports, in the same room. On a small screen this
        is what gives way — it scrolls — so AUDIO, FOTO and ENVIAR are never covered or pushed off.
        The screen has a fixed height (`h-dvh`) so that something has to give; what still does not
        fit (the keyboard open) spills to the page, which scrolls. The rows stick out by 6 px, which
        the padding here takes back so nothing is clipped.
      -->
      <div
        :class="[
          'relative -mx-1.5 min-h-0 shrink overflow-x-hidden px-1.5',
          // Today's list scrolls on its own: this one stays still then. Otherwise a soft shadow
          // at the bottom edge says there is more below; it goes when scrolled to the end.
          listingToday
            ? 'overflow-y-hidden'
            : 'overflow-y-auto [background:linear-gradient(var(--color-background),var(--color-background))_bottom/100%_0.5rem_no-repeat_local,radial-gradient(farthest-side_at_50%_100%,rgb(0_0_0/0.2),transparent)_bottom/100%_0.5rem_no-repeat_scroll]',
        ]"
      >
        <div :class="listingToday && 'invisible'">
          <p class="text-lg leading-6 font-medium text-foreground/80">{{ when }}</p>
          <PointsList class="mt-1.5" :review="marks" :moment="moment" :points="points" />
        </div>
        <TodayList
          v-if="listingToday"
          class="absolute inset-0"
          :reports="todayReports"
          :sent-id="sentReport?.id ?? null"
          :project-label="sentTo"
          :sent="sentState"
        />
      </div>

      <!--
        Outside what scrolls: what the review found, a microphone problem or a notice must never
        be hidden below the cut. Two lines tall whatever it says, empty included: the buttons
        below never move.
      -->
      <p
        role="status"
        :class="[
          'mt-1.5 flex min-h-12 shrink-0 items-center gap-2 text-lg leading-6 font-semibold',
          listingToday && 'invisible',
        ]"
      >
        <LoaderCircleIcon
          v-if="status.spins"
          class="size-[22px] shrink-0 motion-safe:animate-spin"
          aria-hidden="true"
        />
        {{ status.text }}
      </p>

      <!-- Held to the bottom, not centred, and never shrunk: what changes above it never moves AUDIO. -->
      <div class="mt-auto flex shrink-0 flex-col items-center gap-1 pt-2">
        <!-- A voice note the phone could not keep: «Reintentar» and «Descartar audio» in AUDIO's place. -->
        <div
          v-if="unsaved"
          role="alert"
          class="flex w-full flex-col gap-2 rounded-xl border-2 border-destructive bg-destructive/5 p-3"
        >
          <p class="text-lg font-medium">{{ problem }}</p>
          <p class="text-lg">Tu audio de {{ formatClock(unsaved.audio.durationS) }} sigue aquí.</p>
          <template v-if="!confirmingDiscard">
            <Button
              type="button"
              variant="outline"
              class="h-14 border-2 border-foreground text-lg font-bold"
              :disabled="finishing"
              @click="retrySaving"
            >
              Reintentar
            </Button>
            <Button
              type="button"
              variant="ghost"
              class="h-14 text-lg underline underline-offset-4"
              :disabled="finishing"
              @click="askDiscard"
            >
              Descartar audio
            </Button>
          </template>
          <div
            v-else
            :class="[
              'flex flex-col gap-2 rounded-lg border-2 border-foreground bg-background p-2',
              discardSettling && 'pointer-events-none opacity-60',
            ]"
          >
            <p class="text-lg font-bold">
              ¿Descartar el audio de {{ formatClock(unsaved.audio.durationS) }}? No se puede
              recuperar.
            </p>
            <div class="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                class="h-14 min-w-32 flex-1 border-2 border-foreground text-lg font-bold"
                @click="confirmingDiscard = false"
              >
                No, quedármelo
              </Button>
              <Button
                type="button"
                variant="outline"
                class="h-14 min-w-32 flex-1 border-2 border-destructive text-lg text-destructive"
                @click="discardAudio"
              >
                Sí, descartar
              </Button>
            </div>
          </div>
        </div>

        <div v-else-if="writing" class="flex w-full flex-col gap-2">
          <Textarea
            v-model="draft"
            :maxlength="MAX_RESIDENT_TEXT_CHARS"
            rows="4"
            aria-label="Escribe tu reporte"
            placeholder="Escribe aquí lo que dirías en el audio."
            class="min-h-32 text-lg md:text-lg"
            :disabled="finishing"
            @update:model-value="onDraftInput"
            @blur="flushText"
          />
          <Button
            type="button"
            :variant="textIsPrimary ? 'default' : 'outline'"
            :class="['h-14 text-xl font-bold', !textIsPrimary && 'border-2 border-foreground']"
            :disabled="finishing"
            @click="flushText"
          >
            Listo, revisar
          </Button>
        </div>

        <MicrophoneHelp v-else-if="showsWayOut" :help="help" @write="toggleWriting" />

        <RecordButton
          v-else
          v-model:recording="micOpen"
          v-model:mic-problem="micProblem"
          v-model:nothing-recorded="nothingRecorded"
          :filled="primary !== PrimaryAction.SEND"
          :hint="hint"
          :disabled="finishing || !!unsaved"
          :moment="moment"
          @update:recording="onRecording"
          @recorded="onRecorded"
        />

        <!--
          The same height in every state, so AUDIO never moves: what is saved and, with the
          microphone refused or missing, writing instead — right here, AUDIO kept to try again.
        -->
        <div class="flex h-14 w-full shrink-0 items-center justify-center gap-3">
          <p v-if="saved" class="flex items-center gap-1.5 text-lg leading-6 font-semibold">
            <CheckIcon class="size-5 shrink-0" aria-hidden="true" />
            <span>{{ saved }}<span class="sr-only"> en el teléfono</span></span>
          </p>
          <Button
            v-if="(blocksAudio || filesUnkept) && !showsWayOut && !writing && !unsaved"
            type="button"
            variant="outline"
            class="h-14 max-w-44 shrink-0 gap-2 border-2 border-foreground px-3 text-lg leading-5 font-bold whitespace-normal"
            @click="toggleWriting"
          >
            <PencilIcon class="size-5 shrink-0" aria-hidden="true" />
            Escribir en vez de grabar
          </Button>
        </div>
      </div>

      <!-- Within reach of the thumb, and always in the same place. -->
      <div class="grid shrink-0 gap-2">
        <PhotoButton
          :count="photoCount"
          :processing="isAddingPhoto"
          :disabled="finishing || micOpen"
          :full="photosFull"
          :moment="moment"
          @open="onPhotoOpen"
          @cancel="onPhotoClosed"
          @picked="onPhoto"
        />
        <Button
          type="button"
          :variant="sendFilled ? 'default' : 'outline'"
          :class="[
            'h-[3.75rem] w-full gap-3 rounded-xl text-2xl font-bold tracking-wide [@media(max-height:740px)]:h-14',
            !sendFilled && 'border-2 border-foreground disabled:opacity-40',
          ]"
          :disabled="!sendable || finishing || captureInFlight"
          @click="onSend"
        >
          <SendIcon class="size-[30px]" aria-hidden="true" />
          {{ primary === PrimaryAction.RECORD_MISSING ? 'ENVIAR ASÍ' : 'ENVIAR' }}
        </Button>
      </div>
    </div>
  </div>
</template>
