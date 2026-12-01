<script setup lang="ts">
import type { AppError } from '~/core/errors'
import type { AssignablePerson, ManagedProject, Page, Region } from '~/features/assignments/types'
import { normalizeError } from '~/core/errors'
import LeadersTable from '~/features/assignments/components/LeadersTable.vue'
import PeopleTable from '~/features/assignments/components/PeopleTable.vue'
import ProjectsTable from '~/features/assignments/components/ProjectsTable.vue'
import { AssignmentsService } from '~/features/assignments/services/assignments'
import { UserRole } from '~/types/user'

useHead({ title: 'Asignaciones — Klima Onsite' })

enum Tab {
  PEOPLE = 'people',
  PROJECTS = 'projects',
  LEADERS = 'leaders',
}

const service = new AssignmentsService()

/** A list read page by page: «Cargar más» adds the next one to what is on screen. */
function pagedList<T>(fetchPage: (page: number) => Promise<Page<T>>) {
  const items = shallowRef<T[]>([])
  const hasMore = ref(false)
  const error = shallowRef<AppError | null>(null)
  const isLoading = ref(false)
  let page = 0

  async function load(from: number) {
    isLoading.value = true
    error.value = null
    try {
      const next = await fetchPage(from)
      items.value = from === 1 ? next.items : [...items.value, ...next.items]
      hasMore.value = next.hasMore
      page = from
    } catch (err) {
      error.value = normalizeError(err)
    } finally {
      isLoading.value = false
    }
  }

  return reactive({
    items,
    hasMore,
    error,
    isLoading,
    reload: () => load(1),
    more: () => load(page + 1),
  })
}

const people = pagedList<AssignablePerson>((page) => service.listPeople(page))
const projects = pagedList<ManagedProject>((page) => service.listProjects(page))

const leaders = computed(() => people.items.filter(({ role }) => role === UserRole.REGIONAL_LEADER))

/** The row whose change is on its way, and what the server said when one was refused. */
const savingId = ref<string | null>(null)
const saveError = shallowRef<AppError | null>(null)

/** Saves one row's change, then reads both lists again: an assignment shows in each. */
async function save(id: string, change: () => Promise<unknown>) {
  savingId.value = id
  saveError.value = null
  try {
    await change()
    await Promise.all([people.reload(), projects.reload()])
  } catch (err) {
    saveError.value = normalizeError(err)
  } finally {
    savingId.value = null
  }
}

function assign(person: AssignablePerson, projectId: string | null) {
  return save(person.id, () => service.assign(person.id, projectId))
}

function setRegion(project: ManagedProject, region: Region | null) {
  return save(project.id, () => service.setRegion(project.id, region))
}

function setRegions(leader: AssignablePerson, regions: Region[]) {
  return save(leader.id, () => service.setLeaderRegions(leader.id, regions))
}

/** «Sigue en obra»: keeps the project in works whatever Solarverso says, or lets it go. */
function setKeepsSiteWork(project: ManagedProject, keeps: boolean) {
  return save(project.id, () => service.setKeepsSiteWork(project.id, keeps))
}

/** Joins projects into one terrain, or separates one: both lists show who covers what. */
function setSite(projectIds: string[]) {
  const [first] = projectIds
  if (first) return save(first, () => service.setSite(projectIds))
}

onMounted(() => {
  void people.reload()
  void projects.reload()
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <PageHeader
      title="Asignaciones"
      description="Cada persona reporta en una sola obra, y cubre las de su terreno. Aquí se decide cuál, qué obras forman un terreno, la regional de cada obra y las regionales que sigue cada líder."
    />

    <Alert v-if="saveError" variant="destructive">
      <AlertTitle>No se guardó el cambio</AlertTitle>
      <AlertDescription>{{ saveError.message }}</AlertDescription>
    </Alert>

    <GTabs :default-value="Tab.PEOPLE">
      <GTabsList>
        <GTabsTrigger :value="Tab.PEOPLE">Residentes</GTabsTrigger>
        <GTabsTrigger :value="Tab.PROJECTS">Obras</GTabsTrigger>
        <GTabsTrigger :value="Tab.LEADERS">Líderes regionales</GTabsTrigger>
      </GTabsList>

      <GTabsContent :value="Tab.PEOPLE" class="flex flex-col gap-4">
        <p v-if="people.error" role="alert" class="py-6 text-center text-sm text-destructive">
          No pudimos cargar las personas. {{ people.error.message }}
        </p>
        <PeopleTable
          :people="people.items"
          :projects="projects.items"
          :saving-id="savingId"
          @assign="assign"
        />
        <p
          v-if="people.items.length === 0 && !people.isLoading && !people.error"
          class="py-6 text-center text-sm text-muted-foreground"
        >
          Aún no hay residentes ni líderes regionales con cuenta.
        </p>
        <Button
          v-if="people.hasMore"
          variant="outline"
          class="self-center"
          :disabled="people.isLoading"
          @click="people.more"
        >
          Cargar más
        </Button>
      </GTabsContent>

      <GTabsContent :value="Tab.PROJECTS" class="flex flex-col gap-4">
        <p v-if="projects.error" role="alert" class="py-6 text-center text-sm text-destructive">
          No pudimos cargar las obras. {{ projects.error.message }}
        </p>
        <ProjectsTable
          :projects="projects.items"
          :saving-id="savingId"
          @set-region="setRegion"
          @set-site="setSite"
          @set-keeps-site-work="setKeepsSiteWork"
        />
        <p
          v-if="projects.items.length === 0 && !projects.isLoading && !projects.error"
          class="py-6 text-center text-sm text-muted-foreground"
        >
          No hay obras activas.
        </p>
        <Button
          v-if="projects.hasMore"
          variant="outline"
          class="self-center"
          :disabled="projects.isLoading"
          @click="projects.more"
        >
          Cargar más
        </Button>
      </GTabsContent>

      <GTabsContent :value="Tab.LEADERS" class="flex flex-col gap-4">
        <LeadersTable :leaders="leaders" :saving-id="savingId" @set-regions="setRegions" />
        <p
          v-if="leaders.length === 0 && !people.isLoading"
          class="py-6 text-center text-sm text-muted-foreground"
        >
          Aún no hay cuentas con el rol de líder regional.
        </p>
        <Button
          v-if="people.hasMore"
          variant="outline"
          class="self-center"
          :disabled="people.isLoading"
          @click="people.more"
        >
          Cargar más
        </Button>
      </GTabsContent>
    </GTabs>
  </div>
</template>
