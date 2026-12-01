/**
 * Today's date on site (`YYYY-MM-DD`), kept current. An installed app is
 * often left open overnight and brought back the next morning: what was
 * "today" when it loaded is yesterday by then.
 *
 * Checked when the page comes back into view and once a minute while open.
 * A plain `ref`, not `useState`: the copy of the page kept for use without
 * signal must never carry the day it was saved.
 */
import type { Ref } from 'vue'
import { useEventListener, useIntervalFn } from '@vueuse/core'
import { APP_TIME_ZONE } from '~/config/app'

const CHECK_EVERY_MS = 60_000

export function useToday(): Readonly<Ref<string>> {
  const today = ref(todayIn(APP_TIME_ZONE))

  function check() {
    today.value = todayIn(APP_TIME_ZONE)
  }

  if (import.meta.client) {
    useIntervalFn(check, CHECK_EVERY_MS)
    useEventListener(document, 'visibilitychange', () => {
      if (document.visibilityState === 'visible') check()
    })
  }

  return readonly(today)
}
