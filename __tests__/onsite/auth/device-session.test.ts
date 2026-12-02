/**
 * @jest-environment node
 */
import * as Keychain from 'react-native-keychain';
import { AccountStatus } from '~/features/people/types';
import {
  ClaimantLock,
  claimantLockOf,
} from '../../../src/onsite/account/claimant-lock';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import {
  createAuthService,
  SessionStatus,
} from '../../../src/onsite/auth/auth-service';
import type { AuthState } from '../../../src/onsite/auth/auth-service';
import {
  createProfileCache,
  OnsiteStorageKey,
} from '../../../src/onsite/auth/profile-cache';
import type { KeyValueStore } from '../../../src/onsite/auth/profile-cache';
import {
  accountOf,
  SessionKind,
  sessionKind,
} from '../../../src/onsite/auth/session-kind';
import {
  createKeychainVault,
  SESSION_KEYCHAIN_SERVICE,
} from '../../../src/onsite/auth/session-store';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

const BASE_URL = 'https://onsite.test';
const NOW = Date.parse('2026-12-04T15:00:00Z');

const DEVICE_USER: User = {
  id: 'd1',
  email: '',
  name: null,
  role: '' as UserRole,
  avatar: null,
  created_at: '2026-12-04T15:00:00.000Z',
  updated_at: '2026-12-04T15:00:00.000Z',
};
const EMAIL_USER: User = {
  ...DEVICE_USER,
  id: 'u1',
  email: 'ana@example.com',
  role: UserRole.RESIDENT,
};

function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function sessionOf(user: User, account: AccountStatus | null, n = 1) {
  return {
    user,
    session: { accessToken: `access-${n}`, refreshToken: `refresh-${n}` },
    client: { reportScreen: true, minVersion: null, account },
  };
}

function memoryStorage(): KeyValueStore & { items: Record<string, string> } {
  const items: Record<string, string> = {};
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

function setup(answers: Array<Response | (() => Response)>) {
  const storage = memoryStorage();
  storage.items[OnsiteStorageKey.INSTALLED] = '1';
  const profiles = createProfileCache(storage);
  const seen: Array<{ url: string; init: RequestInit }> = [];
  const queue = [...answers];
  const fetchImpl = jest.fn(async (input: unknown, init?: RequestInit) => {
    seen.push({ url: String(input), init: init ?? {} });
    const next = queue.shift();
    if (!next) throw new Error('no answer left');
    return typeof next === 'function' ? next() : next;
  });
  const changes: AuthState[] = [];
  const service = createAuthService({
    baseUrl: BASE_URL,
    vault: createKeychainVault(),
    profiles,
    storage,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    onChange: state => changes.push(state),
  });
  return { service, storage, profiles, seen, changes };
}

const keychain = Keychain as unknown as {
  __reset(): void;
  __slot(s: string): { password: string } | undefined;
};

beforeEach(() => {
  keychain.__reset();
  jest.useFakeTimers({ now: NOW });
});
afterEach(() => jest.useRealTimers());

describe('the phone’s own account (a device session)', () => {
  it('is created through /device, kept in the Keychain like an email session, and says where the account stands', async () => {
    const t = setup([
      json(200, sessionOf(DEVICE_USER, AccountStatus.UNCLAIMED)),
    ]);

    const profile = await t.service.activateDevice();

    expect(t.seen).toHaveLength(1);
    expect(t.seen[0].url).toBe(`${BASE_URL}/api/auth/native/device`);
    expect(t.seen[0].init.method).toBe('POST');
    expect(t.seen[0].init.credentials).toBe('omit');
    expect(JSON.parse(String(t.seen[0].init.body))).toEqual({});
    expect(
      JSON.parse(keychain.__slot(SESSION_KEYCHAIN_SERVICE)!.password),
    ).toEqual({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
    });
    expect(sessionKind(profile)).toBe(SessionKind.DEVICE);
    expect(accountOf(profile)).toBe(AccountStatus.UNCLAIMED);
    expect(await t.profiles.read()).toEqual(profile);
    expect(t.changes.at(-1)).toEqual({
      status: SessionStatus.SIGNED_IN,
      profile,
    });
  });

  it('is created once: a second ask answers with the session it has and calls nothing', async () => {
    const t = setup([
      json(200, sessionOf(DEVICE_USER, AccountStatus.UNCLAIMED)),
    ]);
    const first = await t.service.activateDevice();
    const second = await t.service.activateDevice();
    expect(second).toBe(first);
    expect(t.seen).toHaveLength(1);
  });

  it('sends the CAPTCHA answer when the app has one, and only then', async () => {
    const t = setup([
      json(200, sessionOf(DEVICE_USER, AccountStatus.UNCLAIMED)),
    ]);
    await t.service.activateDevice('captcha-answer');
    expect(JSON.parse(String(t.seen[0].init.body))).toEqual({
      captchaToken: 'captcha-answer',
    });
  });

  it('never replaces an email session that is open', async () => {
    const t = setup([
      json(200, sessionOf(EMAIL_USER, null)),
      json(200, sessionOf(DEVICE_USER, AccountStatus.UNCLAIMED, 2)),
    ]);
    await t.service.signIn('ana@example.com', 'secreto-1');
    await expect(t.service.activateDevice()).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(t.seen).toHaveLength(1);
    expect(
      JSON.parse(keychain.__slot(SESSION_KEYCHAIN_SERVICE)!.password)
        .accessToken,
    ).toBe('access-1');
  });

  it('a refused answer (CAPTCHA, limit, off) stores nothing and keeps its status for the screen', async () => {
    const t = setup([
      json(429, {
        status: 'CONFLICT',
        message: 'Hay muchos teléfonos activándose.',
        payload: { retryAfterSeconds: 90 },
      }),
    ]);
    await expect(t.service.activateDevice()).rejects.toMatchObject({
      context: { httpStatus: 429, payload: { retryAfterSeconds: 90 } },
    });
    expect(keychain.__slot(SESSION_KEYCHAIN_SERVICE)).toBeUndefined();
    expect(t.changes).toEqual([]);
    expect(t.seen).toHaveLength(1);
  });

  it('after a sign-out the next activation is a fresh account, under the same marker rules', async () => {
    const t = setup([
      json(200, sessionOf(DEVICE_USER, AccountStatus.UNCLAIMED)),
      // The tokens of this test are not JWTs, so the sign-out renews first and then revokes.
      json(200, sessionOf(DEVICE_USER, AccountStatus.UNCLAIMED, 2)),
      json(204, null),
      json(
        200,
        sessionOf({ ...DEVICE_USER, id: 'd2' }, AccountStatus.UNCLAIMED, 3),
      ),
    ]);
    await t.service.activateDevice();
    await t.service.signOut();
    expect(t.storage.items[OnsiteStorageKey.SIGNED_OUT]).toBe('1');
    const again = await t.service.activateDevice();
    expect(again.user.id).toBe('d2');
    expect(t.storage.items[OnsiteStorageKey.SIGNED_OUT]).toBeUndefined();
  });

  it('a renewal keeps it a device session and brings the new account state', async () => {
    const t = setup([
      json(200, sessionOf(DEVICE_USER, AccountStatus.PENDING)),
      json(
        200,
        sessionOf(
          { ...DEVICE_USER, role: UserRole.STOREKEEPER },
          AccountStatus.ACTIVE,
          2,
        ),
      ),
    ]);
    await t.service.activateDevice();
    await t.service.refresh();
    const state = t.changes.at(-1)!;
    expect(state.status).toBe(SessionStatus.SIGNED_IN);
    expect(accountOf(state.profile!)).toBe(AccountStatus.ACTIVE);
    expect(state.profile!.user.role).toBe(UserRole.STOREKEEPER);
  });

  it('an answer with an account state this version does not know reads as none, and the session stays', async () => {
    const t = setup([
      json(200, {
        ...sessionOf(DEVICE_USER, null),
        client: { reportScreen: true, minVersion: null, account: 'algo_nuevo' },
      }),
    ]);
    const profile = await t.service.activateDevice();
    expect(accountOf(profile)).toBeNull();
  });

  it('noteAccount saves the state for the next start without a call', async () => {
    const t = setup([
      json(200, sessionOf(DEVICE_USER, AccountStatus.UNCLAIMED)),
    ]);
    await t.service.activateDevice();
    await t.service.noteAccount(AccountStatus.PENDING);
    expect(t.seen).toHaveLength(1);
    expect(accountOf((await t.profiles.read())!)).toBe(AccountStatus.PENDING);
    expect(accountOf(t.changes.at(-1)!.profile!)).toBe(AccountStatus.PENDING);
  });

  it('noteAccount does nothing without a session', async () => {
    const t = setup([]);
    await t.service.noteAccount(AccountStatus.PENDING);
    expect(t.changes).toEqual([]);
    expect(await t.profiles.read()).toBeNull();
  });
});

describe('what an update leaves of a session saved by the version before', () => {
  it('an email session saved with no account state restores signed in, as the same person, and is never signed out', async () => {
    const t = setup([]);
    const legacy = {
      user: EMAIL_USER,
      client: { reportScreen: true, minVersion: null },
      savedAt: '2026-11-30T12:00:00.000Z',
    };
    await t.storage.setItem(OnsiteStorageKey.PROFILE, JSON.stringify(legacy));
    const tokens = {
      accessToken: [
        Buffer.from('{"alg":"HS256"}').toString('base64url'),
        Buffer.from(
          JSON.stringify({ sub: 'u1', exp: Math.floor(NOW / 1000) + 3600 }),
        ).toString('base64url'),
        'sig',
      ].join('.'),
      refreshToken: 'r',
    };
    await createKeychainVault().write(tokens);

    const state = await t.service.restore();

    expect(state.status).toBe(SessionStatus.SIGNED_IN);
    expect(state.profile?.user).toEqual(EMAIL_USER);
    expect(sessionKind(state.profile!)).toBe(SessionKind.EMAIL);
    expect(accountOf(state.profile!)).toBeNull();
    expect(t.seen).toEqual([]);
    expect(t.storage.items[OnsiteStorageKey.SIGNED_OUT]).toBeUndefined();
  });
});

describe('what a renewal and the claimant do to the account state', () => {
  it('a renewal that answers «null» keeps the state the phone knew: only an explicit state changes it', async () => {
    const t = setup([
      json(200, sessionOf(DEVICE_USER, AccountStatus.PENDING)),
      json(200, sessionOf(DEVICE_USER, null, 2)),
      json(200, sessionOf(DEVICE_USER, AccountStatus.REJECTED, 3)),
    ]);
    await t.service.activateDevice();
    await t.service.refresh();
    expect(accountOf(t.changes.at(-1)!.profile!)).toBe(AccountStatus.PENDING);
    expect(accountOf((await t.profiles.read())!)).toBe(AccountStatus.PENDING);
    await t.service.refresh();
    expect(accountOf(t.changes.at(-1)!.profile!)).toBe(AccountStatus.REJECTED);
  });

  it('an account nobody knew anything of stays unknown after a silent renewal, and an email session is not touched', async () => {
    const t = setup([
      json(200, sessionOf(EMAIL_USER, null)),
      json(200, sessionOf(EMAIL_USER, null, 2)),
    ]);
    await t.service.signIn('ana@example.com', 'secreto-1');
    await t.service.refresh();
    expect(accountOf(t.changes.at(-1)!.profile!)).toBeNull();
  });

  it('the claimant is saved with the profile, survives renewals, and goes with a withdrawn claim or a sign-out', async () => {
    const t = setup([
      json(200, sessionOf(DEVICE_USER, AccountStatus.UNCLAIMED)),
      json(200, sessionOf(DEVICE_USER, AccountStatus.PENDING, 2)),
      json(200, sessionOf(DEVICE_USER, AccountStatus.PENDING, 3)),
      json(204, null),
    ]);
    await t.service.activateDevice();
    expect(t.changes.at(-1)!.profile!.claimantPersonaId).toBeUndefined();
    await t.service.noteClaimant(7);
    expect((await t.profiles.read())!.claimantPersonaId).toBe(7);
    await t.service.noteAccount(AccountStatus.PENDING);
    await t.service.refresh();
    expect(t.changes.at(-1)!.profile!.claimantPersonaId).toBe(7);
    expect((await t.profiles.read())!.claimantPersonaId).toBe(7);

    await t.service.noteAccount(AccountStatus.UNCLAIMED);
    expect((await t.profiles.read())!.claimantPersonaId).toBeUndefined();

    await t.service.noteClaimant(8);
    await t.service.noteClaimant(null);
    expect((await t.profiles.read())!.claimantPersonaId).toBeUndefined();

    await t.service.noteClaimant(9);
    await t.service.signOut();
    expect(await t.profiles.read()).toBeNull();
  });

  it('the claimant of a phone with no session is nobody’s: nothing is written', async () => {
    const t = setup([]);
    await t.service.noteClaimant(7);
    expect(await t.profiles.read()).toBeNull();
  });
});

describe('an expired email session', () => {
  it('is re-entered, never overwritten by the phone’s own account', async () => {
    const t = setup([
      json(200, sessionOf(DEVICE_USER, AccountStatus.UNCLAIMED)),
    ]);
    await t.storage.setItem(
      OnsiteStorageKey.PROFILE,
      JSON.stringify({
        user: EMAIL_USER,
        client: { reportScreen: true, minVersion: null, account: null },
        savedAt: '2026-11-30T12:00:00.000Z',
      }),
    );
    const state = await t.service.restore();
    expect(state.status).toBe(SessionStatus.EXPIRED);
    await expect(t.service.activateDevice()).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(t.seen).toEqual([]);
    expect((await t.profiles.read())!.user.email).toBe('ana@example.com');
  });
});

describe('a reinstall or cleared storage that left the Keychain alone', () => {
  it('brings the account back with no owner, so the Klima side is shut for everyone until it is left and activated again', async () => {
    const t = setup([
      json(
        200,
        sessionOf(
          { ...DEVICE_USER, role: UserRole.STOREKEEPER },
          AccountStatus.ACTIVE,
          2,
        ),
      ),
    ]);
    // The install mark says this is not a first start; the cached profile (and its claimant) is gone, the tokens are not.
    await createKeychainVault().write({
      accessToken: [
        Buffer.from('{"alg":"HS256"}').toString('base64url'),
        Buffer.from(
          JSON.stringify({ sub: 'd1', exp: Math.floor(NOW / 1000) + 3600 }),
        ).toString('base64url'),
        'sig',
      ].join('.'),
      refreshToken: 'r',
    });
    expect(await t.profiles.read()).toBeNull();
    const first = await t.service.restore();
    expect(first.status).toBe(SessionStatus.RESTORING);
    await t.service.refresh();

    const state = t.changes.at(-1)!;
    expect(state.status).toBe(SessionStatus.SIGNED_IN);
    expect(state.profile!.claimantPersonaId).toBeUndefined();
    // Not even the profile that happens to be current can open it: nothing says it is hers. The way out is to leave
    // the account and claim again as a change of phone (approved by a person); the owner's face cannot re-bind it,
    // because with no record of the owner anyone's face would do.
    for (const current of [1, 2, null]) {
      expect(
        claimantLockOf({
          auth: state,
          settled: true,
          snapshot: {
            profiles: [
              { personaId: 1, name: 'Ana' },
              { personaId: 2, name: 'Luis' },
            ],
            currentPersonaId: current,
          },
        }).lock,
      ).toBe(ClaimantLock.UNBOUND);
    }
  });
});
