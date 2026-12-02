/**
 * Where a cédula is seen, and the only place. It arrives as the person typed it, leaves as a digest of its digits
 * and the last four of them, and is never written down: not in the database, not in a log, not in an error.
 *
 * The digest is `HMAC-SHA256(pepper, digits)` in hex. The pepper is a server secret (`NUXT_CEDULA_PEPPER`), so the
 * digest of a cédula cannot be worked out from the cédula alone, and a dump of the database cannot be tried against
 * the few hundred million numbers a cédula can be. Lost, every person claims again.
 */
import type { H3Event } from 'h3'
import { createHmac } from 'node:crypto'
import { logger } from '~/core/logger'
import { apiError } from '~~/server/utils/api-error'

/** Shorter than this a pepper is a password, not a secret: the route refuses to work with it. */
const MIN_CEDULA_PEPPER_LENGTH = 32

const MIN_CEDULA_DIGITS = 5
const MAX_CEDULA_DIGITS = 12
const LAST_DIGITS_SHOWN = 4

/** What people type between the groups of a cédula: `52.123.456`, `52 123 456`, `52-123-456`. */
const SEPARATORS = /[\s.-]/g
const DIGITS = new RegExp(`^\\d{${MIN_CEDULA_DIGITS},${MAX_CEDULA_DIGITS}}$`)

const MESSAGE_INVALID = 'La cédula no es válida.'
const MESSAGE_NOT_READY = 'El servidor no está listo para recibir solicitudes. Intenta más tarde.'

/**
 * The pepper, or a refusal. A route that cannot hash must not guess: a missing or short pepper is the server's
 * to fix (a 500 with a clear log, naming the variable and never its value), not the phone's to retry around.
 */
function pepperOf(event: H3Event): string {
  const pepper: unknown = useRuntimeConfig(event).cedulaPepper
  if (typeof pepper === 'string' && pepper.length >= MIN_CEDULA_PEPPER_LENGTH) return pepper

  logger.error(
    'cedula',
    new Error(
      `NUXT_CEDULA_PEPPER is missing or shorter than ${MIN_CEDULA_PEPPER_LENGTH} characters.`,
    ),
  )
  throw apiError('SERVER_ERROR', MESSAGE_NOT_READY)
}

/**
 * The digest of a cédula and its last four digits. The digits are exactly what was typed without its separators
 * (a leading zero is kept: no rule of ours says a cédula has none); five to twelve of them, or a 400 that names
 * none of what was sent.
 */
export function cedulaDigest(event: H3Event, typed: string): { digest: string; last4: string } {
  const pepper = pepperOf(event)
  const digits = typed.replace(SEPARATORS, '')
  if (!DIGITS.test(digits)) throw apiError('BAD_REQUEST', MESSAGE_INVALID)

  return {
    digest: createHmac('sha256', pepper).update(digits).digest('hex'),
    last4: digits.slice(-LAST_DIGITS_SHOWN),
  }
}
