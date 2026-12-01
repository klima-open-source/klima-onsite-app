<script setup lang="ts">
import type { ManagedProject } from '~/features/assignments/types'
import { REGION_LABELS } from '~/features/assignments/labels'
import { leftBehindLine } from '~/features/assignments/site'
import { Region } from '~/features/assignments/types'

/**
 * «Obras»: each project's region, set one by one; those without a region come
 * first. A project without one is read only by whoever reads every project.
 * Each project's terrain — the projects that share its piece of land, whose
 * reports go to every one of their threads: several are joined into one, or
 * one is separated from its own. Either asks first. And whether it is in
 * works: a project Solarverso says already operates is out of works unless an
 * admin keeps it («Sigue en obra»).
 */
const props = defineProps<{
  projects: ManagedProject[]
  /** The project whose change is on its way, if any. */
  savingId: string | null
}>()
const emit = defineEmits<{
  setRegion: [project: ManagedProject, region: Region | null]
  /** These projects on one terrain of their own; one alone, separated from its terrain. */
  setSite: [projectIds: string[]]
  setKeepsSiteWork: [project: ManagedProject, keeps: boolean]
}>()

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

// ─── Terrains ────────────────────────────────────────────────────────────────

/** The projects ticked to be joined, in the order of the list. */
const picked = ref<string[]>([])
const pickedProjects = computed(() =>
  props.projects.filter((project) => picked.value.includes(project.id)),
)

function pick(project: ManagedProject, on: boolean) {
  picked.value = on ? [...picked.value, project.id] : picked.value.filter((id) => id !== project.id)
}

/** A terrain of several: the one place a project can be separated from. */
function onTerrain(project: ManagedProject): boolean {
  return project.siteCodes.length > 1
}

/** The change waiting for its confirmation: projects to join, or one to separate. */
const confirming = ref<{ title: string; description: string; projectIds: string[] } | null>(null)
const confirmOpen = ref(false)

function askJoin() {
  const codes = pickedProjects.value.map((project) => project.code)
  const leftBehind = leftBehindLine(pickedProjects.value)
  confirming.value = {
    title: `¿Juntar ${joinedWithY(codes)} en un terreno?`,
    description: [
      'Desde ahora, el reporte de quien trabaje en cualquiera de ellas saldrá en los hilos de todas.',
      leftBehind,
    ]
      .filter(Boolean)
      .join(' '),
    projectIds: pickedProjects.value.map((project) => project.id),
  }
  confirmOpen.value = true
}

function askSeparate(project: ManagedProject) {
  const others = project.siteCodes.filter((code) => code !== project.code)
  confirming.value = {
    title: `¿Separar ${project.code} de su terreno?`,
    description: `Lo que se reporte en ${project.code} deja de salir en ${joinedWithY(others)}, y lo de ${joinedWithY(others)} deja de salir en ${project.code}.`,
    projectIds: [project.id],
  }
  confirmOpen.value = true
}

function confirmChange() {
  if (confirming.value) {
    emit('setSite', confirming.value.projectIds)
    picked.value = []
  }
  confirmOpen.value = false
}
</script>

<template>
  <div
    v-if="picked.length > 0"
    class="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm"
  >
    <span>Seleccionadas: {{ pickedProjects.map((project) => project.code).join(', ') }}</span>
    <Button size="sm" :disabled="picked.length < 2 || savingId !== null" @click="askJoin">
      Juntar en un terreno
    </Button>
    <Button size="sm" variant="ghost" @click="picked = []">Quitar selección</Button>
  </div>

  <GTable>
    <GTableHeader>
      <GTableRow>
        <GTableHead class="w-10"><span class="sr-only">Juntar</span></GTableHead>
        <GTableHead>Obra</GTableHead>
        <GTableHead class="hidden md:table-cell">Quién reporta</GTableHead>
        <GTableHead>En obra</GTableHead>
        <GTableHead>Regional</GTableHead>
      </GTableRow>
    </GTableHeader>
    <GTableBody>
      <GTableRow v-for="project in projects" :key="project.id">
        <GTableCell>
          <Checkbox
            :model-value="picked.includes(project.id)"
            :aria-label="`Juntar ${project.code} en un terreno`"
            :disabled="savingId === project.id"
            @update:model-value="pick(project, $event === true)"
          />
        </GTableCell>
        <GTableCell class="whitespace-normal">
          <span class="font-medium">{{ project.code }} · {{ project.name }}</span>
          <div v-if="onTerrain(project)" class="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span class="text-sm text-muted-foreground">
              Terreno: {{ project.siteCodes.join(', ') }}
            </span>
            <Button
              size="sm"
              variant="link"
              class="h-auto px-0"
              :disabled="savingId === project.id"
              @click="askSeparate(project)"
            >
              Separar del terreno
            </Button>
          </div>
          <p v-if="!project.underConstruction" class="text-sm font-medium text-warning">
            Fuera de obra: no se ofrece para elegir ni recibe recordatorios.
          </p>
        </GTableCell>
        <GTableCell class="hidden md:table-cell">
          <template v-if="project.assignees.length > 0">
            {{ project.assignees.join(', ') }}
          </template>
          <span v-else class="text-muted-foreground">—</span>
        </GTableCell>
        <GTableCell class="max-w-56 whitespace-normal">
          <label class="flex items-center gap-2 text-sm font-medium">
            <GSwitch
              :model-value="project.keepsSiteWork"
              :disabled="savingId === project.id"
              @update:model-value="emit('setKeepsSiteWork', project, $event === true)"
            />
            Sigue en obra
          </label>
          <p class="mt-1 text-xs text-muted-foreground">
            Aunque Solarverso diga que ya opera, se sigue reportando.
          </p>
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

  <AlertDialog v-model:open="confirmOpen">
    <AlertDialogContent v-if="confirming">
      <AlertDialogHeader>
        <AlertDialogTitle>{{ confirming.title }}</AlertDialogTitle>
        <AlertDialogDescription>{{ confirming.description }}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancelar</AlertDialogCancel>
        <AlertDialogAction @click="confirmChange">
          {{ confirming.projectIds.length > 1 ? 'Juntar' : 'Separar' }}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
