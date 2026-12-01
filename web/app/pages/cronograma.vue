<script setup lang="ts">
import type { ScheduleAlertKind, ScheduleOverview } from '~/features/schedule/types'
import { TriangleAlertIcon } from '@lucide/vue'
import { APP_TIME_ZONE } from '~/config/app'
import { ReportsService } from '~/features/reports/services/reports'
import { formatDay } from '~/features/schedule/compare'
import { ALERT_KIND_COLORS, ALERT_KIND_LABELS } from '~/features/schedule/labels'

useHead({ title: 'Cronograma — Klima Onsite' })

const reports = new ReportsService()
const overview = useQuery<ScheduleOverview>()
const today = todayIn(APP_TIME_ZONE)
const onlyWithAlerts = ref(true)
const kindFilter = ref<ScheduleAlertKind | null>(null)

onMounted(() => overview.run(() => reports.loadSchedule(today)))

const counts = computed(() => {
  const byKind = new Map<ScheduleAlertKind, number>()
  for (const row of overview.data?.rows ?? []) {
    for (const kind of new Set(row.alerts.map((alert) => alert.kind))) {
      byKind.set(kind, (byKind.get(kind) ?? 0) + 1)
    }
  }
  return (Object.keys(ALERT_KIND_LABELS) as ScheduleAlertKind[])
    .map((kind) => ({ kind, count: byKind.get(kind) ?? 0 }))
    .filter((entry) => entry.count > 0)
})

const rows = computed(() =>
  (overview.data?.rows ?? []).filter(
    (row) =>
      (!onlyWithAlerts.value || row.alerts.length > 0) &&
      (kindFilter.value === null || row.alerts.some((alert) => alert.kind === kindFilter.value)),
  ),
)

function toggleKind(kind: ScheduleAlertKind) {
  kindFilter.value = kindFilter.value === kind ? null : kind
}

/** `30/11/2026 4:00 a. m.`, in Colombia's time whatever the phone's. */
function syncedLabel(syncedAt: string): string {
  const day = todayIn(APP_TIME_ZONE, new Date(syncedAt))
  return `${formatDay(day)} ${timeOfDay(syncedAt, APP_TIME_ZONE)}`
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-6">
    <PageHeader
      title="Obra frente al cronograma"
      description="Lo que reportan en campo junto a lo que dice Solarverso. Arriba, lo que más requiere atención."
    />

    <AsyncView :query="overview">
      <template #default="{ data }">
        <Alert v-if="data.syncedAt === null" variant="destructive">
          <TriangleAlertIcon />
          <AlertTitle>Aún no se ha leído Solarverso.</AlertTitle>
          <AlertDescription>Se muestra solo lo que llega de los reportes de obra.</AlertDescription>
        </Alert>
        <p v-else class="text-sm text-muted-foreground">
          Datos de Solarverso de {{ syncedLabel(data.syncedAt) }}
        </p>

        <section class="flex flex-wrap gap-2">
          <button
            v-for="entry in counts"
            :key="entry.kind"
            type="button"
            class="rounded-md border px-3 py-2 text-left text-sm transition-colors hover:bg-accent"
            :class="
              kindFilter === entry.kind ? 'border-primary bg-primary text-primary-foreground' : ''
            "
            :aria-pressed="kindFilter === entry.kind"
            @click="toggleKind(entry.kind)"
          >
            <span class="block text-xl font-bold tabular-nums">{{ entry.count }}</span>
            {{ ALERT_KIND_LABELS[entry.kind] }}
          </button>
        </section>

        <label class="flex items-center gap-2 text-sm">
          <Checkbox v-model="onlyWithAlerts" />
          Solo proyectos con algo que revisar
        </label>

        <div class="grid gap-4 md:grid-cols-2">
          <Card v-for="row in rows" :key="row.projectId">
            <CardHeader>
              <CardTitle>{{ row.code }} {{ row.name }}</CardTitle>
              <CardDescription v-if="row.solarverso">
                {{ row.solarverso.state }}
                <template v-if="row.solarverso.phase"> · {{ row.solarverso.phase }}</template>
                <template v-if="row.solarverso.progress !== null">
                  · {{ Math.round(row.solarverso.progress) }}% en Solarverso
                </template>
              </CardDescription>
            </CardHeader>
            <CardContent class="flex flex-col gap-3 text-sm">
              <dl class="grid grid-cols-2 gap-x-4 gap-y-1">
                <dt class="text-muted-foreground">Residentes</dt>
                <dd>{{ row.residents }}</dd>
                <dt class="text-muted-foreground">Último reporte</dt>
                <dd>{{ row.lastReportDate ? formatDay(row.lastReportDate) : '—' }}</dd>
                <dt class="text-muted-foreground">Bloqueos abiertos</dt>
                <dd>{{ row.openBlockers }}</dd>
                <template v-if="row.solarverso?.fpoSchedule">
                  <dt class="text-muted-foreground">Puesta en operación</dt>
                  <dd>
                    {{ formatDay(row.solarverso.fpoSchedule) }}
                    <span v-if="row.solarverso.fpoContract" class="text-muted-foreground">
                      (contrato {{ formatDay(row.solarverso.fpoContract) }})
                    </span>
                  </dd>
                </template>
                <template v-if="row.solarverso && row.solarverso.pendingProcedures.length > 0">
                  <dt class="text-muted-foreground">Trámites pendientes</dt>
                  <dd>{{ row.solarverso.pendingProcedures.join(', ') }}</dd>
                </template>
              </dl>

              <ul v-if="row.alerts.length > 0" class="flex flex-col gap-1.5">
                <li
                  v-for="(alert, index) in row.alerts"
                  :key="index"
                  class="flex items-start gap-2"
                >
                  <GBadge :color="ALERT_KIND_COLORS[alert.kind]" class="shrink-0">
                    {{ ALERT_KIND_LABELS[alert.kind] }}
                  </GBadge>
                  <span>{{ alert.message }}</span>
                </li>
              </ul>
            </CardContent>
          </Card>
        </div>

        <p v-if="rows.length === 0" class="py-8 text-center text-sm text-muted-foreground">
          Nada que revisar con este filtro.
        </p>
      </template>
    </AsyncView>
  </div>
</template>
