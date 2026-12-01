import { createFetch } from 'ofetch';
import { AppError } from '~/core/errors';
import { logger } from '~/core/logger';
import type {
  NativeClientConfig,
  NativeSessionResponse,
} from '~/features/auth/types';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import { scrubError, withDeadline } from '../net/api';
import type { TokenSource } from '../net/api';
import type { CachedProfile, ProfileCache } from './profile-cache';
import type { StoredTokens, TokenVault } from './session-store';

export enum SessionStatus {
  SIGNED_OUT = 'signed_out',
  SIGNED_IN = 'signed_in',
  EXPIRED = 'expired',
}

export interface AuthState {
  status: SessionStatus;
  profile: CachedProfile | null;
}

export interface AuthService extends TokenSource {
  signIn(email: string, password: string): Promise<CachedProfile>;
  /** What the app opens with: the cached profile, with or without signal. */
  restore(): Promise<AuthState>;
  signOut(): Promise<void>;
}

enum AuthEndpoint {
  LOGIN = '/api/auth/native/login',
  REFRESH = '/api/auth/native/refresh',
  LOGOUT = '/api/auth/native/logout',
}

/** Same deadline as a report submission (`SUBMIT_REQUEST_TIMEOUT_MS`): a renewal is a small JSON call. */
const AUTH_REQUEST_TIMEOUT_MS = 30_000;
/** A renewal whose answer was lost is retried soon: Supabase tolerates reusing the old refresh token for a few seconds. */
const REFRESH_ATTEMPTS = 3;
const REFRESH_RETRY_DELAY_MS = 1_500;
/** An access token this close to expiring counts as expired. */
const EXPIRY_SKEW_MS = 30_000;
/** The only HTTP status that ends a session. */
const HTTP_UNAUTHORIZED = 401;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function malformed(): AppError {
  return new AppError(
    'SERVER_ERROR',
    'La respuesta del servidor no es válida.',
  );
}

/** What crosses the wire is checked, not asserted: a backend of another shape fails here, not in a screen. */
function parseNativeSession(raw: unknown): NativeSessionResponse {
  if (!isRecord(raw)) throw malformed();
  const { user, session, client } = raw;
  if (!isRecord(user) || !isNonEmptyString(user.id)) throw malformed();
  if (!Object.values<string>(UserRole).includes(String(user.role))) {
    throw malformed();
  }
  if (!isRecord(session)) throw malformed();
  if (
    !isNonEmptyString(session.accessToken) ||
    !isNonEmptyString(session.refreshToken)
  ) {
    throw malformed();
  }
  if (!isRecord(client) || typeof client.reportScreen !== 'boolean') {
    throw malformed();
  }
  if (client.minVersion !== null && typeof client.minVersion !== 'string') {
    throw malformed();
  }
  return {
    user: user as unknown as User,
    session: {
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
    },
    client: client as unknown as NativeClientConfig,
  };
}

/** Reads `exp` from the JWT. Anything unreadable counts as expired: renewing first is the safe side. */
function isExpired(accessToken: string, nowMs: number): boolean {
  try {
    const payload = accessToken.split('.')[1];
    if (!payload) return true;
    const padded = payload
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(payload.length / 4) * 4, '=');
    const claims: unknown = JSON.parse(atob(padded));
    if (!isRecord(claims) || typeof claims.exp !== 'number') return true;
    return claims.exp * 1000 <= nowMs + EXPIRY_SKEW_MS;
  } catch {
    return true;
  }
}

function isRefused(err: unknown): boolean {
  return (
    err instanceof AppError && err.context?.httpStatus === HTTP_UNAUTHORIZED
  );
}

/** Network, timeout or server trouble: the session is fine, only the call failed. */
function isTransient(err: unknown): boolean {
  return (
    err instanceof AppError &&
    (err.code === 'NETWORK' || err.code === 'SERVER_ERROR')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * The session of the native app, and the only caller of `/api/auth/native/*`.
 * It knows nothing of the outbox: signing out or losing the session never
 * touches a pending report.
 */
export function createAuthService(deps: {
  baseUrl: string;
  vault: TokenVault;
  profiles: ProfileCache;
  fetchImpl?: typeof fetch;
  onChange(state: AuthState): void;
}): AuthService {
  const { vault, profiles, fetchImpl } = deps;
  // `credentials: 'omit'`: on the server a cookie wins over the bearer.
  const client = createFetch({
    fetch: (input, init) => (fetchImpl ?? fetch)(input, init),
  }).create({ baseURL: deps.baseUrl, credentials: 'omit', retry: 0 });

  let state: AuthState = { status: SessionStatus.SIGNED_OUT, profile: null };
  /** The pair this process last read or wrote: a different one in the Keychain was written by someone else. */
  let lastSeen: StoredTokens | null = null;
  let inflight: Promise<string | null> | null = null;

  function emit(next: AuthState): AuthState {
    state = next;
    deps.onChange(next);
    return next;
  }

  async function post(
    endpoint: AuthEndpoint,
    body?: Record<string, unknown>,
    accessToken?: string,
  ): Promise<unknown> {
    try {
      return await withDeadline(
        signal =>
          client<unknown>(endpoint, {
            method: 'POST',
            body,
            headers: accessToken
              ? { Authorization: `Bearer ${accessToken}` }
              : undefined,
            signal,
          }),
        AUTH_REQUEST_TIMEOUT_MS,
        () => new AppError('NETWORK'),
      );
    } catch (err) {
      throw scrubError(err);
    }
  }

  async function keep(response: NativeSessionResponse): Promise<CachedProfile> {
    await vault.write(response.session);
    lastSeen = response.session;
    const profile: CachedProfile = {
      user: response.user,
      client: response.client,
      savedAt: new Date().toISOString(),
    };
    await profiles.write(profile);
    emit({ status: SessionStatus.SIGNED_IN, profile });
    return profile;
  }

  async function expire(): Promise<null> {
    await vault.clear();
    lastSeen = null;
    // The profile stays: the outbox and its owner remain visible.
    emit({ status: SessionStatus.EXPIRED, profile: await profiles.read() });
    return null;
  }

  /** One renewal attempt. Returns the new access token, null when the session is over, throws when the call failed. */
  async function renewOnce(): Promise<string | null> {
    const stored = await vault.read();
    if (!stored) {
      return state.status === SessionStatus.SIGNED_IN ? expire() : null;
    }
    if (lastSeen && stored.refreshToken !== lastSeen.refreshToken) {
      // Another runtime already renewed: spending this refresh token again would lose the race.
      lastSeen = stored;
      return stored.accessToken;
    }
    try {
      const response = parseNativeSession(
        await post(AuthEndpoint.REFRESH, { refreshToken: stored.refreshToken }),
      );
      await keep(response);
      return response.session.accessToken;
    } catch (err) {
      if (!isRefused(err)) throw err;
      const current = await vault.read();
      if (current && current.refreshToken !== stored.refreshToken) {
        lastSeen = current;
        return current.accessToken;
      }
      return expire();
    }
  }

  async function renew(): Promise<string | null> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await renewOnce();
      } catch (err) {
        if (attempt < REFRESH_ATTEMPTS && isTransient(err)) {
          await sleep(REFRESH_RETRY_DELAY_MS);
          continue;
        }
        logger.error('auth', err);
        throw err instanceof AppError ? err : scrubError(err);
      }
    }
  }

  function refresh(): Promise<string | null> {
    inflight = inflight ?? renew().finally(() => (inflight = null));
    return inflight;
  }

  return {
    async accessToken() {
      const stored = await vault.read();
      lastSeen = stored;
      return stored ? stored.accessToken : null;
    },

    refresh,

    async signIn(email, password) {
      const response = parseNativeSession(
        await post(AuthEndpoint.LOGIN, { email, password }),
      );
      return keep(response);
    },

    async restore() {
      const [stored, profile] = await Promise.all([
        vault.read(),
        profiles.read(),
      ]);
      lastSeen = stored;
      if (!stored) {
        return emit({
          status: profile ? SessionStatus.EXPIRED : SessionStatus.SIGNED_OUT,
          profile,
        });
      }
      if (profile) return emit({ status: SessionStatus.SIGNED_IN, profile });
      // Tokens but no cached profile: one renewal brings it back. Without
      // signal the tokens stay where they are for the next start.
      try {
        await refresh();
      } catch {
        return { status: SessionStatus.SIGNED_OUT, profile: null };
      }
      return state;
    },

    async signOut() {
      const stored = await vault.read();
      if (stored) {
        let accessToken: string | null = stored.accessToken;
        if (isExpired(accessToken, Date.now())) {
          // The server revokes nothing for a dead token: renew first, if there is signal.
          const renewed = await refresh().then(
            token => token,
            () => undefined,
          );
          if (renewed !== undefined) accessToken = renewed;
        }
        if (accessToken) {
          try {
            await post(AuthEndpoint.LOGOUT, undefined, accessToken);
          } catch (err) {
            logger.error('auth', err);
          }
        }
      }
      await vault.clear();
      await profiles.clear();
      lastSeen = null;
      emit({ status: SessionStatus.SIGNED_OUT, profile: null });
    },
  };
}
