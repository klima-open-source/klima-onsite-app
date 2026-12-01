<script setup lang="ts">
import { logger } from '~/core/logger'
import { PushState } from '~/features/reports/types'
import { UsageEvent } from '~/features/usage/events'

/**
 * «¿Te aviso a la hora del reporte?», under today's reports right after one
 * went out: the moment the resident knows what a reminder is for. When it is
 * offered is `TodayList`'s call (`offersReminder`); «Ahora no» is kept on this
 * phone, and the question comes back a week later.
 */
const { state, enable, dismissOffer } = usePushReminders()
const { track } = useUsage()
const today = useToday()
const isEnabling = ref(false)
const failed = ref(false)

async function accept() {
  isEnabling.value = true
  failed.value = false
  try {
    await enable()
    const accepted = state.value === PushState.ENABLED
    failed.value = !accepted
    track(UsageEvent.REMINDER_OPT_IN, { accepted })
  } catch (err) {
    logger.error('push', err)
    failed.value = true
  } finally {
    isEnabling.value = false
  }
}

function notNow() {
  track(UsageEvent.REMINDER_OPT_IN, { accepted: false })
  dismissOffer(today.value)
}
</script>

<template>
  <section aria-label="Recordatorios" class="flex shrink-0 flex-col gap-1.5 pt-1.5">
    <p class="text-lg leading-6 font-semibold">¿Te aviso a la hora del reporte?</p>
    <p v-if="failed" role="alert" class="text-lg leading-6">
      No pudimos activarlos en este teléfono. Puedes intentarlo más tarde.
    </p>
    <div class="grid grid-cols-2 gap-2">
      <Button type="button" class="h-14 text-lg font-bold" :disabled="isEnabling" @click="accept">
        Sí, avísame
      </Button>
      <Button
        type="button"
        variant="outline"
        class="h-14 border-2 border-foreground text-lg"
        :disabled="isEnabling"
        @click="notNow"
      >
        Ahora no
      </Button>
    </div>
  </section>
</template>
