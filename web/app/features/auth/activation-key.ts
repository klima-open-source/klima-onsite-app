/**
 * What the temporary key is, in one place: the server makes it, the web shows it and the phone takes it. Eight digits
 * — a number pad has no letters, and the person types it from a sheet or a voice — shown in two groups of four
 * (`1234 5678`). What is typed is read as digits only: spaces, hyphens and anything else a person adds between
 * the groups are ignored. 10^8 combinations, bound by the lockout on the server (thirty failures close the key) and
 * by its seven days.
 */

export const ACTIVATION_KEY_DIGITS = 8
export const ACTIVATION_KEY_GROUP = 4

/** The key as the person types it into a field: only digits, never more than a key has. */
export function activationKeyDigitsOf(typed: string): string {
  return typed.replace(/[^0-9]/g, '').slice(0, ACTIVATION_KEY_DIGITS)
}

/** The digits of a key as typed (spaces, hyphens and the like ignored), or null when it is not a whole key. */
export function normalizeActivationKey(typed: string): string | null {
  const digits = typed.replace(/[\s-]/g, '')
  return new RegExp(`^[0-9]{${ACTIVATION_KEY_DIGITS}}$`).test(digits) ? digits : null
}

/** The key as it is shown and read aloud: two groups of four. A partial key is grouped as far as it goes. */
export function formatActivationKey(digits: string): string {
  const head = digits.slice(0, ACTIVATION_KEY_GROUP)
  const tail = digits.slice(ACTIVATION_KEY_GROUP)
  return tail === '' ? head : `${head} ${tail}`
}
