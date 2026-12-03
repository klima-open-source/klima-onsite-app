<script setup lang="ts">
import type { SyncedMovement } from '~/features/inventory/types'
import { normalizeError } from '~/core/errors'
import { kindLine, quantityLabel, SYNC_FILTER_LABELS, SYNC_LABELS } from '~/features/inventory/labels'
import { InventoryService } from '~/features/inventory/services/inventory'
import { ExternalSyncState, SyncFilter } from '~/features/inventory/types'
import { APP_LOCALE, APP_TIME_ZONE } from '~/config/app'

useHead({ title: 'Inventario — Klima Onsite' })

// The page needs `inventory:sync` (middleware); the endpoint asks for it again.
const FILTERS = Object.values(SyncFilter)

const service = new InventoryService()
const filter = ref(SyncFilter.UNSENT)
const rows = ref<SyncedMovement[]>([])
const hasMore = ref(false)
const loading = ref(false)
const failure = ref<string | null>(null)
/** Changes whenever the list starts over: a page asked for before that is dropped when it arrives. */
let loadToken = 0

async function load(reset: boolean) {
  if (loading.value) return
  if (reset) {
    loadToken += 1
    rows.value = []
    hasMore.value = false
  }
  const mine = loadToken
  loading.value = true
  failure.value = null
  try {
    const page = await service.listSync(filter.value === SyncFilter.UNSENT, rows.value.length)
    if (mine !== loadToken) return
    rows.value = [...rows.value, ...page.items]
    hasMore.value = page.hasMore
  } catch (err) {
    failure.value = normalizeError(err).message
  } finally {
    loading.value = false
  }
}

onMounted(() => load(true))
watch(filter, () => load(true))

const WHEN = new Intl.DateTimeFormat(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short', timeZone: APP_TIME_ZONE })

/** What the platform said about it, when it said anything. */
function detailOf(row: SyncedMovement): string {
  if (row.externalSyncState === ExternalSyncState.SENT) return row.externalRef ?? ''
  if (row.externalSyncState === ExternalSyncState.FAILED) {
    return `${row.externalError ?? 'Sin detalle'} (${row.externalAttempts} intentos)`
  }
  return ''
}

/** The badge's colour for each state: lime for what is there, amber for what waits, red for what failed. */
const SYNC_COLORS: Record<ExternalSyncState, string> = {
  [ExternalSyncState.SENT]: 'success',
  [ExternalSyncState.PENDING]: 'warning',
  [ExternalSyncState.NOT_CONFIGURED]: 'default',
  [ExternalSyncState.FAILED]: 'destructive',
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-6">
    <PageHeader
      title="Inventario"
      description="Lo que los almacenistas dictaron y confirmaron, y si ya llegó a la plataforma de inventarios. «Sin conectar» quiere decir que la plataforma todavía no está conectada: lo confirmado queda aquí esperando."
    />

    <GTabs v-model="filter" :unmount-on-hide="true">
      <GTabsList aria-label="Filtro">
        <GTabsTrigger v-for="option in FILTERS" :key="option" :value="option">
          {{ SYNC_FILTER_LABELS[option] }}
        </GTabsTrigger>
      </GTabsList>

      <GTabsContent v-for="option in FILTERS" :key="option" :value="option" class="pt-2">
        <p v-if="failure" role="alert" class="py-6 text-center text-sm text-destructive">
          {{ failure }}
        </p>
        <GTable v-else-if="rows.length > 0">
          <GTableHeader>
            <GTableRow>
              <GTableHead>Obra</GTableHead>
              <GTableHead>Movimiento</GTableHead>
              <GTableHead class="hidden sm:table-cell">Confirmado</GTableHead>
              <GTableHead>Plataforma</GTableHead>
              <GTableHead class="hidden md:table-cell">Detalle</GTableHead>
            </GTableRow>
          </GTableHeader>
          <GTableBody>
            <GTableRow v-for="row in rows" :key="row.id">
              <GTableCell class="font-medium">{{ row.projectCode }}</GTableCell>
              <GTableCell>
                {{ kindLine(row.kind, row.adjustDirection) }}:
                {{ quantityLabel(row.quantity, row.unit, row.unitOther) }} de {{ row.itemName }}
                <span v-if="row.place" class="text-muted-foreground"> · {{ row.place }}</span>
              </GTableCell>
              <GTableCell class="hidden sm:table-cell">
                {{ row.confirmedAt ? WHEN.format(new Date(row.confirmedAt)) : '' }}
              </GTableCell>
              <GTableCell>
                <GBadge variant="outline" :color="SYNC_COLORS[row.externalSyncState]">
                  {{ SYNC_LABELS[row.externalSyncState] }}
                </GBadge>
              </GTableCell>
              <GTableCell class="hidden text-sm text-muted-foreground md:table-cell">
                {{ detailOf(row) }}
              </GTableCell>
            </GTableRow>
          </GTableBody>
        </GTable>
        <p v-else-if="!loading" class="py-6 text-center text-sm text-muted-foreground">
          {{ filter === SyncFilter.UNSENT ? 'No hay movimientos esperando.' : 'Todavía no hay movimientos confirmados.' }}
        </p>

        <div v-if="hasMore" class="flex justify-center pt-4">
          <Button variant="outline" :disabled="loading" @click="load(false)">Ver más</Button>
        </div>
      </GTabsContent>
    </GTabs>
  </div>
</template>
