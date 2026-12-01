/**
 * The decision as it travels from the app to the server. One schema for both
 * sides. It carries no hash, no name and no person: the server computes the
 * text's hash itself and the database takes who decided from the session.
 */
import { z } from 'zod'
import { ClientPlatform } from '~/features/terms/types'

export const TermsDecisionSchema = z.object({
  /** Minted by the phone, so that sending the same decision again saves nothing twice. */
  id: z.guid('Identificador inválido.'),
  version: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Versión inválida.'),
  accepted: z.boolean('Falta la decisión.'),
  platform: z.enum(ClientPlatform, 'Plataforma inválida.'),
  appVersion: z.string().min(1, 'Falta la versión de la app.').max(40),
  clientDecidedAt: z.iso.datetime({ offset: true, message: 'Hora inválida.' }),
})
