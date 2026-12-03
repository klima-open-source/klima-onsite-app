import type { ManagedProject } from '~/features/assignments/types'
import type { JoinCodeStatus } from '~/features/people/types'
import { useConfirmation } from '~/composables/useConfirmation'
import { useQuery } from '~/composables/useQuery'
import { AssignmentsService } from '~/features/assignments/services/assignments'
import { PeopleService } from '~/features/people/services/people'

/** Where a new code goes: the caller's own project, or one the office picked (its id came from the list). */
interface CodeTarget {
  project: ManagedProject | null
}

/**
 * The project's join code. The server hands the code over once, when it is put: it lives here only while the
 * dialog that shows it is open — `dismiss()` (the dialog closing, however it closes) wipes it. It is never
 * written to storage, the URL or a log, and rotating again replaces it.
 *
 * The office may put the code on any project, chosen from the projects list; a resident has no choice and
 * sends none (`isOffice` false never reads that list).
 */
export function useJoinCode(
  isOffice = false,
  service: PeopleService = new PeopleService(),
  assignments?: AssignmentsService,
) {
  const status = useQuery<JoinCodeStatus>()
  const projects = useQuery<ManagedProject[]>()
  const rotation = useConfirmation<CodeTarget>()
  /** The project picked in the list; null is «mi obra». */
  const projectId = ref<string | null>(null)
  /** The code on screen; null whenever the dialog is closed. */
  const code = ref<string | null>(null)

  async function loadProjects() {
    if (!isOffice) return
    const source = assignments ?? new AssignmentsService()
    await projects.run(async () => {
      const all: ManagedProject[] = []
      for (let page = 1; ; page++) {
        const next = await source.listProjects(page)
        all.push(...next.items)
        if (!next.hasMore) return all
      }
    })
  }

  function askRotate() {
    const picked = projects.data?.find(({ id }) => id === projectId.value) ?? null
    rotation.ask({ project: picked })
  }

  async function rotate() {
    const accepted = await rotation.confirm(async ({ project }) => {
      const rotated = await service.rotateJoinCode(project?.id)
      code.value = rotated.code
    })
    if (accepted) await status.run(() => service.joinCodeStatus())
  }

  function dismiss() {
    code.value = null
  }

  return reactive({
    status,
    projects,
    projectId,
    rotation,
    code,
    load: () => Promise.all([status.run(() => service.joinCodeStatus()), loadProjects()]),
    askRotate,
    rotate,
    dismiss,
  })
}
