/**
 * The phone's side of a PIN: what a field takes (digits, no more than the longest PIN). What a PIN IS — 4 to 8
 * digits, and not an easy one — is `~/features/auth/pin`, the same module the server checks with, so the phone
 * and the server never disagree.
 */
export const MAX_PIN_DIGITS = 8;

/** What a field keeps of what was typed or pasted: digits only, at most `max`. */
export function digitsOf(typed: string, max: number): string {
  return typed.replace(/[^0-9]/g, '').slice(0, max);
}
