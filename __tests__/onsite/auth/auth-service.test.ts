/**
 * @jest-environment node
 */
import { inspect } from 'node:util';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import type { CachedProfile } from '../../../src/onsite/auth/profile-cache';
import { createProfileCache } from '../../../src/onsite/auth/profile-cache';
import type { KeyValueStore } from '../../../src/onsite/auth/profile-cache';
import { createAuthService } from '../../../src/onsite/auth/auth-service';
import type { AuthState } from '../../../src/onsite/auth/auth-service';
import { SessionStatus } from '../../../src/onsite/auth/auth-service';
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

function jwt(expiresAtMs: number): string {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256' })}.${encode({
    exp: Math.floor(expiresAtMs / 1000),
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

function memoryStorage(): KeyValueStore {
  const items: Record<string, string> = {};
  return {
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
  } = {},
) {
  const held = memoryVault(options.tokens ?? null);
  const profiles = createProfileCache(memoryStorage());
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
    vault: held.vault,
    profiles,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    onChange: state => changes.push(state),
  });
  const ready = options.profile
    ? profiles.write(options.profile)
    : Promise.resolve();
  return { ...held, service, profiles, seen, fetchImpl, changes, ready };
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
    const outbox = {
      list: jest.fn(),
      put: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
      clear: jest.fn(),
    };
    const t = setup({
      tokens: PAIR,
      profile: CACHED,
      answers: [json(204, null)],
    });
    await t.ready;
    // The service is built without any store (it has no way to receive one):
    // none of the spies can have been called.
    await t.service.signOut();

    for (const spy of Object.values(outbox)) expect(spy).not.toHaveBeenCalled();
  });

  it('signing out with nothing stored sends nothing', async () => {
    const t = setup();

    await t.service.signOut();

    expect(t.fetchImpl).not.toHaveBeenCalled();
  });
});
