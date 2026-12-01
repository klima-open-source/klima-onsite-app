import { createFetch } from 'ofetch';
import { AppError } from '~/core/errors';
import { logger } from '~/core/logger';
import type { NativeClientConfig } from '~/features/auth/types';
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

/**
 * Sign-in and sign-out are small JSON calls. The value equals
 * `SUBMIT_REQUEST_TIMEOUT_MS` in `web/app/features/reports/services/outbox-gateway.ts`,
 * which is not a shared module, so it is not imported.
 */
const AUTH_REQUEST_TIMEOUT_MS = 30_000;
/**
 * A renewal whose answer was lost must be retried while Supabase still accepts
 * the old refresh token (its "reuse interval", 10 s by default). So each attempt
 * has its own short deadline and all three fit inside that window:
 * 3 x 2.5 s + 2 x 0.25 s = 8 s. Owner/ops: check that setting (plan, Phase 1 notes).
 */
const REFRESH_ATTEMPT_TIMEOUT_MS = 2_500;
const REFRESH_ATTEMPTS = 3;
const REFRESH_RETRY_DELAY_MS = 250;
/** Signing out is best effort: the remote part (renew + revoke) never keeps the person waiting longer than this. */
const SIGN_OUT_REMOTE_TIMEOUT_MS = 10_000;
/** What a person may read when the phone's own secure storage fails; never native English text. */
const MESSAGE_STORAGE_FAILED =
  'No pudimos leer la sesión guardada en este teléfono. Intenta de nuevo.';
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

/** The tokens alone: kept as soon as they are valid, whatever the rest of the answer says. */
function parseTokens(raw: unknown): StoredTokens | null {
  if (!isRecord(raw) || !isRecord(raw.session)) return null;
  const { accessToken, refreshToken } = raw.session;
  if (!isNonEmptyString(accessToken) || !isNonEmptyString(refreshToken)) {
    return null;
  }
  return { accessToken, refreshToken };
}

/**
 * Who signed in and what the server says about the client. The role is NOT
 * checked against `UserRole`: the server sends an unknown or empty role on
 * purpose (a new account has none) and the permissions deny it by default.
 */
function parseProfile(raw: unknown): Pick<CachedProfile, 'user' | 'client'> {
  if (!isRecord(raw)) throw malformed();
  const { user, client } = raw;
  if (!isRecord(user) || !isNonEmptyString(user.id)) throw malformed();
  if (typeof user.role !== 'string') throw malformed();
  if (!isRecord(client) || typeof client.reportScreen !== 'boolean') {
    throw malformed();
  }
  if (client.minVersion !== null && typeof client.minVersion !== 'string') {
    throw malformed();
  }
  return {
    user: user as unknown as User,
    client: client as unknown as NativeClientConfig,
  };
}

/** The claims of a JWT, read without verifying it (the server did): only to tell whose it is and when it dies. */
function jwtClaims(token: string): Record<string, unknown> | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const padded = payload
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(payload.length / 4) * 4, '=');
    const claims: unknown = JSON.parse(atob(padded));
    return isRecord(claims) ? claims : null;
  } catch {
    return null;
  }
}

/** Anything unreadable counts as expired: renewing first is the safe side. */
function isExpired(accessToken: string, nowMs: number): boolean {
  const exp = jwtClaims(accessToken)?.exp;
  return typeof exp !== 'number' || exp * 1000 <= nowMs + EXPIRY_SKEW_MS;
}

function belongsTo(accessToken: string, userId: string): boolean {
  return jwtClaims(accessToken)?.sub === userId;
}

/**
 * Only Klima's own 401 ends a session: the status code AND the `UNAUTHORIZED`
 * body its `apiError` writes. A bare 401 from a proxy or a captive portal is
 * an outage like any other.
 */
function isRefused(err: unknown): boolean {
  return (
    err instanceof AppError &&
    err.context?.httpStatus === HTTP_UNAUTHORIZED &&
    err.context.status === 'UNAUTHORIZED'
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

/** Keychain and AsyncStorage failures arrive in the phone's own words; the person gets ours. */
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof AppError) throw err;
    logger.error('auth', err);
    throw new AppError('UNKNOWN', MESSAGE_STORAGE_FAILED);
  }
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
  /** A pair the server issued that the Keychain has not accepted yet. It is the session until it is saved. */
  let unsaved: StoredTokens | null = null;
  let warnedUnsaved = false;
  let inflight: Promise<string | null> | null = null;
  /** Bumped by every sign-in and sign-out: a renewal that started before one must not write after it. */
  let generation = 0;

  function emit(next: AuthState): AuthState {
    state = next;
    deps.onChange(next);
    return next;
  }

  async function post(
    endpoint: AuthEndpoint,
    options: {
      body?: Record<string, unknown>;
      accessToken?: string;
      timeoutMs: number;
    },
  ): Promise<unknown> {
    try {
      return await withDeadline(
        signal =>
          client<unknown>(endpoint, {
            method: 'POST',
            body: options.body,
            headers: options.accessToken
              ? { Authorization: `Bearer ${options.accessToken}` }
              : undefined,
            signal,
          }),
        options.timeoutMs,
        () => new AppError('NETWORK'),
      );
    } catch (err) {
      throw scrubError(err);
    }
  }

  /** Tries to save the pair the Keychain has not accepted. Never throws and never logs a token. */
  async function flushUnsaved(): Promise<void> {
    const pair = unsaved;
    if (!pair) return;
    try {
      await vault.write(pair);
      if (unsaved === pair) unsaved = null;
      warnedUnsaved = false;
    } catch {
      if (!warnedUnsaved) {
        warnedUnsaved = true;
        logger.error('auth', new AppError('UNKNOWN', MESSAGE_STORAGE_FAILED));
      }
    }
  }

  /** The pair in use: the unsaved one first (retrying its write), then the Keychain. */
  async function currentTokens(): Promise<StoredTokens | null> {
    if (unsaved) {
      const pair = unsaved;
      await flushUnsaved();
      return unsaved ?? pair;
    }
    return vault.read();
  }

  async function persist(pair: StoredTokens): Promise<void> {
    unsaved = pair;
    lastSeen = pair;
    await flushUnsaved();
  }

  async function expire(): Promise<null> {
    await vault.clear();
    lastSeen = null;
    unsaved = null;
    // The profile stays: the outbox and its owner remain visible.
    emit({
      status: SessionStatus.EXPIRED,
      profile: await profiles.read().catch(() => null),
    });
    return null;
  }

  /** One renewal attempt. Returns the new access token, null when the session is over, throws when the call failed. */
  async function renewOnce(): Promise<string | null> {
    const started = generation;
    const stored = await currentTokens();
    if (!stored) {
      return state.status === SessionStatus.SIGNED_IN ? expire() : null;
    }
    if (lastSeen && stored.refreshToken !== lastSeen.refreshToken) {
      // Another runtime already renewed: spending this refresh token again would lose the race.
      lastSeen = stored;
      return stored.accessToken;
    }
    let raw: unknown;
    try {
      raw = await post(AuthEndpoint.REFRESH, {
        body: { refreshToken: stored.refreshToken },
        timeoutMs: REFRESH_ATTEMPT_TIMEOUT_MS,
      });
    } catch (err) {
      if (!isRefused(err)) throw err;
      const current = await currentTokens();
      if (current && current.refreshToken !== stored.refreshToken) {
        lastSeen = current;
        return current.accessToken;
      }
      return expire();
    }
    const tokens = parseTokens(raw);
    if (!tokens) throw malformed();
    // The server rotated the pair: keep it before looking at anything else.
    if (started !== generation) return null;
    await persist(tokens);
    try {
      const { user, client: config } = parseProfile(raw);
      const profile = {
        user,
        client: config,
        savedAt: new Date().toISOString(),
      };
      await profiles.write(profile);
      emit({ status: SessionStatus.SIGNED_IN, profile });
    } catch (err) {
      // The pair is good, so the request goes on with it; the profile stays as it was.
      logger.error('auth', scrubError(err));
    }
    return tokens.accessToken;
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
        const failure = scrubError(err);
        logger.error('auth', failure);
        // A refresh fails as refused (the session ends) or as transient. Its own
        // 400/403/404 says nothing about the report that was waiting for it.
        throw isTransient(failure)
          ? failure
          : new AppError('SERVER_ERROR', undefined, {
              context: failure.context,
            });
      }
    }
  }

  function refresh(): Promise<string | null> {
    inflight = inflight ?? renew().finally(() => (inflight = null));
    return inflight;
  }

  async function remoteSignOut(): Promise<void> {
    await (inflight ?? Promise.resolve()).catch(() => undefined);
    const stored = await currentTokens();
    if (!stored) return;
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
      await post(AuthEndpoint.LOGOUT, {
        accessToken,
        timeoutMs: AUTH_REQUEST_TIMEOUT_MS,
      });
    }
  }

  async function clearQuietly(clear: () => Promise<void>): Promise<void> {
    try {
      await clear();
    } catch (err) {
      logger.error('auth', err);
    }
  }

  return {
    async accessToken() {
      const stored = await guarded(currentTokens);
      lastSeen = stored;
      if (!stored && state.status === SessionStatus.SIGNED_IN) {
        // The Keychain was emptied under a signed-in app: say so, keep the profile.
        await guarded(expire);
      }
      return stored ? stored.accessToken : null;
    },

    refresh,

    async signIn(email, password) {
      generation += 1;
      const raw = await post(AuthEndpoint.LOGIN, {
        body: { email, password },
        timeoutMs: AUTH_REQUEST_TIMEOUT_MS,
      });
      const tokens = parseTokens(raw);
      if (!tokens) throw malformed();
      generation += 1;
      return guarded(async () => {
        // The previous person's profile goes first, so an interruption can never leave B's tokens beside A's profile.
        await profiles.clear();
        await persist(tokens);
        const { user, client: config } = parseProfile(raw);
        const profile = {
          user,
          client: config,
          savedAt: new Date().toISOString(),
        };
        await profiles.write(profile);
        emit({ status: SessionStatus.SIGNED_IN, profile });
        return profile;
      });
    },

    async restore() {
      // Independent reads: a failing Keychain must not hide the cached profile, nor the reverse.
      const profile = await profiles.read().catch(() => null);
      let stored: StoredTokens | null = null;
      try {
        stored = await currentTokens();
      } catch (err) {
        logger.error('auth', err);
        // Tokens unknown, not gone: open with what is cached, clear nothing.
        return emit(
          profile
            ? { status: SessionStatus.SIGNED_IN, profile }
            : { status: SessionStatus.SIGNED_OUT, profile: null },
        );
      }
      lastSeen = stored;
      if (!stored) {
        return emit({
          status: profile ? SessionStatus.EXPIRED : SessionStatus.SIGNED_OUT,
          profile,
        });
      }
      if (profile && belongsTo(stored.accessToken, profile.user.id)) {
        return emit({ status: SessionStatus.SIGNED_IN, profile });
      }
      // Tokens without a profile of theirs (lost, or left by another person's
      // interrupted sign-in): drop a foreign one. The app opens now, as signed
      // in with no profile yet, and the renewal that brings it back runs
      // without anyone waiting for the network; `onChange` carries the result.
      if (profile) await clearQuietly(() => profiles.clear());
      refresh().catch(() => undefined);
      return emit({ status: SessionStatus.SIGNED_IN, profile: null });
    },

    async signOut() {
      generation += 1;
      try {
        await withDeadline(
          remoteSignOut,
          SIGN_OUT_REMOTE_TIMEOUT_MS,
          () => new AppError('NETWORK'),
        );
      } catch (err) {
        logger.error('auth', err);
      }
      // Whatever happened above: a renewal that lands from here on writes nothing, and both stores are cleared.
      generation += 1;
      unsaved = null;
      lastSeen = null;
      await clearQuietly(() => vault.clear());
      await clearQuietly(() => profiles.clear());
      emit({ status: SessionStatus.SIGNED_OUT, profile: null });
    },
  };
}
