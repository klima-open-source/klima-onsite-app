/**
 * The one-time key a person is handed in person to activate her account. The server makes it, shows it once to the one
 * who registers her and keeps no copy: the database holds only the bcrypt hash of its digest (`credentialMac`). The
 * format (eight digits) is the shared one: `~/features/auth/activation-key`.
 */
import { randomInt } from 'node:crypto'
import { ACTIVATION_KEY_DIGITS } from '~/features/auth/activation-key'

/** Eight digits, each uniformly from 0 to 9: `randomInt` draws from the system's CSPRNG without modulo bias. */
export function newActivationKey(): string {
  return Array.from({ length: ACTIVATION_KEY_DIGITS }, () => String(randomInt(10))).join('')
}
