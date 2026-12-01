<script setup lang="ts">
import type { AssignablePerson, ManagedProject, ProjectOption } from '~/features/assignments/types'
import { APP_LOCALE } from '~/config/app'
import { ROLE_LABELS } from '~/config/permissions'
import { assignableProjects, coversLine } from '~/features/assignments/site'
import { UserRole } from '~/types/user'

/**
 * «Residentes»: everyone who can carry a project, with the one each has, who
 * assigned it and when. Changing a project someone already has asks first:
 * from then on their reports go to the new one. A project on a terrain says,
 * beside the choice, which other threads the person's reports will reach.
 */
const props = defineProps<{
  people: AssignablePerson[]
  /** What the selector offers, with each one's terrain. */
  projects: ManagedProject[]
  /** The person whose change is on its way, if any. */
  savingId: string | null
}>()
const emit = defineEmits<{ assign: [person: AssignablePerson, projectId: string | null] }>()

/** The selector's value for «no project»: a `<select>` has no null. */
const NO_PROJECT = ''

/** What was picked and not saved yet, by person. */
const drafts = ref<Record<string, string>>({})
/**
 * The change waiting for «Cambiar» in the dialog. Apart from whether the dialog
 * is open: the dialog closes itself on «Cambiar», and may do so before the
 * click is handled — the person must still be known then.
 */
const confirming = ref<AssignablePerson | null>(null)
const confirmOpen = ref(false)

function savedOf(person: AssignablePerson): string {
  return person.project?.id ?? NO_PROJECT
}

function draftOf(person: AssignablePerson): string {
  return drafts.value[person.id] ?? savedOf(person)
}

/** The projects on offer, plus the person's own when the list does not have it (it ended, or is on a later page). */
function optionsFor(person: AssignablePerson): Array<ProjectOption | ManagedProject> {
  const own = person.project
  const offered = assignableProjects(props.projects)
  return own && !offered.some(({ id }) => id === own.id) ? [own, ...offered] : offered
}

/** «Cubre también 0055 y 0056…» for the project picked, when it is on a terrain. */
function coversOf(person: AssignablePerson): string | null {
  const chosen = optionsFor(person).find(({ id }) => id === draftOf(person))
  return chosen ? coversLine(chosen) : null
}

function save(person: AssignablePerson) {
  // Taking a project away, or changing it, moves where the person reports: ask first.
  if (person.project) {
    confirming.value = person
    confirmOpen.value = true
  } else {
    assign(person)
  }
}

function assign(person: AssignablePerson) {
  const picked = draftOf(person)
  emit('assign', person, picked === NO_PROJECT ? null : picked)
}

function confirmChange() {
  if (confirming.value) assign(confirming.value)
  confirmOpen.value = false
}

function assignedLine(person: AssignablePerson): string {
  if (!person.assignedAt) return '—'
  const when = formatDate(person.assignedAt, APP_LOCALE)
  return person.assignedByName ? `${person.assignedByName} · ${when}` : when
}
</script>

<template>
  <GTable>
    <GTableHeader>
      <GTableRow>
        <GTableHead>Persona</GTableHead>
        <GTableHead>Obra actual</GTableHead>
        <GTableHead class="hidden md:table-cell">Asignada por</GTableHead>
        <GTableHead>Cambiar a</GTableHead>
      </GTableRow>
    </GTableHeader>
    <GTableBody>
      <GTableRow v-for="person in people" :key="person.id">
        <GTableCell>
          <span class="font-medium">{{ person.name }}</span>
          <GBadge v-if="person.role !== UserRole.RESIDENT" variant="outline" class="ml-2">
            {{ ROLE_LABELS[person.role] }}
          </GBadge>
        </GTableCell>
        <GTableCell>
          <template v-if="person.project">
            {{ person.project.code }} · {{ person.project.name }}
          </template>
          <GBadge v-else color="warning">Sin obra</GBadge>
        </GTableCell>
        <GTableCell class="hidden text-muted-foreground md:table-cell">
          {{ assignedLine(person) }}
        </GTableCell>
        <GTableCell class="whitespace-normal">
          <div class="flex items-center gap-2">
            <NativeSelect
              :model-value="draftOf(person)"
              :aria-label="`Obra de ${person.name}`"
              :disabled="savingId === person.id"
              class="max-w-64"
              @update:model-value="drafts[person.id] = String($event)"
            >
              <NativeSelectOption :value="NO_PROJECT">Sin obra</NativeSelectOption>
              <NativeSelectOption
                v-for="option in optionsFor(person)"
                :key="option.id"
                :value="option.id"
              >
                {{ option.code }} · {{ option.name }}
              </NativeSelectOption>
            </NativeSelect>
            <Button
              size="sm"
              :disabled="draftOf(person) === savedOf(person) || savingId === person.id"
              @click="save(person)"
            >
              Guardar
            </Button>
          </div>
          <p v-if="coversOf(person)" class="mt-1 max-w-80 text-sm text-muted-foreground">
            {{ coversOf(person) }}
          </p>
        </GTableCell>
      </GTableRow>
    </GTableBody>
  </GTable>

  <AlertDialog v-model:open="confirmOpen">
    <AlertDialogContent v-if="confirming">
      <AlertDialogHeader>
        <AlertDialogTitle>¿Cambiar la obra de {{ confirming.name }}?</AlertDialogTitle>
        <AlertDialogDescription>
          Lo que tenga sin enviar de la obra anterior se sigue enviando.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancelar</AlertDialogCancel>
        <AlertDialogAction @click="confirmChange">Cambiar</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
