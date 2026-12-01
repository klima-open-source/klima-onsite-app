<script setup lang="ts">
import { FlameIcon } from '@lucide/vue'

useHead({ title: 'Ranking de la semana — Klima Onsite' })

const { user } = useAuth()
const { table, load } = useCompliance()

onMounted(load)
</script>

<template>
  <div class="mx-auto flex w-full max-w-3xl flex-col gap-6">
    <PageHeader title="Ranking de la semana" />

    <AsyncView :query="table">
      <template #default="{ data }">
        <EmptyState
          v-if="data.rows.length === 0"
          title="Aún no hay nadie en la tabla"
          description="Aparece quien tiene una obra asignada."
        />
        <template v-else>
          <GTable>
            <GTableHeader>
              <GTableRow>
                <GTableHead>Residente</GTableHead>
                <GTableHead>Obra</GTableHead>
                <!-- Two lines on a phone: the four columns fit in 360 px. -->
                <GTableHead class="text-right whitespace-normal">Reportes a tiempo</GTableHead>
                <GTableHead class="text-right">Racha</GTableHead>
              </GTableRow>
            </GTableHeader>
            <GTableBody>
              <GTableRow
                v-for="row in data.rows"
                :key="row.userId"
                :class="row.userId === user?.id ? 'bg-accent font-semibold' : ''"
                :aria-current="row.userId === user?.id ? 'true' : undefined"
              >
                <GTableCell class="whitespace-normal">
                  {{ row.fullName }}
                  <span v-if="row.userId === user?.id" class="text-muted-foreground">(tú)</span>
                </GTableCell>
                <GTableCell class="tabular-nums">{{ row.projectCode }}</GTableCell>
                <GTableCell class="text-right whitespace-nowrap tabular-nums">
                  {{ row.covered }} de {{ row.possible }}
                </GTableCell>
                <GTableCell class="text-right tabular-nums">
                  <span v-if="row.streak > 0" class="inline-flex items-center gap-1">
                    <FlameIcon class="size-4 text-warning" aria-hidden="true" /> {{ row.streak }}
                  </span>
                  <span v-else class="text-muted-foreground">—</span>
                </GTableCell>
              </GTableRow>
            </GTableBody>
          </GTable>

          <p class="text-sm text-muted-foreground">
            Cuenta cada reporte de la mañana, el mediodía y la tarde, de lunes a sábado.
          </p>
        </template>
      </template>
    </AsyncView>
  </div>
</template>
