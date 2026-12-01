/**
 * @jest-environment node
 */
import { createOnsiteApi } from '../../../src/onsite/net/api';
import { createAuthService } from '../../../src/onsite/auth/auth-service';
import { createProfileCache } from '../../../src/onsite/auth/profile-cache';
import type {
  StoredTokens,
  TokenVault,
} from '../../../src/onsite/auth/session-store';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

const BASE_URL = 'https://onsite.test';
const OLD: StoredTokens = { accessToken: 'access-old', refreshToken: 'r1' };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function jwtFor(sub: string, ms = 3_600_000): string {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256' })}.${encode({
    sub,
    exp: Math.floor((Date.now() + ms) / 1000),
  })}.sig`;
}

function build(
  route: (url: string, token: string | null) => Promise<Response>,
  initial: StoredTokens = OLD,
) {
  let stored: StoredTokens | null = initial;
  const vault: TokenVault = {
    read: async () => stored,
    write: async tokens => {
      stored = tokens;
    },
    clear: async () => {
      stored = null;
    },
  };
  const items: Record<string, string> = {};
  const storage = {
    getItem: async key => items[key] ?? null,
    setItem: async (key, value) => {
      items[key] = value;
    },
    removeItem: async key => {
      delete items[key];
    },
  };
  const profiles = createProfileCache(storage);
  const calls: string[] = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    return route(url, new Headers(init?.headers).get('authorization'));
  }) as unknown as typeof fetch;
  const service = createAuthService({
    baseUrl: BASE_URL,
    vault,
    profiles,
    storage,
    fetchImpl,
    onChange: () => {},
  });
  const api = createOnsiteApi({
    baseUrl: BASE_URL,
    tokens: service,
    fetchImpl,
  });
  return { api, service, calls, peek: () => stored };
}

const RENEWED = {
  user: {
    id: 'u1',
    email: 'a@b.c',
    role: 'residente',
    created_at: '',
    updated_at: '',
  },
  session: { accessToken: 'access-new', refreshToken: 'r2' },
  client: { reportScreen: true, minVersion: null },
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('api over the session service', () => {
  it('two calls that both get a 401 send one refresh', async () => {
    const t = build(async (url, token) => {
      if (url.endsWith('/api/auth/native/refresh')) return json(200, RENEWED);
      return token === 'Bearer access-new'
        ? json(200, { ok: url })
        : json(401, { status: 'UNAUTHORIZED' });
    });

    const [a, b] = await Promise.all([
      t.api.request('/api/a', { timeoutMs: 5000 }),
      t.api.request('/api/b', { timeoutMs: 5000 }),
    ]);

    expect(a).toEqual({ ok: `${BASE_URL}/api/a` });
    expect(b).toEqual({ ok: `${BASE_URL}/api/b` });
    expect(
      t.calls.filter(url => url.endsWith('/api/auth/native/refresh')),
    ).toHaveLength(1);
  });

  it('a call whose deadline runs out during a refresh fails, and the refresh still stores the pair', async () => {
    const t = build(async url =>
      url.endsWith('/api/auth/native/refresh')
        ? new Promise<Response>(resolve =>
            setTimeout(() => resolve(json(200, RENEWED)), 2_000),
          )
        : json(401, { status: 'UNAUTHORIZED' }),
    );

    const outcome = t.api.request('/api/a', { timeoutMs: 1_000 }).then(
      () => null,
      (err: unknown) => err,
    );
    await jest.advanceTimersByTimeAsync(1_000);
    expect(await outcome).toMatchObject({ code: 'NETWORK' });
    expect(t.peek()).toEqual(OLD);

    await jest.advanceTimersByTimeAsync(1_000);

    expect(t.peek()).toEqual({ accessToken: 'access-new', refreshToken: 'r2' });
  });

  it('a 401 for a call that began under another person is never replayed under the new one', async () => {
    const tokenA = jwtFor('u1');
    const tokenB = jwtFor('u2');
    let release: () => void = () => {};
    const uploadsSeen: Array<string | null> = [];
    const t = build(
      async (url, token) => {
        if (url.endsWith('/api/upload')) {
          uploadsSeen.push(token);
          if (uploadsSeen.length === 1) {
            await new Promise<void>(resolve => (release = resolve));
            return json(401, { status: 'UNAUTHORIZED' });
          }
          return json(200, { ok: true });
        }
        if (url.endsWith('/api/auth/native/login')) {
          return json(200, {
            user: { ...RENEWED.user, id: 'u2' },
            session: { accessToken: tokenB, refreshToken: 'rB' },
            client: RENEWED.client,
          });
        }
        return new Response(null, { status: 204 });
      },
      { accessToken: tokenA, refreshToken: 'rA' },
    );
    const outcome = t.api.request('/api/upload', { timeoutMs: 60_000 }).then(
      () => null,
      (err: unknown) => err,
    );
    await jest.advanceTimersByTimeAsync(0);
    expect(uploadsSeen).toHaveLength(1);

    await t.service.signOut();
    await t.service.signIn('b@b.c', 'x');
    release();
    await jest.advanceTimersByTimeAsync(1_000);

    expect(await outcome).toMatchObject({ code: 'UNAUTHORIZED' });
    expect(uploadsSeen).toEqual([`Bearer ${tokenA}`]);
    expect(t.calls.some(url => url.endsWith('/refresh'))).toBe(false);
    expect(t.peek()?.accessToken).toBe(tokenB);
  });
});
