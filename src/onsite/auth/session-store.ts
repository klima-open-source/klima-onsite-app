import * as Keychain from 'react-native-keychain';
import type { NativeSessionTokens } from '~/features/auth/types';

export type StoredTokens = NativeSessionTokens;

export interface TokenVault {
  read(): Promise<StoredTokens | null>;
  write(tokens: StoredTokens): Promise<void>;
  clear(): Promise<void>;
}

export const SESSION_KEYCHAIN_SERVICE = 'klima-onsite.session';

/** The Keychain item holds one secret; its account name carries no information. */
const KEYCHAIN_ACCOUNT = 'session';

function parseTokens(raw: string): StoredTokens | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { accessToken, refreshToken } = value as Record<string, unknown>;
  if (typeof accessToken !== 'string' || typeof refreshToken !== 'string') {
    return null;
  }
  if (accessToken === '' || refreshToken === '') return null;
  return { accessToken, refreshToken };
}

/**
 * Both tokens, as one JSON secret under one service. iOS:
 * AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY (a background task may renew with the
 * screen locked; never in backups). Android: encrypted with a Keystore key.
 * A damaged item reads as "no session", never as an error carrying its text.
 */
export function createKeychainVault(): TokenVault {
  const slot = { service: SESSION_KEYCHAIN_SERVICE };
  return {
    async read() {
      const found = await Keychain.getGenericPassword(slot);
      return found ? parseTokens(found.password) : null;
    },
    async write(tokens) {
      await Keychain.setGenericPassword(
        KEYCHAIN_ACCOUNT,
        JSON.stringify({
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
        }),
        {
          ...slot,
          accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
        },
      );
    },
    async clear() {
      await Keychain.resetGenericPassword(slot);
    },
  };
}
