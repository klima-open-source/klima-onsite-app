/**
 * A notice as it travels from the office's browser to the server. One schema
 * for both: the form checks it before sending, the endpoint again before
 * anything reaches the database.
 */
import { z } from 'zod'
import { NOTICE_MAX_LENGTH, OFFICE_REPORT_MAX_LENGTH } from '~/features/notices/notices'
import { NoticeKind } from '~/features/notices/types'

/** Every active project is a few hundred at most; this is a guard, not a limit anyone meets. */
const MAX_PROJECTS = 500

export const NewNoticeSchema = z
  .object({
    /**
     * Chosen by the sender's screen, once per notice: the same notice sent
     * twice — a double tap, a retry after a lost answer — is saved once. One
     * way of writing it, the database's, so the audio's name matches it.
     */
    id: z.guid('Aviso inválido.').transform((id) => id.toLowerCase()),
    kind: z.enum(NoticeKind, 'Tipo de aviso inválido.'),
    body: z
      .string('Escribe el aviso.')
      .trim()
      .max(
        OFFICE_REPORT_MAX_LENGTH,
        `El reporte puede tener hasta ${OFFICE_REPORT_MAX_LENGTH} caracteres.`,
      ),
    /** Null is «Todos»: every person on an active project that is not a test. Avisos only. */
    projectIds: z
      .array(z.guid('Proyecto inválido.'), 'Elige al menos un proyecto.')
      .min(1, 'Elige al menos un proyecto.')
      .max(MAX_PROJECTS)
      .nullable(),
    /** An audio goes with it: the server writes its text from it. Office reports only. */
    hasAudio: z.boolean(),
  })
  .superRefine((notice, context) => {
    const refuse = (message: string) => context.addIssue({ code: 'custom', message })

    if (notice.kind === NoticeKind.NOTICE) {
      if (notice.hasAudio) refuse('Un aviso va por escrito.')
      if (notice.body.length === 0) refuse('Escribe el aviso.')
      if (notice.body.length > NOTICE_MAX_LENGTH) {
        refuse(`El aviso puede tener hasta ${NOTICE_MAX_LENGTH} caracteres.`)
      }
      return
    }

    if (notice.projectIds === null) refuse('Elige al menos una obra.')
    if (notice.body.length === 0 && !notice.hasAudio) refuse('Graba un audio o escribe el reporte.')
  })

export type NewNotice = z.infer<typeof NewNoticeSchema>
