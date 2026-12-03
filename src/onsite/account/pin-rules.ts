/**
 * What a PIN is, as far as the phone checks it before asking: 4 to 8 digits,
 * written twice. Whether it is too easy to guess is the server's to say (it
 * answers with its own typed message); the phone does not mirror a blocklist
 * the server does not share.
 */
export const MIN_PIN_DIGITS = 4;
export const MAX_PIN_DIGITS = 8;

const DIGITS_ONLY = /^[0-9]+$/;

/** What a field keeps of what was typed or pasted: digits only, at most the longest PIN. */
export function digitsOf(typed: string, max: number): string {
  return typed.replace(/[^0-9]/g, '').slice(0, max);
}

export function isPinFormat(pin: string): boolean {
  return (
    DIGITS_ONLY.test(pin) &&
    pin.length >= MIN_PIN_DIGITS &&
    pin.length <= MAX_PIN_DIGITS
  );
}
