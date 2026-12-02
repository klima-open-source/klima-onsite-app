import type { Page } from '~/features/assignments/types'
import type { AppError } from '~/core/errors'
import { normalizeError } from '~/core/errors'

/** A list the server serves a page at a time: «Cargar más» adds the next page to what is on screen. */
export function usePagedList<T>(fetchPage: (page: number) => Promise<Page<T>>) {
  const items = shallowRef<T[]>([])
  const hasMore = ref(false)
  const error = shallowRef<AppError | null>(null)
  const isLoading = ref(false)
  let page = 0

  async function load(from: number) {
    if (isLoading.value) return
    isLoading.value = true
    error.value = null
    try {
      const next = await fetchPage(from)
      items.value = from === 1 ? next.items : [...items.value, ...next.items]
      hasMore.value = next.hasMore
      page = from
    } catch (err) {
      error.value = normalizeError(err)
    } finally {
      isLoading.value = false
    }
  }

  return reactive({
    items,
    hasMore,
    error,
    isLoading,
    reload: () => load(1),
    more: () => load(page + 1),
  })
}
