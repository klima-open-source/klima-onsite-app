<script setup lang="ts">
import type { Component } from 'vue'
import type { ReviewMarks } from '~/features/reports/report-screen'
import type { ReportMoment } from '~/features/reports/types'
import { ChevronDownIcon, CircleAlertIcon, CircleCheckBigIcon, CircleIcon } from '@lucide/vue'
import type { ReportPoint } from '~/features/reports/checklist'
import { CHECKLIST_TITLES, checklistLabel } from '~/features/reports/checklist'
import { listTitle, PointState, pointState } from '~/features/reports/report-screen'

/**
 * The things to tell — the resident's five, or the SST's or the storekeeper's
 * own (`points`) — always the same and always in the same place, one
 * line each; tapping one shows what to tell about it at this moment of the day. The
 * review marks each one where it is — said, or missing — by its icon and its
 * weight as well as its colour, so it reads in full sun and for someone who
 * does not tell red from green.
 */
const props = defineProps<{
  review: ReviewMarks | null
  moment: ReportMoment
  points: readonly ReportPoint[]
}>()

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
/** The point whose phrase for this moment is showing: one at a time, so the list stays a line each. */
const open = ref<ReportPoint | null>(null)
const rows = computed(() =>
  props.points.map((item) => ({
    item,
    state: pointState(item, props.review),
    description: checklistLabel(item, props.moment),
  })),
)
</script>

<template>
  <section :aria-labelledby="titleId">
    <h2 :id="titleId" class="text-lg leading-6 font-bold" aria-live="polite">
      {{ listTitle(review, points) }}
    </h2>
    <ul class="mt-1 flex flex-col">
      <li
        v-for="point in rows"
        :key="point.item"
        :class="[
          '-mx-1.5 rounded-md px-1.5 text-xl leading-6 [@media(max-height:740px)]:text-lg',
          point.state === PointState.COVERED && 'text-foreground/75',
          point.state === PointState.MISSING &&
            'bg-warning/25 font-bold outline-2 -outline-offset-2 outline-foreground',
        ]"
      >
        <button
          type="button"
          class="flex min-h-11 w-full items-center gap-2.5 text-left"
          :aria-expanded="open === point.item"
          @click="open = open === point.item ? null : point.item"
        >
          <component
            :is="STATE_ICONS[point.state]"
            :class="['size-6 shrink-0', point.state === PointState.MISSING && 'stroke-3']"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1">
            {{ CHECKLIST_TITLES[point.item] }}
            <span class="sr-only">: {{ STATE_LABELS[point.state] }}</span>
          </span>
          <ChevronDownIcon
            :class="['size-5 shrink-0 text-foreground/60', open === point.item && 'rotate-180']"
            aria-hidden="true"
          />
        </button>
        <p v-if="open === point.item" class="pb-1 pl-[34px] text-base leading-5 font-normal">
          {{ point.description }}
        </p>
      </li>
    </ul>
  </section>
</template>
