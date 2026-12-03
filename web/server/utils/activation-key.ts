/**
 * The one-time key a person is handed in person to activate her account. The server makes it, shows it once to the one
 * who registers her and keeps no copy: the database holds only the bcrypt hash of its digest (`credentialMac`).
 */
import { randomBytes } from 'node:crypto'

/** 32 characters that cannot be mistaken (no 0, O, 1 or I): 32 divides 256, so every one is equally likely. */
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const KEY_LENGTH = 8

export function newActivationKey(): string {
  return Array.from(randomBytes(KEY_LENGTH), (byte) => ALPHABET[byte % ALPHABET.length]).join('')
}

/** A key as the person typed it: upper case, with no spaces or hyphens (its alphabet has none). */
export function normaliseKey(typed: string): string {
  return typed.toUpperCase().replace(/[\s-]/g, '')
}
