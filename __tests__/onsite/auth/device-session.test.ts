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
  endReasonOf,
  isEndedDevice,
  isIdleDevice,
  ownerKeyOf,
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

/** What `/activate` and `/cedula-login` answer: who the account is now. No session: the phone keeps the one it holds. */
function entryOf(
  user: User,
  account: AccountStatus | null,
  endReason: string | null = null,
) {
  return {
    user,
    client: { reportScreen: true, minVersion: null, account, endReason },
  };
}

/** A token the phone reads as live for an hour; `n` tells two of one account apart. */
function access(n: number): string {
  const part = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'HS256' })}.${part({
    sub: 'd1',
    n,
    exp: Math.floor((NOW + 3_600_000) / 1000),
  })}.sig`;
}

function sessionOf(
  user: User,
  account: AccountStatus | null,
  n = 1,
  expired = false,
) {
  return {
    user,
    session: {
      accessToken: expired ? `access-${n}` : access(n),
      refreshToken: `refresh-${n}`,
    },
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
const PIN = '7391';
const KEY = '48291637';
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
const REPORTER: User = {
  ...DEVICE_USER,
  role: UserRole.STOREKEEPER,
  personId: 'person-1',
};
const DEVICE = () => json(200, sessionOf(DEVICE_USER, AccountStatus.UNCLAIMED));
const REFUSED = (reason = 'invalid_credentials') =>
  json(403, {
    status: 'FORBIDDEN',
    message: 'La cédula o el PIN no son correctos.',
    payload: { reason },
  });
const path = (call: { url: string }) => new URL(call.url).pathname;

beforeEach(() => {
  keychain.__reset();
  jest.useFakeTimers({ now: NOW });
});
afterEach(() => jest.useRealTimers());

describe('entering with a cédula: the phone’s own account first, then the person', () => {
  it('asks for the phone’s account, then enters with ITS session as bearer, and the answer is who it is now — no new session', async () => {
    const t = setup([
      DEVICE(),
      json(200, entryOf(REPORTER, AccountStatus.ACTIVE)),
    ]);

    const profile = await t.service.enterWithCedula(LOGIN);

    expect(t.seen.map(path)).toEqual([
      '/api/auth/native/device',
      '/api/auth/native/cedula-login',
    ]);
    expect(JSON.parse(String(t.seen[0].init.body))).toEqual({});
    expect(new Headers(t.seen[1].init.headers).get('authorization')).toBe(
      `Bearer ${access(1)}`,
    );
    expect(JSON.parse(String(t.seen[1].init.body))).toEqual({
      cedula: CEDULA,
      pin: PIN,
    });
    // The Keychain holds the device's pair, untouched by the entry.
    expect(
      JSON.parse(keychain.__slot(SESSION_KEYCHAIN_SERVICE)!.password),
    ).toEqual({
      accessToken: access(1),
      refreshToken: 'refresh-1',
    });
    expect(sessionKind(profile)).toBe(SessionKind.DEVICE);
    expect(profile.user).toMatchObject({
      id: 'd1',
      role: UserRole.STOREKEEPER,
      personId: 'person-1',
    });
    expect(profile.claimantPersonaId).toBe(7);
    expect(await t.profiles.read()).toEqual(profile);
    expect(t.changes.at(-1)).toEqual({
      status: SessionStatus.SIGNED_IN,
      profile,
    });
  });

  it('the first time goes to /activate with the cédula, the temporary key, the PIN and the version of the authorization', async () => {
    const t = setup([
      DEVICE(),
      json(200, entryOf(REPORTER, AccountStatus.ACTIVE)),
    ]);
    await t.service.enterWithCedula(ACTIVATE);
    expect(path(t.seen[1])).toBe('/api/auth/native/activate');
    expect(JSON.parse(String(t.seen[1].init.body))).toEqual({
      cedula: CEDULA,
      key: KEY,
      pin: PIN,
      consentVersion: '2026-12-03',
    });
  });

  it('a login that answers the accepted authorization sends its version; one that does not, none', async () => {
    const t = setup([
      DEVICE(),
      json(200, entryOf(REPORTER, AccountStatus.ACTIVE)),
    ]);
    await t.service.enterWithCedula({ ...LOGIN, consentVersion: '2026-12-03' });
    expect(JSON.parse(String(t.seen[1].init.body))).toEqual({
      cedula: CEDULA,
      pin: PIN,
      consentVersion: '2026-12-03',
    });
  });

  it('the phone’s account is made only when the person enters: never at start, and a phone that only marks attendance has none', async () => {
    const t = setup([]);
    expect((await t.service.restore()).status).toBe(SessionStatus.SIGNED_OUT);
    expect(t.seen).toEqual([]);
    expect(keychain.__slot(SESSION_KEYCHAIN_SERVICE)).toBeUndefined();
  });

  it('survives a failed attempt and is reused by the next: one account for any number of tries, and one wrong PIN is exactly one request', async () => {
    const t = setup([
      DEVICE(),
      REFUSED(),
      json(200, entryOf(REPORTER, AccountStatus.ACTIVE)),
    ]);

    await expect(t.service.enterWithCedula(LOGIN)).rejects.toMatchObject({
      context: { httpStatus: 403, payload: { reason: 'invalid_credentials' } },
    });
    // The wrong PIN reached the server once: no renewal and no replay in between (a 403 is not «no session»).
    expect(t.seen.map(path)).toEqual([
      '/api/auth/native/device',
      '/api/auth/native/cedula-login',
    ]);
    expect(
      JSON.parse(keychain.__slot(SESSION_KEYCHAIN_SERVICE)!.password)
        .accessToken,
    ).toBe(access(1));
    // The account that was made is an idle one: no role, no owner.
    const idle = t.changes.at(-1)!.profile!;
    expect(idle.user.role).toBe('');
    expect(isIdleDevice(idle)).toBe(true);

    await t.service.enterWithCedula(LOGIN);
    expect(t.seen.map(path)).toEqual([
      '/api/auth/native/device',
      '/api/auth/native/cedula-login',
      '/api/auth/native/cedula-login',
    ]);
    expect(new Headers(t.seen[2].init.headers).get('authorization')).toBe(
      `Bearer ${access(1)}`,
    );
  });

  it('a closed credential and a locked phone refuse like any other attempt, keeping the device’s session', async () => {
    const t = setup([
      DEVICE(),
      REFUSED('reset_required'),
      json(429, {
        status: 'CONFLICT',
        message: 'Demasiados intentos.',
        payload: { retryAfterSeconds: 900 },
      }),
    ]);
    await expect(t.service.enterWithCedula(LOGIN)).rejects.toMatchObject({
      context: { httpStatus: 403, payload: { reason: 'reset_required' } },
    });
    await expect(t.service.enterWithCedula(LOGIN)).rejects.toMatchObject({
      context: { httpStatus: 429, payload: { retryAfterSeconds: 900 } },
    });
    expect(t.seen.filter(call => path(call).endsWith('/device'))).toHaveLength(
      1,
    );
    expect(keychain.__slot(SESSION_KEYCHAIN_SERVICE)).toBeDefined();
  });

  it('a phone’s account that cannot be made (a limit, sign-ups off, no signal) stores nothing and says which, by its own call', async () => {
    const limited = setup([
      json(429, {
        status: 'CONFLICT',
        message: 'Hay muchos.',
        payload: { retryAfterSeconds: 60 },
      }),
    ]);
    await expect(limited.service.enterWithCedula(LOGIN)).rejects.toMatchObject({
      context: { httpStatus: 429, url: `${BASE_URL}/api/auth/native/device` },
    });
    const off = setup([
      json(503, { status: 'SERVER_ERROR', message: 'No disponible.' }),
    ]);
    await expect(off.service.enterWithCedula(LOGIN)).rejects.toMatchObject({
      context: { httpStatus: 503, url: `${BASE_URL}/api/auth/native/device` },
    });
    expect(keychain.__slot(SESSION_KEYCHAIN_SERVICE)).toBeUndefined();
    expect(limited.changes).toEqual([]);
    expect(off.seen).toHaveLength(1);
  });

  it('a 401 means the account’s session is gone: one new account, and the entry is made again once', async () => {
    const t = setup([
      DEVICE(),
      json(401, { status: 'UNAUTHORIZED', message: 'Sesión vencida.' }),
      json(
        200,
        sessionOf({ ...DEVICE_USER, id: 'd2' }, AccountStatus.UNCLAIMED, 2),
      ),
      json(200, entryOf({ ...REPORTER, id: 'd2' }, AccountStatus.ACTIVE)),
    ]);
    const profile = await t.service.enterWithCedula(LOGIN);
    expect(t.seen.map(path)).toEqual([
      '/api/auth/native/device',
      '/api/auth/native/cedula-login',
      '/api/auth/native/device',
      '/api/auth/native/cedula-login',
    ]);
    expect(new Headers(t.seen[3].init.headers).get('authorization')).toBe(
      `Bearer ${access(2)}`,
    );
    expect(profile.user.id).toBe('d2');
  });

  it('a 403 «device_closed» means this account can no longer enter anyone: one new account, and the entry is made again once', async () => {
    const t = setup([
      DEVICE(),
      json(403, {
        status: 'FORBIDDEN',
        message:
          'Este teléfono quedó bloqueado por demasiados intentos. Vuelve a abrir la app.',
        payload: { reason: 'device_closed' },
      }),
      json(
        200,
        sessionOf({ ...DEVICE_USER, id: 'd2' }, AccountStatus.UNCLAIMED, 2),
      ),
      json(200, entryOf({ ...REPORTER, id: 'd2' }, AccountStatus.ACTIVE)),
    ]);
    const profile = await t.service.enterWithCedula(LOGIN);
    expect(t.seen.map(path)).toEqual([
      '/api/auth/native/device',
      '/api/auth/native/cedula-login',
      '/api/auth/native/device',
      '/api/auth/native/cedula-login',
    ]);
    expect(profile.user.id).toBe('d2');
  });

  it('a closed account is replaced once per attempt: a second closing answer is the attempt’s answer', async () => {
    const closed = () =>
      json(403, {
        status: 'FORBIDDEN',
        message:
          'Este teléfono quedó bloqueado por demasiados intentos. Vuelve a abrir la app.',
        payload: { reason: 'device_closed' },
      });
    const t = setup([
      DEVICE(),
      closed(),
      json(
        200,
        sessionOf({ ...DEVICE_USER, id: 'd2' }, AccountStatus.UNCLAIMED, 2),
      ),
      closed(),
    ]);
    await expect(t.service.enterWithCedula(LOGIN)).rejects.toMatchObject({
      context: { httpStatus: 403 },
    });
    expect(t.seen.map(path)).toEqual([
      '/api/auth/native/device',
      '/api/auth/native/cedula-login',
      '/api/auth/native/device',
      '/api/auth/native/cedula-login',
    ]);
  });

  it('a session that is about to expire is renewed first, as any session is', async () => {
    const t = setup([
      json(200, sessionOf(DEVICE_USER, AccountStatus.UNCLAIMED, 1, true)),
      REFUSED(),
      json(200, sessionOf(DEVICE_USER, AccountStatus.UNCLAIMED, 2)),
      json(200, entryOf(REPORTER, AccountStatus.ACTIVE)),
    ]);
    await expect(t.service.enterWithCedula(LOGIN)).rejects.toBeDefined();
    // Its tokens are not JWTs in this test, so they read as expired: the next entry renews, and sends the new one.
    await t.service.enterWithCedula(LOGIN);
    expect(t.seen.map(path)).toEqual([
      '/api/auth/native/device',
      '/api/auth/native/cedula-login',
      '/api/auth/native/refresh',
      '/api/auth/native/cedula-login',
    ]);
    expect(new Headers(t.seen[3].init.headers).get('authorization')).toBe(
      `Bearer ${access(2)}`,
    );
  });

  it('never replaces a session of someone: an email one (open, restoring, expired) or an account that holds a person', async () => {
    const live = setup([
      DEVICE(),
      json(200, entryOf(REPORTER, AccountStatus.ACTIVE)),
    ]);
    await live.service.enterWithCedula(LOGIN);
    await expect(live.service.enterWithCedula(LOGIN)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(live.seen).toHaveLength(2);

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
  });

  it('an account that lost her person (ended) is entered again with the SAME session: no new account, her owner is rebound', async () => {
    const t = setup([
      DEVICE(),
      json(200, entryOf(REPORTER, AccountStatus.ACTIVE)),
      json(
        200,
        sessionOf(
          { ...DEVICE_USER, role: '' as UserRole },
          AccountStatus.DEACTIVATED,
          2,
        ),
      ),
      json(200, entryOf({ ...REPORTER }, AccountStatus.ACTIVE)),
    ]);
    await t.service.enterWithCedula(LOGIN);
    await t.service.refresh();
    const ended = t.changes.at(-1)!.profile!;
    expect(isEndedDevice(ended)).toBe(true);
    const again = await t.service.enterWithCedula({
      ...LOGIN,
      claimantPersonaId: 9,
    });
    expect(t.seen.filter(call => path(call).endsWith('/device'))).toHaveLength(
      1,
    );
    expect(again.claimantPersonaId).toBe(9);
    expect(isEndedDevice(again)).toBe(false);
  });

  it('after a sign-out the next entry is a fresh account, under the same marker rules', async () => {
    const t = setup([
      DEVICE(),
      json(200, entryOf(REPORTER, AccountStatus.ACTIVE)),
      json(204, null),
      json(
        200,
        sessionOf({ ...DEVICE_USER, id: 'd2' }, AccountStatus.UNCLAIMED, 3),
      ),
      json(200, entryOf({ ...REPORTER, id: 'd2' }, AccountStatus.ACTIVE)),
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
      DEVICE(),
      json(200, {
        user: REPORTER,
        client: {
          reportScreen: true,
          minVersion: null,
          account: 'algo_nuevo',
          endReason: 'otra',
        },
      }),
    ]);
    const profile = await t.service.enterWithCedula(LOGIN);
    expect(accountOf(profile)).toBeNull();
    expect(endReasonOf(profile)).toBeNull();
  });

  it('no secret is in what an entry throws: not the cédula, the key or the PIN', async () => {
    const t = setup([DEVICE(), REFUSED()]);
    const err = await t.service
      .enterWithCedula(ACTIVATE)
      .catch((e: unknown) => e);
    const dumped = JSON.stringify(err, Object.getOwnPropertyNames(err));
    for (const secret of [PIN, CEDULA, KEY])
      expect(dumped).not.toContain(secret);
  });
});

describe('what a renewal does to a phone’s own session', () => {
  it('keeps it of the phone’s own kind and its owner, and a «null» account keeps the state the phone knew', async () => {
    const t = setup([
      DEVICE(),
      json(200, entryOf(REPORTER, AccountStatus.ACTIVE)),
      json(200, sessionOf(REPORTER, null, 2)),
    ]);
    await t.service.enterWithCedula(LOGIN);
    await t.service.refresh();
    const state = t.changes.at(-1)!;
    expect(accountOf(state.profile!)).toBe(AccountStatus.ACTIVE);
    expect(state.profile!.claimantPersonaId).toBe(7);
    expect(accountOf((await t.profiles.read())!)).toBe(AccountStatus.ACTIVE);
  });

  it('a renewal that says the account lost her person is an ended account, with the reason the server gave', async () => {
    const t = setup([
      DEVICE(),
      json(200, entryOf(REPORTER, AccountStatus.ACTIVE)),
      json(200, {
        ...sessionOf(
          { ...REPORTER, role: '' as UserRole, personId: undefined },
          AccountStatus.DEACTIVATED,
          2,
        ),
        client: {
          reportScreen: false,
          minVersion: null,
          account: AccountStatus.DEACTIVATED,
          endReason: 'other_phone',
        },
      }),
    ]);
    await t.service.enterWithCedula(LOGIN);
    await t.service.refresh();
    const profile = t.changes.at(-1)!.profile!;
    expect(isEndedDevice(profile)).toBe(true);
    expect(endReasonOf(profile)).toBe('other_phone');
    expect(isIdleDevice(profile)).toBe(false);
    // The account keeps its session (nothing was revoked), and what was hers stays where it is.
    expect(t.changes.at(-1)!.status).toBe(SessionStatus.SIGNED_IN);
    expect(profile.claimantPersonaId).toBe(7);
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

describe('a renewal that comes back without a person id', () => {
  it('is «unchanged», not «none»: the owner key stays the person’s, and what is queued for her still goes out as her', async () => {
    const t = setup([
      DEVICE(),
      json(200, entryOf(REPORTER, AccountStatus.ACTIVE)),
      // `my_person()` failed on the server for this one renewal: no person id, and no word on the account.
      json(200, sessionOf({ ...REPORTER, personId: undefined }, null, 2)),
    ]);
    await t.service.enterWithCedula(LOGIN);
    await t.service.refresh();
    const renewed = t.changes.at(-1)!.profile!;
    expect(renewed.user.personId).toBe('person-1');
    expect(ownerKeyOf(renewed)).toBe('person-1');
    expect((await t.profiles.read())!.user.personId).toBe('person-1');
    // The key a queued report is checked against is still the person, so it is not orphaned under the account.
    expect(t.service.ownerOf?.('d1')).toBe('person-1');
  });

  it('lets go only when the server says the binding ended, with its typed reason', async () => {
    const t = setup([
      DEVICE(),
      json(200, entryOf(REPORTER, AccountStatus.ACTIVE)),
      json(200, {
        ...sessionOf(
          { ...REPORTER, role: '' as UserRole, personId: undefined },
          AccountStatus.DEACTIVATED,
          2,
        ),
        client: {
          reportScreen: false,
          minVersion: null,
          account: AccountStatus.DEACTIVATED,
          endReason: 'other_phone',
        },
      }),
    ]);
    await t.service.enterWithCedula(LOGIN);
    await t.service.refresh();
    const ended = t.changes.at(-1)!.profile!;
    expect(ended.user.personId).toBeUndefined();
    expect(endReasonOf(ended)).toBe('other_phone');
  });

  it('an email session is never given a person it did not have', async () => {
    const t = setup([
      json(200, sessionOf(EMAIL_USER, null)),
      json(200, sessionOf(EMAIL_USER, null, 2)),
    ]);
    await t.service.signIn('ana@example.com', 'secreto-1');
    await t.service.refresh();
    expect(t.changes.at(-1)!.profile!.user.personId).toBeUndefined();
  });
});

describe('whose everything personal is', () => {
  it('a phone’s own account is keyed by the person it holds, an email one by its own id, and an account holding nobody has no owner', async () => {
    const t = setup([
      DEVICE(),
      json(200, entryOf(REPORTER, AccountStatus.ACTIVE)),
    ]);
    await t.service.enterWithCedula(LOGIN);
    const entered = t.changes.at(-1)!.profile!;
    expect(ownerKeyOf(entered)).toBe('person-1');
    expect(ownerKeyOf({ user: EMAIL_USER })).toBe('u1');
    expect(ownerKeyOf({ user: DEVICE_USER })).toBeNull();
    // An older session of the phone's own account (a role, and no person yet) keeps the id its reports were kept under.
    expect(
      ownerKeyOf({ user: { ...DEVICE_USER, role: UserRole.STOREKEEPER } }),
    ).toBe('d1');
  });

  it('a token of the account the phone holds is the person’s (the key a report is sent as); any other token is its own', async () => {
    const t = setup([
      DEVICE(),
      json(200, entryOf(REPORTER, AccountStatus.ACTIVE)),
    ]);
    await t.service.enterWithCedula(LOGIN);
    expect(t.service.ownerOf?.('d1')).toBe('person-1');
    expect(t.service.ownerOf?.('someone-else')).toBe('someone-else');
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
