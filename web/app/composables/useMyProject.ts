/**
 * «¿Cuál es tu obra?»: the projects a resident nobody has assigned may pick
 * from — one per terrain — and the picking. It happens once; afterwards only an admin changes it.
 * Needs signal for both: an assignment is the server's to keep.
 */
import type { AppError } from '~/core/errors'
import type { SiteProjectOption } from '~/features/assignments/types'
import { normalizeError } from '~/core/errors'
import { AssignmentsService } from '~/features/assignments/services/assignments'

export function useMyProject() {
  const options = useQuery<SiteProjectOption[]>()
  /** Why the choice was not taken, in the server's own words. */
  const refusal = shallowRef<AppError | null>(null)
  const isChoosing = ref(false)

  const service = new AssignmentsService()

  function load(): Promise<void> {
    return options.run(() => service.listMyOptions())
  }

  /** Resolves to whether the project is now the person's own. */
  async function choose(projectId: string): Promise<boolean> {
    // A second tap while the first is on its way would only be refused.
    if (isChoosing.value) return false

    isChoosing.value = true
    refusal.value = null
    try {
      await service.chooseMine(projectId)
      return true
    } catch (err) {
      refusal.value = normalizeError(err)
      return false
    } finally {
      isChoosing.value = false
    }
  }

  return { options, refusal, isChoosing, load, choose }
}
