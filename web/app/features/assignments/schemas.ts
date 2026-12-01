/**
 * What the assignment screens send, as it travels to the server. One schema for
 * both ends: the endpoint checks it again before anything reaches the database.
 */
import { z } from 'zod'
import { Region } from '~/features/assignments/types'

const ProjectIdSchema = z.guid('Proyecto inválido.')

/** «ESTA ES MI OBRA»: the project a resident picks for themselves, once. */
export const ChosenProjectSchema = z.object({ projectId: ProjectIdSchema })

/** The project an admin gives a person; null leaves them without one. */
export const AssignedProjectSchema = z.object({ projectId: ProjectIdSchema.nullable() })

/** A project's region; null takes it away. */
export const ProjectRegionSchema = z.object({
  region: z.enum(Region, 'Regional inválida.').nullable(),
})

/** «Sigue en obra»: whether an admin keeps the project in works. */
export const KeepsSiteWorkSchema = z.object({
  keepsSiteWork: z.boolean('Falta si sigue en obra.'),
})

/** More projects than any piece of land holds: a guard, not a rule. */
const MAX_SITE_PROJECTS = 20

/** The projects an admin puts on one terrain of their own; one alone is separated from its terrain. */
export const SiteProjectsSchema = z.object({
  projectIds: z
    .array(ProjectIdSchema)
    .min(1, 'Elige al menos una obra.')
    .max(MAX_SITE_PROJECTS, 'Son demasiadas obras para un terreno.'),
})

/** Every region a regional leader follows; the list replaces the one before. */
export const LeaderRegionsSchema = z.object({
  regions: z.array(z.enum(Region, 'Regional inválida.')).max(Object.values(Region).length),
})

/** A guard on the page number, far beyond any list this app has. */
const MAX_PAGE = 1_000

/** `?page=`: from 1, and 1 when it is not given. */
export const PageQuerySchema = z.object({
  page: z.coerce
    .number('Página inválida.')
    .int('Página inválida.')
    .min(1, 'Página inválida.')
    .max(MAX_PAGE, 'Página inválida.')
    .default(1),
})
