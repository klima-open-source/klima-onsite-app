/**
 * A short window, `SCREEN_SETTLE_MS`, in which something just shown or just
 * answered stays where it is and takes no taps. Gloves tap twice: the second
 * tap must land on it, not on whatever would slide under the finger once it
 * is gone or once it replaced what was tapped.
 */
import { useTimeoutFn } from '@vueuse/core'
import { SCREEN_SETTLE_MS } from '~/features/reports/recording'

export function useSettling() {
  const settling = ref(false)
  const timer = useTimeoutFn(() => (settling.value = false), SCREEN_SETTLE_MS, {
    immediate: false,
  })

  /** Starts (or restarts) the window. */
  function settle() {
    settling.value = true
    timer.start()
  }

  return { settling: readonly(settling), settle }
}
