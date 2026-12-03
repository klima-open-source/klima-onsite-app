<script setup lang="ts">
import type { DayFrame, ScrubberCell } from '~/features/fotograma/player'
import FrameScrubber from '~/features/fotograma/components/FrameScrubber.vue'
import { FOTOGRAMA_TEXTS } from '~/features/fotograma/labels'
import {
  DEFAULT_PLAYER_SPEED,
  dayLabel,
  frameDurationMs,
  indexOfCell,
  needsMore,
  PLAYER_SPEEDS,
  preloadIndexes,
  stepWhenReady,
} from '~/features/fotograma/player'
import { PauseIcon, PlayIcon } from '@lucide/vue'

/**
 * Steps through the frames in date order: play and pause, a speed, the date of the frame and a scrubber with the
 * days that have none as gaps. A frame is the photo of that day; the days without one are skipped.
 *
 * The photos come from `/api/photo-frames/:id/image` (the server checks each one; the browser keeps it), the next few are loaded ahead, a
 * step waits for its photo — so the speed never outruns what has arrived — and the next page of frames is asked for
 * (`need-more`) as the player nears the end of what it has. A photo that fails is skipped and marked on the scrubber; when
 * the player is paused on it, it says so and offers to try again.
 */
const props = defineProps<{
  days: DayFrame[]
  cells: ScrubberCell[]
  canSetReference: boolean
  /** The admin may reopen a frame that was set aside. */
  canRepublish: boolean
  /** More pages of frames are still to come. */
  hasMore: boolean
  loadingMore: boolean
}>()
const emit = defineEmits<{ 'use-as-reference': [frameId: string]; republish: [frameId: string]; 'need-more': [] }>()

const index = ref(0)
const playing = ref(false)
const speed = ref<number>(DEFAULT_PLAYER_SPEED)
/** Which frames' photos have arrived. */
const loaded = ref<ReadonlySet<number>>(new Set())
/** The frames (by id) whose photo failed to load. */
const failedIds = ref<ReadonlySet<string>>(new Set())
const failed = computed(
  () => new Set(props.days.flatMap((item, position) => (failedIds.value.has(item.frame.id) ? [position] : []))),
)
const failedDays = computed(() => new Set(props.days.filter((item) => failedIds.value.has(item.frame.id)).map((item) => item.day)))
const currentFailed = computed(() => current.value !== undefined && failedIds.value.has(current.value.frame.id))

const current = computed(() => props.days[index.value])
const cell = computed(() => props.cells.findIndex((item) => item.day === current.value?.day))

// The photos kept in memory by the page, so the browser holds them while they are ahead.
const holding = new Map<string, HTMLImageElement>()

function load(position: number) {
  const day = props.days[position]
  if (!day || holding.has(day.frame.imageUrl)) return
  const image = new Image()
  image.onload = () => {
    loaded.value = new Set([...loaded.value, position])
  }
  image.onerror = () => {
    // Not held any more, so that «Reintentar» can ask again; and marked, so that playing goes past it.
    holding.delete(day.frame.imageUrl)
    failedIds.value = new Set([...failedIds.value, day.frame.id])
  }
  image.src = day.frame.imageUrl
  holding.set(day.frame.imageUrl, image)
}

function loadAround() {
  load(index.value)
  for (const position of preloadIndexes(index.value, props.days.length)) load(position)
  if (needsMore(index.value, props.days.length, props.hasMore)) emit('need-more')
}

// A new set of frames (another point, or the toggle) starts at the beginning; more of the same keeps its place.
watch(
  () => props.days[0]?.frame.id,
  () => {
    index.value = 0
    playing.value = false
    holding.clear()
    loaded.value = new Set()
    failedIds.value = new Set()
    loadAround()
  },
)
watch(
  () => props.days.length,
  () => {
    // Frames that arrived are looked at by position: those already loaded keep their mark.
    loaded.value = new Set(
      [...Array(props.days.length).keys()].filter((position) => {
        const url = props.days[position]?.frame.imageUrl
        return url !== undefined && holding.get(url)?.complete === true
      }),
    )
    loadAround()
  },
)
watch(index, loadAround)
onMounted(loadAround)

let timer: ReturnType<typeof setTimeout> | undefined
function schedule() {
  clearTimeout(timer)
  if (!playing.value || props.days.length < 2) return
  timer = setTimeout(() => {
    const next = stepWhenReady(index.value, props.days.length, loaded.value, props.hasMore, failed.value)
    if (next !== null) index.value = next
    else loadAround()
    schedule()
  }, frameDurationMs(speed.value))
}
watch([playing, speed], schedule)
onBeforeUnmount(() => {
  clearTimeout(timer)
  holding.clear()
})

/** Tries the photo on screen again. */
function retry() {
  const day = current.value
  if (!day) return
  failedIds.value = new Set([...failedIds.value].filter((id) => id !== day.frame.id))
  holding.delete(day.frame.imageUrl)
  load(index.value)
}

function markFailed() {
  const day = current.value
  if (day) failedIds.value = new Set([...failedIds.value, day.frame.id])
}

function seek(cellIndex: number) {
  index.value = indexOfCell(props.cells, props.days, cellIndex)
}
</script>

<template>
  <div v-if="current" class="flex flex-col gap-4">
    <figure class="flex flex-col gap-2">
      <img
        v-if="!currentFailed"
        :src="current.frame.imageUrl"
        :alt="FOTOGRAMA_TEXTS.frameOf(dayLabel(current.day), current.frame.takerName)"
        class="aspect-[4/3] w-full rounded-xl border bg-muted object-contain"
        @error="markFailed"
      />
      <div
        v-else
        role="alert"
        class="flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 rounded-xl border bg-muted p-4 text-center"
      >
        <p class="font-medium">{{ FOTOGRAMA_TEXTS.frameFailed }}</p>
        <Button v-if="!playing" type="button" variant="outline" class="h-11" @click="retry">
          {{ FOTOGRAMA_TEXTS.frameRetry }}
        </Button>
      </div>
      <figcaption class="text-lg font-semibold">{{ dayLabel(current.day) }}</figcaption>
    </figure>

    <FrameScrubber :cells="cells" :model-value="cell" :failed-days="failedDays" @update:model-value="seek" />

    <p v-if="canRepublish && current.frame.gaveUp && current.frame.firstOfDay" class="text-sm text-muted-foreground">
      {{ FOTOGRAMA_TEXTS.republishNote }}
      <Button type="button" variant="outline" class="ml-2 h-9" @click="emit('republish', current.frame.id)">
        {{ FOTOGRAMA_TEXTS.republish }}
      </Button>
    </p>

    <p v-if="loadingMore" role="status" class="text-sm text-muted-foreground">{{ FOTOGRAMA_TEXTS.loadingMore }}</p>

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
