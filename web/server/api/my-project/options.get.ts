import type { ProjectOption } from '~/features/assignments/types'
import { listChoosableProjects } from '~~/server/utils/assignments-repository'

/**
 * «¿Cuál es tu obra?»: the projects a resident nobody has assigned may pick
 * from — among the ones she had before. Whoever already has a project, or is
 * not a resident, or had none, gets none.
 */
export default defineEventHandler(async (event): Promise<ProjectOption[]> => {
  event.context.requirePermission('reports:create')

  return listChoosableProjects(event)
})
