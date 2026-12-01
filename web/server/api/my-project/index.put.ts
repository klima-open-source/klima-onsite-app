import { ChosenProjectSchema } from '~/features/assignments/schemas'
import { chooseMyProject } from '~~/server/utils/assignments-repository'
import { parseOrRefuse } from '~~/server/utils/request'

/**
 * «ESTA ES MI OBRA»: the caller's own project, chosen once among the ones she
 * had before. Who chooses is the session; the database refuses whoever already
 * has a project, and any project that is not on her list.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('reports:create')

  const { projectId } = parseOrRefuse(ChosenProjectSchema, await readBody(event))
  await chooseMyProject(event, projectId)

  setResponseStatus(event, 204)
  return null
})
