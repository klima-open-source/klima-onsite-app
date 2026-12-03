/**
 * What the screens of whoever registers people send, as it travels to the server. The endpoint checks it again
 * before anything reaches the database, which then decides what each caller may do with it.
 */
import { z } from 'zod'
import { PageQuerySchema } from '~/features/assignments/schemas'
import { ClaimableRole, PersonStatus } from '~/features/people/types'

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

/** `?page=` and the filters of the people list: all optional, and a blank one is none. */
export const PeopleQuerySchema = PageQuerySchema.extend({
  q: z.string().trim().max(80, 'La búsqueda es demasiado larga.').optional(),
  status: z.enum(PersonStatus, 'Estado inválido.').optional(),
  role: z.enum(ClaimableRole, 'Cargo inválido.').optional(),
  projectId: z.guid('Obra inválida.').optional(),
})

/** Correcting the role of a person who has not activated yet. */
export const ChangeRoleSchema = z.object({ role: z.enum(ClaimableRole, 'Elige el cargo.') })

/** Moving a person: the project she goes to. */
export const MoveSchema = z.object({ projectId: z.guid('Obra inválida.') })

/** Joining a person to the email account she already has. */
export const LinkAccountSchema = z.object({
  email: z.string('Escribe el correo.').trim().max(254, 'El correo no es válido.').pipe(z.email('El correo no es válido.')),
})

/** Taking an email account away from a person: which one, and why (required once she has activated). */
export const UnlinkAccountSchema = z.object({
  email: z.string('Escribe el correo.').trim().max(254, 'El correo no es válido.').pipe(z.email('El correo no es válido.')),
  reason: z.string().trim().max(200, 'El motivo es demasiado largo.').optional(),
})

/** The kill switch of the way in. */
export const AccessSwitchSchema = z.object({ enabled: z.boolean('Falta si se abre el acceso.') })

/** Rows of the company's list that one import takes (the database holds the same cap). */
const MAX_IMPORT_ROWS = 300
/** A guard on the size of what a row can carry: what is out of range is the row's outcome, not the batch's. */
const MAX_IMPORT_FIELD = 300

/**
 * The office's import of the staff list: each row as the page read it off the spreadsheet, the role already mapped
 * from the job title and the project optional. A row that is wrong in content is told in its own outcome; only a
 * list of the wrong shape or size is refused whole.
 */
export const ImportSchema = z.object({
  rows: z
    .array(
      z.object({
        cedula: z.string('Falta la cédula.').max(MAX_IMPORT_FIELD),
        name: z.string('Falta el nombre.').max(MAX_IMPORT_FIELD),
        company: z.string('Falta la empresa.').max(MAX_IMPORT_FIELD),
        role: z.string('Falta el cargo.').max(MAX_IMPORT_FIELD),
        projectId: z.string().max(MAX_IMPORT_FIELD).optional(),
        email: z.string().max(MAX_IMPORT_FIELD).optional(),
      }),
    )
    .min(1, 'El listado está vacío.')
    .max(MAX_IMPORT_ROWS, `El listado tiene más de ${MAX_IMPORT_ROWS} filas.`),
})
