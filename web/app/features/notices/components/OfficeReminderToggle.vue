<script setup lang="ts">
import { logger } from '~/core/logger'
import { REMINDER_SCHEDULE, ReminderSlot } from '~/features/reports/reminders'
import { PushState } from '~/features/reports/types'
import { UsageEvent } from '~/features/usage/events'

/**
 * «Recordarme el reporte de oficina»: on the days it is due, a notification to
 * whoever has not sent theirs. Only where notifications can arrive. It is this
 * device's one subscription — the same the field screen's menu turns on — so
 * turning it off here also stops the reminders of a project's reports.
 */
const { state, enable, disable } = usePushReminders()
const { track } = useUsage()
const busy = ref(false)
const failed = ref(false)

const on = computed(() => state.value === PushState.ENABLED)

async function toggle(wanted: boolean) {
  busy.value = true
  failed.value = false
  try {
    if (!wanted) {
      await disable()
      return
    }
    await enable()
    const accepted = state.value === PushState.ENABLED
    track(UsageEvent.REMINDER_OPT_IN, { accepted })
    failed.value = !accepted
  } catch (err) {
    logger.error('push', err)
    failed.value = true
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div v-if="state !== PushState.UNSUPPORTED" class="flex flex-col gap-1">
    <div class="flex items-center gap-2">
      <Checkbox
        id="office-reminders"
        :model-value="on"
        :disabled="busy"
        @update:model-value="toggle($event === true)"
      />
      <GLabel for="office-reminders" class="text-base">
        Recordarme el reporte de oficina (lunes, miércoles y viernes,
        {{ REMINDER_SCHEDULE[ReminderSlot.OFFICE] }})
      </GLabel>
    </div>
    <p v-if="failed" role="alert" class="text-sm font-medium text-destructive">
      No pudimos activarlos en este dispositivo. Puedes intentarlo más tarde.
    </p>
  </div>
</template>
