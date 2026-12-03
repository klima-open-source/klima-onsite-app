/**
 * @jest-environment node
 */
import { inspect } from 'node:util';
import * as Keychain from 'react-native-keychain';
import { AppError } from '~/core/errors';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import type { CachedProfile } from '../../../src/onsite/auth/profile-cache';
import {
  createProfileCache,
  OnsiteStorageKey,
} from '../../../src/onsite/auth/profile-cache';
import type { KeyValueStore } from '../../../src/onsite/auth/profile-cache';
import {
  createAuthService,
  RESTORE_AUTO_RETRY_MS,
} from '../../../src/onsite/auth/auth-service';
import type { AuthState } from '../../../src/onsite/auth/auth-service';
import {
  REFRESH_ATTEMPT_TIMEOUT_MS,
  REFRESH_ATTEMPTS,
  REFRESH_RETRY_DELAY_MS,
  REFRESH_REUSE_WINDOW_MS,
  SessionStatus,
} from '../../../src/onsite/auth/auth-service';
import type {
  StoredTokens,
  TokenVault,
} from '../../../src/onsite/auth/session-store';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

const BASE_URL = 'https://onsite.test';
const NOW = Date.parse('2026-12-01T20:00:00Z');

const USER: User = {
  id: 'u1',
  email: 'ana@example.com',
  name: 'Ana',
  role: UserRole.RESIDENT,
  avatar: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  nativeReport: true,
};
const CLIENT = { reportScreen: true, minVersion: null };

function jwt(expiresAtMs: number, sub = 'u1'): string {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256' })}.${encode({
    exp: Math.floor(expiresAtMs / 1000),
    sub,
  })}.sig`;
}
const FRESH = (name: string) => `${jwt(NOW + 3_600_000)}#${name}`;

function json(status: number, body: unknown): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function session(access: string, refresh: string) {
  return {
    user: USER,
    session: { accessToken: access, refreshToken: refresh },
    client: CLIENT,
  };
}

function memoryVault(initial: StoredTokens | null = null) {
  let stored = initial;
  const vault: TokenVault & { reads: number } = {
    reads: 0,
    read: async () => {
      vault.reads += 1;
      return stored ? { ...stored } : null;
    },
    write: async tokens => {
      stored = { ...tokens };
    },
    clear: async () => {
      stored = null;
    },
  };
  return {
    vault,
    peek: () => stored,
    /** Another runtime (the background task) wrote a pair. */
    overwrite: (tokens: StoredTokens | null) => {
      stored = tokens;
    },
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

interface Seen {
  url: string;
  init: RequestInit;
}

type Answer = Response | (() => Promise<Response>);

function setup(
  options: {
    tokens?: StoredTokens | null;
    profile?: CachedProfile | null;
    answers?: Answer[];
    /** Replaces the in-memory vault, e.g. with the real Keychain vault over the mock. */
    vault?: TokenVault;
    /** No install mark yet: the first start after installing. */
    freshInstall?: boolean;
  } = {},
) {
  const held = memoryVault(options.tokens ?? null);
  const storage = memoryStorage();
  if (!options.freshInstall) storage.items[OnsiteStorageKey.INSTALLED] = '1';
  const profiles = createProfileCache(storage);
  const seen: Seen[] = [];
  const answers = [...(options.answers ?? [])];
  const fetchImpl = jest.fn(
    async (input: unknown, init?: RequestInit): Promise<Response> => {
      seen.push({ url: String(input), init: init ?? {} });
      const next = answers.shift();
      if (!next) throw new Error(`no answer left for ${String(input)}`);
      return typeof next === 'function' ? next() : next;
    },
  );
  const changes: AuthState[] = [];
  const service = createAuthService({
    baseUrl: BASE_URL,
    vault: options.vault ?? held.vault,
    profiles,
    storage,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    onChange: state => changes.push(state),
  });
  const ready = options.profile
    ? profiles.write(options.profile)
    : Promise.resolve();
  return {
    ...held,
    service,
    profiles,
    storage,
    seen,
    fetchImpl,
    changes,
    ready,
  };
}

const CACHED: CachedProfile = {
  user: USER,
  client: CLIENT,
  savedAt: '2026-11-30T12:00:00.000Z',
};
const PAIR: StoredTokens = { accessToken: FRESH('a1'), refreshToken: 'r1' };

function bodyOf(seen: Seen): unknown {
  return JSON.parse(String(seen.init.body));
}
function headerOf(seen: Seen, name: string): string | null {
  return new Headers(seen.init.headers).get(name);
}
const nativePath = (name: string) => `${BASE_URL}/api/auth/native/${name}`;

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
});
afterEach(() => {
  jest.useRealTimers();
});

describe('signIn', () => {
  it('signIn stores both tokens in the vault and the profile in the cache', async () => {
    const t = setup({ answers: [json(200, session('access-9', 'refresh-9'))] });

    const profile = await t.service.signIn('ana@example.com', 'secreto-1');

    expect(t.seen).toHaveLength(1);
    expect(t.seen[0].url).toBe(nativePath('login'));
    expect(t.seen[0].init.method).toBe('POST');
    expect(bodyOf(t.seen[0])).toEqual({
      email: 'ana@example.com',
      password: 'secreto-1',
    });
    expect(t.peek()).toEqual({
      accessToken: 'access-9',
      refreshToken: 'refresh-9',
    });
    expect(profile).toMatchObject({ user: USER, client: CLIENT });
    expect(await t.profiles.read()).toEqual(profile);
    expect(t.changes.at(-1)).toEqual({
      status: SessionStatus.SIGNED_IN,
      profile,
    });
  });

  it('no request carries a Cookie header', async () => {
    const t = setup({
      tokens: PAIR,
      answers: [
        json(200, session(FRESH('l'), 'r')),
        json(200, session(FRESH('f'), 'r2')),
        json(204, null),
      ],
    });
    await t.service.signIn('ana@example.com', 'secreto-1');
    await t.service.refresh();
    await t.service.signOut();

    expect(t.seen.length).toBeGreaterThanOrEqual(3);
    for (const { init } of t.seen) {
      expect(init.credentials).toBe('omit');
      expect(new Headers(init.headers).get('cookie')).toBeNull();
    }
  });

  it('a wrong password is UNAUTHORIZED and changes nothing', async () => {
    const t = setup({
      tokens: PAIR,
      answers: [
        json(401, {
          status: 'UNAUTHORIZED',
          message: 'Correo o contraseña incorrectos.',
        }),
      ],
    });

    await expect(
      t.service.signIn('ana@example.com', 'mala'),
    ).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      message: 'Correo o contraseña incorrectos.',
    });

    expect(t.peek()).toEqual(PAIR);
    expect(t.changes).toEqual([]);
  });

  it('an answer that is not a session is refused and stores nothing', async () => {
    const t = setup({ answers: [json(200, { user: USER })] });

    await expect(
      t.service.signIn('ana@example.com', 'secreto-1'),
    ).rejects.toMatchObject({ code: 'SERVER_ERROR' });
    expect(t.peek()).toBeNull();
  });
});

describe('restore', () => {
  it('restore without signal returns the cached profile', async () => {
    const t = setup({ tokens: PAIR, profile: CACHED });
    await t.ready;

    const restored = await t.service.restore();

    expect(restored).toEqual({
      status: SessionStatus.SIGNED_IN,
      profile: CACHED,
    });
    expect(t.fetchImpl).not.toHaveBeenCalled();
  });

  it('with no tokens but a profile the session is expired and the profile stays', async () => {
    const t = setup({ profile: CACHED });
    await t.ready;

    expect(await t.service.restore()).toEqual({
      status: SessionStatus.EXPIRED,
      profile: CACHED,
    });
  });

  it('with nothing stored the user is signed out', async () => {
    const t = setup();

    expect(await t.service.restore()).toEqual({
      status: SessionStatus.SIGNED_OUT,
      profile: null,
    });
  });
});

describe('refresh', () => {
  it('two refreshes at once send one request', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [json(200, session('access-2', 'refresh-2'))],
    });
    await t.ready;

    const [first, second] = await Promise.all([
      t.service.refresh(),
      t.service.refresh(),
    ]);

    expect(first).toBe('access-2');
    expect(second).toBe('access-2');
    expect(t.seen).toHaveLength(1);
    expect(t.seen[0].url).toBe(nativePath('refresh'));
    expect(bodyOf(t.seen[0])).toEqual({ refreshToken: 'r1' });
    expect(t.peek()).toEqual({
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
    });
  });

  it('a later refresh sends a new request', async () => {
    const t = setup({
      tokens: PAIR,
      answers: [
        json(200, session('access-2', 'refresh-2')),
        json(200, session('access-3', 'refresh-3')),
      ],
    });

    await t.service.refresh();
    await t.service.refresh();

    expect(t.seen).toHaveLength(2);
    expect(bodyOf(t.seen[1])).toEqual({ refreshToken: 'refresh-2' });
  });

  it('a refused refresh marks the session expired and keeps the profile', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [
        json(401, {
          status: 'UNAUTHORIZED',
          message: 'Tu sesión venció. Inicia sesión de nuevo.',
        }),
      ],
    });
    await t.ready;
    await t.service.restore();

    await expect(t.service.refresh()).resolves.toBeNull();

    expect(t.peek()).toBeNull();
    expect(await t.profiles.read()).toEqual(CACHED);
    expect(t.changes.at(-1)).toEqual({
      status: SessionStatus.EXPIRED,
      profile: CACHED,
    });
    expect(await t.service.accessToken()).toBeNull();
  });

  it('a network failure during refresh keeps the session', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [
        () => Promise.reject(new TypeError('Network request failed')),
        () => Promise.reject(new TypeError('Network request failed')),
        () => Promise.reject(new TypeError('Network request failed')),
      ],
    });
    await t.ready;

    const outcome = t.service.refresh().then(
      () => null,
      (err: unknown) => err,
    );
    await jest.advanceTimersByTimeAsync(60_000);

    expect(await outcome).toMatchObject({ code: 'NETWORK' });
    expect(t.peek()).toEqual(PAIR);
    expect(t.changes).toEqual([]);
    expect(await t.profiles.read()).toEqual(CACHED);
  });

  it('a 503 never ends the session', async () => {
    const down = () =>
      json(503, {
        status: 'NETWORK',
        message:
          'No pudimos verificar tu sesión. Intenta de nuevo en un momento.',
      });
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [down(), down(), down()],
    });

    const outcome = t.service.refresh().then(
      () => null,
      (err: unknown) => err,
    );
    await jest.advanceTimersByTimeAsync(60_000);

    expect(await outcome).toMatchObject({ code: 'NETWORK' });
    expect(t.peek()).toEqual(PAIR);
    expect(t.changes).toEqual([]);
  });

  it('a call that never settles does not end the session either', async () => {
    const t = setup({
      tokens: PAIR,
      answers: [
        () => new Promise<Response>(() => {}),
        () => new Promise<Response>(() => {}),
        () => new Promise<Response>(() => {}),
      ],
    });

    const outcome = t.service.refresh().then(
      () => null,
      (err: unknown) => err,
    );
    await jest.advanceTimersByTimeAsync(300_000);

    expect(await outcome).toMatchObject({ code: 'NETWORK' });
    expect(t.peek()).toEqual(PAIR);
  });

  it('a lost answer is retried soon, and the retry can succeed', async () => {
    const t = setup({
      tokens: PAIR,
      answers: [
        () => Promise.reject(new TypeError('Network request failed')),
        json(200, session('access-2', 'refresh-2')),
      ],
    });

    const result = t.service.refresh();
    await jest.advanceTimersByTimeAsync(5_000);

    expect(await result).toBe('access-2');
    expect(t.seen).toHaveLength(2);
  });

  it('re-reads the Keychain first and uses a pair another runtime already renewed', async () => {
    const t = setup({ tokens: PAIR });
    // This process last saw the old pair...
    expect(await t.service.accessToken()).toBe(PAIR.accessToken);
    // ...and the background task renewed it meanwhile.
    t.overwrite({ accessToken: 'access-bg', refreshToken: 'refresh-bg' });

    expect(await t.service.refresh()).toBe('access-bg');

    expect(t.fetchImpl).not.toHaveBeenCalled();
  });

  it('after a refresh 401 a newer pair in the Keychain keeps the session', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [
        async () => {
          // While this request was in flight the other runtime renewed.
          t.overwrite({ accessToken: 'access-bg', refreshToken: 'refresh-bg' });
          return json(401, { status: 'UNAUTHORIZED' });
        },
      ],
    });
    await t.ready;
    await t.service.accessToken();

    expect(await t.service.refresh()).toBe('access-bg');

    expect(t.peek()).toEqual({
      accessToken: 'access-bg',
      refreshToken: 'refresh-bg',
    });
    expect(t.changes.some(c => c.status === SessionStatus.EXPIRED)).toBe(false);
  });

  it('without tokens a refresh is null and sends nothing', async () => {
    const t = setup();

    expect(await t.service.refresh()).toBeNull();
    expect(t.fetchImpl).not.toHaveBeenCalled();
  });

  it('no error carries a token, a refresh token or the request that held them', async () => {
    const t = setup({
      tokens: { accessToken: 'ACCESS-SECRET', refreshToken: 'REFRESH-SECRET' },
      answers: [
        () => Promise.reject(new TypeError('Network request failed')),
        () => Promise.reject(new TypeError('Network request failed')),
        () => Promise.reject(new TypeError('Network request failed')),
      ],
    });

    const outcome = t.service.refresh().then(
      () => null,
      (err: unknown) => err,
    );
    await jest.advanceTimersByTimeAsync(60_000);

    const printed = inspect(await outcome, { depth: 10 });
    expect(printed).not.toContain('REFRESH-SECRET');
    expect(printed).not.toContain('ACCESS-SECRET');
  });
});

describe('signOut', () => {
  it('signOut revokes, clears the vault and the profile', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [json(204, null)],
    });
    await t.ready;

    await t.service.signOut();

    expect(t.seen).toHaveLength(1);
    expect(t.seen[0].url).toBe(nativePath('logout'));
    expect(t.seen[0].init.method).toBe('POST');
    expect(headerOf(t.seen[0], 'authorization')).toBe(
      `Bearer ${PAIR.accessToken}`,
    );
    expect(t.peek()).toBeNull();
    expect(await t.profiles.read()).toBeNull();
    expect(t.changes.at(-1)).toEqual({
      status: SessionStatus.SIGNED_OUT,
      profile: null,
    });
  });

  it('signOut clears everything even when the revoke fails', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [() => Promise.reject(new TypeError('Network request failed'))],
    });
    await t.ready;

    await expect(t.service.signOut()).resolves.toBeUndefined();

    expect(t.peek()).toBeNull();
    expect(await t.profiles.read()).toBeNull();
  });

  it('with an expired access token it renews first, then revokes the new one', async () => {
    const expired = jwt(NOW - 60_000);
    const t = setup({
      tokens: { accessToken: expired, refreshToken: 'r1' },
      profile: CACHED,
      answers: [json(200, session('access-2', 'refresh-2')), json(204, null)],
    });
    await t.ready;

    await t.service.signOut();

    expect(t.seen.map(s => s.url)).toEqual([
      nativePath('refresh'),
      nativePath('logout'),
    ]);
    expect(headerOf(t.seen[1], 'authorization')).toBe('Bearer access-2');
    expect(t.peek()).toBeNull();
  });

  it('with an expired access token and no signal it still signs out', async () => {
    const expired = jwt(NOW - 60_000);
    const failing = () =>
      Promise.reject(new TypeError('Network request failed'));
    const t = setup({
      tokens: { accessToken: expired, refreshToken: 'r1' },
      profile: CACHED,
      answers: [failing, failing, failing, failing],
    });
    await t.ready;

    const done = t.service.signOut();
    await jest.advanceTimersByTimeAsync(60_000);
    await done;

    expect(t.peek()).toBeNull();
    expect(await t.profiles.read()).toBeNull();
  });

  it('signOut never touches the outbox', async () => {
    // The outbox lives in the same kind of store, under its own keys.
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [json(204, null)],
    });
    await t.ready;
    await t.storage.setItem('klima-onsite:outbox:entry-1', '{"pending":true}');

    await t.service.signOut();

    expect(t.storage.items['klima-onsite:outbox:entry-1']).toBe(
      '{"pending":true}',
    );
  });

  it('losing the session never touches the outbox either', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [json(401, { status: 'UNAUTHORIZED' })],
    });
    await t.ready;
    await t.storage.setItem('klima-onsite:outbox:entry-1', '{"pending":true}');

    await t.service.refresh();

    expect(t.storage.items['klima-onsite:outbox:entry-1']).toBe(
      '{"pending":true}',
    );
  });

  it('signing out with nothing stored sends nothing', async () => {
    const t = setup();

    await t.service.signOut();

    expect(t.fetchImpl).not.toHaveBeenCalled();
  });
});

describe('races and interruptions', () => {
  it('a refresh that lands after signOut does not bring the session back', async () => {
    let release: (response: Response) => void = () => {};
    let requested = false;
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [
        () => {
          requested = true;
          return new Promise<Response>(resolve => (release = resolve));
        },
        json(204, null),
      ],
    });
    await t.ready;

    const renewing = t.service.refresh();
    await jest.advanceTimersByTimeAsync(0);
    expect(requested).toBe(true);
    const leaving = t.service.signOut();
    await jest.advanceTimersByTimeAsync(0);
    release(json(200, session('access-late', 'refresh-late')));
    await jest.advanceTimersByTimeAsync(20_000);
    await leaving;
    await renewing;

    expect(t.peek()).toBeNull();
    expect(await t.profiles.read()).toBeNull();
    expect(t.changes.at(-1)?.status).toBe(SessionStatus.SIGNED_OUT);
    expect(await t.service.accessToken()).toBeNull();
  });

  it('an interrupted sign-in never leaves the new tokens beside the old profile', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [
        json(200, {
          ...session(FRESH('b'), 'refresh-b'),
          user: { ...USER, id: 'u2' },
        }),
      ],
    });
    await t.ready;
    // The app dies after the profile was dropped but before the new one was written.
    const real = t.profiles.write;
    t.profiles.write = async () => {
      throw new Error('killed');
    };

    // The profile cannot be written: the person is in, the old profile is not left behind.
    await t.service.signIn('b@example.com', 'x');
    t.profiles.write = real;

    expect(await t.profiles.read()).toBeNull();
    expect(t.peek()?.refreshToken).toBe('refresh-b');
  });

  it('restore drops a profile that is not the tokens’ owner and renews in the background', async () => {
    const t = setup({
      tokens: { accessToken: jwt(NOW + 3_600_000, 'u2'), refreshToken: 'r2' },
      profile: CACHED, // u1's
      answers: [
        json(200, {
          ...session(FRESH('b'), 'refresh-b'),
          user: { ...USER, id: 'u2', name: 'Beto' },
        }),
      ],
    });
    await t.ready;

    const restored = await t.service.restore();

    expect(restored).toEqual({
      status: SessionStatus.RESTORING,
      profile: null,
    });
    await jest.advanceTimersByTimeAsync(0);
    expect(t.changes.at(-1)?.profile?.user.name).toBe('Beto');
    expect(await t.profiles.read()).toMatchObject({ user: { id: 'u2' } });
  });

  it('restore treats a token it cannot read as not the profile’s', async () => {
    const t = setup({
      tokens: { accessToken: 'not-a-jwt', refreshToken: 'r' },
      profile: CACHED,
      answers: [json(401, { status: 'UNAUTHORIZED' })],
    });
    await t.ready;

    const restored = await t.service.restore();

    expect(restored.profile).toBeNull();
    await jest.advanceTimersByTimeAsync(0);
    expect(t.fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('what a refresh failure may say', () => {
  it.each([400, 403, 404, 409])(
    'a refresh answered %i fails the waiting call as SERVER_ERROR and keeps everything',
    async httpStatus => {
      const t = setup({
        tokens: PAIR,
        profile: CACHED,
        answers: [json(httpStatus, { status: 'BAD_REQUEST' })],
      });
      await t.ready;

      await expect(t.service.refresh()).rejects.toMatchObject({
        code: 'SERVER_ERROR',
      });

      expect(t.peek()).toEqual(PAIR);
      expect(t.changes).toEqual([]);
      expect(t.seen).toHaveLength(1);
    },
  );

  it('a bare 401 (a proxy, not Klima) does not end the session', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [json(401, 'login required')],
    });
    await t.ready;

    await expect(t.service.refresh()).rejects.toMatchObject({
      code: 'SERVER_ERROR',
    });
    expect(t.peek()).toEqual(PAIR);
    expect(t.changes).toEqual([]);
  });

  it('a refresh error carries no token even after an HTTP error body', async () => {
    const t = setup({
      tokens: { accessToken: 'ACCESS-SECRET', refreshToken: 'REFRESH-SECRET' },
      answers: [json(400, { status: 'BAD_REQUEST', message: 'nope' })],
    });

    const err = await t.service.refresh().catch((e: unknown) => e);

    const printed = inspect(err, { depth: 10 });
    expect(printed).not.toContain('REFRESH-SECRET');
    expect(printed).not.toContain('ACCESS-SECRET');
    expect(err).toBeInstanceOf(AppError);
  });

  it('two attempts of 8 s, the second starting inside the 10 s reuse window', async () => {
    expect(REFRESH_ATTEMPT_TIMEOUT_MS).toBe(8_000);
    expect(REFRESH_ATTEMPTS).toBe(2);
    expect(REFRESH_ATTEMPT_TIMEOUT_MS + REFRESH_RETRY_DELAY_MS).toBeLessThan(
      REFRESH_REUSE_WINDOW_MS,
    );
    const hang = () => new Promise<Response>(() => {});
    const t = setup({ tokens: PAIR, answers: [hang, hang] });

    const outcome = t.service.refresh().then(
      () => 'done',
      () => 'failed',
    );
    await jest.advanceTimersByTimeAsync(REFRESH_ATTEMPT_TIMEOUT_MS);
    expect(t.fetchImpl).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(REFRESH_RETRY_DELAY_MS);
    expect(t.fetchImpl).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(REFRESH_ATTEMPT_TIMEOUT_MS);

    expect(await outcome).toBe('failed');
    expect(t.fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('a renewal that timed out leaves the session as it was: signed in, same pair, nothing ended', async () => {
    const hang = () => new Promise<Response>(() => {});
    const t = setup({ tokens: PAIR, profile: CACHED, answers: [hang, hang] });
    await t.ready;
    await t.service.restore();
    const outcome = t.service.refresh().catch(() => 'failed');
    await jest.advanceTimersByTimeAsync(20_000);
    expect(await outcome).toBe('failed');
    expect(t.changes.some(c => c.status === SessionStatus.EXPIRED)).toBe(false);
    expect(t.peek()).toEqual(PAIR);
  });

  it('callers that ask together share one renewal: one request, one rotated pair', async () => {
    const t = setup({
      tokens: PAIR,
      answers: [json(200, session(FRESH('a2'), 'r2'))],
    });
    const [one, two, three] = await Promise.all([
      t.service.refresh(),
      t.service.refresh(),
      t.service.refresh(),
    ]);
    expect(t.fetchImpl).toHaveBeenCalledTimes(1);
    expect([one, two, three]).toEqual([FRESH('a2'), FRESH('a2'), FRESH('a2')]);
  });

  it('a refusal of a token whose earlier answer was lost is not the end the first time (the server may have rotated it); a clean refusal is', async () => {
    const hang = () => new Promise<Response>(() => {});
    const refusal = () =>
      json(401, { status: 'UNAUTHORIZED', message: 'Sesión vencida.' });
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [hang, hang, refusal(), refusal()],
    });
    await t.ready;
    await t.service.restore();
    const lost = t.service.refresh().catch(() => 'failed');
    await jest.advanceTimersByTimeAsync(20_000);
    await lost;
    // The next renewal is refused for the same token: said as «try later», the session stays.
    await expect(t.service.refresh()).rejects.toMatchObject({
      code: 'NETWORK',
    });
    expect(t.changes.some(c => c.status === SessionStatus.EXPIRED)).toBe(false);
    // Refused again with nothing lost in between: now it is the end.
    const last = t.service.refresh();
    await jest.advanceTimersByTimeAsync(5_000);
    expect(await last).toBeNull();
    expect(t.changes.at(-1)?.status).toBe(SessionStatus.EXPIRED);
  });
});

describe('what the answer may be', () => {
  it('an empty or unknown role still signs in', async () => {
    for (const role of ['', 'astronauta']) {
      const t = setup({
        answers: [
          json(200, {
            ...session(FRESH('a'), 'r'),
            user: { ...USER, role },
          }),
        ],
      });

      const profile = await t.service.signIn('ana@example.com', 'x');

      expect(profile.user.role).toBe(role);
      expect(t.peek()?.refreshToken).toBe('r');
    }
  });

  it('a refresh with a bad user still stores the new pair and keeps the profile', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [
        json(200, {
          session: { accessToken: 'access-2', refreshToken: 'refresh-2' },
          user: 5,
          client: null,
        }),
      ],
    });
    await t.ready;

    expect(await t.service.refresh()).toBe('access-2');

    expect(t.peek()).toEqual({
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
    });
    expect(await t.profiles.read()).toEqual(CACHED);
  });
});

describe('a Keychain that fails', () => {
  const mocked = Keychain as unknown as {
    __reset(): void;
    __failNext(method: string): void;
    __failAlways(method: string): void;
    __iosDeleteBeforeAdd(): void;
  };
  const { createKeychainVault } = jest.requireActual<
    typeof import('../../../src/onsite/auth/session-store')
  >('../../../src/onsite/auth/session-store');

  beforeEach(() => mocked.__reset());

  it('a write that fails once keeps the renewed pair in use and saves it later', async () => {
    const vault = createKeychainVault();
    await vault.write(PAIR);
    const t = setup({
      vault,
      profile: CACHED,
      answers: [json(200, session(FRESH('n'), 'refresh-n'))],
    });
    await t.ready;
    mocked.__iosDeleteBeforeAdd();
    mocked.__failNext('setGenericPassword');

    const renewed = await t.service.refresh();

    expect(renewed).toBe(FRESH('n'));
    expect(await vault.read()).toBeNull(); // iOS deleted the old item and the add failed
    expect(await t.service.accessToken()).toBe(FRESH('n')); // the unsaved pair is the session
    await jest.advanceTimersByTimeAsync(0); // the background retry
    expect(await vault.read()).toEqual({
      accessToken: FRESH('n'),
      refreshToken: 'refresh-n',
    }); // the next access saved it
  });

  it('a write that always fails never fails the refresh or the request, and never logs a token', async () => {
    const { logger } = jest.requireMock('~/core/logger') as {
      logger: { error: jest.Mock };
    };
    logger.error.mockClear();
    const vault = createKeychainVault();
    await vault.write(PAIR);
    const t = setup({
      vault,
      profile: CACHED,
      answers: [json(200, session(FRESH('n'), 'refresh-n'))],
    });
    await t.ready;
    mocked.__failAlways('setGenericPassword');

    expect(await t.service.refresh()).toBe(FRESH('n'));
    expect(await t.service.accessToken()).toBe(FRESH('n'));
    await jest.advanceTimersByTimeAsync(0);
    expect(await t.service.accessToken()).toBe(FRESH('n'));
    await jest.advanceTimersByTimeAsync(0);

    expect(logger.error).toHaveBeenCalledTimes(1); // once, not per retry
    expect(inspect(logger.error.mock.calls, { depth: 10 })).not.toContain(
      'refresh-n',
    );
  });

  it('an unreadable vault opens with the cached profile and clears nothing', async () => {
    const vault = createKeychainVault();
    await vault.write(PAIR);
    const t = setup({ vault, profile: CACHED });
    await t.ready;
    mocked.__failNext('getGenericPassword');

    const restored = await t.service.restore();

    expect(restored).toEqual({
      status: SessionStatus.SIGNED_IN,
      profile: CACHED,
    });
    expect(Keychain.resetGenericPassword).not.toHaveBeenCalled();
    expect(await vault.read()).toEqual(PAIR);
    expect(await t.profiles.read()).toEqual(CACHED);
  });

  it('a Keychain failure reaches the person in Spanish, not in the phone’s words', async () => {
    const vault = createKeychainVault();
    const t = setup({
      vault,
      answers: [json(200, session(FRESH('n'), 'refresh-n'))],
    });
    mocked.__failAlways('getGenericPassword');

    const err = await t.service.accessToken().catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).message).toMatch(/sesión guardada/);
    expect((err as AppError).message).not.toMatch(/keychain/i);
  });

  it('signOut clears and emits even when the Keychain throws', async () => {
    const vault = createKeychainVault();
    await vault.write(PAIR);
    const t = setup({ vault, profile: CACHED, answers: [json(204, null)] });
    await t.ready;
    mocked.__failAlways('resetGenericPassword');

    await expect(t.service.signOut()).resolves.toBeUndefined();

    expect(t.changes.at(-1)).toEqual({
      status: SessionStatus.SIGNED_OUT,
      profile: null,
    });
    expect(await t.profiles.read()).toBeNull();
  });
});

describe('an emptied Keychain under a signed-in app', () => {
  it('the next call expires the session and keeps the profile', async () => {
    const t = setup({ tokens: PAIR, profile: CACHED });
    await t.ready;
    await t.service.restore();
    t.overwrite(null);

    expect(await t.service.accessToken()).toBeNull();

    expect(t.changes.at(-1)).toEqual({
      status: SessionStatus.EXPIRED,
      profile: CACHED,
    });
  });
});

describe('signOut is bounded', () => {
  it('a logout that never answers still clears everything after 10 s', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [() => new Promise<Response>(() => {})],
    });
    await t.ready;

    const done = t.service.signOut();
    await jest.advanceTimersByTimeAsync(10_000);
    await done;

    expect(t.peek()).toBeNull();
    expect(await t.profiles.read()).toBeNull();
  });
});

describe('RESTORING', () => {
  it('a transient failure of the background renewal stays RESTORING, and retryRestore finishes it', async () => {
    const fail = () => Promise.reject(new TypeError('Network request failed'));
    const t = setup({
      tokens: PAIR,
      answers: [fail, fail, fail, json(200, session(FRESH('b'), 'refresh-b'))],
    });

    expect(await t.service.restore()).toEqual({
      status: SessionStatus.RESTORING,
      profile: null,
    });
    await jest.advanceTimersByTimeAsync(10_000);
    expect(t.changes.at(-1)?.status).toBe(SessionStatus.RESTORING);

    await t.service.retryRestore();
    await jest.advanceTimersByTimeAsync(1_000);

    expect(t.changes.at(-1)).toMatchObject({
      status: SessionStatus.SIGNED_IN,
      profile: { user: { id: 'u1' } },
    });
  });

  it('retryRestore does nothing when the session is not RESTORING', async () => {
    const t = setup({ tokens: PAIR, profile: CACHED });
    await t.ready;
    await t.service.restore();

    await t.service.retryRestore();

    expect(t.fetchImpl).not.toHaveBeenCalled();
  });

  it('a refused background renewal ends as EXPIRED with no profile', async () => {
    const t = setup({
      tokens: PAIR,
      answers: [json(401, { status: 'UNAUTHORIZED' })],
    });

    await t.service.restore();
    await jest.advanceTimersByTimeAsync(0);

    expect(t.changes.at(-1)).toEqual({
      status: SessionStatus.EXPIRED,
      profile: null,
    });
  });

  it('an unreadable vault with no cached profile is signed out: there is no identity to restore', async () => {
    const t = setup({
      vault: {
        read: async () => {
          throw new Error('keychain locked');
        },
        write: async () => {},
        clear: jest.fn(async () => {}),
      },
    });

    expect(await t.service.restore()).toEqual({
      status: SessionStatus.SIGNED_OUT,
      profile: null,
    });
    // ...and again on the next cold start.
    expect(await t.service.restore()).toEqual({
      status: SessionStatus.SIGNED_OUT,
      profile: null,
    });
  });
});

describe('interleavings', () => {
  it('a refresh that starts during signIn’s profile clear never mixes the two people', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [
        json(200, {
          ...session(FRESH('b'), 'refresh-b'),
          user: { ...USER, id: 'u2' },
        }),
        json(200, {
          ...session(FRESH('x'), 'refresh-x'),
          user: { ...USER, id: 'u2' },
        }),
      ],
    });
    await t.ready;
    const realClear = t.profiles.clear;
    t.profiles.clear = async () => {
      // A refresh begins exactly now, while the old profile is being cleared.
      t.service.refresh().catch(() => undefined);
      await realClear();
    };

    await t.service.signIn('b@example.com', 'x');
    await jest.advanceTimersByTimeAsync(5_000);

    const profile = await t.profiles.read();
    expect(profile?.user.id).toBe('u2');
    expect(t.changes.at(-1)).toMatchObject({
      status: SessionStatus.SIGNED_IN,
      profile: { user: { id: 'u2' } },
    });
    // The renewal that began mid sign-in used B's refresh token, never A's.
    const refreshes = t.seen.filter(request =>
      request.url.endsWith('/refresh'),
    );
    expect(refreshes.map(bodyOf)).toEqual([{ refreshToken: 'refresh-b' }]);
  });

  it('a deadline that expires while a renewal is writing, during signOut, leaves nothing behind', async () => {
    const stuck = memoryVault(PAIR);
    const realWrite = stuck.vault.write;
    let landed = false;
    stuck.vault.write = async tokens => {
      await new Promise<void>(resolve => setTimeout(resolve, 15_000));
      landed = true;
      await realWrite(tokens);
    };
    const t = setup({
      vault: stuck.vault,
      profile: CACHED,
      answers: [
        json(200, session(FRESH('late'), 'refresh-late')),
        json(204, null),
      ],
    });
    await t.ready;

    const renewing = t.service.refresh().catch(() => null);
    await jest.advanceTimersByTimeAsync(100);
    const leaving = t.service.signOut();
    await jest.advanceTimersByTimeAsync(60_000);
    await leaving;
    await renewing;

    expect(landed).toBe(true); // the slow write did finish...
    expect(await t.service.accessToken()).toBeNull(); // ...and the clear came after it
    expect(t.peek()).toBeNull();
    expect(t.changes.at(-1)?.status).toBe(SessionStatus.SIGNED_OUT);
  });

  it('a restore that finishes after a sign-in does not override it', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [
        json(200, {
          ...session(FRESH('b'), 'refresh-b'),
          user: { ...USER, id: 'u2', name: 'Beto' },
        }),
      ],
    });
    await t.ready;
    const realRead = t.profiles.read;
    let finishRead: () => void = () => {};
    t.profiles.read = () =>
      new Promise<CachedProfile | null>(resolve => {
        finishRead = () => {
          realRead().then(resolve);
        };
      });

    const restoring = t.service.restore();
    await t.service.signIn('b@example.com', 'x');
    t.profiles.read = realRead;
    finishRead();
    await restoring;
    await jest.advanceTimersByTimeAsync(1_000);

    expect(t.changes.at(-1)).toMatchObject({
      status: SessionStatus.SIGNED_IN,
      profile: { user: { name: 'Beto' } },
    });
  });

  it('accessToken racing signOut never yields EXPIRED after SIGNED_OUT', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [json(204, null)],
    });
    await t.ready;
    await t.service.restore();

    // A slow Keychain read: the Keychain is emptied while it is still reading.
    const realRead = t.vault.read;
    t.vault.read = async () => {
      await new Promise<void>(resolve => setTimeout(resolve, 50));
      return realRead();
    };
    const racing = t.service.accessToken();
    const leaving = t.service.signOut();
    t.overwrite(null);
    await jest.advanceTimersByTimeAsync(100);
    await racing;
    await leaving;
    await jest.advanceTimersByTimeAsync(1_000);

    const statuses = t.changes.map(c => c.status);
    const out = statuses.lastIndexOf(SessionStatus.SIGNED_OUT);
    expect(out).toBeGreaterThanOrEqual(0);
    expect(statuses.slice(out + 1)).not.toContain(SessionStatus.EXPIRED);
    expect(statuses.at(-1)).toBe(SessionStatus.SIGNED_OUT);
  });

  it('two signOuts at once both finish and leave one clean state', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [json(204, null), json(204, null)],
    });
    await t.ready;

    await Promise.all([t.service.signOut(), t.service.signOut()]);

    expect(t.peek()).toBeNull();
    expect(await t.profiles.read()).toBeNull();
    expect(t.changes.at(-1)?.status).toBe(SessionStatus.SIGNED_OUT);
  });

  it('signIn with an invalid user changes nothing and spends no refresh token', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [
        json(200, {
          session: { accessToken: 'a', refreshToken: 'r' },
          user: 5,
          client: CLIENT,
        }),
      ],
    });
    await t.ready;
    await t.service.restore();
    const before = t.changes.length;

    await expect(t.service.signIn('x@example.com', 'x')).rejects.toMatchObject({
      code: 'SERVER_ERROR',
    });

    expect(t.peek()).toEqual(PAIR);
    expect(await t.profiles.read()).toEqual(CACHED);
    expect(t.changes).toHaveLength(before);
    expect(t.seen).toHaveLength(1); // only the login itself
  });

  it('a profile that cannot be written still opens the session', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [json(200, session(FRESH('n'), 'refresh-n'))],
    });
    await t.ready;
    t.profiles.write = async () => {
      throw new Error('disk full');
    };

    await t.service.refresh();

    expect(t.changes.at(-1)?.status).toBe(SessionStatus.SIGNED_IN);
  });
});

describe('storage that never answers', () => {
  const never = () => new Promise<never>(() => {});

  it('signOut still ends, clears what it can and emits SIGNED_OUT', async () => {
    const held = memoryVault(PAIR);
    held.vault.clear = never;
    const t = setup({ vault: held.vault, answers: [json(204, null)] });

    const done = t.service.signOut();
    await jest.advanceTimersByTimeAsync(30_000);
    await done;

    expect(t.changes.at(-1)?.status).toBe(SessionStatus.SIGNED_OUT);
  });

  it('a renewal whose Keychain write never answers still settles', async () => {
    const held = memoryVault(PAIR);
    held.vault.write = never;
    const t = setup({
      vault: held.vault,
      profile: CACHED,
      answers: [json(200, session(FRESH('n'), 'refresh-n'))],
    });
    await t.ready;

    const outcome = t.service.refresh();
    await jest.advanceTimersByTimeAsync(10_000);

    expect(await outcome).toBe(FRESH('n'));
  });

  it('a signIn whose write never answers fails instead of hanging', async () => {
    const held = memoryVault(null);
    held.vault.write = never;
    const t = setup({
      vault: held.vault,
      answers: [json(200, session(FRESH('n'), 'r'))],
    });

    const outcome = t.service.signIn('a@example.com', 'x').then(
      () => 'in',
      () => 'failed',
    );
    await jest.advanceTimersByTimeAsync(30_000);

    expect(['in', 'failed']).toContain(await outcome);
  });
});

describe('a phone that cannot decode a JWT', () => {
  function withoutAtob<T>(run: () => Promise<T>): Promise<T> {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'atob');
    Object.defineProperty(globalThis, 'atob', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    return run().finally(() => {
      if (original) Object.defineProperty(globalThis, 'atob', original);
    });
  }

  it('keeps the cached profile: nothing proves it is not theirs', async () => {
    const t = setup({
      tokens: { accessToken: jwt(NOW + 3_600_000, 'u2'), refreshToken: 'r2' },
      profile: CACHED,
    });
    await t.ready;

    const restored = await withoutAtob(() => t.service.restore());

    expect(restored).toEqual({
      status: SessionStatus.SIGNED_IN,
      profile: CACHED,
    });
    expect(await t.profiles.read()).toEqual(CACHED);
  });

  it('an atob that throws keeps it too', async () => {
    const t = setup({
      tokens: { accessToken: 'abc.def!.sig', refreshToken: 'r2' },
      profile: CACHED,
    });
    await t.ready;
    const real = globalThis.atob;
    globalThis.atob = () => {
      throw new Error('bad base64');
    };
    try {
      const restored = await t.service.restore();
      expect(restored.status).toBe(SessionStatus.SIGNED_IN);
    } finally {
      globalThis.atob = real;
    }
  });
});

describe('a sign-out that survives broken storage', () => {
  const never = () => new Promise<never>(() => {});

  it('a vault operation that never settles does not stop the clears queued behind it', async () => {
    const held = memoryVault(PAIR);
    held.vault.write = never; // the head of the queue hangs for good
    const t = setup({
      vault: held.vault,
      profile: CACHED,
      answers: [json(200, session(FRESH('n'), 'refresh-n')), json(204, null)],
    });
    await t.ready;
    await t.service.restore();
    const renewing = t.service.refresh().catch(() => null);
    await jest.advanceTimersByTimeAsync(100);

    const done = t.service.signOut();
    await jest.advanceTimersByTimeAsync(30_000);
    await done;
    await renewing;

    expect(held.peek()).toBeNull(); // the clear ran once the hung write was abandoned
    expect(t.changes.at(-1)?.status).toBe(SessionStatus.SIGNED_OUT);
  });

  it('after a sign-out whose vault clear failed, nothing reads the old tokens and nothing expires', async () => {
    const held = memoryVault(PAIR);
    held.vault.clear = async () => {
      throw new Error('keychain locked');
    };
    const t = setup({
      vault: held.vault,
      profile: CACHED,
      answers: [json(204, null), json(401, { status: 'UNAUTHORIZED' })],
    });
    await t.ready;
    await t.service.restore();

    await t.service.signOut();

    expect(held.peek()).toEqual(PAIR); // still on disk...
    expect(await t.service.accessToken()).toBeNull(); // ...and never read
    await expect(t.service.refresh()).resolves.toBeNull();
    expect(t.changes.map(c => c.status)).not.toContain(SessionStatus.EXPIRED);
    expect(t.changes.at(-1)?.status).toBe(SessionStatus.SIGNED_OUT);
  });

  it('a cold start that finds the signed-out marker is signed out and retries the clears', async () => {
    const t = setup({ tokens: PAIR, profile: CACHED });
    await t.ready;
    await t.storage.setItem(OnsiteStorageKey.SIGNED_OUT, '1');

    const restored = await t.service.restore();

    expect(restored).toEqual({
      status: SessionStatus.SIGNED_OUT,
      profile: null,
    });
    expect(t.peek()).toBeNull();
    expect(await t.profiles.read()).toBeNull();
    expect(await t.service.accessToken()).toBeNull();
  });

  it('signing in again after that works, persists, and removes the marker', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [json(200, session(FRESH('b'), 'refresh-b'))],
    });
    await t.ready;
    await t.storage.setItem(OnsiteStorageKey.SIGNED_OUT, '1');
    await t.service.restore();

    await t.service.signIn('b@example.com', 'x');

    expect(t.peek()).toEqual({
      accessToken: FRESH('b'),
      refreshToken: 'refresh-b',
    });
    expect(t.storage.items[OnsiteStorageKey.SIGNED_OUT]).toBeUndefined();
    expect(await t.service.accessToken()).toBe(FRESH('b'));
  });

  it('a marker that cannot be removed leaves the next cold start signed out', async () => {
    const t = setup({
      answers: [json(200, session(FRESH('b'), 'refresh-b'))],
    });
    await t.storage.setItem(OnsiteStorageKey.SIGNED_OUT, '1');
    const realRemove = t.storage.removeItem;
    t.storage.removeItem = async key => {
      if (key === OnsiteStorageKey.SIGNED_OUT) throw new Error('disk full');
      await realRemove(key);
    };
    await t.service.restore();
    await t.service.signIn('b@example.com', 'x');
    expect(t.changes.at(-1)?.status).toBe(SessionStatus.SIGNED_IN);

    const next = setup({ tokens: t.peek() });
    await next.storage.setItem(OnsiteStorageKey.SIGNED_OUT, '1');
    expect(await next.service.restore()).toEqual({
      status: SessionStatus.SIGNED_OUT,
      profile: null,
    });
  });

  it('signOut writes the marker even when the clears fail', async () => {
    const held = memoryVault(PAIR);
    held.vault.clear = async () => {
      throw new Error('keychain locked');
    };
    const t = setup({ vault: held.vault, answers: [json(204, null)] });

    await t.service.signOut();

    expect(t.storage.items[OnsiteStorageKey.SIGNED_OUT]).toBe('1');
  });
});

describe('restore always settles', () => {
  const never = () => new Promise<never>(() => {});

  it('a hanging reinstall check does not hang restore', async () => {
    const t = setup({ tokens: PAIR, profile: CACHED, freshInstall: true });
    await t.ready;
    t.storage.getItem = async key =>
      key === OnsiteStorageKey.INSTALLED ? never() : null;

    const settled = t.service.restore().then(() => 'settled');
    await jest.advanceTimersByTimeAsync(10_000);

    expect(await settled).toBe('settled');
  });

  it('a Keychain that always throws and nothing cached: signed out, every cold start', async () => {
    for (let start = 0; start < 2; start += 1) {
      const t = setup({
        vault: {
          read: async () => {
            throw new Error('keychain locked');
          },
          write: async () => {},
          clear: async () => {},
        },
      });
      expect(await t.service.restore()).toEqual({
        status: SessionStatus.SIGNED_OUT,
        profile: null,
      });
    }
  });
});

describe('sign-in under stress', () => {
  it('a sign-in whose storage step fails leaves no half-signed-in person', async () => {
    const held = memoryVault(null);
    held.vault.write = async () => {
      throw new Error('keychain locked');
    };
    const t = setup({
      vault: held.vault,
      answers: [json(200, session(FRESH('b'), 'refresh-b'))],
    });
    await t.service.restore();
    const before = t.changes.length;

    await expect(t.service.signIn('b@example.com', 'x')).rejects.toMatchObject({
      message: expect.stringMatching(/sesión guardada/),
    });

    expect(t.changes).toHaveLength(before);
    expect(await t.service.accessToken()).toBeNull();
  });

  it('a sign-in during a sign-out waits for it', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [json(204, null), json(200, session(FRESH('b'), 'refresh-b'))],
    });
    await t.ready;

    const leaving = t.service.signOut();
    const entering = t.service.signIn('b@example.com', 'x');
    await jest.advanceTimersByTimeAsync(5_000);
    await Promise.all([leaving, entering]);

    expect(t.seen.map(s => s.url)).toEqual([
      nativePath('logout'),
      nativePath('login'),
    ]);
    expect(t.peek()).toEqual({
      accessToken: FRESH('b'),
      refreshToken: 'refresh-b',
    });
    expect(t.changes.at(-1)?.status).toBe(SessionStatus.SIGNED_IN);
  });

  it('retryRestore never puts RESTORING over a session that already came back', async () => {
    const t = setup({
      tokens: PAIR,
      answers: [json(200, session(FRESH('b'), 'refresh-b'))],
    });
    await t.service.restore(); // RESTORING, renewal under way
    const retrying = t.service.retryRestore();
    await jest.advanceTimersByTimeAsync(1_000);
    await retrying;

    expect(t.changes.at(-1)?.status).toBe(SessionStatus.SIGNED_IN);
    const statuses = t.changes.map(c => c.status);
    expect(statuses.lastIndexOf(SessionStatus.RESTORING)).toBeLessThan(
      statuses.indexOf(SessionStatus.SIGNED_IN),
    );
  });

  it('three refresh attempts read the Keychain once', async () => {
    const fail = () => Promise.reject(new TypeError('Network request failed'));
    const t = setup({ tokens: PAIR, answers: [fail, fail, fail] });

    const outcome = t.service.refresh().catch(() => null);
    await jest.advanceTimersByTimeAsync(10_000);
    await outcome;

    expect(t.vault.reads).toBe(1);
  });
});

describe('an abandoned write that lands late', () => {
  /** A vault whose first write takes `ms` to reach the disk; the rest are immediate. */
  function slowFirstWrite(initial: StoredTokens | null, ms: number) {
    const held = memoryVault(initial);
    const realWrite = held.vault.write;
    let calls = 0;
    held.vault.write = async tokens => {
      calls += 1;
      if (calls === 1) {
        await new Promise<void>(resolve => setTimeout(resolve, ms));
      }
      await realWrite(tokens);
    };
    return held;
  }

  it('A renews (write stalls, abandoned), A signs out, B signs in, A′ lands: the vault ends with B', async () => {
    const held = slowFirstWrite(PAIR, 20_000);
    const t = setup({
      vault: held.vault,
      profile: CACHED,
      answers: [
        json(200, session(FRESH('a2'), 'refresh-a2')),
        json(204, null),
        json(200, {
          ...session(FRESH('b'), 'refresh-b'),
          user: { ...USER, id: 'u2' },
        }),
      ],
    });
    await t.ready;

    const renewing = t.service.refresh().catch(() => null);
    await jest.advanceTimersByTimeAsync(4_000); // A's write is abandoned
    const leaving = t.service.signOut();
    await jest.advanceTimersByTimeAsync(3_000);
    await leaving;
    await renewing;
    const entering = t.service.signIn('b@example.com', 'x');
    await jest.advanceTimersByTimeAsync(1_000);
    await entering;
    expect(held.peek()).toEqual({
      accessToken: FRESH('b'),
      refreshToken: 'refresh-b',
    });

    await jest.advanceTimersByTimeAsync(30_000); // A′ lands, then the correction

    expect(held.peek()).toEqual({
      accessToken: FRESH('b'),
      refreshToken: 'refresh-b',
    });
    expect(await t.service.accessToken()).toBe(FRESH('b'));
    expect(t.storage.items[OnsiteStorageKey.SIGNED_OUT]).toBeUndefined();
  });

  it('currentTokens never returns A′ once B is in, even at the instant A′ lands', async () => {
    const held = slowFirstWrite(PAIR, 12_000);
    const t = setup({
      vault: held.vault,
      profile: CACHED,
      answers: [
        json(200, session(FRESH('a2'), 'refresh-a2')),
        json(204, null),
        json(200, session(FRESH('b'), 'refresh-b')),
      ],
    });
    await t.ready;
    const seenTokens: Array<string | null> = [];
    const renewing = t.service.refresh().catch(() => null);
    await jest.advanceTimersByTimeAsync(3_500);
    const leaving = t.service.signOut();
    await jest.advanceTimersByTimeAsync(1_500);
    await leaving;
    await renewing;
    const entering = t.service.signIn('b@example.com', 'x');
    for (let step = 0; step < 20; step += 1) {
      await jest.advanceTimersByTimeAsync(500);
      seenTokens.push(await t.service.accessToken());
    }
    await entering;

    expect(seenTokens).not.toContain(FRESH('a2'));
    expect(held.peek()?.refreshToken).toBe('refresh-b');
  });

  it('a signed-out phone is cleared when the abandoned write lands', async () => {
    const held = slowFirstWrite(PAIR, 20_000);
    const t = setup({
      vault: held.vault,
      profile: CACHED,
      answers: [json(200, session(FRESH('a2'), 'refresh-a2')), json(204, null)],
    });
    await t.ready;
    const renewing = t.service.refresh().catch(() => null);
    await jest.advanceTimersByTimeAsync(4_000);
    const leaving = t.service.signOut();
    await jest.advanceTimersByTimeAsync(10_000);
    await leaving;
    await renewing;

    await jest.advanceTimersByTimeAsync(30_000);

    expect(held.peek()).toBeNull();
  });

  it('a profile write that lands late does not bring back the previous person', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [json(200, session(FRESH('a2'), 'refresh-a2')), json(204, null)],
    });
    await t.ready;
    const realSet = t.storage.setItem;
    let stalled = 0;
    t.storage.setItem = async (key, value) => {
      if (key === OnsiteStorageKey.PROFILE && stalled === 0) {
        stalled += 1;
        await new Promise<void>(resolve => setTimeout(resolve, 20_000));
      }
      return realSet(key, value);
    };
    const renewing = t.service.refresh().catch(() => null);
    await jest.advanceTimersByTimeAsync(4_000);
    const leaving = t.service.signOut();
    await jest.advanceTimersByTimeAsync(10_000);
    await leaving;
    await renewing;

    await jest.advanceTimersByTimeAsync(30_000);

    expect(await t.profiles.read()).toBeNull();
  });

  it('a signIn whose vault write timed out and lands later leaves nothing of B behind', async () => {
    const held = slowFirstWrite(null, 20_000);
    const t = setup({
      vault: held.vault,
      profile: CACHED,
      answers: [json(200, session(FRESH('b'), 'refresh-b'))],
    });
    await t.ready;
    await t.service.restore(); // no tokens, a profile: EXPIRED

    const entering = t.service.signIn('b@example.com', 'x').then(
      () => 'in',
      () => 'failed',
    );
    await jest.advanceTimersByTimeAsync(5_000);
    expect(await entering).toBe('failed');

    await jest.advanceTimersByTimeAsync(30_000); // B's write lands late

    expect(held.peek()).toBeNull();
    expect(await t.service.accessToken()).toBeNull();
  });
});

describe('failing closed', () => {
  it('an unreadable signed-out marker is SIGNED_OUT and clears nothing', async () => {
    const t = setup({ tokens: PAIR, profile: CACHED });
    await t.ready;
    t.storage.getItem = async key => {
      if (key === OnsiteStorageKey.SIGNED_OUT) throw new Error('disk error');
      return t.storage.items[key] ?? null;
    };

    const restored = await t.service.restore();

    expect(restored).toEqual({
      status: SessionStatus.SIGNED_OUT,
      profile: null,
    });
    expect(t.peek()).toEqual(PAIR);
    expect(await t.profiles.read()).toEqual(CACHED);
    expect(await t.service.accessToken()).toBeNull();
  });

  it('a reinstall check that did not finish is SIGNED_OUT and clears nothing', async () => {
    const t = setup({ tokens: PAIR, profile: CACHED, freshInstall: true });
    await t.ready;
    t.storage.getItem = async key =>
      key === OnsiteStorageKey.INSTALLED
        ? new Promise<never>(() => {})
        : t.storage.items[key] ?? null;

    const settled = t.service.restore();
    await jest.advanceTimersByTimeAsync(10_000);

    expect(await settled).toEqual({
      status: SessionStatus.SIGNED_OUT,
      profile: null,
    });
    expect(t.peek()).toEqual(PAIR);
    expect(await t.profiles.read()).toEqual(CACHED);
  });

  it('a reinstall check that throws is SIGNED_OUT too', async () => {
    const t = setup({ tokens: PAIR, profile: CACHED, freshInstall: true });
    await t.ready;
    t.storage.setItem = async () => {
      throw new Error('disk full');
    };

    expect(await t.service.restore()).toEqual({
      status: SessionStatus.SIGNED_OUT,
      profile: null,
    });
  });
});

describe('retryRestore after the state moved on', () => {
  it('has no side effect when the renewal finishes while it reads', async () => {
    let release: (answer: Response) => void = () => undefined;
    const t = setup({
      tokens: PAIR,
      answers: [
        () =>
          new Promise<Response>(resolve => {
            release = resolve;
          }),
        json(200, session(FRESH('c'), 'refresh-c')),
      ],
    });
    await t.service.restore(); // RESTORING, the renewal waits for its answer
    const realRead = t.vault.read;
    let openGate: () => void = () => undefined;
    const gate = new Promise<void>(resolve => {
      openGate = resolve;
    });
    t.vault.read = async () => {
      const stale = await realRead();
      await gate; // a read that began while RESTORING and ends after
      return stale;
    };

    const retrying = t.service.retryRestore();
    await jest.advanceTimersByTimeAsync(10);
    release(json(200, session(FRESH('b'), 'refresh-b')));
    await jest.advanceTimersByTimeAsync(10);
    expect(t.changes.at(-1)?.status).toBe(SessionStatus.SIGNED_IN);
    const emitted = t.changes.length;
    openGate();
    await jest.advanceTimersByTimeAsync(10);
    await retrying;

    expect(t.vault.reads).toBe(3); // restore 2, the retry's own read, and no renewal after it
    expect(t.seen).toHaveLength(1); // no second rotation
    expect(t.changes).toHaveLength(emitted);
    t.vault.read = realRead;
    // lastSeen is still the pair the renewal wrote: the next renewal is a real one.
    expect(await t.service.refresh()).toBe(FRESH('c'));
    expect(t.seen).toHaveLength(2);
  });
});

describe('reads while an abandoned write is still unsettled', () => {
  /** Writes reach the disk after the given delays, in call order; the rest are immediate. */
  function vaultWithDelays(initial: StoredTokens | null, delays: number[]) {
    const held = memoryVault(initial);
    const realWrite = held.vault.write;
    held.vault.write = async tokens => {
      const delay = delays.shift() ?? 0;
      if (delay > 0) {
        await new Promise<void>(resolve => setTimeout(resolve, delay));
      }
      await realWrite(tokens);
    };
    return held;
  }
  const B_PAIR = { accessToken: FRESH('b'), refreshToken: 'refresh-b' };

  /** A renews (write stalls 20 s, abandoned), A signs out, B signs in. A′ has not landed yet. */
  async function untilBIsIn(held: ReturnType<typeof vaultWithDelays>) {
    const t = setup({
      vault: held.vault,
      profile: CACHED,
      answers: [
        json(200, session(FRESH('a2'), 'refresh-a2')),
        json(204, null),
        json(200, session(FRESH('b'), 'refresh-b')),
        json(200, session(FRESH('b2'), 'refresh-b2')),
      ],
    });
    await t.ready;
    const renewing = t.service.refresh().catch(() => null);
    await jest.advanceTimersByTimeAsync(4_000);
    const leaving = t.service.signOut();
    await jest.advanceTimersByTimeAsync(3_000);
    await leaving;
    await renewing;
    const entering = t.service.signIn('b@example.com', 'x');
    await jest.advanceTimersByTimeAsync(1_000);
    await entering;
    return t;
  }

  it('between A′ landing and its correction a read returns B, never A′, and the vault ends with B', async () => {
    // A′ lands after 20 s; B's own write is immediate; the correction takes 1 s to reach the disk.
    const held = vaultWithDelays(PAIR, [20_000, 0, 1_000]);
    const t = await untilBIsIn(held);
    const samples: Array<string | null> = [];
    let windowSamples = 0;
    for (let step = 0; step < 400; step += 1) {
      await jest.advanceTimersByTimeAsync(100);
      const inVault = held.peek()?.accessToken;
      const read = await t.service.accessToken();
      samples.push(read);
      if (inVault === FRESH('a2')) windowSamples += 1;
    }

    expect(windowSamples).toBeGreaterThan(0); // the stale pair really sat in the Keychain while we read
    expect(samples).not.toContain(FRESH('a2'));
    expect(new Set(samples)).toEqual(new Set([FRESH('b')]));
    expect(held.peek()).toEqual(B_PAIR);
  });

  it('a renewal inside the window spends the refresh token of B, not the one that landed late', async () => {
    const held = vaultWithDelays(PAIR, [20_000, 0, 1_000]);
    const t = await untilBIsIn(held);
    t.seen.length = 0;
    let renewed: Promise<string | null> | null = null;
    for (let step = 0; step < 400 && !renewed; step += 1) {
      await jest.advanceTimersByTimeAsync(100);
      if (held.peek()?.accessToken === FRESH('a2')) {
        renewed = t.service.refresh();
      }
    }
    expect(renewed).not.toBeNull();
    await jest.advanceTimersByTimeAsync(5_000);
    await renewed;

    expect(t.seen).toHaveLength(1);
    expect(bodyOf(t.seen[0])).toEqual({ refreshToken: 'refresh-b' });
  });

  it('once everything settled the Keychain is read again', async () => {
    const held = vaultWithDelays(PAIR, [20_000, 0, 1_000]);
    const t = await untilBIsIn(held);
    await jest.advanceTimersByTimeAsync(40_000);
    held.overwrite({ accessToken: FRESH('c'), refreshToken: 'refresh-c' });

    expect(await t.service.accessToken()).toBe(FRESH('c'));
  });
});

describe('a restore that failed because storage was slow', () => {
  const GONE = { status: SessionStatus.SIGNED_OUT, profile: null };

  /** The first `hangs` reads of `key` never answer. */
  function slowAt(
    t: ReturnType<typeof setup>,
    key: OnsiteStorageKey,
    hangs: number,
  ) {
    const calls = { count: 0 };
    t.storage.getItem = async k => {
      if (k === key) {
        calls.count += 1;
        if (calls.count <= hangs) return new Promise<never>(() => {});
      }
      return t.storage.items[k] ?? null;
    };
    return calls;
  }

  it('retryRestore brings the session back once storage answers', async () => {
    const t = setup({ tokens: PAIR, profile: CACHED });
    await t.ready;
    slowAt(t, OnsiteStorageKey.INSTALLED, 1);
    const first = t.service.restore();
    await jest.advanceTimersByTimeAsync(4_000);
    expect(await first).toEqual(GONE);
    expect(await t.service.accessToken()).toBeNull();

    await t.service.retryRestore();

    expect(t.changes.at(-1)).toMatchObject({ status: SessionStatus.SIGNED_IN });
    expect(await t.service.accessToken()).toBe(PAIR.accessToken);
  });

  it('a slow marker read is retryable too', async () => {
    const t = setup({ tokens: PAIR, profile: CACHED });
    await t.ready;
    slowAt(t, OnsiteStorageKey.SIGNED_OUT, 1);
    const first = t.service.restore();
    await jest.advanceTimersByTimeAsync(4_000);
    expect(await first).toEqual(GONE);

    await t.service.retryRestore();

    expect(t.changes.at(-1)).toMatchObject({ status: SessionStatus.SIGNED_IN });
  });

  it('retries once by itself a few seconds later, with no call from the shell', async () => {
    const t = setup({ tokens: PAIR, profile: CACHED });
    await t.ready;
    slowAt(t, OnsiteStorageKey.INSTALLED, 1);
    const first = t.service.restore();
    await jest.advanceTimersByTimeAsync(4_000);
    await first;
    expect(t.changes.at(-1)?.status).toBe(SessionStatus.SIGNED_OUT);

    await jest.advanceTimersByTimeAsync(RESTORE_AUTO_RETRY_MS + 100);

    expect(t.changes.at(-1)).toMatchObject({ status: SessionStatus.SIGNED_IN });
  });

  it('the automatic retry happens once: a second timeout waits for the shell', async () => {
    const t = setup({ tokens: PAIR, profile: CACHED });
    await t.ready;
    const calls = slowAt(t, OnsiteStorageKey.INSTALLED, 2);
    const first = t.service.restore();
    await jest.advanceTimersByTimeAsync(4_000);
    await first;
    await jest.advanceTimersByTimeAsync(RESTORE_AUTO_RETRY_MS + 4_000);
    expect(calls.count).toBe(2);
    expect(t.changes.at(-1)?.status).toBe(SessionStatus.SIGNED_OUT);

    await jest.advanceTimersByTimeAsync(60_000);
    expect(calls.count).toBe(2);
    await t.service.retryRestore(); // the shell asks: the third read answers

    expect(t.changes.at(-1)).toMatchObject({ status: SessionStatus.SIGNED_IN });
  });

  it('never retries after a sign-in', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [json(200, session(FRESH('b'), 'refresh-b'))],
    });
    await t.ready;
    const calls = slowAt(t, OnsiteStorageKey.INSTALLED, 1);
    const first = t.service.restore();
    await jest.advanceTimersByTimeAsync(4_000);
    await first;
    await t.service.signIn('b@example.com', 'x');

    await jest.advanceTimersByTimeAsync(RESTORE_AUTO_RETRY_MS * 4);
    await t.service.retryRestore();

    expect(calls.count).toBe(1);
    expect(await t.service.accessToken()).toBe(FRESH('b'));
  });

  it('never retries after a sign-out', async () => {
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [json(204, null)],
    });
    await t.ready;
    const calls = slowAt(t, OnsiteStorageKey.INSTALLED, 1);
    const first = t.service.restore();
    await jest.advanceTimersByTimeAsync(4_000);
    await first;
    const leaving = t.service.signOut();
    await jest.advanceTimersByTimeAsync(2_000);
    await leaving;

    await jest.advanceTimersByTimeAsync(RESTORE_AUTO_RETRY_MS * 4);
    await t.service.retryRestore();

    expect(calls.count).toBe(1);
    expect(t.changes.at(-1)?.status).toBe(SessionStatus.SIGNED_OUT);
    expect(await t.service.accessToken()).toBeNull();
  });

  it('a real signed-out marker is not retryable', async () => {
    const t = setup({ tokens: PAIR, profile: CACHED });
    await t.ready;
    t.storage.items[OnsiteStorageKey.SIGNED_OUT] = '1';
    await t.service.restore();
    const emitted = t.changes.length;
    const reads = jest.spyOn(t.storage, 'getItem');

    await t.service.retryRestore();
    await jest.advanceTimersByTimeAsync(RESTORE_AUTO_RETRY_MS * 4);

    expect(reads).not.toHaveBeenCalled();
    expect(t.changes).toHaveLength(emitted);
    expect(await t.service.accessToken()).toBeNull();
  });

  it('a marker that fails to read (not slow) is not retryable', async () => {
    const t = setup({ tokens: PAIR, profile: CACHED });
    await t.ready;
    t.storage.getItem = async key => {
      if (key === OnsiteStorageKey.SIGNED_OUT) throw new Error('disk error');
      return t.storage.items[key] ?? null;
    };
    await t.service.restore();
    const reads = jest.spyOn(t.storage, 'getItem');

    await t.service.retryRestore();
    await jest.advanceTimersByTimeAsync(RESTORE_AUTO_RETRY_MS * 4);

    expect(reads).not.toHaveBeenCalled();
    expect(await t.service.accessToken()).toBeNull();
  });
});
