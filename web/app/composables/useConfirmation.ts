import type { AppError } from '~/core/errors'
import { normalizeError } from '~/core/errors'

/**
 * The step between a tap and a change that cannot be taken back: the thing asked about (`target`) stays on
 * screen until the server has answered. Nothing is optimistic — a failure keeps the question open with the
 * server's own words, and a second tap while one call is on its way does nothing.
 */
export function useConfirmation<T>() {
  const target = shallowRef<T | null>(null)
  const error = shallowRef<AppError | null>(null)
  const busy = ref(false)

  function ask(next: T) {
    error.value = null
    target.value = next
  }

  function cancel() {
    if (busy.value) return
    error.value = null
    target.value = null
  }

  /** Runs the call for the target; true when the server accepted it, and only then does the question close. */
  async function confirm(run: (target: T) => Promise<unknown>): Promise<boolean> {
    const asked = target.value
    if (asked === null || busy.value) return false
    busy.value = true
    error.value = null
    try {
      await run(asked)
      target.value = null
      return true
    } catch (err) {
      error.value = normalizeError(err)
      return false
    } finally {
      busy.value = false
    }
  }

  return reactive({ target, error, busy, ask, cancel, confirm })
}
