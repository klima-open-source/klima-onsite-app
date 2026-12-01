<script setup lang="ts">
import type { ManagedProject } from '~/features/assignments/types'
import { REGION_LABELS } from '~/features/assignments/labels'
import { Region } from '~/features/assignments/types'

/**
 * «Obras»: each project's region, set one by one; those without a region come
 * first. A project without one is read only by whoever reads every project.
 */
defineProps<{
  projects: ManagedProject[]
  /** The project whose change is on its way, if any. */
  savingId: string | null
}>()
const emit = defineEmits<{ setRegion: [project: ManagedProject, region: Region | null] }>()

/** The selector's value for «no region»: a `<select>` has no null. */
const NO_REGION = ''
const REGIONS = Object.values(Region)

/** What was picked and not saved yet, by project. */
const drafts = ref<Record<string, string>>({})

function savedOf(project: ManagedProject): string {
  return project.region ?? NO_REGION
}

function draftOf(project: ManagedProject): string {
  return drafts.value[project.id] ?? savedOf(project)
}

function save(project: ManagedProject) {
  const picked = draftOf(project)
  emit('setRegion', project, REGIONS.find((region) => region === picked) ?? null)
}
</script>

<template>
  <GTable>
    <GTableHeader>
      <GTableRow>
        <GTableHead>Obra</GTableHead>
        <GTableHead class="hidden md:table-cell">Quién reporta</GTableHead>
        <GTableHead>Regional</GTableHead>
      </GTableRow>
    </GTableHeader>
    <GTableBody>
      <GTableRow v-for="project in projects" :key="project.id">
        <GTableCell class="font-medium">{{ project.code }} · {{ project.name }}</GTableCell>
        <GTableCell class="hidden md:table-cell">
          <template v-if="project.assignees.length > 0">
            {{ project.assignees.join(', ') }}
          </template>
          <span v-else class="text-muted-foreground">—</span>
        </GTableCell>
        <GTableCell>
          <div class="flex items-center gap-2">
            <NativeSelect
              :model-value="draftOf(project)"
              :aria-label="`Regional de ${project.name}`"
              :disabled="savingId === project.id"
              class="max-w-72"
              @update:model-value="drafts[project.id] = String($event)"
            >
              <NativeSelectOption :value="NO_REGION">Sin regional</NativeSelectOption>
              <NativeSelectOption v-for="region in REGIONS" :key="region" :value="region">
                {{ REGION_LABELS[region] }}
              </NativeSelectOption>
            </NativeSelect>
            <Button
              size="sm"
              :disabled="draftOf(project) === savedOf(project) || savingId === project.id"
              @click="save(project)"
            >
              Guardar
            </Button>
          </div>
        </GTableCell>
      </GTableRow>
    </GTableBody>
  </GTable>
</template>
