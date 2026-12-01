<script setup lang="ts">
import type { MomentCell, ReportMoment } from '~/features/reports/types'
import { APP_TIME_ZONE } from '~/config/app'
import { REPORT_MOMENT_LABELS, SITE_STATUS_LABELS } from '~/features/reports/labels'

/**
 * One moment of a project's day on the board: the last report's time, how many
 * when more than one, and its stamp — a button that opens the day. «Falta»
 * once the moment has begun with nothing in it; a dash before then, or when
 * nobody works there.
 */
const props = defineProps<{
  moment: ReportMoment
  cell: MomentCell | null
  missing: boolean
}>()
const emit = defineEmits<{ open: [] }>()

const time = computed(() => (props.cell ? timeOfDay(props.cell.lastAt, APP_TIME_ZONE) : ''))

/** What a screen reader says for the button: who sent the last one, too. */
const label = computed(() => {
  const cell = props.cell
  if (!cell) return ''
  const count = cell.reports === 1 ? 'un reporte' : `${cell.reports} reportes`
  return `${REPORT_MOMENT_LABELS[props.moment]}: ${count}, el último de ${cell.lastBy} a las ${time.value}, ${SITE_STATUS_LABELS[cell.siteStatus].toLowerCase()}. Ver el día.`
})
</script>

<template>
  <button
    v-if="cell"
    type="button"
    class="-mx-2 flex min-h-11 w-[calc(100%+1rem)] flex-col items-start rounded-md px-2 py-1 text-left text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    :aria-label="label"
    @click="emit('open')"
  >
    <span class="font-semibold text-foreground">
      {{ time }}<template v-if="cell.reports > 1"> · {{ cell.reports }} reportes</template>
    </span>
    <span class="text-muted-foreground">📍 {{ SITE_STATUS_LABELS[cell.siteStatus] }}</span>
  </button>
  <GBadge v-else-if="missing" variant="outline" color="destructive">Falta</GBadge>
  <span v-else class="text-muted-foreground">—</span>
</template>
