<script setup lang="ts">
import type { AssignablePerson } from '~/features/assignments/types'
import { REGION_LABELS } from '~/features/assignments/labels'
import { Region } from '~/features/assignments/types'

/**
 * «Líderes regionales»: which regions each one follows. A leader reads the
 * board and the reports of the projects in her regions, and of no other.
 */
defineProps<{
  leaders: AssignablePerson[]
  /** The leader whose change is on its way, if any. */
  savingId: string | null
}>()
const emit = defineEmits<{ setRegions: [leader: AssignablePerson, regions: Region[]] }>()

const REGIONS = Object.values(Region)

/** What was ticked and not saved yet, by leader. */
const drafts = ref<Record<string, Region[]>>({})

function draftOf(leader: AssignablePerson): Region[] {
  return drafts.value[leader.id] ?? leader.regions
}

function toggle(leader: AssignablePerson, region: Region, on: boolean) {
  const others = draftOf(leader).filter((item) => item !== region)
  // Kept in the enum's order, so "changed" below is a plain comparison.
  drafts.value[leader.id] = REGIONS.filter((item) => (item === region ? on : others.includes(item)))
}

function changed(leader: AssignablePerson): boolean {
  const saved = REGIONS.filter((region) => leader.regions.includes(region))
  return draftOf(leader).join() !== saved.join()
}
</script>

<template>
  <GTable>
    <GTableHeader>
      <GTableRow>
        <GTableHead>Líder</GTableHead>
        <GTableHead>Regionales</GTableHead>
        <GTableHead class="w-24" />
      </GTableRow>
    </GTableHeader>
    <GTableBody>
      <GTableRow v-for="leader in leaders" :key="leader.id">
        <GTableCell class="font-medium">{{ leader.name }}</GTableCell>
        <GTableCell>
          <div class="flex flex-col gap-2 py-1">
            <label v-for="region in REGIONS" :key="region" class="flex items-center gap-2">
              <Checkbox
                :model-value="draftOf(leader).includes(region)"
                :disabled="savingId === leader.id"
                @update:model-value="toggle(leader, region, $event === true)"
              />
              {{ REGION_LABELS[region] }}
            </label>
          </div>
        </GTableCell>
        <GTableCell>
          <Button
            size="sm"
            :disabled="!changed(leader) || savingId === leader.id"
            @click="emit('setRegions', leader, draftOf(leader))"
          >
            Guardar
          </Button>
        </GTableCell>
      </GTableRow>
    </GTableBody>
  </GTable>
</template>
