<script setup lang="ts">
import {
  CheckIcon,
  CircleCheckIcon,
  CopyIcon,
  EllipsisIcon,
  EllipsisVerticalIcon,
  MenuIcon,
  ShareIcon,
  SquarePlusIcon,
} from '@lucide/vue'
import { useClipboard } from '@vueuse/core'
import { nextTick } from 'vue'
import { MAIN_CONTENT_ID } from '~/config/app'
import { chromeIntentUrl } from '~/features/install/install'
import { InstallBrowser, InstallMode } from '~/features/install/types'
import { isWaiting } from '~/features/reports/outbox'
import { UsageEvent } from '~/features/usage/events'

/**
 * The first thing a resident sees until the app is on the phone: one tap to
 * install it where the browser allows it, and the steps where it does not —
 * Safari's menu on an iPhone, or leaving the browser inside WhatsApp or Gmail,
 * which cannot install anything. Client-only: it reads the device. On the
 * report screen it opens from the menu's «Instalar la app».
 */

const { mode, isDismissedToday, justInstalled, appleMobile, browser, install, dismiss } =
  useInstallApp()
const { track } = useUsage()
const { entries, othersWaiting } = useOutbox()

/**
 * Reports on this phone not sent yet, anyone's. On an iPhone the installed app
 * keeps its own storage, apart from the browser's: it would never see them.
 */
const unsentHere = computed(() => entries.value.filter(isWaiting).length + othersWaiting.value)

/** The three iPhone steps: Safari's Compartir, or Chrome's and Edge's own from iOS 16.4. */
const IOS_STEPS: readonly InstallMode[] = [InstallMode.IOS_SAFARI, InstallMode.IOS_BROWSER_SHARE]

/** Nothing to offer: already installed, or a computer at the office. */
const QUIET_MODES: readonly InstallMode[] = [InstallMode.INSTALLED, InstallMode.DESKTOP]

/** «Ahora no» leaves the card a moment longer, without taking taps: see `useSettling`. */
const { settling, settle } = useSettling()

/** What the card offers right now; null hides it. */
const shownMode = computed(() =>
  (isDismissedToday.value && !settling.value) || QUIET_MODES.includes(mode.value)
    ? null
    : mode.value,
)
// Recorded once per way of installing it offered on this screen.
const offered = new Set<InstallMode>()
watch(
  shownMode,
  (shown) => {
    if (!shown || offered.has(shown)) return
    offered.add(shown)
    track(UsageEvent.INSTALL_SHOWN, { mode: shown })
  },
  { immediate: true },
)

/** Out of another app's browser, an iPhone goes to Safari, like any iPhone browser. */
const opensInSafari = computed(
  () =>
    shownMode.value === InstallMode.IOS_OTHER_BROWSER ||
    (shownMode.value === InstallMode.IN_APP_BROWSER && appleMobile),
)

/** This page, to open it in another browser. */
const { origin, pathname, search } = useRequestURL()
const pageUrl = `${origin}${pathname}${search}`
// Falls back to the old way of copying: the browsers inside apps often refuse the new one.
const { copy, copied } = useClipboard({ legacy: true, copiedDuring: 4000 })

const headingId = useId()

/**
 * «Ahora no»: the card goes, and focus goes to the start of the page instead
 * of being lost with the button that held it.
 */
function onDismiss() {
  if (settling.value) return
  settle()
  dismiss()
  void nextTick(() => document.getElementById(MAIN_CONTENT_ID)?.focus({ preventScroll: true }))
}

/** A key or icon of the phone's own screen, drawn inline so the step reads like what they see. */
const SCREEN_KEY =
  'mx-0.5 inline-flex size-8 items-center justify-center rounded-md border-2 align-middle [&_svg]:size-5'
const STEP_NUMBER =
  'flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground font-bold text-background'
const PRIMARY = 'h-auto min-h-16 w-full gap-2 text-xl font-bold whitespace-normal [&_svg]:size-6'
const SECONDARY = 'h-auto min-h-14 w-full gap-2 border-2 text-lg whitespace-normal [&_svg]:size-5'
/** The card's title. Not a heading: on the sign-in page it comes before the page's own. */
const TITLE = 'text-xl font-bold'
</script>

<template>
  <!-- Never wider than the phone, even with large text: a word that does not fit breaks. -->
  <div class="wrap-anywhere empty:hidden">
    <p
      v-if="justInstalled"
      role="status"
      class="flex items-start gap-2 rounded-xl border-2 border-foreground bg-background p-4 text-lg font-bold text-foreground"
    >
      <CircleCheckIcon class="mt-0.5 size-6 shrink-0" aria-hidden="true" />
      ¡Listo! Busca el ícono de Klima Onsite en tu pantalla.
    </p>

    <section
      v-else-if="shownMode"
      :aria-labelledby="headingId"
      class="flex flex-col gap-3 rounded-xl border-2 border-foreground bg-background p-4 text-lg text-foreground"
    >
      <template v-if="shownMode === InstallMode.PROMPT">
        <p :id="headingId" :class="TITLE">Instala Klima Onsite</p>
        <p>Ábrela desde su ícono, también sin señal.</p>
        <Button type="button" :class="PRIMARY" @click="install">
          <span aria-hidden="true">📲</span> Instalar la app
        </Button>
      </template>

      <template v-else-if="shownMode === InstallMode.ANDROID_MANUAL">
        <p :id="headingId" :class="TITLE">Instala Klima Onsite</p>
        <p v-if="browser === InstallBrowser.SAMSUNG">
          Toca
          <span :class="SCREEN_KEY">
            <MenuIcon aria-hidden="true" /><span class="sr-only">el menú</span>
          </span>
          abajo, elige <strong>«Agregar página a»</strong> y luego
          <strong>«Pantalla de inicio»</strong>.
        </p>
        <p v-else-if="browser === InstallBrowser.EDGE">
          Toca
          <span :class="SCREEN_KEY">
            <EllipsisIcon aria-hidden="true" /><span class="sr-only">el menú</span>
          </span>
          abajo y elige <strong>«Agregar al teléfono»</strong>.
        </p>
        <p v-else-if="browser === InstallBrowser.FIREFOX">
          Toca
          <span :class="SCREEN_KEY">
            <EllipsisVerticalIcon aria-hidden="true" /><span class="sr-only">el menú</span>
          </span>
          y elige <strong>«Instalar»</strong> o <strong>«Agregar a la pantalla de inicio»</strong>.
        </p>
        <template v-else-if="browser === InstallBrowser.CHROME">
          <p>
            Toca
            <span :class="SCREEN_KEY">
              <EllipsisVerticalIcon aria-hidden="true" /><span class="sr-only">el menú</span>
            </span>
            arriba a la derecha y elige <strong>«Instalar app»</strong> o
            <strong>«Agregar a la pantalla principal»</strong>.
          </p>
          <!-- A Chrome tab opened from another app (a custom tab) installs from Chrome itself. -->
          <p>Si no aparece, elige primero <strong>«Abrir en Chrome»</strong>.</p>
        </template>
        <p v-else>
          En el menú del navegador, busca <strong>«Instalar»</strong> o
          <strong>«Agregar a pantalla de inicio»</strong>.
        </p>
      </template>

      <template v-else-if="IOS_STEPS.includes(shownMode)">
        <p :id="headingId" :class="TITLE">Instálala en 3 pasos</p>
        <p v-if="unsentHere > 0" class="font-bold">
          Antes, envía tus reportes pendientes (necesitas señal): la app instalada no los ve.
        </p>
        <ol class="flex flex-col gap-3">
          <li class="flex items-start gap-3">
            <span :class="STEP_NUMBER" aria-hidden="true">1</span>
            <span v-if="shownMode === InstallMode.IOS_SAFARI">
              Toca
              <span :class="SCREEN_KEY" class="text-blue-700"
                ><ShareIcon aria-hidden="true"
              /></span>
              <strong>Compartir</strong> (el cuadrado con la flecha), abajo. Si no lo ves, toca
              <span :class="SCREEN_KEY" class="text-blue-700">
                <EllipsisIcon aria-hidden="true" /><span class="sr-only">Más</span>
              </span>
              primero.
            </span>
            <!-- Chrome puts it by the address, Edge in its menu: no place named, only the icon. -->
            <span v-else>
              Toca
              <span :class="SCREEN_KEY"><ShareIcon aria-hidden="true" /></span>
              <strong>Compartir</strong> (el cuadrado con la flecha). Si no lo ves, búscalo en el
              menú
              <span :class="SCREEN_KEY">
                <EllipsisIcon aria-hidden="true" /><span class="sr-only">del navegador</span></span
              >.
            </span>
          </li>
          <li class="flex items-start gap-3">
            <span :class="STEP_NUMBER" aria-hidden="true">2</span>
            <span>
              Elige
              <span :class="SCREEN_KEY"><SquarePlusIcon aria-hidden="true" /></span>
              <strong>«Agregar a inicio»</strong
              ><template v-if="shownMode === InstallMode.IOS_BROWSER_SHARE">
                o <strong>«Agregar a pantalla de inicio»</strong></template
              >.
            </span>
          </li>
          <li class="flex items-start gap-3">
            <span :class="STEP_NUMBER" aria-hidden="true">3</span>
            <span>
              Toca
              <strong class="rounded-md border-2 px-2 py-0.5 text-blue-700">Agregar</strong>.
            </span>
          </li>
        </ol>
      </template>

      <template v-else-if="opensInSafari">
        <p :id="headingId" :class="TITLE">Para instalarla, ábrela en Safari</p>
        <p>Copia el enlace y pégalo en Safari.</p>
        <Button type="button" :class="PRIMARY" @click="copy(pageUrl)">
          <template v-if="copied"><CheckIcon aria-hidden="true" /> Enlace copiado</template>
          <template v-else><CopyIcon aria-hidden="true" /> Copiar enlace</template>
        </Button>
      </template>

      <template v-else>
        <p :id="headingId" :class="TITLE">Para instalarla, ábrela en Chrome</p>
        <!-- A link, not a script: the app around this browser decides where an intent goes. -->
        <Button as="a" :href="chromeIntentUrl(pageUrl)" :class="PRIMARY">Abrir en Chrome</Button>
        <p>Si no se abre, copia el enlace y pégalo en Chrome.</p>
        <Button type="button" variant="outline" :class="SECONDARY" @click="copy(pageUrl)">
          <template v-if="copied"><CheckIcon aria-hidden="true" /> Enlace copiado</template>
          <template v-else><CopyIcon aria-hidden="true" /> Copiar enlace</template>
        </Button>
      </template>

      <!-- Only the outcome is announced, not the whole card. -->
      <p class="sr-only" aria-live="polite">{{ copied ? 'Enlace copiado' : '' }}</p>

      <Button
        type="button"
        variant="ghost"
        class="h-auto min-h-14 w-full text-lg"
        @click="onDismiss"
      >
        Ahora no
      </Button>
    </section>
  </div>
</template>
