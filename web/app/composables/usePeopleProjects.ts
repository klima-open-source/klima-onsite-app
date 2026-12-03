import type { ProjectOption } from '~/features/assignments/types'
import { useQuery } from '~/composables/useQuery'
import { AssignmentsService } from '~/features/assignments/services/assignments'
import { ReportsService } from '~/features/reports/services/reports'

/**
 * The projects someone may put a person on: the office, every active project; a resident, only her own. Read on
 * demand, never kept: the choices are the server's to say.
 */
export function usePeopleProjects(
  isOffice: boolean,
  assignments?: Pick<AssignmentsService, 'listProjects'>,
  reports?: Pick<ReportsService, 'listProjects'>,
) {
  const projects = useQuery<ProjectOption[]>()

  async function load() {
    await projects.run(async () => {
      if (!isOffice) {
        const own = await (reports ?? new ReportsService()).listProjects()
        return own.map(({ id, code, name }) => ({ id, code, name }))
      }
      const source = assignments ?? new AssignmentsService()
      const all: ProjectOption[] = []
      for (let page = 1; ; page++) {
        const next = await source.listProjects(page)
        all.push(...next.items.map(({ id, code, name }) => ({ id, code, name })))
        if (!next.hasMore) return all
      }
    })
  }

  return reactive({ projects, load })
}
