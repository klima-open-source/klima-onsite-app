/**
 * @jest-environment node
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import * as Keychain from 'react-native-keychain';
import TestRenderer, { act } from 'react-test-renderer';
import { UserRole } from '~/types/user';
import { OnsiteStorageKey } from '../../../src/onsite/auth/profile-cache';
import { SessionStatus } from '../../../src/onsite/auth/auth-service';
import {
  SessionProvider,
  useSession,
} from '../../../src/onsite/auth/SessionProvider';
import { SESSION_KEYCHAIN_SERVICE } from '../../../src/onsite/auth/session-store';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mocked = Keychain as unknown as { __reset(): void };

const PROFILE = {
  user: {
    id: 'u1',
    email: 'ana@example.com',
    name: 'Ana',
    role: UserRole.RESIDENT,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
  client: { reportScreen: true, minVersion: null },
  savedAt: '2026-11-30T12:00:00.000Z',
};

function Probe({ seen }: { seen: string[] }) {
  const session = useSession();
  seen.push(`${session.status}:${session.profile?.user.name ?? '-'}`);
  return null;
}

async function mount(seen: string[]) {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <SessionProvider>
        <Probe seen={seen} />
      </SessionProvider>,
    );
  });
  return renderer;
}

beforeEach(async () => {
  mocked.__reset();
  await AsyncStorage.clear();
});

describe('SessionProvider', () => {
  it('children see the restored status', async () => {
    await Keychain.setGenericPassword(
      'session',
      JSON.stringify({ accessToken: 'a', refreshToken: 'r' }),
      { service: SESSION_KEYCHAIN_SERVICE },
    );
    await AsyncStorage.setItem(OnsiteStorageKey.INSTALLED, '1');
    await AsyncStorage.setItem(
      OnsiteStorageKey.PROFILE,
      JSON.stringify(PROFILE),
    );
    const seen: string[] = [];

    await mount(seen);

    expect(seen).toEqual([`${SessionStatus.SIGNED_IN}:Ana`]);
  });

  it('children never see a status before the session is restored', async () => {
    const seen: string[] = [];

    await mount(seen);

    expect(seen).toEqual([`${SessionStatus.SIGNED_OUT}:-`]);
  });

  it('a Keychain item left by a previous install is not a session', async () => {
    await Keychain.setGenericPassword(
      'session',
      JSON.stringify({ accessToken: 'a', refreshToken: 'r' }),
      { service: SESSION_KEYCHAIN_SERVICE },
    );
    const seen: string[] = [];

    await mount(seen);

    expect(seen).toEqual([`${SessionStatus.SIGNED_OUT}:-`]);
    expect(
      await Keychain.getGenericPassword({ service: SESSION_KEYCHAIN_SERVICE }),
    ).toBe(false);
  });
});
