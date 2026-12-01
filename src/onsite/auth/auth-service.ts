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
  /** Always with its profile. */
  SIGNED_IN = 'signed_in',
  /** Tokens (or unknown tokens) and no profile yet: it is being brought back. Neither signed out nor a role. */
  RESTORING = 'restoring',
  /** The server ended the session; the profile stays so the outbox and its owner remain visible. */
  EXPIRED = 'expired',
}

export type AuthState =
  | { status: SessionStatus.SIGNED_OUT; profile: null }
  | { status: SessionStatus.SIGNED_IN; profile: CachedProfile }
  | { status: SessionStatus.RESTORING; profile: null }
  | { status: SessionStatus.EXPIRED; profile: CachedProfile | null };

export interface AuthService extends TokenSource {
  signIn(email: string, password: string): Promise<CachedProfile>;
  /** What the app opens with: the cached profile, with or without signal. Never waits for the network. */
  restore(): Promise<AuthState>;
  /** Tries again to bring the profile back while RESTORING; the shell calls it on foreground and when the signal returns. */
  retryRestore(): Promise<void>;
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
/** No Keychain or storage operation may keep a renewal, a sign-in or a sign-out waiting longer than this. */
const VAULT_OP_TIMEOUT_MS = 3_000;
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

/** The claims of a JWT, read without verifying it (the server did). `undefined` = this phone cannot decode. */
function jwtClaims(token: string): Record<string, unknown> | null | undefined {
  if (typeof atob !== 'function') return undefined;
  const payload = token.split('.')[1];
  if (!payload) return null;
  const padded = payload
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(payload.length / 4) * 4, '=');
  let text: string;
  try {
    text = atob(padded);
  } catch {
    return undefined;
  }
  try {
    const claims: unknown = JSON.parse(text);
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

/**
 * Whose token is it? `null` = cannot tell (this phone cannot decode it): the
 * cached profile is then kept. Only a decoded, different `sub` says "not theirs".
 */
function belongsTo(accessToken: string, userId: string): boolean | null {
  const claims = jwtClaims(accessToken);
  if (claims === undefined) return null;
  return claims?.sub === userId;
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

/** One storage operation, never longer than `VAULT_OP_TIMEOUT_MS`, so nothing above it can wait forever. */
function bounded<T>(op: () => Promise<T>): Promise<T> {
  return withDeadline(
    () => op(),
    VAULT_OP_TIMEOUT_MS,
    () => new AppError('UNKNOWN', MESSAGE_STORAGE_FAILED),
  );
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
  const { fetchImpl } = deps;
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
  let flushing: Promise<void> | null = null;
  let inflight: Promise<string | null> | null = null;
  /** Bumped by every sign-in and sign-out: work that began before one must not write after it. */
  let generation = 0;
  /** Writes and clears run one after another, each starting when the one before has really finished. */
  let writes: Promise<unknown> = Promise.resolve();

  /**
   * The caller never waits longer than `VAULT_OP_TIMEOUT_MS`, but the order
   * holds: a clear queued behind a slow write runs after it lands, so a late
   * write can never bring back what a sign-out cleared.
   */
  function ordered<T>(op: () => Promise<T>): Promise<T> {
    const turn = writes.then(() => op());
    writes = turn.then(
      () => undefined,
      () => undefined,
    );
    return withDeadline(
      () => turn,
      VAULT_OP_TIMEOUT_MS,
      () => new AppError('UNKNOWN', MESSAGE_STORAGE_FAILED),
    );
  }

  const vault = {
    read: () => bounded(() => deps.vault.read()),
    write: (tokens: StoredTokens) => ordered(() => deps.vault.write(tokens)),
    clear: () => ordered(() => deps.vault.clear()),
  };
  const profiles = {
    read: () => bounded(() => deps.profiles.read()),
    write: (profile: CachedProfile) =>
      ordered(() => deps.profiles.write(profile)),
    clear: () => ordered(() => deps.profiles.clear()),
  };

  function emit(next: AuthState): AuthState {
    state = next;
    deps.onChange(next);
    return next;
  }

  function signedIn(profile: CachedProfile): AuthState {
    return { status: SessionStatus.SIGNED_IN, profile };
  }

  const isOpen = () =>
    state.status === SessionStatus.SIGNED_IN ||
    state.status === SessionStatus.RESTORING;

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

  function flushInBackground(): void {
    flushing = flushing ?? flushUnsaved().finally(() => (flushing = null));
  }

  /** The pair in use: the unsaved one first (its write retried in the background), then the Keychain. */
  async function currentTokens(): Promise<StoredTokens | null> {
    if (unsaved) {
      flushInBackground();
      return unsaved;
    }
    return vault.read();
  }

  async function persist(pair: StoredTokens): Promise<void> {
    unsaved = pair;
    lastSeen = pair;
    await flushUnsaved();
  }

  /** Ends the session for the server's reason. The profile stays. Callers check the generation first. */
  async function expire(started: number): Promise<null> {
    await vault.clear().catch(err => logger.error('auth', err));
    const profile = await profiles.read().catch(() => null);
    if (started !== generation) return null;
    lastSeen = null;
    unsaved = null;
    emit({ status: SessionStatus.EXPIRED, profile });
    return null;
  }

  /**
   * One renewal attempt. Returns the new access token, null when the session is
   * over (or the person changed), throws when the call failed. `started` is the
   * generation when this renewal was asked for: after any await that may have
   * let a sign-in or sign-out through, it is checked again.
   */
  async function renewOnce(started: number): Promise<string | null> {
    const stale = () => started !== generation;
    const stored = await currentTokens();
    if (stale()) return null;
    if (!stored) return isOpen() ? expire(started) : null;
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
      if (stale()) return null;
      const current = await currentTokens();
      if (stale()) return null;
      if (current && current.refreshToken !== stored.refreshToken) {
        lastSeen = current;
        return current.accessToken;
      }
      return expire(started);
    }
    const tokens = parseTokens(raw);
    if (!tokens) throw malformed();
    // The server rotated the pair: keep it before looking at anything else.
    if (stale()) return null;
    await persist(tokens);
    if (stale()) {
      if (unsaved === tokens) unsaved = null;
      return null;
    }
    try {
      const { user, client: config } = parseProfile(raw);
      const profile = {
        user,
        client: config,
        savedAt: new Date().toISOString(),
      };
      await profiles.write(profile).catch(err => logger.error('auth', err));
      if (!stale()) emit(signedIn(profile));
    } catch (err) {
      // The pair is good, so the request goes on with it; the profile stays as it was.
      logger.error('auth', scrubError(err));
    }
    return tokens.accessToken;
  }

  async function renew(started: number): Promise<string | null> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await renewOnce(started);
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
    const started = generation;
    inflight = inflight ?? renew(started).finally(() => (inflight = null));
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

  async function restoreNow(): Promise<AuthState> {
    const started = generation;
    // Independent reads: a failing Keychain must not hide the cached profile, nor the reverse.
    const profile = await profiles.read().catch(() => null);
    let stored: StoredTokens | null = null;
    let unreadable = false;
    try {
      stored = await currentTokens();
    } catch (err) {
      logger.error('auth', err);
      unreadable = true;
    }
    // A sign-in or sign-out got in first: what it decided stands.
    if (started !== generation) return state;
    if (unreadable) {
      // Tokens unknown, not gone: open with what is cached, clear nothing.
      return emit(
        profile
          ? signedIn(profile)
          : { status: SessionStatus.RESTORING, profile: null },
      );
    }
    lastSeen = stored;
    if (!stored) {
      return emit(
        profile
          ? { status: SessionStatus.EXPIRED, profile }
          : { status: SessionStatus.SIGNED_OUT, profile: null },
      );
    }
    if (profile && belongsTo(stored.accessToken, profile.user.id) !== false) {
      return emit(signedIn(profile));
    }
    // Tokens without a profile of theirs (lost, or left by another person's
    // interrupted sign-in): drop a foreign one, open as RESTORING, and bring
    // the profile back with a renewal nobody waits for.
    if (profile) await clearQuietly(() => profiles.clear());
    if (started !== generation) return state;
    const next = emit({ status: SessionStatus.RESTORING, profile: null });
    refresh().catch(() => undefined);
    return next;
  }

  return {
    epoch: () => generation,

    async accessToken() {
      const started = generation;
      const stored = await guarded(currentTokens);
      if (started !== generation) return stored ? stored.accessToken : null;
      lastSeen = stored;
      if (!stored && isOpen()) {
        // The Keychain was emptied under an open session: say so, keep the profile.
        await guarded(() => expire(started));
      }
      return stored ? stored.accessToken : null;
    },

    refresh,

    async signIn(email, password) {
      const raw = await post(AuthEndpoint.LOGIN, {
        body: { email, password },
        timeoutMs: AUTH_REQUEST_TIMEOUT_MS,
      });
      // Everything is checked before anything is touched: an invalid answer changes nothing.
      const tokens = parseTokens(raw);
      if (!tokens) throw malformed();
      const { user, client: config } = parseProfile(raw);
      generation += 1;
      // This pair is the session from this instant, whatever the disk says.
      unsaved = tokens;
      lastSeen = tokens;
      return guarded(async () => {
        // The previous person's profile goes first, so an interruption can never leave B's tokens beside A's profile.
        await profiles.clear();
        await flushUnsaved();
        const profile = {
          user,
          client: config,
          savedAt: new Date().toISOString(),
        };
        await profiles.write(profile);
        emit(signedIn(profile));
        return profile;
      });
    },

    restore: restoreNow,

    async retryRestore() {
      if (state.status === SessionStatus.RESTORING) await restoreNow();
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
      // Whatever happened above: a renewal that lands from here on writes
      // nothing, nothing reads this as an open session, and both stores are cleared.
      generation += 1;
      unsaved = null;
      lastSeen = null;
      state = { status: SessionStatus.SIGNED_OUT, profile: null };
      await clearQuietly(() => vault.clear());
      await clearQuietly(() => profiles.clear());
      emit({ status: SessionStatus.SIGNED_OUT, profile: null });
    },
  };
}
