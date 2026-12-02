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

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mocked = Keychain as unknown as {
  __reset(): void;
  __failAlways(method: string): void;
};

function jwtFor(sub: string): string {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256' })}.${encode({
    sub,
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}.sig`;
}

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
  const { state } = useSession();
  seen.push(`${state.status}:${state.profile?.user.name ?? '-'}`);
  return null;
}

function ProvisionalProbe({ seen }: { seen: string[] }) {
  const { state, provisional } = useSession();
  seen.push(`${state.status}:${provisional ? 'provisional' : 'service'}`);
  return null;
}

const restores: Array<() => void> = [];

/** The given keys (by default the install mark and the signed-out marker) never answer. */
function hangMarkers(
  keys: string[] = [OnsiteStorageKey.INSTALLED, OnsiteStorageKey.SIGNED_OUT],
) {
  const getItem = AsyncStorage.getItem as unknown as jest.Mock;
  const original = getItem.getMockImplementation();
  restores.push(() => getItem.mockImplementation(original));
  getItem.mockImplementation(async (key: string) =>
    keys.includes(key)
      ? new Promise(() => {})
      : (await AsyncStorage.multiGet([key]))[0][1],
  );
}

const mounted: TestRenderer.ReactTestRenderer[] = [];

async function mount(seen: string[]) {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <SessionProvider>
        <Probe seen={seen} />
      </SessionProvider>,
    );
  });
  mounted.push(renderer);
  return renderer;
}

async function seedSession(sub = 'u1') {
  await Keychain.setGenericPassword(
    'session',
    JSON.stringify({ accessToken: jwtFor(sub), refreshToken: 'r' }),
    { service: SESSION_KEYCHAIN_SERVICE },
  );
}

afterEach(async () => {
  await act(async () => {
    mounted.splice(0).forEach(renderer => renderer.unmount());
  });
  restores.splice(0).forEach(restore => restore());
});

beforeEach(async () => {
  mocked.__reset();
  await AsyncStorage.clear();
});

describe('SessionProvider', () => {
  it('children see the restored status', async () => {
    await seedSession();
    await AsyncStorage.setItem(OnsiteStorageKey.INSTALLED, '1');
    await AsyncStorage.setItem(
      OnsiteStorageKey.PROFILE,
      JSON.stringify(PROFILE),
    );
    const seen: string[] = [];

    await mount(seen);

    expect(seen).toEqual([`${SessionStatus.SIGNED_IN}:Ana`]);
  });

  it('with nothing stored the children see signed out, once, and nothing before', async () => {
    const seen: string[] = [];

    await mount(seen);

    expect(seen).toEqual([`${SessionStatus.SIGNED_OUT}:-`]);
  });

  it('a Keychain item left by a previous install is not a session', async () => {
    await seedSession();
    const seen: string[] = [];

    await mount(seen);

    expect(seen).toEqual([`${SessionStatus.SIGNED_OUT}:-`]);
    expect(
      await Keychain.getGenericPassword({ service: SESSION_KEYCHAIN_SERVICE }),
    ).toBe(false);
  });

  it('a Keychain that always throws, with nothing cached, opens signed out on every cold start', async () => {
    await AsyncStorage.setItem(OnsiteStorageKey.INSTALLED, '1');
    mocked.__failAlways('getGenericPassword');

    for (let start = 0; start < 2; start += 1) {
      const seen: string[] = [];
      await mount(seen);
      expect(seen).toEqual([`${SessionStatus.SIGNED_OUT}:-`]);
      await act(async () => {
        mounted.splice(0).forEach(renderer => renderer.unmount());
      });
    }
  });

  it('a restore slower than the deadline still renders children at the deadline, and then agrees with the service', async () => {
    jest.useFakeTimers();
    try {
      await seedSession();
      await AsyncStorage.setItem(OnsiteStorageKey.INSTALLED, '1');
      await AsyncStorage.setItem(
        OnsiteStorageKey.PROFILE,
        JSON.stringify(PROFILE),
      );
      // The install mark takes 2.5 s and then the Keychain never answers (3 s
      // more): the service needs 5.5 s, so the deadline's fallback shows first.
      const getItem = AsyncStorage.getItem as unknown as jest.Mock;
      const original = getItem.getMockImplementation();
      restores.push(() => getItem.mockImplementation(original));
      getItem.mockImplementation(async (key: string) => {
        if (key === OnsiteStorageKey.INSTALLED) {
          await new Promise(resolve => setTimeout(resolve, 2_500));
        }
        return (await AsyncStorage.multiGet([key]))[0][1];
      });
      (
        Keychain.getGenericPassword as unknown as jest.Mock
      ).mockImplementationOnce(() => new Promise(() => {}));
      const seen: string[] = [];

      await mount(seen);
      expect(seen).toEqual([]); // still waiting, nothing rendered

      await act(async () => {
        await jest.advanceTimersByTimeAsync(3_000);
      });
      expect(seen).toEqual([`${SessionStatus.SIGNED_IN}:Ana`]); // the deadline's fallback

      await act(async () => {
        await jest.advanceTimersByTimeAsync(10_000);
      });
      expect(seen.at(-1)).toBe(`${SessionStatus.SIGNED_IN}:Ana`); // the service's own answer
    } finally {
      jest.useRealTimers();
    }
  });

  it('the state shown at the deadline is provisional until the service gives its own', async () => {
    jest.useFakeTimers();
    try {
      await seedSession();
      await AsyncStorage.setItem(OnsiteStorageKey.INSTALLED, '1');
      await AsyncStorage.setItem(
        OnsiteStorageKey.PROFILE,
        JSON.stringify(PROFILE),
      );
      // As above: the service needs 5.5 s, so the deadline's fallback shows first.
      const getItem = AsyncStorage.getItem as unknown as jest.Mock;
      const original = getItem.getMockImplementation();
      restores.push(() => getItem.mockImplementation(original));
      getItem.mockImplementation(async (key: string) => {
        if (key === OnsiteStorageKey.INSTALLED) {
          await new Promise(resolve => setTimeout(resolve, 2_500));
        }
        return (await AsyncStorage.multiGet([key]))[0][1];
      });
      (
        Keychain.getGenericPassword as unknown as jest.Mock
      ).mockImplementationOnce(() => new Promise(() => {}));
      const seen: string[] = [];
      let renderer!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = TestRenderer.create(
          <SessionProvider>
            <ProvisionalProbe seen={seen} />
          </SessionProvider>,
        );
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(3_000);
      });
      expect(seen.at(-1)).toBe(`${SessionStatus.SIGNED_IN}:provisional`);

      await act(async () => {
        await jest.advanceTimersByTimeAsync(10_000);
      });
      expect(seen.at(-1)).toBe(`${SessionStatus.SIGNED_IN}:service`);
      await act(async () => {
        renderer.unmount();
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('a restore that cannot settle with nothing cached opens signed out at the deadline', async () => {
    jest.useFakeTimers();
    try {
      await AsyncStorage.setItem(OnsiteStorageKey.INSTALLED, '1');
      hangMarkers();
      const seen: string[] = [];

      await mount(seen);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(3_000);
      });

      expect(seen).toEqual([`${SessionStatus.SIGNED_OUT}:-`]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('at the deadline a signed-out marker beats the cached profile', async () => {
    jest.useFakeTimers();
    try {
      await seedSession();
      await AsyncStorage.setItem(OnsiteStorageKey.INSTALLED, '1');
      await AsyncStorage.setItem(OnsiteStorageKey.SIGNED_OUT, '1');
      await AsyncStorage.setItem(
        OnsiteStorageKey.PROFILE,
        JSON.stringify(PROFILE),
      );
      // Both marks take 2.9 s: the marker is known just before the deadline,
      // when the service (5.8 s in all) has not answered yet.
      const getItem = AsyncStorage.getItem as unknown as jest.Mock;
      const original = getItem.getMockImplementation();
      restores.push(() => getItem.mockImplementation(original));
      getItem.mockImplementation(async (key: string) => {
        if (
          key === OnsiteStorageKey.INSTALLED ||
          key === OnsiteStorageKey.SIGNED_OUT
        ) {
          await new Promise(resolve => setTimeout(resolve, 2_900));
        }
        return (await AsyncStorage.multiGet([key]))[0][1];
      });
      const seen: string[] = [];

      await mount(seen);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(3_000);
      });

      expect(seen).toEqual([`${SessionStatus.SIGNED_OUT}:-`]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('at the deadline an unreadable marker is not read as absent: signed out', async () => {
    jest.useFakeTimers();
    try {
      await seedSession();
      await AsyncStorage.setItem(OnsiteStorageKey.INSTALLED, '1');
      await AsyncStorage.setItem(
        OnsiteStorageKey.PROFILE,
        JSON.stringify(PROFILE),
      );
      hangMarkers([OnsiteStorageKey.SIGNED_OUT]);
      const seen: string[] = [];

      await mount(seen);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(3_000);
      });

      expect(seen).toEqual([`${SessionStatus.SIGNED_OUT}:-`]);
    } finally {
      jest.useRealTimers();
    }
  });
});
