/**
 * @jest-environment node
 */
import * as Keychain from 'react-native-keychain';
import type { KeyValueStore } from '../../../src/onsite/auth/profile-cache';
import {
  forgetSessionAfterReinstall,
  OnsiteStorageKey,
} from '../../../src/onsite/auth/profile-cache';
import type { TokenVault } from '../../../src/onsite/auth/session-store';
import {
  createKeychainVault,
  SESSION_KEYCHAIN_SERVICE,
} from '../../../src/onsite/auth/session-store';

const mocked = Keychain as unknown as {
  __reset(): void;
  __slot(service: string): { password: string; options: unknown } | undefined;
};

function memoryStorage(initial: Record<string, string> = {}): KeyValueStore & {
  items: Record<string, string>;
} {
  const items = { ...initial };
  return {
    items,
    getItem: async key => items[key] ?? null,
    setItem: async (key, value) => {
      items[key] = value;
    },
    removeItem: async key => {
      delete items[key];
    },
  };
}

beforeEach(() => mocked.__reset());

describe('session store', () => {
  it('writes and reads both tokens under one service', async () => {
    const vault = createKeychainVault();
    const tokens = { accessToken: 'access-1', refreshToken: 'refresh-1' };

    await vault.write(tokens);

    expect(SESSION_KEYCHAIN_SERVICE).toBe('klima-onsite.session');
    expect(await vault.read()).toEqual(tokens);
    expect(Keychain.setGenericPassword).toHaveBeenCalledTimes(1);
    expect(mocked.__slot(SESSION_KEYCHAIN_SERVICE)?.options).toEqual({
      service: SESSION_KEYCHAIN_SERVICE,
      accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  });

  it('reads nothing when empty and after clear', async () => {
    const vault = createKeychainVault();
    expect(await vault.read()).toBeNull();

    await vault.write({ accessToken: 'a', refreshToken: 'r' });
    await vault.clear();

    expect(await vault.read()).toBeNull();
  });

  it('a damaged value reads as no session, without echoing it', async () => {
    const vault = createKeychainVault();
    for (const damaged of ['not json', '{"accessToken":1}', 'null', '[]']) {
      await Keychain.setGenericPassword('session', damaged, {
        service: SESSION_KEYCHAIN_SERVICE,
      });
      await expect(vault.read()).resolves.toBeNull();
    }
  });

  it('after a reinstall the vault is wiped before it is read', async () => {
    const order: string[] = [];
    const vault: TokenVault = {
      read: async () => {
        order.push('read');
        return null;
      },
      write: async () => {},
      clear: async () => {
        order.push('clear');
      },
    };
    const storage = memoryStorage();

    await forgetSessionAfterReinstall(vault, storage);
    await vault.read();

    expect(order).toEqual(['clear', 'read']);
    expect(storage.items[OnsiteStorageKey.INSTALLED]).toBeDefined();
  });

  it('with the install mark the vault is left alone', async () => {
    const vault = createKeychainVault();
    await vault.write({ accessToken: 'a', refreshToken: 'r' });
    const storage = memoryStorage({ [OnsiteStorageKey.INSTALLED]: '1' });

    await forgetSessionAfterReinstall(vault, storage);

    expect(await vault.read()).toEqual({ accessToken: 'a', refreshToken: 'r' });
  });

  it('a surviving Keychain item is gone after a reinstall, and stays gone', async () => {
    const vault = createKeychainVault();
    await vault.write({ accessToken: 'old', refreshToken: 'old' });
    const storage = memoryStorage(); // a fresh install: AsyncStorage is empty

    await forgetSessionAfterReinstall(vault, storage);
    expect(await vault.read()).toBeNull();

    await vault.write({ accessToken: 'new', refreshToken: 'new' });
    await forgetSessionAfterReinstall(vault, storage); // the next launch
    expect(await vault.read()).toEqual({
      accessToken: 'new',
      refreshToken: 'new',
    });
  });
});
