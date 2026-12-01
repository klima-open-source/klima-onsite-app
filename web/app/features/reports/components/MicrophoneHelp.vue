<script setup lang="ts">
import { CheckIcon, CopyIcon, PencilIcon } from '@lucide/vue'
import { useClipboard } from '@vueuse/core'
import { chromeIntentUrl } from '~/features/install/install'
import { MicrophoneHelp } from '~/features/reports/report-screen'

/**
 * The way out of another app's browser — WhatsApp, Gmail… —, where the
 * microphone never opens: in AUDIO's place, the page opened in the real
 * browser, and writing instead. The status line above says why
 * (`microphoneLine`).
 */
const props = defineProps<{ help: MicrophoneHelp }>()
const emit = defineEmits<{ write: [] }>()

/** This page, to open it in the real browser. */
const { origin, pathname, search } = useRequestURL()
const pageUrl = `${origin}${pathname}${search}`
// The old way of copying too: the browsers inside apps often refuse the new one.
const { copy, copied } = useClipboard({ legacy: true, copiedDuring: 4000 })

const inChrome = computed(() => props.help === MicrophoneHelp.OPEN_IN_CHROME)

const FILLED = 'h-auto min-h-14 w-full gap-2 rounded-xl px-4 text-xl font-bold whitespace-normal'
const OUTLINED = `${FILLED} border-2 border-foreground`
</script>

<template>
  <div class="flex w-full flex-col gap-3">
    <!-- A link, not a script: the app around this browser decides where an intent goes. -->
    <Button v-if="inChrome" as="a" :href="chromeIntentUrl(pageUrl)" :class="FILLED">
      Abrir en Chrome
    </Button>
    <Button
      type="button"
      :variant="inChrome ? 'outline' : 'default'"
      :class="inChrome ? OUTLINED : FILLED"
      @click="copy(pageUrl)"
    >
      <template v-if="copied">
        <CheckIcon class="size-6" aria-hidden="true" /> Enlace copiado
      </template>
      <template v-else><CopyIcon class="size-6" aria-hidden="true" /> Copiar enlace</template>
    </Button>
    <p class="sr-only" aria-live="polite">{{ copied ? 'Enlace copiado' : '' }}</p>
    <Button type="button" variant="outline" :class="OUTLINED" @click="emit('write')">
      <PencilIcon class="size-6" aria-hidden="true" /> Escribir en vez de grabar
    </Button>
  </div>
</template>
