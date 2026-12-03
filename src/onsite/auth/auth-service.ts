import { createFetch } from 'ofetch';
import { AppError } from '~/core/errors';
import { logger } from '~/core/logger';
import type { NativeClientConfig } from '~/features/auth/types';
import { AccountStatus } from '~/features/people/types';
import { SUBMIT_REQUEST_TIMEOUT_MS } from '~/features/reports/outbox-timeouts';
import type { User } from '~/types/user';
import { scrubError, withDeadline } from '../net/api';
import type { TokenSource } from '../net/api';
import { jwtClaims } from '../net/jwt';
import { forgetSessionAfterReinstall, OnsiteStorageKey } from './profile-cache';
import type {
  CachedProfile,
  KeyValueStore,
  ProfileCache,
} from './profile-cache';
import {
  isEndedDevice,
  isIdleDevice as isIdleDeviceProfile,
  ownerKeyOf,
  readAccount,
  readEndReason,
  SessionKind,
  sessionKind,
} from './session-kind';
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
  /**
   * Enters with a cédula: the first time with the temporary key and a chosen PIN, afterwards with the PIN alone
   * (a new phone, a reinstall). The session it makes is the same as an email one (Keychain, renewals, sign-out
   * marker), of the phone's own kind, and it is bound at once to the attendance profile whose cédula was used.
   * It never replaces an email session that is open, being restored or expired, nor a phone's own that is open.
   */
  enterWithCedula(entry: CedulaEntry): Promise<CachedProfile>;
  /** What the app opens with: the cached profile, with or without signal. Never waits for the network. */
  restore(): Promise<AuthState>;
  /** Tries again to bring the profile back while RESTORING; the shell calls it on foreground and when the signal returns. */
  retryRestore(): Promise<void>;
  signOut(): Promise<void>;
}

export enum CedulaEntryKind {
  /** The first time: the temporary key and the PIN chosen now. */
  ACTIVATE = 'activate',
  /** Any later time: the cédula and the PIN. */
  LOGIN = 'login',
}

/** What entering needs; none of it is kept, logged or put in a message (`post` scrubs the request from every error). */
export type CedulaEntry = (
  | {
      kind: CedulaEntryKind.ACTIVATE;
      cedula: string;
      key: string;
      pin: string;
      consentVersion: string;
    }
  | {
      kind: CedulaEntryKind.LOGIN;
      cedula: string;
      pin: string;
      consentVersion?: string;
    }
) & {
  /** The attendance profile (its persona id) whose cédula this is: the account is bound to it. */
  claimantPersonaId: number;
};

enum AuthEndpoint {
  LOGIN = '/api/auth/native/login',
  REFRESH = '/api/auth/native/refresh',
  LOGOUT = '/api/auth/native/logout',
  DEVICE = '/api/auth/native/device',
  ACTIVATE = '/api/auth/native/activate',
  CEDULA_LOGIN = '/api/auth/native/cedula-login',
}

/**
 * Sign-in and sign-out are small JSON calls, as long as the report's first
 * request is allowed (`web/app/features/reports/outbox-timeouts.ts`).
 */
const AUTH_REQUEST_TIMEOUT_MS = SUBMIT_REQUEST_TIMEOUT_MS;
/**
 * A renewal whose answer was lost must be retried while Supabase still accepts
 * the old refresh token (its "reuse interval", 10 s by default): the server
 * rotates the token even when the answer never arrives. A field network takes
 * seconds for the round trip (the server renews and then reads the account), so
 * each attempt has 8 s; two attempts start 8.5 s apart, inside that window:
 * the second goes out at 8 s + 0.5 s, before the 10 s are over.
 * Owner/ops: check that setting (plan, Phase 1 notes).
 */
export const REFRESH_ATTEMPT_TIMEOUT_MS = 8_000;
export const REFRESH_ATTEMPTS = 2;
export const REFRESH_RETRY_DELAY_MS = 500;
/** What Supabase's reuse interval is assumed to be: the second attempt must start inside it. */
export const REFRESH_REUSE_WINDOW_MS = 10_000;
/**
 * Signing out is best effort: the remote part (renew + revoke) never keeps the
 * person waiting longer than this. With the durable marker written alongside
 * (3 s, in parallel), the two local clears (3 s, in parallel) and the marker
 * again (3 s), the worst case is 10 + 3 + 3 = 16 s.
 */
const SIGN_OUT_REMOTE_TIMEOUT_MS = 10_000;
/**
 * No Keychain or storage operation may keep a renewal, a sign-in or a sign-out
 * waiting longer than this; and a queue abandons an operation that has run
 * this long, so one hung call never blocks the ones behind it.
 */
const VAULT_OP_TIMEOUT_MS = 3_000;
/**
 * One automatic retry of a restore that failed closed because storage was too
 * slow (a large AsyncStorage on a slow phone), a few seconds after it did.
 */
export const RESTORE_AUTO_RETRY_MS = 5_000;
/** What a person may read when the phone's own secure storage fails; never native English text. */
const MESSAGE_STORAGE_FAILED =
  'No pudimos leer la sesión guardada en este teléfono. Intenta de nuevo.';
/** An access token this close to expiring counts as expired. */
const EXPIRY_SKEW_MS = 30_000;
/** What a person may read when something of this phone's session is open and she enters with a cédula. */
const MESSAGE_SESSION_OPEN = 'Ya hay una sesión abierta en este teléfono.';
/** The only HTTP status that ends a session. */
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
/** What the 403 says in `payload.reason` when the phone's account can no longer enter anyone (too many failures, or it served another person). */
const DEVICE_CLOSED_REASON = 'device_closed';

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
    // An older server sends none, a newer one a state this version may not know: both read as «no account flow».
    client: {
      ...(client as unknown as NativeClientConfig),
      account: readAccount(client.account),
      endReason: readEndReason(client.endReason),
    },
  };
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

/** The errors that mean "storage did not answer in time", as opposed to "storage answered with a failure". */
const timeouts = new WeakSet<Error>();

function storageTimeout(): AppError {
  const err = new AppError('UNKNOWN', MESSAGE_STORAGE_FAILED);
  timeouts.add(err);
  return err;
}

/** One storage operation, never longer than `VAULT_OP_TIMEOUT_MS`, so nothing above it can wait forever. */
function bounded<T>(op: () => Promise<T>): Promise<T> {
  return withDeadline(() => op(), VAULT_OP_TIMEOUT_MS, storageTimeout);
}

/**
 * The session of the native app, and the only caller of `/api/auth/native/*`.
 * It knows nothing of the outbox: signing out or losing the session never
 * touches a pending report.
 *
 * States: SIGNED_OUT (no identity), SIGNED_IN (always with its profile),
 * RESTORING (tokens held, profile not back yet: only ever entered when there
 * is something to restore) and EXPIRED (the server ended the session).
 * Whatever breaks in the phone's storage degrades to SIGNED_OUT or to "retry
 * later", never to a new limbo.
 */
export function createAuthService(deps: {
  baseUrl: string;
  vault: TokenVault;
  profiles: ProfileCache;
  /** The key-value store behind the profile: it also holds the install mark and the signed-out marker. */
  storage: KeyValueStore;
  fetchImpl?: typeof fetch;
  onChange(state: AuthState): void;
}): AuthService {
  const { fetchImpl, storage } = deps;
  // `credentials: 'omit'`: on the server a cookie wins over the bearer.
  const client = createFetch({
    fetch: (input, init) => (fetchImpl ?? fetch)(input, init),
  }).create({ baseURL: deps.baseUrl, credentials: 'omit', retry: 0 });

  let state: AuthState = { status: SessionStatus.SIGNED_OUT, profile: null };
  /** The pair this process last read or wrote: a different one in the Keychain was written by someone else. */
  let lastSeen: StoredTokens | null = null;
  /** A pair the server issued that the Keychain has not accepted yet. It is the session until it is saved. */
  let unsaved: StoredTokens | null = null;
  let unsavedGeneration = 0;
  let warnedUnsaved = false;
  let flushing: Promise<void> | null = null;
  let inflight: Promise<string | null> | null = null;
  let signingOut: Promise<void> | null = null;
  /** Bumped by every sign-in and sign-out: work that began before one must not write after it. */
  let generation = 0;
  /** Set with a sign-out (or a cold start that finds its marker), cleared by the next sign-in: no token is read in between. */
  let signedOut = false;
  /** The profile this process stands behind: what an abandoned write that lands late must leave on disk. */
  let profileTruth: CachedProfile | null = null;
  /** The last restore failed closed only because storage was too slow: not a real marker, not a real sign-out. */
  let restoreTimedOut = false;

  /**
   * One queue per store: operations run in order, each starting when the one
   * before has finished — or when it has run for `VAULT_OP_TIMEOUT_MS`, after
   * which it is abandoned and the next one goes. A write remembers the
   * generation it was asked under and is skipped when its turn comes if a
   * sign-in or sign-out happened since. The caller never waits longer than
   * `VAULT_OP_TIMEOUT_MS` either. An abandoned operation may still land on
   * disk later, over what came after it: when it finally settles, `reassert`
   * runs in the same queue and puts the truth back.
   */
  function createQueue(reassert: () => Promise<unknown>) {
    let tail: Promise<void> = Promise.resolve();
    /** Abandoned operations (and their correction) that have not settled yet. */
    let unsettled = 0;
    function schedule<T>(
      op: () => Promise<T>,
      asked?: number,
      correcting = false,
    ): Promise<T | undefined> {
      let release: () => void = () => undefined;
      const head = new Promise<void>(resolve => {
        release = resolve;
      });
      const previous = tail;
      tail = head;
      const turn = previous.then(async () => {
        if (asked !== undefined && asked !== generation) {
          release();
          return undefined;
        }
        let abandoned = false;
        const timer = setTimeout(() => {
          abandoned = true;
          unsettled += 1;
          release();
        }, VAULT_OP_TIMEOUT_MS);
        try {
          return await op();
        } finally {
          clearTimeout(timer);
          release();
          if (abandoned) {
            if (correcting) {
              unsettled -= 1;
            } else {
              // It still counts as unsettled until its correction has settled too.
              schedule(reassert, undefined, true)
                .catch(err => logger.error('auth', err))
                .finally(() => {
                  unsettled -= 1;
                });
            }
          }
        }
      });
      return turn;
    }
    function enqueue<T>(
      op: () => Promise<T>,
      asked?: number,
    ): Promise<T | undefined> {
      return withDeadline(
        () => schedule(op, asked),
        VAULT_OP_TIMEOUT_MS,
        storageTimeout,
      );
    }
    return { enqueue, hasUnsettled: () => unsettled > 0 };
  }
  const vaultQueue = createQueue(async () => {
    if (signedOut) return deps.vault.clear();
    const pair = unsaved ?? lastSeen;
    return pair ? deps.vault.write(pair) : deps.vault.clear();
  });
  const profileQueue = createQueue(async () =>
    profileTruth ? deps.profiles.write(profileTruth) : deps.profiles.clear(),
  ).enqueue;

  const vault = {
    read: () => bounded(() => deps.vault.read()),
    write: (tokens: StoredTokens, asked: number) =>
      vaultQueue.enqueue(() => deps.vault.write(tokens), asked),
    clear: () => vaultQueue.enqueue(() => deps.vault.clear()),
  };
  const profiles = {
    read: () => bounded(() => deps.profiles.read()),
    write: (profile: CachedProfile, asked: number) =>
      profileQueue(() => deps.profiles.write(profile), asked),
    clear: () => profileQueue(() => deps.profiles.clear()),
  };

  async function quietly(op: () => Promise<unknown>): Promise<void> {
    try {
      await bounded(op);
    } catch (err) {
      logger.error('auth', err);
    }
  }
  const markSignedOut = () =>
    quietly(() => storage.setItem(OnsiteStorageKey.SIGNED_OUT, '1'));
  const unmarkSignedOut = () =>
    quietly(() => storage.removeItem(OnsiteStorageKey.SIGNED_OUT));

  function emit(next: AuthState): AuthState {
    state = next;
    profileTruth = next.profile;
    deps.onChange(next);
    return next;
  }

  function signedIn(profile: CachedProfile): AuthState {
    return { status: SessionStatus.SIGNED_IN, profile };
  }

  const isSignedOut = () => state.status === SessionStatus.SIGNED_OUT;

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
    if (unsavedGeneration !== generation) {
      unsaved = null; // another person's session now: this pair is not ours to save
      return;
    }
    try {
      await vault.write(pair, unsavedGeneration);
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

  /**
   * While a vault operation abandoned earlier has not settled (with its
   * correction), the Keychain may hold a pair that landed late and is about to
   * be corrected: it is not read, and what it says is never remembered.
   */
  const keychainUntrusted = () => vaultQueue.hasUnsettled();

  /** What this process last saw in the Keychain; ignored while the Keychain is untrusted. */
  function observe(pair: StoredTokens | null): void {
    if (!keychainUntrusted()) lastSeen = pair;
  }

  /** The pair in use: none after a sign-out, the unsaved one first (its write retried in the background), then the Keychain. */
  async function currentTokens(): Promise<StoredTokens | null> {
    if (signedOut) return null;
    if (unsaved) {
      flushInBackground();
      return unsaved;
    }
    if (keychainUntrusted()) return lastSeen;
    return vault.read();
  }

  async function persist(pair: StoredTokens, asked: number): Promise<void> {
    unsaved = pair;
    unsavedGeneration = asked;
    lastSeen = pair;
    await flushUnsaved();
  }

  /** Ends the session for the server's reason. The profile stays. Never after a sign-out. */
  async function expire(started: number): Promise<null> {
    if (isSignedOut()) return null;
    await vault.clear().catch(err => logger.error('auth', err));
    const profile = await profiles.read().catch(() => null);
    if (started !== generation || isSignedOut()) {
      return null;
    }
    lastSeen = null;
    unsaved = null;
    emit({ status: SessionStatus.EXPIRED, profile });
    return null;
  }

  /**
   * One renewal attempt with the pair read at the start of this `refresh()`.
   * Returns the new access token, null when the session is over (or the person
   * changed), throws when the call failed. `started` is the generation when this
   * renewal was asked for: after any await that may have let a sign-in or
   * sign-out through, it is checked again.
   */
  async function renewOnce(
    started: number,
    stored: StoredTokens | null,
  ): Promise<string | null> {
    const stale = () => started !== generation;
    if (stale()) return null;
    if (!stored)
      return isOpen() && !keychainUntrusted() ? expire(started) : null;
    if (lastSeen && stored.refreshToken !== lastSeen.refreshToken) {
      // Another runtime already renewed: spending this refresh token again would lose the race.
      observe(stored);
      return stored.accessToken;
    }
    let raw: unknown;
    try {
      raw = await post(AuthEndpoint.REFRESH, {
        body: { refreshToken: stored.refreshToken },
        timeoutMs: REFRESH_ATTEMPT_TIMEOUT_MS,
      });
    } catch (err) {
      if (!isRefused(err)) {
        // This token may have been rotated by the server even though the answer never came back.
        if (isTransient(err)) maybeRotated = stored.refreshToken;
        throw err;
      }
      if (stale()) return null;
      const current = await currentTokens();
      if (stale()) return null;
      if (current && current.refreshToken !== stored.refreshToken) {
        observe(current);
        return current.accessToken;
      }
      if (maybeRotated === stored.refreshToken) {
        // A refusal of a token an earlier lost answer may have rotated says nothing sure about the session: it is
        // said once as «try later», not as the end. A refusal of a token that never failed in transit does end it.
        maybeRotated = null;
        const unsure = new AppError('NETWORK');
        notRetried.add(unsure);
        throw unsure;
      }
      return expire(started);
    }
    const tokens = parseTokens(raw);
    if (!tokens) throw malformed();
    // The server rotated the pair: keep it before looking at anything else.
    if (stale()) return null;
    await persist(tokens, started);
    if (stale()) {
      if (unsaved === tokens) unsaved = null;
      return null;
    }
    try {
      const { user, client: config } = parseProfile(raw);
      const before = state.profile;
      const ownAccount =
        before !== null && sessionKind(before) === SessionKind.DEVICE;
      // A renewal whose `my_person()` failed on the server comes back without a person id: that is «unchanged», not «none».
      // The key everything personal is kept under must not flip from the person to the account on a silence; it only
      // lets go when the server says the binding ended (the account is `desactivada`, with its reason).
      const keepsPerson =
        ownAccount &&
        !user.personId &&
        Boolean(before.user.personId) &&
        config.account !== AccountStatus.DEACTIVATED;
      const profile: CachedProfile = {
        user: keepsPerson ? { ...user, personId: before.user.personId } : user,
        // The server answers `null` when the database cannot say: only an explicit state changes what a
        // phone's own account is known to be, so the flow never steps back to «sin reclamar» on a silence.
        client: {
          ...config,
          account:
            config.account ??
            (ownAccount ? readAccount(before.client.account) : null),
        },
        savedAt: new Date().toISOString(),
        // Whose claim it is belongs to the session, not to the answer of a renewal.
        ...(ownAccount && before.claimantPersonaId !== undefined
          ? { claimantPersonaId: before.claimantPersonaId }
          : {}),
      };
      profileTruth = profile;
      await profiles
        .write(profile, started)
        .catch(err => logger.error('auth', err));
      if (!stale()) emit(signedIn(profile));
    } catch (err) {
      // The pair is good, so the request goes on with it; the profile stays as it was.
      logger.error('auth', scrubError(err));
    }
    return tokens.accessToken;
  }

  async function renew(started: number): Promise<string | null> {
    // The Keychain is read once per renewal, not per attempt: three attempts must fit in ~8 s.
    let stored: StoredTokens | null | undefined;
    for (let attempt = 1; ; attempt += 1) {
      try {
        if (stored === undefined) stored = await currentTokens();
        return await renewOnce(started, stored);
      } catch (err) {
        if (
          attempt < REFRESH_ATTEMPTS &&
          isTransient(err) &&
          !notRetried.has(err as object)
        ) {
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

  /** The refresh token of the last renewal that failed in transit: the server may already have rotated it. */
  let maybeRotated: string | null = null;
  /** Failures that are said once and not retried inside the same renewal (a retry would only be refused again). */
  const notRetried = new WeakSet<object>();

  function refresh(): Promise<string | null> {
    const started = generation;
    inflight = inflight ?? renew(started).finally(() => (inflight = null));
    return inflight;
  }

  /** Renew (if the access token is dead) and revoke. Best effort; `mine` is the generation of this sign-out. */
  async function remoteSignOut(
    held: StoredTokens | null,
    mine: number,
  ): Promise<void> {
    await (inflight ?? Promise.resolve()).catch(() => undefined);
    if (generation !== mine) return;
    const stored = held ?? (await vault.read());
    if (!stored || generation !== mine) return;
    let accessToken = stored.accessToken;
    if (isExpired(accessToken, Date.now())) {
      // The server revokes nothing for a dead token: renew first, if there is signal.
      try {
        const renewed = parseTokens(
          await post(AuthEndpoint.REFRESH, {
            body: { refreshToken: stored.refreshToken },
            timeoutMs: REFRESH_ATTEMPT_TIMEOUT_MS,
          }),
        );
        if (renewed) accessToken = renewed.accessToken;
      } catch {
        // No signal: revoke with what there is.
      }
    }
    if (generation !== mine) return;
    await post(AuthEndpoint.LOGOUT, {
      accessToken,
      timeoutMs: AUTH_REQUEST_TIMEOUT_MS,
    });
  }

  async function clearQuietly(clear: () => Promise<unknown>): Promise<void> {
    try {
      await clear();
    } catch (err) {
      logger.error('auth', err);
    }
  }

  /**
   * `retry`: only ever moves RESTORING forward, or a restore that failed
   * closed for slowness; in any other state it does nothing at all.
   */
  async function restoreNow(retry = false): Promise<AuthState> {
    const started = generation;
    const retryable = retry && restoreTimedOut;
    if (retry) restoreTimedOut = false;
    const moved = () =>
      started !== generation ||
      (retry && !retryable && state.status !== SessionStatus.RESTORING);
    if (moved()) return state;
    const put = (next: AuthState): AuthState => (moved() ? state : emit(next));
    // What cannot be read cannot be trusted: signed out, and nothing is cleared.
    const failClosed = (err: unknown): AuthState => {
      logger.error('auth', err);
      signedOut = true;
      if (moved()) return state;
      if (err instanceof Error && timeouts.has(err)) {
        // Slow, not refused: worth trying again, once by itself.
        restoreTimedOut = true;
        if (!retry) {
          setTimeout(() => {
            if (started === generation && restoreTimedOut) {
              restoreNow(true).catch(error => logger.error('auth', error));
            }
          }, RESTORE_AUTO_RETRY_MS);
        }
      }
      return put({ status: SessionStatus.SIGNED_OUT, profile: null });
    };
    // First start after an install: wipe a Keychain item that outlived the app. Bounded, so restore always settles.
    try {
      await bounded(() =>
        forgetSessionAfterReinstall(
          {
            read: () => vault.read(),
            write: async tokens => {
              await vault.write(tokens, generation);
            },
            clear: async () => {
              await vault.clear();
            },
          },
          storage,
        ),
      );
    } catch (err) {
      // A stale item may still be there: it is not the person's session.
      return moved() ? state : failClosed(err);
    }
    // A sign-out that never finished clearing: the marker wins over whatever is still on disk.
    let marker: string | null;
    try {
      marker = await bounded(() =>
        storage.getItem(OnsiteStorageKey.SIGNED_OUT),
      );
    } catch (err) {
      return moved() ? state : failClosed(err);
    }
    if (moved()) return state;
    if (marker === null) signedOut = false; // a retry of a slow restore: nothing says the person left
    if (marker !== null) {
      signedOut = true;
      await Promise.all([
        clearQuietly(() => vault.clear()),
        clearQuietly(() => profiles.clear()),
      ]);
      if (moved()) return state;
      return put({ status: SessionStatus.SIGNED_OUT, profile: null });
    }
    // Independent reads: a failing Keychain must not hide the cached profile, nor the reverse.
    const profile = await profiles.read().catch(() => null);
    if (!moved()) profileTruth = profile;
    let stored: StoredTokens | null = null;
    let unreadable = false;
    try {
      stored = await currentTokens();
    } catch (err) {
      logger.error('auth', err);
      unreadable = true;
    }
    // A sign-in or sign-out got in first: what it decided stands.
    if (moved()) return state;
    if (unreadable) {
      // Tokens unknown, not gone: open with what is cached and clear nothing;
      // with nothing cached there is no identity to restore.
      return put(
        profile
          ? signedIn(profile)
          : { status: SessionStatus.SIGNED_OUT, profile: null },
      );
    }
    observe(stored);
    if (!stored) {
      return put(
        profile
          ? { status: SessionStatus.EXPIRED, profile }
          : { status: SessionStatus.SIGNED_OUT, profile: null },
      );
    }
    if (profile && belongsTo(stored.accessToken, profile.user.id) !== false) {
      return put(signedIn(profile));
    }
    // Tokens without a profile of theirs (lost, or left by another person's
    // interrupted sign-in): drop a foreign one, open as RESTORING, and bring
    // the profile back with a renewal nobody waits for.
    if (profile) {
      profileTruth = null;
      await clearQuietly(() => profiles.clear());
    }
    if (moved()) return state;
    const next = put({ status: SessionStatus.RESTORING, profile: null });
    refresh().catch(() => undefined);
    return next;
  }

  /** Any sign-in: a call that answers with a session (email login, the phone's own account) and what is kept of it. */
  async function establish(
    endpoint: AuthEndpoint,
    body: Record<string, unknown>,
    claimantPersonaId?: number,
  ): Promise<CachedProfile> {
    // A sign-out still finishing must not clear what this sign-in is about to write.
    if (signingOut) await signingOut.catch(() => undefined);
    const raw = await post(endpoint, {
      body,
      timeoutMs: AUTH_REQUEST_TIMEOUT_MS,
    });
    // Everything is checked before anything is touched: an invalid answer changes nothing.
    const tokens = parseTokens(raw);
    if (!tokens) throw malformed();
    const { user, client: config } = parseProfile(raw);
    const before = { lastSeen, unsaved, unsavedGeneration, signedOut };
    const previous = state.profile;
    generation += 1;
    restoreTimedOut = false;
    const asked = generation;
    // This pair is the session from this instant, whatever the disk says.
    signedOut = false;
    unsaved = tokens;
    unsavedGeneration = asked;
    lastSeen = tokens;
    profileTruth = null;
    try {
      await profiles.clear();
      await vault.write(tokens, asked);
    } catch (err) {
      // Nothing was stored: no half-signed-in person.
      lastSeen = before.lastSeen;
      unsaved = before.unsaved;
      unsavedGeneration = before.unsavedGeneration;
      signedOut = before.signedOut;
      profileTruth = previous;
      if (previous)
        await profiles.write(previous, asked).catch(() => undefined);
      logger.error('auth', err);
      throw new AppError('UNKNOWN', MESSAGE_STORAGE_FAILED);
    }
    if (unsaved === tokens) unsaved = null;
    // Only now that the pair is on disk may a sign-out marker go.
    await unmarkSignedOut();
    const profile: CachedProfile = {
      user,
      client: config,
      savedAt: new Date().toISOString(),
      // Whose it is, written with the session itself: there is no moment of a session with no owner.
      ...(claimantPersonaId === undefined ? {} : { claimantPersonaId }),
    };
    profileTruth = profile;
    await profiles
      .write(profile, asked)
      .catch(err => logger.error('auth', err));
    emit(signedIn(profile));
    return profile;
  }

  /** The session of the phone's own account that is held and can be used, or null. */
  function heldDevice(): CachedProfile | null {
    return state.status === SessionStatus.SIGNED_IN &&
      sessionKind(state.profile) === SessionKind.DEVICE
      ? state.profile
      : null;
  }

  /**
   * The bearer token of the phone's own account: the held one (renewed if it is about to expire), or, when there is
   * none, a new account (`/device`). The account is kept across failed attempts and reused by every later one; it is
   * made only when the person presses the button, never at start.
   */
  async function deviceToken(): Promise<string> {
    if (heldDevice()) {
      let tokens = await guarded(currentTokens);
      if (tokens && isExpired(tokens.accessToken, Date.now())) {
        await refresh().catch(() => undefined);
        tokens = heldDevice() ? await guarded(currentTokens) : null;
      }
      if (tokens) return tokens.accessToken;
    }
    await establish(AuthEndpoint.DEVICE, {});
    const tokens = await guarded(currentTokens);
    if (!tokens) throw malformed();
    return tokens.accessToken;
  }

  function isReplaceableAccount(err: AppError): boolean {
    const status = err.context?.httpStatus;
    return (
      status === HTTP_UNAUTHORIZED ||
      (status === HTTP_FORBIDDEN &&
        err.context?.payload?.reason === DEVICE_CLOSED_REASON)
    );
  }

  async function performEnterWithCedula(
    entry: CedulaEntry,
  ): Promise<CachedProfile> {
    // Only a phone with no session, or whose own account is idle or ended, enters: an email session (open,
    // restoring or expired) is someone's and her outbox's, and an account that holds a person is left first.
    const live = heldDevice();
    const blocked =
      state.status === SessionStatus.RESTORING ||
      (state.status === SessionStatus.SIGNED_IN &&
        (live === null ||
          !(isIdleDeviceProfile(live) || isEndedDevice(live)))) ||
      (state.status === SessionStatus.EXPIRED &&
        state.profile !== null &&
        sessionKind(state.profile) === SessionKind.EMAIL);
    if (blocked) throw new AppError('CONFLICT', MESSAGE_SESSION_OPEN);
    const { claimantPersonaId, ...credentials } = entry;
    const { kind, ...body } = credentials;
    const endpoint =
      kind === CedulaEntryKind.ACTIVATE
        ? AuthEndpoint.ACTIVATE
        : AuthEndpoint.CEDULA_LOGIN;
    const started = generation;
    const send = (accessToken: string) =>
      post(endpoint, { body, accessToken, timeoutMs: AUTH_REQUEST_TIMEOUT_MS });
    let raw: unknown;
    try {
      raw = await send(await deviceToken());
    } catch (err) {
      // A 401 is «no valid session» — the phone's account is gone (revoked, or never took); a 403 `device_closed` is an
      // account that can no longer enter anyone (twenty failures, or it already served another person): one new one, and once.
      if (!(err instanceof AppError) || !isReplaceableAccount(err)) {
        throw err;
      }
      await establish(AuthEndpoint.DEVICE, {});
      const tokens = await guarded(currentTokens);
      if (!tokens) throw malformed();
      raw = await send(tokens.accessToken);
    }
    // The answer is who the account is now (her role, her person, her state); the session is the one already held.
    const { user, client: config } = parseProfile(raw);
    if (started !== generation && !heldDevice()) {
      throw new AppError('CONFLICT', MESSAGE_SESSION_OPEN);
    }
    return writeProfile({ user, client: config, claimantPersonaId });
  }

  /** Saves the profile the session stands behind and shows it, unless a sign-in or sign-out got in first. */
  async function writeProfile(
    next: Omit<CachedProfile, 'savedAt'>,
  ): Promise<CachedProfile> {
    const asked = generation;
    const profile: CachedProfile = {
      ...next,
      savedAt: new Date().toISOString(),
    };
    profileTruth = profile;
    await profiles
      .write(profile, asked)
      .catch(err => logger.error('auth', err));
    if (asked === generation) emit(signedIn(profile));
    return profile;
  }

  async function performSignOut(): Promise<void> {
    generation += 1;
    restoreTimedOut = false;
    const mine = generation;
    // From this instant nothing reads a token, and nothing reads this as an open session.
    signedOut = true;
    const held = unsaved;
    unsaved = null;
    lastSeen = null;
    profileTruth = null;
    state = { status: SessionStatus.SIGNED_OUT, profile: null };
    // The durable marker goes first: if the app dies mid-way, the next start still ends the session.
    const marked = markSignedOut();
    try {
      await withDeadline(
        () => remoteSignOut(held, mine),
        SIGN_OUT_REMOTE_TIMEOUT_MS,
        () => new AppError('NETWORK'),
      );
    } catch (err) {
      logger.error('auth', err);
    }
    // A renewal that lands from here on writes nothing.
    generation += 1;
    unsaved = null;
    await Promise.all([
      clearQuietly(() => vault.clear()),
      clearQuietly(() => profiles.clear()),
    ]);
    await marked;
    await markSignedOut();
    emit({ status: SessionStatus.SIGNED_OUT, profile: null });
  }

  return {
    epoch: () => generation,

    ownerOf(sub) {
      const current = state.profile;
      return current !== null && current.user.id === sub
        ? ownerKeyOf(current) ?? sub
        : sub;
    },

    async accessToken() {
      const started = generation;
      const stored = await guarded(currentTokens);
      if (started !== generation) return stored ? stored.accessToken : null;
      observe(stored);
      if (!stored && isOpen() && !keychainUntrusted()) {
        // The Keychain was emptied under an open session: say so, keep the profile.
        await guarded(() => expire(started));
      }
      return stored ? stored.accessToken : null;
    },

    refresh,

    signIn: (email, password) =>
      establish(AuthEndpoint.LOGIN, { email, password }),

    enterWithCedula: performEnterWithCedula,

    restore: () => restoreNow(),

    async retryRestore() {
      if (state.status === SessionStatus.RESTORING || restoreTimedOut) {
        await restoreNow(true);
      }
    },

    signOut() {
      signingOut =
        signingOut ??
        performSignOut().finally(() => {
          signingOut = null;
        });
      return signingOut;
    },
  };
}
