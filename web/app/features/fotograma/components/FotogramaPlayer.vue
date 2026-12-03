<script setup lang="ts">
import type { DayFrame, ScrubberCell } from '~/features/fotograma/player'
import { photoFrameImagePath } from '~/features/fotograma/rules'
import { FOTOGRAMA_TEXTS } from '~/features/fotograma/labels'
import FrameScrubber from '~/features/fotograma/components/FrameScrubber.vue'
import {
  DEFAULT_PLAYER_SPEED,
  dayLabel,
  frameDurationMs,
  indexOfCell,
  nextIndex,
  PLAYER_SPEEDS,
} from '~/features/fotograma/player'
import { PauseIcon, PlayIcon } from '@lucide/vue'

/**
 * Steps through the frames in date order: play and pause, a speed, the date of the frame and a scrubber with the
 * days that have none as gaps. A frame is the photo of that day; the days without one are skipped.
 */
const props = defineProps<{ days: DayFrame[]; cells: ScrubberCell[]; canSetReference: boolean }>()
const emit = defineEmits<{ 'use-as-reference': [frameId: string] }>()

const index = ref(0)
const playing = ref(false)
const speed = ref<number>(DEFAULT_PLAYER_SPEED)

const current = computed(() => props.days[index.value])
const cell = computed(() => props.cells.findIndex((item) => item.day === current.value?.day))

// A new set of frames (another point, or the toggle) starts at the beginning.
watch(
  () => props.days,
  () => {
    index.value = 0
    playing.value = false
  },
)

let timer: ReturnType<typeof setTimeout> | undefined
function schedule() {
  clearTimeout(timer)
  if (!playing.value || props.days.length < 2) return
  timer = setTimeout(() => {
    index.value = nextIndex(index.value, props.days.length)
    schedule()
  }, frameDurationMs(speed.value))
}
watch([playing, speed], schedule)
onBeforeUnmount(() => clearTimeout(timer))

function seek(cellIndex: number) {
  index.value = indexOfCell(props.cells, props.days, cellIndex)
}
</script>

<template>
  <div v-if="current" class="flex flex-col gap-4">
    <figure class="flex flex-col gap-2">
      <img
        :src="photoFrameImagePath(current.frame.id)"
        :alt="FOTOGRAMA_TEXTS.frameOf(dayLabel(current.day), current.frame.takerName)"
        class="aspect-[4/3] w-full rounded-xl border bg-muted object-contain"
      />
      <figcaption class="text-lg font-semibold">{{ dayLabel(current.day) }}</figcaption>
    </figure>

    <FrameScrubber :cells="cells" :model-value="cell" @update:model-value="seek" />

    <div class="flex flex-wrap items-center gap-3">
      <Button type="button" class="h-11" @click="playing = !playing">
        <PauseIcon v-if="playing" class="size-5" aria-hidden="true" />
        <PlayIcon v-else class="size-5" aria-hidden="true" />
        {{ playing ? FOTOGRAMA_TEXTS.pause : FOTOGRAMA_TEXTS.play }}
      </Button>

      <label class="flex items-center gap-2 text-sm">
        {{ FOTOGRAMA_TEXTS.speed }}
        <NativeSelect :model-value="speed" class="w-auto" @update:model-value="speed = Number($event)">
          <NativeSelectOption v-for="option in PLAYER_SPEEDS" :key="option" :value="option">
            {{ FOTOGRAMA_TEXTS.speedOf(option) }}
          </NativeSelectOption>
        </NativeSelect>
      </label>

      <Button
        v-if="canSetReference"
        type="button"
        variant="outline"
        class="h-11"
        @click="emit('use-as-reference', current.frame.id)"
      >
        {{ FOTOGRAMA_TEXTS.useAsReference }}
      </Button>
    </div>
  </div>
</template>
