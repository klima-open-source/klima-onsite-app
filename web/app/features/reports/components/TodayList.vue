<script setup lang="ts">
import type { TodayReport } from '~/features/reports/today'
import { CheckIcon, CircleCheckBigIcon, CloudUploadIcon, LoaderCircleIcon } from '@lucide/vue'
import { useOnline, useResizeObserver } from '@vueuse/core'
import { APP_TIME_ZONE } from '~/config/app'
import { streakLine } from '~/features/ranking/compliance'
import ReminderOffer from '~/features/reports/components/ReminderOffer.vue'
import { offersReminder } from '~/features/reports/reminders'
import { REPORT_MOMENT_LABELS } from '~/features/reports/labels'
import { SentCard } from '~/features/reports/report-screen'

/**
 * Today's reports, each by its time and its moment, in the place of the list
 * of what to tell: right after ENVIAR — with what became of the report, the
 * project it went to and, once, the offer of reminders — and whenever the
 * screen opens with reports already sent. Under them, the streak, as the
 * server counts it.
 */
const props = defineProps<{
  reports: TodayReport[]
  /** The report just sent: its confirmation shows, and its row says so. */
  sentId: string | null
  /** «0054 · Magangué Occidente», or «… y 2 más» on a terrain: where it went. */
  projectLabel: string
  /** What became of the report just sent (`sentCard`): «Enviado» only once it went out. */
  sent: SentCard | null
}>()

const titleId = useId()
const list = useTemplateRef<HTMLElement>('list')
const online = useOnline()
const today = useToday()
const { state: reminders, offerDismissedOn } = usePushReminders()
const { table, load } = useCompliance()

/**
 * «¿Te aviso a la hora del reporte?»: only once the report just sent went out —
 * never before the first, never while recording — where reminders can be
 * turned on and nobody did nor refused them, and with signal to turn them on.
 */
const offering = computed(
  () =>
    props.sentId !== null &&
    props.sent === SentCard.SENT &&
    online.value &&
    offersReminder({
      state: reminders.value,
      dismissedOn: offerDismissedOn.value,
      today: today.value,
    }),
)

/** Today's reports that reached the server: each one may change the streak. */
const delivered = computed(() => props.reports.filter((report) => !report.waiting).length)

// The server counts the streak: asked again as each report gets there, and when the signal returns.
watch(
  [delivered, online],
  () => {
    if (online.value) void load()
  },
  { immediate: true },
)

/**
 * «Día completo. Racha: 4 días completos.» Without signal, or with no answer
 * from the server, nothing; nor while the offer of reminders is up — together
 * they would push the report just sent out of the list.
 */
const streak = computed(() => {
  const me = table.data?.me
  // Only once the report on the card has gone out: until then the server's count lacks it.
  const delivered = props.sent === null || props.sent === SentCard.SENT
  return online.value && !table.error && !offering.value && delivered && me ? streakLine(me) : null
})

// The newest report is the last row: in view, however many came before it —
// also when the list gets shorter, as the offer of reminders appears under it.
useResizeObserver(list, () => list.value?.scrollTo({ top: list.value.scrollHeight }))
</script>

<template>
  <section :aria-labelledby="titleId" class="flex h-full flex-col">
    <div
      v-if="sentId"
      role="status"
      class="mb-2 flex shrink-0 items-center gap-3 rounded-xl border-2 border-foreground px-3.5 py-1"
    >
      <CloudUploadIcon
        v-if="sent === SentCard.WAITING"
        class="size-9 shrink-0"
        aria-hidden="true"
      />
      <LoaderCircleIcon
        v-else-if="sent === SentCard.SENDING"
        class="size-9 shrink-0 motion-safe:animate-spin"
        aria-hidden="true"
      />
      <CircleCheckBigIcon v-else class="size-9 shrink-0" aria-hidden="true" />
      <div class="min-w-0 wrap-anywhere">
        <p v-if="sent === SentCard.WAITING" class="text-xl leading-6 font-bold">
          Guardado. Se envía solo cuando haya señal.
        </p>
        <p v-else-if="sent === SentCard.SENDING" class="text-[26px] leading-7 font-bold">
          Enviando…
        </p>
        <p v-else class="text-[26px] leading-7 font-bold">Enviado</p>
        <p class="text-lg leading-6">a {{ projectLabel }}</p>
      </div>
    </div>

    <h2 :id="titleId" class="shrink-0 text-lg leading-6 font-bold">Reportes de hoy</h2>
    <ul ref="list" class="mt-1 min-h-0 flex-1 overflow-y-auto">
      <li
        v-for="report in reports"
        :key="report.id"
        class="flex min-h-9 flex-wrap items-center gap-x-2.5 border-b py-0.5 text-xl leading-7 font-semibold tabular-nums last:border-b-0"
      >
        <CloudUploadIcon v-if="report.waiting" class="size-[22px] shrink-0" aria-hidden="true" />
        <CheckIcon v-else class="size-[22px] shrink-0 stroke-3" aria-hidden="true" />
        <span>
          {{ timeOfDay(report.capturedAt, APP_TIME_ZONE) }} ·
          {{ REPORT_MOMENT_LABELS[report.moment].toLowerCase() }}
          <span v-if="report.waiting" class="sr-only">, por enviar</span>
        </span>
        <span
          v-if="report.id === sentId && sent !== SentCard.WAITING"
          class="ml-auto text-lg font-medium text-foreground/80"
        >
          {{ sent === SentCard.SENDING ? 'enviando…' : 'recién enviado' }}
        </span>
      </li>
    </ul>
    <p v-if="streak" role="status" class="shrink-0 pt-1 text-lg leading-6 font-semibold">
      {{ streak }}
    </p>
    <ReminderOffer v-if="offering" />
  </section>
</template>
