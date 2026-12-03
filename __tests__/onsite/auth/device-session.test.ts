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
  CedulaEntryKind,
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

const CEDULA = '1098765432';
const PIN = '2468';
const KEY = '482916';
const LOGIN = {
  kind: CedulaEntryKind.LOGIN,
  cedula: CEDULA,
  pin: PIN,
  claimantPersonaId: 7,
} as const;
const ACTIVATE = {
  kind: CedulaEntryKind.ACTIVATE,
  cedula: CEDULA,
  key: KEY,
  pin: PIN,
  consentVersion: '2026-12-03',
  claimantPersonaId: 7,
} as const;
const REPORTER: User = { ...DEVICE_USER, role: UserRole.STOREKEEPER };

beforeEach(() => {
  keychain.__reset();
  jest.useFakeTimers({ now: NOW });
});
afterEach(() => jest.useRealTimers());

describe('entering with a cédula (a phone’s own session)', () => {
  it('a login goes to /cedula-login with the cédula and the PIN only, keeps the session in the Keychain like an email one, and binds it to the attendance profile', async () => {
    const t = setup([json(200, sessionOf(REPORTER, AccountStatus.ACTIVE))]);

    const profile = await t.service.enterWithCedula(LOGIN);

    expect(t.seen).toHaveLength(1);
    expect(t.seen[0].url).toBe(`${BASE_URL}/api/auth/native/cedula-login`);
    expect(t.seen[0].init.method).toBe('POST');
    expect(t.seen[0].init.credentials).toBe('omit');
    // The attendance profile is the phone's own business: it never travels.
    expect(JSON.parse(String(t.seen[0].init.body))).toEqual({
      cedula: CEDULA,
      pin: PIN,
    });
    expect(
      JSON.parse(keychain.__slot(SESSION_KEYCHAIN_SERVICE)!.password),
    ).toEqual({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
    });
    expect(sessionKind(profile)).toBe(SessionKind.DEVICE);
    expect(profile.claimantPersonaId).toBe(7);
    expect(await t.profiles.read()).toEqual(profile);
    expect(t.changes.at(-1)).toEqual({
      status: SessionStatus.SIGNED_IN,
      profile,
    });
  });

  it('the first time goes to /activate with the cédula, the temporary key, the PIN and the version of the authorization', async () => {
    const t = setup([json(200, sessionOf(REPORTER, AccountStatus.ACTIVE))]);
    await t.service.enterWithCedula(ACTIVATE);
    expect(t.seen[0].url).toBe(`${BASE_URL}/api/auth/native/activate`);
    expect(JSON.parse(String(t.seen[0].init.body))).toEqual({
      cedula: CEDULA,
      key: KEY,
      pin: PIN,
      consentVersion: '2026-12-03',
    });
  });

  it('a login that answers the accepted authorization sends its version; one that does not, none', async () => {
    const t = setup([json(200, sessionOf(REPORTER, AccountStatus.ACTIVE))]);
    await t.service.enterWithCedula({ ...LOGIN, consentVersion: '2026-12-03' });
    expect(JSON.parse(String(t.seen[0].init.body))).toEqual({
      cedula: CEDULA,
      pin: PIN,
      consentVersion: '2026-12-03',
    });
  });

  it('is never made at start or by itself: a phone that only marks attendance has no session and no call', async () => {
    const t = setup([]);
    const state = await t.service.restore();
    expect(state.status).toBe(SessionStatus.SIGNED_OUT);
    expect(t.seen).toEqual([]);
  });

  it('never replaces a session that is open, being restored, or an email one that expired', async () => {
    const open = setup([json(200, sessionOf(REPORTER, AccountStatus.ACTIVE))]);
    await open.service.enterWithCedula(LOGIN);
    await expect(open.service.enterWithCedula(LOGIN)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(open.seen).toHaveLength(1);

    const email = setup([json(200, sessionOf(EMAIL_USER, null))]);
    await email.service.signIn('ana@example.com', 'secreto-1');
    await expect(email.service.enterWithCedula(LOGIN)).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    keychain.__reset();
    const expired = setup([]);
    await expired.storage.setItem(
      OnsiteStorageKey.PROFILE,
      JSON.stringify({
        user: EMAIL_USER,
        client: { reportScreen: true, minVersion: null, account: null },
        savedAt: '2026-11-30T12:00:00.000Z',
      }),
    );
    expect((await expired.service.restore()).status).toBe(
      SessionStatus.EXPIRED,
    );
    await expect(expired.service.enterWithCedula(LOGIN)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(expired.seen).toEqual([]);
    expect((await expired.profiles.read())!.user.email).toBe('ana@example.com');
  });

  it('a phone’s own account that the server ended can be entered again, and takes the place of the dead one', async () => {
    const t = setup([json(200, sessionOf(REPORTER, AccountStatus.ACTIVE, 2))]);
    await t.storage.setItem(
      OnsiteStorageKey.PROFILE,
      JSON.stringify({
        user: REPORTER,
        client: {
          reportScreen: true,
          minVersion: null,
          account: AccountStatus.ACTIVE,
        },
        savedAt: '2026-11-30T12:00:00.000Z',
        claimantPersonaId: 3,
      }),
    );
    expect((await t.service.restore()).status).toBe(SessionStatus.EXPIRED);
    const profile = await t.service.enterWithCedula(LOGIN);
    expect(profile.claimantPersonaId).toBe(7);
    expect(t.changes.at(-1)!.status).toBe(SessionStatus.SIGNED_IN);
  });

  it('a refusal stores nothing and keeps its status and wait for the screen; no secret is in the error', async () => {
    const t = setup([
      json(429, {
        status: 'CONFLICT',
        message: 'Demasiados intentos.',
        payload: { retryAfterSeconds: 900 },
      }),
    ]);
    const err = await t.service.enterWithCedula(LOGIN).catch((e: unknown) => e);
    expect(err).toMatchObject({
      context: { httpStatus: 429, payload: { retryAfterSeconds: 900 } },
    });
    expect(JSON.stringify(err, Object.getOwnPropertyNames(err))).not.toContain(
      PIN,
    );
    expect(JSON.stringify(err, Object.getOwnPropertyNames(err))).not.toContain(
      CEDULA,
    );
    expect(keychain.__slot(SESSION_KEYCHAIN_SERVICE)).toBeUndefined();
    expect(t.changes).toEqual([]);
  });

  it('after a sign-out the next entry is a fresh session, under the same marker rules', async () => {
    const t = setup([
      json(200, sessionOf(REPORTER, AccountStatus.ACTIVE)),
      // The tokens of this test are not JWTs, so the sign-out renews first and then revokes.
      json(200, sessionOf(REPORTER, AccountStatus.ACTIVE, 2)),
      json(204, null),
      json(200, sessionOf({ ...REPORTER, id: 'd2' }, AccountStatus.ACTIVE, 3)),
    ]);
    await t.service.enterWithCedula(LOGIN);
    await t.service.signOut();
    expect(t.storage.items[OnsiteStorageKey.SIGNED_OUT]).toBe('1');
    expect(await t.profiles.read()).toBeNull();
    const again = await t.service.enterWithCedula({
      ...LOGIN,
      claimantPersonaId: 9,
    });
    expect(again.user.id).toBe('d2');
    expect(again.claimantPersonaId).toBe(9);
    expect(t.storage.items[OnsiteStorageKey.SIGNED_OUT]).toBeUndefined();
  });

  it('an answer with an account state this version does not know reads as none, and the session stays', async () => {
    const t = setup([
      json(200, {
        ...sessionOf(REPORTER, null),
        client: { reportScreen: true, minVersion: null, account: 'algo_nuevo' },
      }),
    ]);
    expect(accountOf(await t.service.enterWithCedula(LOGIN))).toBeNull();
  });
});

describe('what a renewal does to a phone’s own session', () => {
  it('keeps it of the phone’s own kind and its owner, and a «null» account keeps the state the phone knew', async () => {
    const t = setup([
      json(200, sessionOf(REPORTER, AccountStatus.ACTIVE)),
      json(200, sessionOf(REPORTER, null, 2)),
      json(200, sessionOf(REPORTER, AccountStatus.DEACTIVATED, 3)),
    ]);
    await t.service.enterWithCedula(LOGIN);
    await t.service.refresh();
    let state = t.changes.at(-1)!;
    expect(accountOf(state.profile!)).toBe(AccountStatus.ACTIVE);
    expect(state.profile!.claimantPersonaId).toBe(7);
    expect(accountOf((await t.profiles.read())!)).toBe(AccountStatus.ACTIVE);
    await t.service.refresh();
    state = t.changes.at(-1)!;
    expect(accountOf(state.profile!)).toBe(AccountStatus.DEACTIVATED);
    expect(state.profile!.claimantPersonaId).toBe(7);
  });

  it('an email session is not touched by a silent renewal', async () => {
    const t = setup([
      json(200, sessionOf(EMAIL_USER, null)),
      json(200, sessionOf(EMAIL_USER, null, 2)),
    ]);
    await t.service.signIn('ana@example.com', 'secreto-1');
    await t.service.refresh();
    expect(accountOf(t.changes.at(-1)!.profile!)).toBeNull();
    expect(t.changes.at(-1)!.profile!.claimantPersonaId).toBeUndefined();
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
    await createKeychainVault().write(tokensFor('u1'));

    const state = await t.service.restore();

    expect(state.status).toBe(SessionStatus.SIGNED_IN);
    expect(state.profile?.user).toEqual(EMAIL_USER);
    expect(sessionKind(state.profile!)).toBe(SessionKind.EMAIL);
    expect(accountOf(state.profile!)).toBeNull();
    expect(t.seen).toEqual([]);
    expect(t.storage.items[OnsiteStorageKey.SIGNED_OUT]).toBeUndefined();
  });
});

function tokensFor(sub: string) {
  return {
    accessToken: [
      Buffer.from('{"alg":"HS256"}').toString('base64url'),
      Buffer.from(
        JSON.stringify({ sub, exp: Math.floor(NOW / 1000) + 3600 }),
      ).toString('base64url'),
      'sig',
    ].join('.'),
    refreshToken: 'r',
  };
}

describe('a reinstall or cleared storage that left the Keychain alone', () => {
  it('brings the account back with no owner, so the Klima side is shut for everyone until it is left and entered again', async () => {
    const t = setup([json(200, sessionOf(REPORTER, AccountStatus.ACTIVE, 2))]);
    await createKeychainVault().write(tokensFor('d1'));
    expect(await t.profiles.read()).toBeNull();
    expect((await t.service.restore()).status).toBe(SessionStatus.RESTORING);
    await t.service.refresh();

    const state = t.changes.at(-1)!;
    expect(state.status).toBe(SessionStatus.SIGNED_IN);
    expect(state.profile!.claimantPersonaId).toBeUndefined();
    // Not even the profile that happens to be current can open it: nothing says it is hers. The way out is to leave
    // the account and enter again with the cédula and the PIN, which binds it to the profile that does it.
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
