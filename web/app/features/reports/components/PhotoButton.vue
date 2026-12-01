<script setup lang="ts">
import type { ReportMoment } from '~/features/reports/types'
import { CameraIcon, CheckIcon, LoaderCircleIcon } from '@lucide/vue'
import { UsageEvent } from '~/features/usage/events'

/**
 * The FOTO button. It opens the phone's own camera, rear-facing: the photo is
 * of the work, not of the resident. Several can be taken, one after another,
 * up to the most a report takes; the button counts them («✓ 2»).
 */
const props = defineProps<{
  /** Photos already in the report. */
  count: number
  /** The last photo is still being shrunk and saved. */
  processing: boolean
  /** Recording, or the report is being sent: nothing more can be added to it now. */
  disabled: boolean
  /** The report already has as many photos as it takes. */
  full: boolean
  /** The report's moment, for the usage record. */
  moment: ReportMoment
}>()
const emit = defineEmits<{
  /** The camera is opening: from here on is "during the capture". */
  open: []
  /** The camera closed without a photo, in the browsers that tell (Chrome 113+, Safari 16.4+). */
  cancel: []
  picked: [file: File]
}>()
const { track } = useUsage()

const isOff = computed(() => props.processing || props.disabled || props.full)

function onChange(event: Event) {
  const input = event.target as HTMLInputElement
  const [file] = input.files ?? []
  // Cleared, so the same photo can be picked again after a failure.
  input.value = ''
  if (!file) return
  track(UsageEvent.PHOTO_ADDED, { moment: props.moment })
  emit('picked', file)
}
</script>

<template>
  <!-- A label around the input: tapping it opens the camera directly. -->
  <Button
    as="label"
    variant="outline"
    :class="[
      'h-[3.75rem] w-full gap-3 rounded-xl border-2 border-foreground text-2xl font-bold tracking-wide has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-ring/50 [@media(max-height:740px)]:h-14',
      isOff ? 'pointer-events-none cursor-default opacity-40' : 'cursor-pointer',
    ]"
    :aria-busy="processing"
    :aria-disabled="isOff"
  >
    <LoaderCircleIcon
      v-if="processing"
      class="size-8 motion-safe:animate-spin"
      aria-hidden="true"
    />
    <CameraIcon v-else class="size-8" aria-hidden="true" />
    FOTO
    <span
      v-if="count > 0"
      class="inline-flex items-center gap-1 text-lg font-semibold tracking-normal"
    >
      <CheckIcon class="size-5 stroke-3" aria-hidden="true" />{{ count }}
      <span class="sr-only">{{ count === 1 ? 'foto guardada' : 'fotos guardadas' }}</span>
    </span>
    <input
      type="file"
      accept="image/*"
      capture="environment"
      class="sr-only"
      :disabled="isOff"
      @click="emit('open')"
      @cancel="emit('cancel')"
      @change="onChange"
    />
  </Button>
</template>
