import type { ProjectOption } from '~/features/assignments/types'
import { slugify } from '~/utils/string'

/**
 * The projects whose code or name contains what was typed, in the order given.
 * Accents and capitals do not count — nobody types «Magangué» on a phone in the
 * sun — and an empty search matches everything.
 */
export function matchProjects(projects: readonly ProjectOption[], query: string): ProjectOption[] {
  const wanted = slugify(query)
  return projects.filter(({ code, name }) => slugify(`${code} ${name}`).includes(wanted))
}
