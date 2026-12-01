/**
 * The project the person is assigned to — a list of one, or of none — kept on
 * the phone so the app opens with no signal. Fresh data replaces the copy
 * whenever the network answers.
 */
import type { AppError } from '~/core/errors'
import type { Project } from '~/features/reports/types'
import { useLocalStorage } from '@vueuse/core'
import { normalizeError } from '~/core/errors'
import { ReportsService } from '~/features/reports/services/reports'

export function useProjects() {
  // `initOnMounted`: the server has no local storage, so the first render is
  // the empty list on both sides and the cached copy arrives after hydration.
  const projects = useLocalStorage<Project[]>(PROJECTS_STORAGE_KEY, [], { initOnMounted: true })
  const error = shallowRef<AppError | null>(null)
  const isLoading = ref(false)
  /**
   * The server answered since the screen opened. An empty list means "no
   * project" only then: before that, the copy on the phone may just be missing.
   */
  const isLoaded = ref(false)

  const reports = new ReportsService()

  /** Without signal this fails quietly and the cached list stays on screen. */
  async function refresh(): Promise<void> {
    if (!navigator.onLine) return

    isLoading.value = true
    error.value = null
    try {
      projects.value = await reports.listProjects()
      isLoaded.value = true
    } catch (err) {
      error.value = normalizeError(err)
    } finally {
      isLoading.value = false
    }
  }

  return { projects, error, isLoading, isLoaded, refresh }
}
