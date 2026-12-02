<script setup lang="ts">
import type { BoardRow, DayText } from '~/features/reports/types'
import { APP_TIME_ZONE } from '~/config/app'
import { REGION_LABELS } from '~/features/assignments/labels'
import { Region } from '~/features/assignments/types'
import { boardLabel, filterByRegion, missingMoments, sortBoard } from '~/features/reports/board'
import BoardMoment from '~/features/reports/components/BoardMoment.vue'
import { REPORT_MOMENT_LABELS } from '~/features/reports/labels'
import { ReportsService } from '~/features/reports/services/reports'
import { ReportMoment } from '~/features/reports/types'

useHead({ title: 'Tablero — Klima Onsite' })

const MOMENTS = Object.values(ReportMoment)
/** The selector's value for every region: a `<select>` has no null. */
const ALL_REGIONS = ''

const reports = new ReportsService()
const board = useQuery<BoardRow[]>()
const today = todayIn(APP_TIME_ZONE)
const date = ref(today)
const region = ref(ALL_REGIONS)
/** When the board was read: which moments have begun is told against it. */
const now = ref(new Date())

function load() {
  now.value = new Date()
  return board.run(() => reports.loadBoard(date.value))
}

onMounted(load)

function hasReports(row: BoardRow): boolean {
  return MOMENTS.some((moment) => row.moments[moment] !== null)
}

/** Terrains with someone working there, and any that reported: a report is never hidden. */
const shown = computed(() =>
  (board.data ?? []).filter((row) => row.assignees.length > 0 || hasReports(row)),
)

/** The regions the rows cover: the filter shows only when there is more than one. */
const regions = computed(() =>
  Object.values(Region).filter((item) => shown.value.some((row) => row.region === item)),
)

const rows = computed(() => {
  const chosen = regions.value.find((item) => item === region.value) ?? null
  return sortBoard(filterByRegion(shown.value, chosen), now.value, date.value)
})

function isMissing(row: BoardRow, moment: ReportMoment): boolean {
  return missingMoments(row, date.value, now.value).includes(moment)
}

// ─── The day's text, as Discord has it but whole ─────────────────────────────

/**
 * One query per opening, so the sheet shows only the answer for the terrain it
 * is open on: one asked for before, still on its way, lands in a query nobody
 * shows any more.
 */
const day = shallowRef(useQuery<DayText>())
const dayOpen = ref(false)
const dayRow = ref<BoardRow | null>(null)

function openDay(row: BoardRow) {
  dayRow.value = row
  dayOpen.value = true
  const opening = useQuery<DayText>()
  day.value = opening
  opening.run(() => reports.loadBoardDay(row.projectId, date.value))
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <PageHeader title="Tablero">
      <template #actions>
        <Input
          v-model="date"
          type="date"
          :max="today"
          aria-label="Fecha"
          class="w-auto"
          @change="load"
        />
      </template>
    </PageHeader>

    <AsyncView :query="board">
      <template #empty>
        <p class="py-8 text-center text-sm text-muted-foreground">
          Ninguna obra de tu regional tiene residente todavía.
        </p>
      </template>

      <template #default>
        <NativeSelect
          v-if="regions.length > 1"
          v-model="region"
          aria-label="Regional"
          class="w-full sm:max-w-80"
        >
          <NativeSelectOption :value="ALL_REGIONS">Todas las regionales</NativeSelectOption>
          <NativeSelectOption v-for="item in regions" :key="item" :value="item">
            {{ REGION_LABELS[item] }}
          </NativeSelectOption>
        </NativeSelect>

        <!-- On a phone, each terrain is a card with its three moments. -->
        <ul class="flex flex-col gap-3 md:hidden">
          <li v-for="row in rows" :key="row.projectId">
            <Card class="gap-3 py-4">
              <CardHeader class="px-4">
                <CardTitle class="text-base">{{ boardLabel(row) }}</CardTitle>
                <CardDescription v-if="row.assignees.length > 0">
                  {{ row.assignees.join(', ') }}
                </CardDescription>
              </CardHeader>
              <CardContent class="flex flex-col gap-3 px-4">
                <dl class="grid grid-cols-3 gap-2">
                  <div v-for="moment in MOMENTS" :key="moment" class="flex flex-col gap-1">
                    <dt class="text-xs text-muted-foreground">
                      {{ REPORT_MOMENT_LABELS[moment] }}
                    </dt>
                    <dd>
                      <BoardMoment
                        :moment="moment"
                        :cell="row.moments[moment]"
                        :missing="isMissing(row, moment)"
                        @open="openDay(row)"
                      />
                    </dd>
                  </div>
                </dl>
                <div v-if="row.openBlockers.length > 0" class="text-sm">
                  <p class="text-xs text-muted-foreground">Lo que frena</p>
                  <ul class="list-disc pl-5">
                    <li
                      v-for="(blocker, index) in row.openBlockers"
                      :key="index"
                      class="first-letter:uppercase"
                    >
                      {{ blocker }}
                    </li>
                  </ul>
                </div>
                <div v-if="row.safetyPendings.length > 0" class="text-sm">
                  <p class="text-xs text-muted-foreground">🦺 Pendientes de seguridad</p>
                  <ul class="list-disc pl-5">
                    <li
                      v-for="(pending, index) in row.safetyPendings"
                      :key="index"
                      class="first-letter:uppercase"
                    >
                      {{ pending }}
                    </li>
                  </ul>
                </div>
              </CardContent>
            </Card>
          </li>
        </ul>

        <div class="hidden md:block">
          <GTable>
            <GTableHeader>
              <GTableRow>
                <GTableHead>Obra</GTableHead>
                <GTableHead v-for="moment in MOMENTS" :key="moment">
                  {{ REPORT_MOMENT_LABELS[moment] }}
                </GTableHead>
                <GTableHead>Lo que frena</GTableHead>
              </GTableRow>
            </GTableHeader>
            <GTableBody>
              <GTableRow v-for="row in rows" :key="row.projectId">
                <GTableCell class="align-top whitespace-normal">
                  <span class="font-medium">{{ boardLabel(row) }}</span>
                  <span v-if="row.assignees.length > 0" class="block text-sm text-muted-foreground">
                    {{ row.assignees.join(', ') }}
                  </span>
                </GTableCell>
                <GTableCell v-for="moment in MOMENTS" :key="moment" class="align-top">
                  <BoardMoment
                    :moment="moment"
                    :cell="row.moments[moment]"
                    :missing="isMissing(row, moment)"
                    @open="openDay(row)"
                  />
                </GTableCell>
                <GTableCell class="max-w-80 align-top whitespace-normal">
                  <ul v-if="row.openBlockers.length > 0" class="flex flex-col gap-1 text-sm">
                    <li
                      v-for="(blocker, index) in row.openBlockers"
                      :key="index"
                      class="first-letter:uppercase"
                    >
                      {{ blocker }}
                    </li>
                  </ul>
                  <span v-else class="text-muted-foreground">—</span>
                  <template v-if="row.safetyPendings.length > 0">
                    <p class="mt-2 text-xs text-muted-foreground">🦺 Pendientes de seguridad</p>
                    <ul class="flex flex-col gap-1 text-sm">
                      <li
                        v-for="(pending, index) in row.safetyPendings"
                        :key="index"
                        class="first-letter:uppercase"
                      >
                        {{ pending }}
                      </li>
                    </ul>
                  </template>
                </GTableCell>
              </GTableRow>
            </GTableBody>
          </GTable>
        </div>

        <p v-if="rows.length === 0" class="py-8 text-center text-sm text-muted-foreground">
          Ninguna obra de tu regional tiene residente todavía.
        </p>
      </template>
    </AsyncView>

    <Sheet v-model:open="dayOpen">
      <SheetContent
        side="right"
        :aria-describedby="undefined"
        class="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
      >
        <SheetHeader>
          <SheetTitle>{{ dayRow ? boardLabel(dayRow) : '' }}</SheetTitle>
        </SheetHeader>
        <div class="px-4 pb-6">
          <AsyncView :query="day">
            <template #default="{ data }">
              <p class="text-sm break-words whitespace-pre-wrap">{{ data.text }}</p>
            </template>
          </AsyncView>
        </div>
      </SheetContent>
    </Sheet>
  </div>
</template>
