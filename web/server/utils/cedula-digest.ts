/**
 * The digest of a cédula, with no framework in sight: `HMAC-SHA256(pepper, digits)` in hex, and the last four digits.
 * The routes (`cedula.ts`) and the owner's staff loader (`scripts/load-people.ts`) both make it here, so a person
 * registered by the one is found by the other. The digits are what `normalizeCedula` says — the one rule, shared with the
 * phone. Nothing here logs, throws a message with what was typed, or keeps it.
 */
import { createHmac } from 'node:crypto'
import { normalizeCedula } from '~/features/auth/cedula'

/** Shorter than this a pepper is a password, not a secret: nothing works with it. */
export const MIN_CEDULA_PEPPER_LENGTH = 32

const LAST_DIGITS_SHOWN = 4

/** The digest and last four of a cédula as typed, or null when what was typed is no cédula. */
export function digestOfCedula(
  pepper: string,
  typed: string,
): { digest: string; last4: string } | null {
  const digits = normalizeCedula(typed)
  if (digits === null) return null
  return {
    digest: createHmac('sha256', pepper).update(digits).digest('hex'),
    last4: digits.slice(-LAST_DIGITS_SHOWN),
  }
}

/** What the canary row holds: the HMAC of a fixed, public string under the pepper (see `access_check_pepper`). */
export function pepperCanary(pepper: string): string {
  return createHmac('sha256', pepper).update('klima-onsite:pepper-canary:v1').digest('hex')
}
