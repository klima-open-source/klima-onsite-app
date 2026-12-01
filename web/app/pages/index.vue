<script setup lang="ts">
import { LoaderCircleIcon } from '@lucide/vue'
import { createReusableTemplate, useEventListener, useNow, useTimeoutFn } from '@vueuse/core'
import { APP_BRANDING, AUTH_LOGIN_PATH } from '~/config/app'
import ProjectGate from '~/features/assignments/components/ProjectGate.vue'
import { homeFor } from '~/features/assignments/home'
import { HomeView } from '~/features/assignments/types'
import FieldMenu from '~/features/reports/components/FieldMenu.vue'
import OutboxStatus from '~/features/reports/components/OutboxStatus.vue'
import ReportScreen from '~/features/reports/components/ReportScreen.vue'
import { allowsLeaving, reportDayFor } from '~/features/reports/report-screen'
import { entryInProgress } from '~/features/reports/today'

// The field screen: no sidebar, and always the light theme — a dark screen is harder to read in full sun.
definePageMeta({ layout: 'field', colorMode: 'light' })
useHead({ title: 'Hoy — Klima Onsite' })

const { can, user } = useAuth()

const canReport = can('reports:create')
const canReadBoard = can('board:read')

// Whoever does not write reports has no project to wait for: their home is the board.
if (!canReport && homeFor({ canReport, canReadBoard, hasProject: false }) === HomeView.BOARD) {
  await navigateTo('/tablero', { replace: true })
}

const { projects, error, isLoading, isLoaded, refresh } = useProjects()
const { entries } = useOutbox()
/** Kept current: the app is often left open overnight. */
const today = useToday()

/**
 * The person's one project: an admin assigns it, or a resident picks it once
 * on first entry. It is what the top of the screen names and where every
 * report is filed — nothing on the phone chooses between projects. A copy
 * with several, kept from when a person could have more than one, is not an
 * answer: none of them is used until the server says which.
 */
const project = computed(() => (projects.value.length === 1 ? projects.value[0] : undefined))
const home = computed(() => homeFor({ canReport, canReadBoard, hasProject: !!project.value }))
/** «¿Cuál es tu obra?» takes the whole screen: nothing else is worth reading before it. */
const choosing = computed(() => home.value === HomeView.CHOOSE_PROJECT)

/**
 * Asks the server for the project. Whoever has none and reads the board —
 * a regional leader, an admin — goes there: theirs is an admin's to give. Only
 * once the server has answered: the copy on the phone may simply be missing.
 */
async function loadProject() {
  await refresh()
  if (isLoaded.value && home.value === HomeView.BOARD) {
    await navigateTo('/tablero', { replace: true })
  }
}

onMounted(loadProject)

/**
 * «Aún no tienes una obra asignada», one block for whoever has no project to
 * report on: a resident with nothing to choose, or someone an admin has not
 * given one yet.
 */
const [DefineNoProject, NoProject] = createReusableTemplate()
const gate = useTemplateRef<InstanceType<typeof ProjectGate>>('gate')

/** «Volver a revisar»: the person's project and, with the chooser open, what it offers. */
function recheck() {
  gate.value?.recheck()
  void loadProject()
}

/** The report is recording, saving or sending: the screen must not be replaced under it. */
const busy = ref(false)
/**
 * The day the screen is on: the reports it lists are that day's. It turns at
 * midnight — but not while a report is being worked on (see `reportDayFor`).
 */
const day = ref(today.value)
/** How often a held day is checked again. */
const DAY_CHECK_MS = 15_000

/** The report on screen with something saved and not sent yet. */
const clock = useNow({ interval: DAY_CHECK_MS })
const inProgressEntry = computed(() =>
  project.value ? entryInProgress(entries.value, project.value.id, clock.value) : undefined,
)

/**
 * Midnight turns the day — except while a report is being worked on
 * (`reportDayFor`). Checked again every few seconds: a report left last night
 * stops holding the day once it counts as abandoned.
 */
function updateDay() {
  day.value = reportDayFor({
    screenDay: day.value,
    today: today.value,
    busy: busy.value,
    inProgress: inProgressEntry.value ?? null,
    now: new Date(),
  })
}
watch([today, busy, inProgressEntry, clock], updateDay)
// Coming back to the app checks it at once, not at the next tick (so does touching the screen).
if (import.meta.client) {
  useEventListener(document, 'visibilitychange', () => {
    if (document.visibilityState === 'visible') updateDay()
  })
}

/** The report just sent, for its day: the screen shows it as sent until the next one starts. */
const sent = ref<{ day: string; reportId: string } | null>(null)
const sentReportId = computed(() => (sent.value?.day === day.value ? sent.value.reportId : null))
/** Bumped by each report sent: the next one starts on a fresh screen. */
const round = ref(0)

function onSent(reportId: string) {
  sent.value = { day: day.value, reportId }
  round.value += 1
  busy.value = false
}

/**
 * Following a link (the menu) while something is under way would end the
 * screen and lose it: the way out is held, and the status line says why. The
 * way to the sign-in page is never held: signing out asked first (`FieldMenu`).
 */
const { reason: leaveReason, notice: leaveNotice, mayLeave } = useReportGuard()
onBeforeRouteLeave((to) => {
  if (allowsLeaving({ toSignIn: to.path === AUTH_LOGIN_PATH, reason: leaveReason.value })) {
    return true
  }
  return mayLeave()
})
/** How long the line saying why the screen could not be left stays up. */
const LEAVE_NOTICE_MS = 6000
// The line goes once what held the screen is over, or after a while.
const noticeTimer = useTimeoutFn(() => (leaveNotice.value = null), LEAVE_NOTICE_MS, {
  immediate: false,
})
watch(leaveNotice, (notice) => notice && noticeTimer.start())
watch(leaveReason, (reason) => {
  if (reason === null) leaveNotice.value = null
})
</script>

<template>
  <ClientOnly>
    <template #fallback>
      <div class="flex justify-center py-12">
        <LoaderCircleIcon class="size-8 motion-safe:animate-spin" aria-label="Cargando" />
      </div>
    </template>

    <!-- Keyed by day and project, and anew after each report sent: each starts on a fresh screen. -->
    <ReportScreen
      v-if="project && user"
      :key="`${day}:${project.id}:${round}`"
      v-model:busy="busy"
      :project="project"
      :day="day"
      :sent-report-id="sentReportId"
      :leave-notice="leaveNotice?.text ?? null"
      @pointerdown.capture="updateDay"
      @focusin="updateDay"
      @sent="onSent"
    />

    <!-- No project yet: the menu is still there — signing out, the notices, the board. -->
    <header
      v-else-if="!project"
      class="flex min-h-[60px] items-center gap-2 border-b-2 py-0.5 pr-2 pl-4"
    >
      <p class="flex-1 text-lg leading-6 font-semibold text-foreground/80">
        {{ APP_BRANDING.name }}
      </p>
      <FieldMenu />
    </header>
    <div v-if="!project" class="flex flex-col gap-3 px-4 pt-4 pb-8">
      <OutboxStatus />

      <Alert v-if="error" variant="destructive">
        <AlertTitle class="text-lg">No pudimos cargar tu obra</AlertTitle>
        <AlertDescription class="text-lg">{{ error.message }}</AlertDescription>
      </Alert>

      <div v-else-if="isLoading" class="flex justify-center py-12">
        <LoaderCircleIcon class="size-8 motion-safe:animate-spin" aria-label="Cargando" />
      </div>

      <!-- First entry of a resident nobody has assigned; choosing loads the report screen. -->
      <ProjectGate v-else-if="choosing" ref="gate" @chosen="loadProject">
        <template #empty><NoProject /></template>
      </ProjectGate>

      <!-- Someone whose project an admin gives, before the board opens or with no signal to open it. -->
      <NoProject v-else />
    </div>

    <DefineNoProject>
      <section aria-labelledby="no-project-title" class="flex flex-col gap-3 pt-3">
        <h1 id="no-project-title" class="text-[26px] leading-8 font-bold">
          Aún no tienes una obra asignada
        </h1>
        <p class="text-lg leading-6 text-foreground/80">Pide tu obra a un administrador.</p>
        <Button
          type="button"
          variant="outline"
          class="h-14 border-2 border-foreground px-5 text-lg font-bold"
          @click="recheck"
        >
          Volver a revisar
        </Button>
      </section>
    </DefineNoProject>
  </ClientOnly>
</template>
