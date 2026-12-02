/**
 * How a project's terrain is told on screen. A terrain is the projects that
 * share a piece of land: whoever is assigned to one covers them all, and her
 * reports go to the thread of each one that has a thread. Pure: the screens
 * ask here.
 */
import { joinedWithY } from '~/utils/string'

interface OnTerrain {
  code: string
  name: string
  /**
   * The code of every project of its terrain, its own included. Missing from a
   * project the previous app kept on the phone: a project alone, as far as it knew.
   */
  siteCodes?: readonly string[]
  /** Those of them with a Discord thread: the ones a report is posted in. Missing as above. */
  siteThreadCodes?: readonly string[]
}

/** The other projects of its terrain, by code; none for a project alone. */
function siteMates(project: OnTerrain): string[] {
  return (project.siteCodes ?? []).filter((code) => code !== project.code)
}

/** The other projects of its terrain that have a thread: where its reports also go. */
function threadMates(project: OnTerrain): string[] {
  const threads = project.siteThreadCodes ?? []
  return siteMates(project).filter((code) => threads.includes(code))
}

/** «y 0055, 0056»: every other project of the terrain, under the project's name; null for one alone. */
export function siteMatesLine(project: OnTerrain): string | null {
  const mates = siteMates(project)
  return mates.length > 0 ? `y ${mates.join(', ')}` : null
}

/** «0054 · Magangué Occidente y 2 más»: where a report went — only the threads it went to count. */
export function siteSentLabel(project: OnTerrain): string {
  const label = `${project.code} · ${project.name}`
  const mates = threadMates(project)
  return mates.length > 0 ? `${label} y ${mates.length} más` : label
}

/**
 * What giving someone this project means beyond it: «Cubre también 0055 y
 * 0056: su reporte saldrá en esos hilos.» A project of the terrain without a
 * thread is covered and gets no post, and is named apart. Null for a project
 * alone.
 */
export function coversLine(project: OnTerrain): string | null {
  const posted = threadMates(project)
  const unposted = siteMates(project).filter((code) => !posted.includes(code))
  const has = unposted.length === 1 ? 'tiene' : 'tienen'

  if (posted.length === 0) {
    return unposted.length > 0
      ? `Cubre también ${joinedWithY(unposted)} (no ${has} hilo de Discord).`
      : null
  }
  const where = posted.length === 1 ? 'ese hilo' : 'esos hilos'
  const apart = unposted.length > 0 ? ` (${joinedWithY(unposted)} no ${has} hilo de Discord)` : ''
  return `Cubre también ${joinedWithY(posted)}: su reporte saldrá en ${where}${apart}.`
}

/**
 * What joining these projects leaves behind: the rest of the terrains they
 * come from, which stay a terrain of their own — «0056 queda en su terreno
 * aparte.» Null when whole terrains, or projects alone, are joined.
 */
export function leftBehindLine(picked: readonly OnTerrain[]): string | null {
  const codes = picked.map((project) => project.code)
  const left = [...new Set(picked.flatMap((project) => project.siteCodes ?? []))]
    .filter((code) => !codes.includes(code))
    .sort()
  if (left.length === 0) return null
  return left.length === 1
    ? `${left[0]} queda en su terreno aparte.`
    : `${joinedWithY(left)} quedan en su terreno aparte.`
}

/**
 * The projects a person can be given: those a farm that already operates
 * (and is not kept in works) is not — nobody reports on it. It stays on the
 * admin's list of works, where its region is set.
 */
export function assignableProjects<T extends { inOperation: boolean; underConstruction: boolean }>(
  projects: readonly T[],
): T[] {
  return projects.filter((project) => !project.inOperation || project.underConstruction)
}
