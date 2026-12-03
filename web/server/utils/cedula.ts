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
import { normalizeCedula } from '~/features/auth/cedula'
import { isEasyPin } from '~/features/auth/pin'
import { apiError } from '~~/server/utils/api-error'

/** Shorter than this a pepper is a password, not a secret: the route refuses to work with it. */
const MIN_CEDULA_PEPPER_LENGTH = 32

const LAST_DIGITS_SHOWN = 4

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
 * The digest of a cédula and its last four digits. The digits are what `normalizeCedula` says (the one rule, shared
 * with the phone); anything that is no cédula is a 400 that names none of what was sent.
 */
export function cedulaDigest(event: H3Event, typed: string): { digest: string; last4: string } {
  const pepper = pepperOf(event)
  const digits = normalizeCedula(typed)
  if (digits === null) throw apiError('BAD_REQUEST', MESSAGE_INVALID)

  return {
    digest: createHmac('sha256', pepper).update(digits).digest('hex'),
    last4: digits.slice(-LAST_DIGITS_SHOWN),
  }
}

const MESSAGE_EASY_PIN = 'Elige un PIN menos fácil de adivinar.'

/**
 * Refuses a PIN that is easy to guess, with the person's own cédula at hand (the first and the last four digits are
 * what people reach for; the database only has the digest, so only here can they be checked). The message names no
 * digit of what was sent. A cédula that is no cédula says nothing here: `cedulaDigest` refuses it.
 */
export function refuseEasyPin(typedCedula: string, pin: string): void {
  if (isEasyPin(pin, normalizeCedula(typedCedula) ?? undefined)) {
    throw apiError('BAD_REQUEST', MESSAGE_EASY_PIN)
  }
}

/**
 * The digest of a cédula typed in a list, or null when what was typed is no cédula — for the bulk import, where one
 * bad row is an outcome and not a refusal of the batch. The pepper is still required (a server without one answers
 * 500 before anything is read).
 */
export function tryCedulaDigest(
  event: H3Event,
  typed: string,
): { digest: string; last4: string } | null {
  const pepper = pepperOf(event)
  const digits = normalizeCedula(typed)
  if (digits === null) return null
  return {
    digest: createHmac('sha256', pepper).update(digits).digest('hex'),
    last4: digits.slice(-LAST_DIGITS_SHOWN),
  }
}

/** What a secret is the digest OF: the one-time key a person is handed, or the PIN she chooses. */
export enum SecretKind {
  KEY = 'key',
  PIN = 'pin',
}

/**
 * What reaches the database in place of a key or a PIN: `HMAC-SHA256(pepper, kind:secret)` in hex. The database bcrypts
 * that, so a copy of it cannot be brute-forced without the pepper, and a caller who goes around this server cannot
 * even try a PIN — he cannot compute a valid input. The same key or PIN always gives the same digest (the person's own
 * salt in the stored hash does the rest), which is what lets the server make it for the database to compare.
 */
export function credentialMac(event: H3Event, kind: SecretKind, secret: string): string {
  return createHmac('sha256', pepperOf(event)).update(`${kind}:${secret}`).digest('hex')
}
