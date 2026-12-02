import type { AppError } from '~/core/errors'
import type { Page } from '~/features/assignments/types'
import { normalizeError } from '~/core/errors'

/**
 * A list the server serves a page at a time: «Cargar más» adds the next page to what is on screen. A reload
 * always goes through — it starts from the first page and the answer of any call still on its way is dropped —
 * and an item the queue slid into a later page again is shown once (`keyOf` tells items apart).
 */
export function usePagedList<T>(
  fetchPage: (page: number) => Promise<Page<T>>,
  keyOf: (item: T) => string,
) {
  const items = shallowRef<T[]>([])
  const hasMore = ref(false)
  const error = shallowRef<AppError | null>(null)
  const isLoading = ref(false)
  let page = 0
  let generation = 0

  async function load(from: number) {
    const mine = ++generation
    isLoading.value = true
    error.value = null
    try {
      const next = await fetchPage(from)
      if (mine !== generation) return
      if (from === 1) {
        items.value = next.items
      } else {
        const seen = new Set(items.value.map(keyOf))
        items.value = [...items.value, ...next.items.filter((item) => !seen.has(keyOf(item)))]
      }
      hasMore.value = next.hasMore
      page = from
    } catch (err) {
      if (mine === generation) error.value = normalizeError(err)
    } finally {
      if (mine === generation) isLoading.value = false
    }
  }

  return reactive({
    items,
    hasMore,
    error,
    isLoading,
    reload: () => load(1),
    more: async () => {
      if (!isLoading.value) await load(page + 1)
    },
  })
}
