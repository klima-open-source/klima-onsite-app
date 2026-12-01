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
