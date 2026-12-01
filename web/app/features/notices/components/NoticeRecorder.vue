<script setup lang="ts">
import type { RecordedAudio } from '~/composables/useRecorder'
import { MicIcon, SquareIcon } from '@lucide/vue'
import { useObjectUrl } from '@vueuse/core'
import { microphoneProblemOf } from '~/features/reports/media'
import { microphoneHelpOf, microphoneLine } from '~/features/reports/report-screen'

/**
 * «AUDIO» for an office report: one recording — at most three minutes, like a
 * voice note — heard back before it is sent, and discarded at will.
 */
const audio = defineModel<RecordedAudio | null>({ required: true })
/** Recording now: nothing is sent meanwhile. */
const active = defineModel<boolean>('active', { default: false })

enum Phase {
  IDLE = 'idle',
  /** Waiting for the microphone, maybe for the person to allow it. */
  STARTING = 'starting',
  RECORDING = 'recording',
  STOPPING = 'stopping',
}

const recorder = useRecorder()
const phase = ref(Phase.IDLE)
const problem = ref<string | null>(null)
// Released when it changes or the page goes: a recording is not left behind in memory.
const url = useObjectUrl(() => audio.value?.blob ?? null)
const clock = computed(() => formatClock(recorder.seconds.value))

async function begin() {
  phase.value = Phase.STARTING
  active.value = true
  problem.value = null
  try {
    // Called inside the tap, before anything is awaited: iPhone insists on it.
    await recorder.start()
    phase.value = Phase.RECORDING
  } catch (err) {
    phase.value = Phase.IDLE
    active.value = false
    problem.value = microphoneLine(
      microphoneProblemOf(err),
      microphoneHelpOf({
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        maxTouchPoints: navigator.maxTouchPoints,
        standalone: isStandalone(),
      }),
    )
  }
}

async function end() {
  phase.value = Phase.STOPPING
  const recorded = await recorder.stop()
  phase.value = Phase.IDLE
  active.value = false
  audio.value = recorded
  if (!recorded) problem.value = 'No se grabó. Toca AUDIO y habla.'
}

function onTap() {
  // A tap while the microphone opens or closes changes nothing.
  if (phase.value === Phase.IDLE) void begin()
  else if (phase.value === Phase.RECORDING) void end()
}

// The recorder stopped without a tap: the time limit, or the microphone was
// taken (a call). It kept what it had; collect it.
watch(recorder.isRecording, (isOn) => {
  if (!isOn && phase.value === Phase.RECORDING) void end()
})
</script>

<template>
  <div class="flex flex-col gap-3">
    <template v-if="url">
      <audio :src="url" controls class="w-full" />
      <Button type="button" variant="outline" class="self-start" @click="audio = null">
        Descartar audio
      </Button>
    </template>
    <Button
      v-else
      type="button"
      :variant="phase === Phase.IDLE ? 'outline' : 'destructive'"
      class="h-12 self-start px-6 text-base font-semibold"
      :aria-busy="phase === Phase.STARTING || phase === Phase.STOPPING"
      :aria-label="phase === Phase.IDLE ? undefined : `Terminar de grabar, ${clock}`"
      @click="onTap"
    >
      <MicIcon v-if="phase === Phase.IDLE" class="size-5" aria-hidden="true" />
      <SquareIcon v-else class="size-5" aria-hidden="true" />
      {{ phase === Phase.IDLE ? 'AUDIO' : `AUDIO · ${clock}` }}
    </Button>
    <p v-if="problem" role="alert" class="text-base font-medium text-destructive">{{ problem }}</p>
  </div>
</template>
