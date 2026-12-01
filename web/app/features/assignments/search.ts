import type { ProjectOption } from '~/features/assignments/types'
import { slugify } from '~/utils/string'

/**
 * The projects whose code or name contains what was typed, in the order given;
 * a terrain also by the code of any of its projects. Accents and capitals do
 * not count — nobody types «Magangué» on a phone in the sun — and an empty
 * search matches everything.
 */
export function matchProjects<T extends ProjectOption & { siteCodes?: readonly string[] }>(
  projects: readonly T[],
  query: string,
): T[] {
  const wanted = slugify(query)
  return projects.filter(({ code, name, siteCodes = [] }) =>
    slugify(`${code} ${name} ${siteCodes.join(' ')}`).includes(wanted),
  )
}
