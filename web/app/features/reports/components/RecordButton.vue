<script setup lang="ts">
import type { ReportMoment } from '~/features/reports/types'
import type { RecordedAudio } from '~/composables/useRecorder'
import { LoaderCircleIcon, MicIcon } from '@lucide/vue'
import { useEventListener, useWakeLock } from '@vueuse/core'
import { MicrophoneProblem, microphoneProblemOf } from '~/features/reports/media'
import { acceptsStartTap, acceptsStopTap, keepsAudio } from '~/features/reports/recording'
import { UsageEvent } from '~/features/usage/events'

/**
 * The AUDIO button, round, in the middle of the screen: tap to start, tap to
 * stop — holding a button down for two minutes with a glove on is not an
 * option. It never moves nor changes shape: while it records it turns red,
 * counts the time and shows the voice level, so nobody wonders whether it is on.
 *
 * A glove taps twice: for the first moments of a recording a tap does nothing
 * (`acceptsStopTap`), right after a stop a tap does not start another
 * (`acceptsStartTap`), and a recording too short to hold anything is dropped
 * (`keepsAudio`). What it has to say goes to the screen's status line, above
 * it, through `micProblem` and `nothingRecorded`; the screen clears
 * `micProblem` when the microphone is allowed meanwhile.
 *
 * Whatever else ends the recording — the tap, the three-minute limit, a call
 * taking the microphone, the resident leaving the app — what was said is kept.
 */
const props = defineProps<{
  /** The action the screen asks for now: drawn filled. */
  filled: boolean
  /** What a tap does, under «AUDIO»: see `audioHint`. */
  hint: string
  /** The report is being sent, or a voice note waits to be saved: nothing more is recorded. */
  disabled: boolean
  /** The report's moment, for the usage record. */
  moment: ReportMoment
}>()
const recording = defineModel<boolean>('recording', { default: false })
/** Why the microphone did not open; null once it does. */
const micProblem = defineModel<MicrophoneProblem | null>('micProblem', { default: null })
/** The last recording held nothing worth keeping. */
const nothingRecorded = defineModel<boolean>('nothingRecorded', { default: false })
const emit = defineEmits<{ recorded: [audio: RecordedAudio, startedAt: number] }>()

enum Phase {
  IDLE = 'idle',
  /** Waiting for the microphone, maybe for the person to allow it. */
  STARTING = 'starting',
  RECORDING = 'recording',
  STOPPING = 'stopping',
}

const LEVEL_BARS = 5

const recorder = useRecorder()
const { track } = useUsage()
const wakeLock = useWakeLock()
const phase = ref(Phase.IDLE)
let startedAt = 0
/** When the microphone actually started recording. */
let recordingSince = 0
/** When the last recording stopped; null before the first. */
let stoppedAt: number | null = null

/** The microphone cannot be used here: the way to fix it takes over. */
const blocksAudio = computed(
  () => micProblem.value !== null && micProblem.value !== MicrophoneProblem.FAILED,
)

const isLive = computed(() => phase.value !== Phase.IDLE)
/** Filled: the action the screen asks for, or the recording going on now. */
const isHero = computed(() => isLive.value || (!blocksAudio.value && props.filled))
const clock = computed(() => formatClock(recorder.seconds.value))

function onTap() {
  if (phase.value === Phase.IDLE) {
    // Right after a stop, a tap is the rest of a double tap: it must not record again.
    if (!props.disabled && acceptsStartTap(stoppedAt, Date.now())) void begin()
    return
  }
  // The second tap of a double tap, or a tap while starting or stopping, changes nothing.
  if (phase.value === Phase.RECORDING && acceptsStopTap(recordingSince, Date.now())) {
    void end(true)
  }
}

async function begin() {
  phase.value = Phase.STARTING
  recording.value = true
  nothingRecorded.value = false
  startedAt = Date.now()
  try {
    // Called inside the tap, before anything is awaited: iPhone insists on it.
    await recorder.start()
    recordingSince = Date.now()
    phase.value = Phase.RECORDING
    micProblem.value = null
    // A screen that turns itself off would end a two-minute recording halfway.
    if (wakeLock.isSupported.value) void wakeLock.request('screen').catch(() => undefined)
  } catch (err) {
    phase.value = Phase.IDLE
    recording.value = false
    micProblem.value = microphoneProblemOf(err)
  }
}

/** `byTap`: false when the limit, a call or leaving the app ended it. */
async function end(byTap: boolean) {
  phase.value = Phase.STOPPING
  const lasted = Date.now() - recordingSince
  const audio = await recorder.stop()
  if (wakeLock.isActive.value) void wakeLock.release().catch(() => undefined)
  stoppedAt = Date.now()
  phase.value = Phase.IDLE
  recording.value = false

  if (!audio || !keepsAudio(lasted)) {
    nothingRecorded.value = true
    return
  }
  emit('recorded', audio, startedAt)
  track(UsageEvent.AUDIO_RECORDED, {
    moment: props.moment,
    seconds: audio.durationS,
    endedByTap: byTap,
  })
}

// The recorder stopped without a tap: the time limit, or the phone took the
// microphone (a call). It kept what it had; collect it.
watch(recorder.isRecording, (isOn) => {
  if (isOn || phase.value !== Phase.RECORDING) return
  void end(false)
})

// Leaving the app — a call, the lock button — ends the recording and keeps it:
// a page in the background can be closed by the phone at any moment.
useEventListener(document, 'visibilitychange', () => {
  if (document.visibilityState === 'hidden' && phase.value === Phase.RECORDING) {
    void end(false)
  }
})
</script>

<template>
  <Button
    type="button"
    :variant="isHero ? 'default' : 'outline'"
    :aria-busy="phase === Phase.STARTING || phase === Phase.STOPPING"
    :disabled="disabled && !isLive"
    :class="[
      'size-52 shrink-0 flex-col gap-0.5 rounded-full p-4 whitespace-normal [@media(max-height:740px)]:size-40',
      // Darker than the theme's red: white on it reads in full sun.
      isLive && 'bg-red-700 text-white shadow-[0_0_0_10px_var(--color-red-200)] hover:bg-red-700',
      isHero && !isLive && 'shadow-[0_0_0_10px_var(--color-neutral-200)]',
      !isHero && 'border-[3px] border-foreground',
    ]"
    @click="onTap"
  >
    <template v-if="phase === Phase.RECORDING">
      <span class="sr-only">Grabando.</span>
      <span class="flex h-7 items-end gap-1.5" aria-hidden="true">
        <span
          v-for="bar in LEVEL_BARS"
          :key="bar"
          :class="[
            'w-2 rounded-sm bg-white transition-opacity motion-reduce:transition-none',
            ['h-2.5', 'h-4', 'h-5', 'h-7', 'h-5'][bar - 1],
            recorder.level.value >= (bar - 0.5) / LEVEL_BARS ? 'opacity-100' : 'opacity-35',
          ]"
        />
      </span>
      <span class="text-5xl leading-tight font-bold tabular-nums">{{ clock }}</span>
      <span class="text-lg leading-6 font-semibold">Toca para terminar</span>
    </template>

    <template v-else-if="phase === Phase.STARTING || phase === Phase.STOPPING">
      <LoaderCircleIcon class="size-12 motion-safe:animate-spin" aria-hidden="true" />
      <span class="text-lg leading-6 font-semibold">
        {{ phase === Phase.STARTING ? 'Abriendo el micrófono…' : 'Guardando el audio…' }}
      </span>
    </template>

    <template v-else>
      <MicIcon
        class="size-14 stroke-[1.75] [@media(max-height:740px)]:size-10"
        aria-hidden="true"
      />
      <span class="text-3xl leading-9 font-bold tracking-wide">AUDIO</span>
      <span class="text-lg leading-6 font-medium">{{ hint }}</span>
    </template>
  </Button>
  <!-- Polite: a status change is announced without cutting what is being read. -->
  <p class="sr-only" aria-live="polite">{{ phase === Phase.RECORDING ? 'Grabando' : '' }}</p>
</template>
