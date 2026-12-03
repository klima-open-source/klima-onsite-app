/**
 * Fails closed when this server's pepper is not the one the people were registered with. The database keeps a canary
 * (the HMAC of a public string under the pepper); the first use writes it and every later one checks it. A wrong pepper
 * would make every digest miss everybody — nobody could enter, and a registration would make a stranger of the person —
 * so the routes that hash say so as an operational error, naming no pepper, instead of carrying on.
 */
import type { H3Event } from 'h3'
import { logger } from '~/core/logger'
import { apiError } from '~~/server/utils/api-error'
import { checkPepper } from '~~/server/utils/access-repository'
import { pepperCanaryOf } from '~~/server/utils/cedula'

export const MESSAGE_PEPPER_MISMATCH =
  'El servidor no está bien configurado: su clave secreta no es la de esta base. Avisa a quien lo administra.'

/** The canary this process has already seen the database agree with: asking again changes nothing until the pepper does. */
let agreed: string | null = null

export async function requirePepperCanary(event: H3Event): Promise<void> {
  const canary = pepperCanaryOf(event)
  if (agreed === canary) return
  const verdict = await checkPepper(event, canary)
  if (verdict === 'sin_canario') {
    // Nobody who may write it has used the pepper yet: a resident or a phone must not carry on unchecked.
    logger.error(
      'cedula',
      new Error('The pepper canary does not exist yet: an administrator (or the loader) must write it before the way in opens.'),
    )
    throw apiError('SERVER_ERROR', MESSAGE_PEPPER_MISMATCH)
  }
  if (verdict === 'mismatch') {
    logger.error(
      'cedula',
      new Error('NUXT_CEDULA_PEPPER is not the pepper this database was registered with (the canary does not match).'),
    )
    throw apiError('SERVER_ERROR', MESSAGE_PEPPER_MISMATCH)
  }
  agreed = canary
}
