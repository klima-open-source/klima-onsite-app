<script setup lang="ts">
import type { ScrubberCell } from '~/features/fotograma/player'
import { dayLabel } from '~/features/fotograma/player'
import { FOTOGRAMA_TEXTS } from '~/features/fotograma/labels'

/**
 * One cell per calendar day, between the first frame and the last: a day with a frame is filled, a day without
 * one is a gap, and the slider moves over all of them.
 */
const props = defineProps<{ cells: ScrubberCell[]; modelValue: number; failedDays?: ReadonlySet<string> }>()
const emit = defineEmits<{ 'update:modelValue': [cell: number] }>()

const current = computed(() => props.cells[props.modelValue])
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="flex h-6 items-stretch gap-px" aria-hidden="true">
      <span
        v-for="(cell, index) in cells"
        :key="cell.day"
        class="min-w-px flex-1 rounded-sm"
        :class="[
          failedDays?.has(cell.day) ? 'bg-destructive' : cell.frame ? 'bg-primary' : 'bg-muted',
          index === modelValue ? 'ring-2 ring-foreground' : '',
        ]"
        :title="failedDays?.has(cell.day) ? `${dayLabel(cell.day)} · ${FOTOGRAMA_TEXTS.scrubberFailed}` : cell.frame ? dayLabel(cell.day) : `${dayLabel(cell.day)} · ${FOTOGRAMA_TEXTS.gap}`"
      />
    </div>
    <input
      type="range"
      class="w-full"
      min="0"
      :max="Math.max(cells.length - 1, 0)"
      :value="modelValue"
      :aria-label="FOTOGRAMA_TEXTS.scrubber"
      :aria-valuetext="current ? dayLabel(current.day) : ''"
      @input="emit('update:modelValue', Number(($event.target as HTMLInputElement).value))"
    />
  </div>
</template>
