/**
 * What the screens of whoever registers people send, as it travels to the server. The endpoint checks it again
 * before anything reaches the database, which then decides what each caller may do with it.
 */
import { z } from 'zod'
import { ClaimableRole } from '~/features/people/types'

/** A person's name and her company as the database holds them (`register_person` checks the same ranges). */
const MIN_NAME_LENGTH = 3
const MAX_NAME_LENGTH = 120
const MAX_COMPANY_LENGTH = 80

/**
 * Registering a worker: where she works, her cédula as the one who registers her reads it off the document (the
 * server reduces it to digits and hashes it), her name, her company (free text typed by the person who registers her)
 * and the role she will have.
 */
export const RegisterSchema = z.object({
  projectId: z.guid('Obra inválida.'),
  cedula: z.string('Escribe la cédula.').trim().min(1, 'Escribe la cédula.').max(32, 'La cédula no es válida.'),
  name: z
    .string('Escribe el nombre.')
    .trim()
    .min(MIN_NAME_LENGTH, 'Escribe el nombre completo.')
    .max(MAX_NAME_LENGTH, 'El nombre es demasiado largo.'),
  company: z
    .string('Escribe la empresa.')
    .trim()
    .min(1, 'Escribe la empresa.')
    .max(MAX_COMPANY_LENGTH, 'El nombre de la empresa es demasiado largo.'),
  role: z.enum(ClaimableRole, 'Elige el cargo.'),
})

/** Moving a person: the project she goes to. */
export const MoveSchema = z.object({ projectId: z.guid('Obra inválida.') })

/** The kill switch of the way in. */
export const AccessSwitchSchema = z.object({ enabled: z.boolean('Falta si se abre el acceso.') })
