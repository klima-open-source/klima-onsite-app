<script setup lang="ts">
import {
  BellIcon,
  CheckIcon,
  CloudOffIcon,
  LayoutGridIcon,
  LogOutIcon,
  MegaphoneIcon,
  MenuIcon,
  MessageSquareIcon,
  MicIcon,
  PencilIcon,
  SmartphoneIcon,
  TrophyIcon,
  UserCheckIcon,
} from '@lucide/vue'
import { logger } from '~/core/logger'
import InstallCard from '~/features/install/components/InstallCard.vue'
import { InstallMode } from '~/features/install/types'
import { PEOPLE_TEXTS } from '~/features/people/labels'
import { MOMENT_REMINDER_TIMES } from '~/features/reports/reminders'
import { PushState } from '~/features/reports/types'
import { UsageEvent } from '~/features/usage/events'

/**
 * The field screen's one menu: ☰ on top, a sheet from the bottom. Everything
 * that is not reporting lives here — writing instead of speaking, the office's
 * notices, reminders, the ranking, installing the app, signing out — so the
 * screen keeps only AUDIO, FOTO and ENVIAR. An amber dot on ☰ says a notice is
 * waiting. Without a report on screen — no project yet — writing instead is
 * left out and the rest is there. The project is never changed from here: an
 * admin does it.
 *
 * Leaving the screen goes through the report's guard: with a recording or a
 * voice note not saved yet, the page stays and its status line says why.
 */
const props = withDefaults(
  defineProps<{
    /** Recording: the menu waits. */
    disabled?: boolean
    /** The report is on screen: writing instead is offered. */
    onReport?: boolean
    /** Typing the report instead of recording it. */
    writing?: boolean
  }>(),
  { disabled: false, onReport: false, writing: false },
)
const emit = defineEmits<{ toggleWriting: [] }>()

const { user, can, signOut } = useAuth()
const { mayLeave } = useReportGuard()
const { track } = useUsage()
const { notices, refresh: refreshNotices } = useNotices()
const { total: pending, refresh: refreshPending } = usePendingClaimsCount()
const { state: reminders, enable, disable: stopReminders } = usePushReminders()
const { mode, isDismissedToday } = useInstallApp()
const { readiness, check: checkReadiness } = useOfflineReadiness()
// A second tap on ☰ lands where the sheet's backdrop now is: it must not close it.
const { settling, settle } = useSettling()

const open = ref(false)
/** The install steps, opened under their row. */
const installOpen = ref(false)
const remindersFailed = ref(false)
const remindersBusy = ref(false)

/**
 * Notices sent to this person — also to whoever sends them, when they work on
 * a project (a regional leader with her own): the sent ones are on «Enviar avisos».
 */
const receivesNotices = can('notices:read')
const unread = computed(() => (receivesNotices ? notices.value.length : 0))
const installable = computed(
  () =>
    mode.value !== InstallMode.INSTALLED &&
    mode.value !== InstallMode.DESKTOP &&
    !isDismissedToday.value,
)
const remindersOn = computed(() => reminders.value === PushState.ENABLED)
/** The screens are not kept on the phone yet: without signal the app would not open. */
const notReadyOffline = computed(() => readiness.value?.pagesStored === false)

onMounted(() => {
  if (receivesNotices) void refreshNotices()
  void checkReadiness()
})

function openMenu() {
  if (can('people:approve')) void refreshPending()
  settle()
  installOpen.value = false
  remindersFailed.value = false
  open.value = true
}

function holdOpenWhileSettling(event: Event) {
  if (settling.value) event.preventDefault()
}

function onWrite() {
  open.value = false
  emit('toggleWriting')
}

/** The sheet goes first: if the screen cannot be left, its status line says why. */
function go(path: string) {
  open.value = false
  return navigateTo(path)
}

async function toggleReminders(on: boolean) {
  remindersBusy.value = true
  remindersFailed.value = false
  try {
    if (!on) {
      await stopReminders()
      return
    }
    await enable()
    const accepted = reminders.value === PushState.ENABLED
    track(UsageEvent.REMINDER_OPT_IN, { accepted })
    remindersFailed.value = !accepted
  } catch (err) {
    logger.error('push', err)
    remindersFailed.value = true
  } finally {
    remindersBusy.value = false
  }
}

/**
 * Reminders carry the person's name: this phone stops getting them before it
 * is handed on. With a recording or an unsaved voice note on the report, it
 * does not sign out, and the report says why.
 */
async function leave() {
  open.value = false
  if (!mayLeave()) return
  await stopReminders()
  await signOut()
}

const ROW =
  'h-auto min-h-[60px] w-full justify-start gap-3.5 rounded-none border-b border-b-border px-1 text-left text-xl font-medium whitespace-normal last:border-b-0'
const AFTER = 'ml-auto text-right text-lg font-normal text-foreground/80'
</script>

<template>
  <Button
    type="button"
    variant="ghost"
    class="relative size-14 shrink-0 rounded-xl"
    aria-label="Menú"
    :disabled="props.disabled"
    @click="openMenu"
  >
    <MenuIcon class="size-7" aria-hidden="true" />
    <span
      v-if="unread > 0"
      class="absolute top-3 right-3 size-3 rounded-full border-2 border-background bg-warning"
      aria-hidden="true"
    />
    <span v-if="unread > 0" class="sr-only">: hay avisos nuevos</span>
  </Button>

  <Sheet v-model:open="open">
    <SheetContent
      side="bottom"
      :show-close-button="false"
      :aria-describedby="undefined"
      class="max-h-[90dvh] gap-0 overflow-y-auto rounded-t-[20px] px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      @interact-outside="holdOpenWhileSettling"
    >
      <SheetTitle class="sr-only">Menú</SheetTitle>
      <div class="mx-auto mb-2 h-1.5 w-11 shrink-0 rounded-full bg-border" aria-hidden="true" />

      <div
        v-if="notReadyOffline"
        class="mb-2 flex items-start gap-2 rounded-lg border-2 p-3 text-lg text-foreground"
      >
        <CloudOffIcon class="mt-0.5 size-6 shrink-0" aria-hidden="true" />
        <div class="flex flex-col gap-1">
          <p class="font-bold">Prepara el teléfono para trabajar sin señal</p>
          <p>
            Abre la app una vez con señal y espera unos segundos: queda guardada para usarla sin
            señal.
          </p>
        </div>
      </div>

      <Button v-if="onReport" type="button" variant="ghost" :class="ROW" @click="onWrite">
        <template v-if="writing">
          <MicIcon class="size-6" aria-hidden="true" /> Grabar en vez de escribir
        </template>
        <template v-else>
          <PencilIcon class="size-6" aria-hidden="true" /> Escribir en vez de grabar
        </template>
      </Button>

      <Button
        v-if="receivesNotices"
        type="button"
        variant="ghost"
        :class="ROW"
        @click="go('/oficina')"
      >
        <MessageSquareIcon class="size-6" aria-hidden="true" /> Avisos de la oficina
        <span v-if="unread > 0" :class="AFTER">
          {{ unread === 1 ? '1 nuevo' : `${unread} nuevos` }}
        </span>
      </Button>

      <template v-if="reminders !== PushState.UNSUPPORTED">
        <Button
          type="button"
          variant="ghost"
          role="switch"
          :aria-checked="remindersOn"
          :class="ROW"
          :disabled="remindersBusy"
          @click="toggleReminders(!remindersOn)"
        >
          <BellIcon class="size-6" aria-hidden="true" />
          <span class="flex flex-col py-2">
            Recordarme el reporte
            <span class="text-lg font-normal text-foreground/80">{{ MOMENT_REMINDER_TIMES }}</span>
          </span>
          <CheckIcon v-if="remindersOn" class="ml-auto size-6 stroke-3" aria-hidden="true" />
        </Button>
        <p
          v-if="remindersFailed"
          role="alert"
          class="border-b border-b-border py-3 text-lg font-semibold"
        >
          No pudimos activarlos en este teléfono. Puedes intentarlo más tarde.
        </p>
      </template>

      <Button
        v-if="can('people:approve')"
        type="button"
        variant="ghost"
        :class="ROW"
        @click="go('/personas')"
      >
        <UserCheckIcon class="size-6" aria-hidden="true" />
        {{ pending ? PEOPLE_TEXTS.navPending(pending) : PEOPLE_TEXTS.navPendingPlain }}
      </Button>

      <Button
        v-if="can('ranking:read')"
        type="button"
        variant="ghost"
        :class="ROW"
        @click="go('/ranking')"
      >
        <TrophyIcon class="size-6" aria-hidden="true" /> Ranking de la semana
      </Button>

      <template v-if="installable || installOpen">
        <Button type="button" variant="ghost" :class="ROW" @click="installOpen = !installOpen">
          <SmartphoneIcon class="size-6" aria-hidden="true" /> Instalar la app
        </Button>
        <div v-if="installOpen" class="border-b border-b-border py-3">
          <InstallCard />
        </div>
      </template>

      <Button
        v-if="can('board:read')"
        type="button"
        variant="ghost"
        :class="ROW"
        @click="go('/tablero')"
      >
        <LayoutGridIcon class="size-6" aria-hidden="true" /> Tablero
      </Button>
      <Button
        v-if="can('notices:send')"
        type="button"
        variant="ghost"
        :class="ROW"
        @click="go('/avisos')"
      >
        <MegaphoneIcon class="size-6" aria-hidden="true" /> Enviar avisos
      </Button>

      <Button type="button" variant="ghost" :class="ROW" @click="leave">
        <LogOutIcon class="size-6" aria-hidden="true" /> Cerrar sesión
        <span :class="[AFTER, 'min-w-0 wrap-anywhere']">{{ user?.name ?? user?.email }}</span>
      </Button>
    </SheetContent>
  </Sheet>
</template>
