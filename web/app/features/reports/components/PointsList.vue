<script setup lang="ts">
import type { Component } from 'vue'
import type { ReviewMarks } from '~/features/reports/report-screen'
import type { ReportMoment } from '~/features/reports/types'
import { CircleAlertIcon, CircleCheckBigIcon, CircleIcon } from '@lucide/vue'
import { CHECKLIST, CHECKLIST_TITLES, checklistLabel } from '~/features/reports/checklist'
import { listTitle, PointState, pointState } from '~/features/reports/report-screen'

/**
 * The five things to tell, always the same and always in the same place, each
 * with its short title and what to tell about it at this moment of the day. The
 * review marks each one where it is — said, or missing — by its icon and its
 * weight as well as its colour, so it reads in full sun and for someone who
 * does not tell red from green.
 */
const props = defineProps<{ review: ReviewMarks | null; moment: ReportMoment }>()

const STATE_ICONS: Record<PointState, Component> = {
  [PointState.PENDING]: CircleIcon,
  [PointState.COVERED]: CircleCheckBigIcon,
  [PointState.MISSING]: CircleAlertIcon,
}

/** Read out after the point by a screen reader. */
const STATE_LABELS: Record<PointState, string> = {
  [PointState.PENDING]: 'pendiente',
  [PointState.COVERED]: 'dicho',
  [PointState.MISSING]: 'falta',
}

const titleId = useId()
const points = computed(() =>
  CHECKLIST.map((item) => ({
    item,
    state: pointState(item, props.review),
    description: checklistLabel(item, props.moment),
  })),
)
</script>

<template>
  <section :aria-labelledby="titleId">
    <h2 :id="titleId" class="text-lg leading-6 font-bold" aria-live="polite">
      {{ listTitle(review) }}
    </h2>
    <ul class="mt-1 flex flex-col gap-0.5">
      <li
        v-for="point in points"
        :key="point.item"
        :class="[
          '-mx-1.5 flex items-center gap-2.5 rounded-md px-1.5 py-0.5 text-xl leading-6 [@media(max-height:740px)]:text-lg',
          point.state === PointState.COVERED && 'text-foreground/75',
          point.state === PointState.MISSING &&
            'bg-warning/25 font-bold outline-2 -outline-offset-2 outline-foreground',
        ]"
      >
        <component
          :is="STATE_ICONS[point.state]"
          :class="['size-6 shrink-0', point.state === PointState.MISSING && 'stroke-3']"
          aria-hidden="true"
        />
        <span class="flex flex-col">
          <span>
            {{ CHECKLIST_TITLES[point.item] }}
            <span class="sr-only">: {{ STATE_LABELS[point.state] }}</span>
          </span>
          <span
            v-if="point.state !== PointState.COVERED"
            class="text-foreground/75 text-sm leading-4 font-normal"
          >
            {{ point.description }}
          </span>
        </span>
      </li>
    </ul>
  </section>
</template>
