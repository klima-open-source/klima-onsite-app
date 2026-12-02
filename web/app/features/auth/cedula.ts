/**
 * What a cédula is, in one function: the phone prefills the claim with it and the server hashes what it returns,
 * so both read a number the same way. Only the digest of the result is ever stored, which makes this rule
 * irreversible once a real claim exists: change it and every digest stops matching, as if the pepper were lost.
 *
 * The rule: the separators people type (spaces, dots, commas, hyphens, apostrophes) are dropped; so are the leading
 * zeros (no cédula of a citizen, a minor or a foreigner starts with one, so two different people cannot merge);
 * what is left must be five to twelve digits, the ASCII ones. Anything with a letter is no cédula: an alphanumeric
 * passport cannot claim in this version.
 */

const MIN_CEDULA_DIGITS = 5
const MAX_CEDULA_DIGITS = 12

/** `\s` takes the no-break space and the newline a paste brings along. */
const SEPARATORS = /[\s.,'’-]/g
const LEADING_ZEROS = /^0+/
const DIGITS = new RegExp(`^[0-9]{${MIN_CEDULA_DIGITS},${MAX_CEDULA_DIGITS}}$`)

/** The digits of a cédula as typed, or null when it is not one. */
export function normalizeCedula(typed: string): string | null {
  const digits = typed.replace(SEPARATORS, '').replace(LEADING_ZEROS, '')
  return DIGITS.test(digits) ? digits : null
}
