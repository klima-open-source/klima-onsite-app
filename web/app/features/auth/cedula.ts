/**
 * What a cédula is, in one function: the phone prefills the claim with it and the server hashes what it returns,
 * so both read a number the same way. Only the digest of the result is ever stored, which makes this rule
 * irreversible once a real claim exists: change it and every digest stops matching, as if the pepper were lost.
 *
 * The rule: hyphens are dropped; dots, commas, spaces and apostrophes are accepted only as GROUPING separators (a first
 * group of one to three digits, then groups of exactly three, with the same separator every time), so a decimal tail (`,00`, `.0`) or anything else is no
 * cédula — never silently cut or joined; the leading zeros are dropped (no cédula of a citizen, a minor or a foreigner starts with one, so two different people cannot merge);
 * what is left must be five to twelve digits, the ASCII ones. Anything with a letter is no cédula: an alphanumeric
 * passport cannot claim in this version.
 */

const MIN_CEDULA_DIGITS = 5
const MAX_CEDULA_DIGITS = 12

/** `\s` takes the no-break space and the newline a paste brings along. */
const HYPHENS_AND_EDGES = /-/g
/** A first group of one to three digits, then groups of exactly three, split by a dot, a comma, a space or an apostrophe. */
const GROUPED = /^[0-9]{1,3}(?:[\s.,'’][0-9]{3})+$/
const PLAIN = /^[0-9]+$/
const LEADING_ZEROS = /^0+/
const DIGITS = new RegExp(`^[0-9]{${MIN_CEDULA_DIGITS},${MAX_CEDULA_DIGITS}}$`)

/** The digits of a cédula as typed, or null when it is not one. */
export function normalizeCedula(typed: string): string | null {
  const text = typed.replace(HYPHENS_AND_EDGES, '').trim()
  // Separators mean thousands and nothing else: «1065834187,00» is a spreadsheet's decimal, never a cédula of twelve digits.
  if (!PLAIN.test(text) && !GROUPED.test(text)) return null
  // And one kind of separator all the way: «1.065,834.187» mixes a thousands dot with a decimal comma, and says nothing sure.
  const kinds = new Set((text.match(/[\s.,'’]/g) ?? []).map((separator) => (/\s/.test(separator) ? ' ' : separator)))
  if (kinds.size > 1) return null
  const digits = text.replace(/\D/g, '').replace(LEADING_ZEROS, '')
  return DIGITS.test(digits) ? digits : null
}
