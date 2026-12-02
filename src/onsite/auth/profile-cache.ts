import type { NativeClientConfig } from '~/features/auth/types';
import type { User } from '~/types/user';
import type { TokenVault } from './session-store';

export enum OnsiteStorageKey {
  PROFILE = 'klima-onsite:profile',
  INSTALLED = 'klima-onsite:installed',
  /** Written first by a sign-out and removed by the next sign-in once its tokens are saved: it survives a failed clear. */
  SIGNED_OUT = 'klima-onsite:signed-out',
  /** The Bogotá day the update sheet was last shown: it shows at most once a day. */
  UPDATE_SHEET_DAY = 'klima-onsite:update-sheet-day',
  /** The signed-in person's one project, with whose it is: the reporter's home opens with it without signal. */
  MY_PROJECT = 'klima-onsite:my-project',
  /** The moment (epoch ms) before which the phone's own account is not asked for again: the server's own wait. Not personal. */
  DEVICE_RETRY_AT = 'klima-onsite:device-retry-at',
  /** The person closed the invitation to activate an account on Inicio. Not personal. */
  ACCOUNT_INVITE_DISMISSED = 'klima-onsite:account-invite-dismissed',
}

/** Not a secret: who signed in and what the server told the app, kept to open and record without signal. */
export interface CachedProfile {
  user: User;
  client: NativeClientConfig;
  savedAt: string;
  /**
   * Only for the phone's own account: the persona id (as the attendance module numbers its profiles; never the
   * cédula) of the profile that sent the claim. Klima opens only for that profile. It is cleared with the profile.
   */
  claimantPersonaId?: number;
}

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface ProfileCache {
  read(): Promise<CachedProfile | null>;
  write(profile: CachedProfile): Promise<void>;
  clear(): Promise<void>;
}

function isCachedProfile(value: unknown): value is CachedProfile {
  if (typeof value !== 'object' || value === null) return false;
  const { user, client, savedAt } = value as Record<string, unknown>;
  return (
    typeof user === 'object' &&
    user !== null &&
    typeof (user as Record<string, unknown>).id === 'string' &&
    typeof client === 'object' &&
    client !== null &&
    typeof savedAt === 'string'
  );
}

export function createProfileCache(storage: KeyValueStore): ProfileCache {
  return {
    async read() {
      const raw = await storage.getItem(OnsiteStorageKey.PROFILE);
      if (raw === null) return null;
      try {
        const value: unknown = JSON.parse(raw);
        return isCachedProfile(value) ? value : null;
      } catch {
        return null;
      }
    },
    async write(profile) {
      await storage.setItem(OnsiteStorageKey.PROFILE, JSON.stringify(profile));
    },
    async clear() {
      await storage.removeItem(OnsiteStorageKey.PROFILE);
    },
  };
}

/**
 * iOS keeps the keychain across a reinstall: with no install mark, the vault is
 * wiped before it is read. The vault is cleared first and the mark written
 * after, so a crash in between wipes again instead of trusting a stale item.
 */
export async function forgetSessionAfterReinstall(
  vault: TokenVault,
  storage: KeyValueStore,
): Promise<void> {
  if ((await storage.getItem(OnsiteStorageKey.INSTALLED)) !== null) return;
  await vault.clear();
  await storage.setItem(OnsiteStorageKey.INSTALLED, '1');
}
