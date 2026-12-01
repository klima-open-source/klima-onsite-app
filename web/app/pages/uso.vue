<script setup lang="ts">
import type { UsageByUser, UsageReport, UsageSummary } from '~/features/usage/types'
import { APP_LOCALE, APP_TIME_ZONE } from '~/config/app'
import { UsageService } from '~/features/usage/services/usage'
import {
  durationLabel,
  IDLE_AFTER_DAYS,
  isIdle,
  percentLabel,
  rangeOf,
  USAGE_RANGE_LABELS,
} from '~/features/usage/summary'
import { Platform, UsageRange } from '~/features/usage/types'

useHead({ title: 'Uso — Klima Onsite' })

const RANGES = Object.values(UsageRange)

const PLATFORM_LABELS: Record<Platform, string> = {
  [Platform.ANDROID]: 'Android',
  [Platform.IOS]: 'iPhone',
  [Platform.DESKTOP]: 'Computador',
  [Platform.OTHER]: 'Otro',
}

interface Figure {
  label: string
  value: string
  /** What the number means, in one sentence. */
  meaning: string
}

const service = new UsageService()
const report = useQuery<UsageReport>()
const range = ref(UsageRange.WEEK)
/** When the numbers were read: "hace 2 días" is counted from here. */
const readAt = ref(new Date())

function load() {
  readAt.value = new Date()
  return report.run(() => service.loadReport(rangeOf(range.value, todayIn(APP_TIME_ZONE))))
}

onMounted(load)
// The range lives on the server: choosing another one reads it again.
watch(range, load)

function figures(summary: UsageSummary): Figure[] {
  return [
    {
      label: 'Residentes que la usaron',
      value: String(summary.activeUsers),
      meaning: 'Abrieron la app al menos una vez en estos días.',
    },
    {
      label: 'La tienen instalada',
      value: `${summary.installedUsers} de ${summary.activeUsers}`,
      meaning: 'La abren desde el ícono del teléfono: así funciona sin señal.',
    },
    {
      label: 'Reportes enviados',
      value: String(summary.reportsSent),
      meaning: 'Veces que tocaron ENVIAR.',
    },
    {
      label: 'Tiempo para enviar',
      value: durationLabel(summary.medianSecondsToSend),
      meaning: 'Del primer audio o foto hasta ENVIAR. La mitad de los reportes tarda menos.',
    },
    {
      label: 'Enviados con algo faltante',
      value: percentLabel(summary.pctSentWithMissing),
      meaning: 'De los reportes revisados, cuántos salieron sin todo lo de la lista.',
    },
    {
      label: 'Audios que no se entendieron',
      value: percentLabel(summary.pctInaudibleReviews),
      meaning: 'Revisiones que respondieron «No te escuché bien»: ruido o el teléfono lejos.',
    },
    {
      label: 'Enviados sin señal',
      value: String(summary.offlineSends),
      meaning: 'Quedaron guardados en el teléfono y salieron cuando volvió la señal.',
    },
    {
      label: 'Micrófono bloqueado',
      value: String(summary.micDeniedUsers),
      meaning: 'Residentes a quienes el teléfono no dejó grabar: ayúdales a dar el permiso.',
    },
    {
      label: 'Instalación ofrecida',
      value: `${summary.installAccepted} de ${summary.installPromptsShown}`,
      meaning: 'Veces que vieron el botón para instalar la app, y cuántas aceptaron.',
    },
    {
      label: 'Recordatorios activados',
      value: String(summary.reminderOptIns),
      meaning: 'Aceptaron que la app les avise si se les pasa un reporte.',
    },
  ]
}

/** «hace 3 días», «ayer», «hace 20 minutos»; «Nunca» for whoever has not opened it. */
function lastOpenLabel(person: UsageByUser): string {
  return person.lastOpenAt ? relativeTime(person.lastOpenAt, APP_LOCALE) : 'Nunca'
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-6">
    <PageHeader
      title="Uso"
      description="Cómo usan la app los residentes, para mejorarla. No se guarda lo que dicen ni dónde están."
    />

    <!-- Only the chosen range is on the page: the others would repeat the same numbers, hidden. -->
    <GTabs v-model="range" :unmount-on-hide="true">
      <GTabsList aria-label="Días">
        <GTabsTrigger v-for="option in RANGES" :key="option" :value="option">
          {{ USAGE_RANGE_LABELS[option] }}
        </GTabsTrigger>
      </GTabsList>

      <GTabsContent v-for="option in RANGES" :key="option" :value="option" class="pt-2">
        <AsyncView :query="report">
          <template #default="{ data }">
            <div class="flex flex-col gap-6">
              <section aria-label="Cifras" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Card v-for="figure in figures(data.summary)" :key="figure.label" class="gap-2">
                  <CardHeader>
                    <CardTitle class="text-sm font-medium">{{ figure.label }}</CardTitle>
                  </CardHeader>
                  <CardContent class="flex flex-col gap-1">
                    <p class="text-2xl font-bold tabular-nums">{{ figure.value }}</p>
                    <p class="text-sm text-muted-foreground">{{ figure.meaning }}</p>
                  </CardContent>
                </Card>
              </section>

              <section aria-labelledby="usage-people" class="flex flex-col gap-3">
                <div class="flex flex-col gap-1">
                  <h2 id="usage-people" class="text-lg font-semibold">Por residente</h2>
                  <p class="text-sm text-muted-foreground">
                    Primero quien la usó más reciente. Resaltado: quien no la abre hace
                    {{ IDLE_AFTER_DAYS }} días o más; vale la pena llamarle.
                  </p>
                </div>

                <GTable v-if="data.byUser.length > 0">
                  <GTableHeader>
                    <GTableRow>
                      <GTableHead>Residente</GTableHead>
                      <GTableHead>Último uso</GTableHead>
                      <GTableHead class="hidden text-right sm:table-cell">Aperturas</GTableHead>
                      <GTableHead class="text-right">Reportes</GTableHead>
                      <GTableHead class="hidden text-right md:table-cell">
                        Tiempo para enviar
                      </GTableHead>
                      <GTableHead class="hidden text-right md:table-cell">
                        Con faltantes
                      </GTableHead>
                      <GTableHead class="hidden sm:table-cell">Instalada</GTableHead>
                      <GTableHead class="hidden sm:table-cell">Teléfono</GTableHead>
                    </GTableRow>
                  </GTableHeader>
                  <GTableBody>
                    <GTableRow
                      v-for="person in data.byUser"
                      :key="person.userId"
                      :class="isIdle(person.lastOpenAt, readAt) && 'bg-warning/15'"
                    >
                      <GTableCell class="font-medium">{{ person.name }}</GTableCell>
                      <GTableCell>
                        <span class="flex flex-wrap items-center gap-2">
                          {{ lastOpenLabel(person) }}
                          <GBadge
                            v-if="isIdle(person.lastOpenAt, readAt)"
                            variant="outline"
                            color="warning"
                          >
                            {{ person.lastOpenAt ? 'No la abre' : 'Nunca la abrió' }}
                          </GBadge>
                        </span>
                      </GTableCell>
                      <GTableCell class="hidden text-right tabular-nums sm:table-cell">
                        {{ person.opens }}
                      </GTableCell>
                      <GTableCell class="text-right tabular-nums">
                        {{ person.reportsSent }}
                      </GTableCell>
                      <GTableCell class="hidden text-right tabular-nums md:table-cell">
                        {{ durationLabel(person.medianSecondsToSend) }}
                      </GTableCell>
                      <GTableCell class="hidden text-right tabular-nums md:table-cell">
                        {{ percentLabel(person.missingRate) }}
                      </GTableCell>
                      <GTableCell class="hidden sm:table-cell">
                        {{ person.installed ? 'Sí' : 'No' }}
                      </GTableCell>
                      <GTableCell class="hidden sm:table-cell">
                        {{ person.platform ? PLATFORM_LABELS[person.platform] : '—' }}
                      </GTableCell>
                    </GTableRow>
                  </GTableBody>
                </GTable>
                <p v-else class="py-6 text-center text-sm text-muted-foreground">
                  Todavía no hay residentes registrados.
                </p>
              </section>
            </div>
          </template>
          <template #error>
            <p role="alert" class="py-6 text-center text-sm text-destructive">
              No pudimos cargar el uso de la app. Revisa tu conexión y vuelve a abrir la página.
            </p>
          </template>
        </AsyncView>
      </GTabsContent>
    </GTabs>
  </div>
</template>
