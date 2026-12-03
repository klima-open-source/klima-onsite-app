<script setup lang="ts">
import { CheckIcon, CopyIcon } from '@lucide/vue'
import { computed } from 'vue'
import { useClipboard } from '@vueuse/core'
import { logger } from '~/core/logger'
import { formatActivationKey } from '~/features/auth/activation-key'
import { PEOPLE_TEXTS } from '~/features/people/labels'

/**
 * Shows a one-time key, once. The key is a prop of the parent's local state: this dialog keeps no copy, and
 * `dismiss` — the button «Ya la entregué», and only it — is how the parent wipes it: a click outside or Esc does nothing,
 * because the key is never shown again.
 */
const props = defineProps<{
  /** The key; null keeps the dialog closed. */
  activationKey: string | null
  personName: string | null
}>()
const emit = defineEmits<{ dismiss: [] }>()

const { copy, copied } = useClipboard({ copiedDuring: 2000 })

/** Two groups of four, as it is read aloud and typed. */
const shown = computed(() => (props.activationKey === null ? '' : formatActivationKey(props.activationKey)))

async function copyKey() {
  if (props.activationKey === null) return
  try {
    await copy(shown.value)
  } catch (err) {
    logger.error('people', err)
  }
}
</script>

<template>
  <Dialog :open="activationKey !== null">
    <DialogContent
      :show-close-button="false"
      @interact-outside.prevent
      @escape-key-down.prevent
      @pointer-down-outside.prevent
    >
      <DialogHeader>
        <DialogTitle>{{ personName ? PEOPLE_TEXTS.keyFor(personName) : PEOPLE_TEXTS.keyTitle }}</DialogTitle>
        <DialogDescription>{{ PEOPLE_TEXTS.keyInstruction }}</DialogDescription>
      </DialogHeader>
      <p
        class="rounded-lg bg-muted py-6 text-center font-mono text-3xl font-bold tracking-widest break-all select-all"
        data-testid="activation-key"
      >
        {{ shown }}
      </p>
      <p class="text-sm font-medium">{{ PEOPLE_TEXTS.keyOnlyOnce }}</p>
      <DialogFooter class="gap-2">
        <Button type="button" variant="outline" class="h-12 text-base" @click="copyKey">
          <CheckIcon v-if="copied" class="size-5" aria-hidden="true" />
          <CopyIcon v-else class="size-5" aria-hidden="true" />
          {{ copied ? PEOPLE_TEXTS.keyCopied : PEOPLE_TEXTS.keyCopy }}
        </Button>
        <Button type="button" class="h-12 text-base" @click="emit('dismiss')">
          {{ PEOPLE_TEXTS.keyClose }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
