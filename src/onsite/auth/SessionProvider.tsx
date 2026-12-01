import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { logger } from '~/core/logger';
import { ONSITE_API_BASE_URLS, ONSITE_ENVIRONMENT } from '../config/api';
import { createOnsiteApi } from '../net/api';
import type { OnsiteApi } from '../net/api';
import { createAuthService, SessionStatus } from './auth-service';
import type { AuthState } from './auth-service';
import { createProfileCache } from './profile-cache';
import type { CachedProfile } from './profile-cache';
import { createKeychainVault } from './session-store';

export interface SessionContextValue {
  /** The discriminated union: narrow on `state.status`. */
  state: AuthState;
  api: OnsiteApi;
  signIn(email: string, password: string): Promise<void>;
  /** May take up to ~16 s on a bad connection (see `SIGN_OUT_REMOTE_TIMEOUT_MS`): show progress. */
  signOut(): Promise<void>;
  /** Tries again to bring the profile back while RESTORING: call it on foreground and when the signal returns. */
  retryRestore(): Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/**
 * How long the app waits for the stored session before it opens with what it
 * knows. Attendance is mounted under this provider: it must never wait on a
 * Keychain or a storage that does not answer. The service bounds its own
 * storage calls (3 s each), so it normally settles first; this is the net.
 */
const RESTORE_DEADLINE_MS = 3_000;

/**
 * Restores the session from the Keychain and the cached profile, with or
 * without signal, and renders its children as soon as it is known — or, at
 * the latest, after `RESTORE_DEADLINE_MS` with the best known state: the
 * cached profile, signed in; with none, signed out (no identity to restore).
 * The displayed state is always the service's own once `restore()` settles.
 */
export function SessionProvider(props: {
  children: React.ReactNode;
}): React.JSX.Element {
  const [state, setState] = useState<AuthState | null>(null);

  const [{ service, profiles, api }] = useState(() => {
    const cache = createProfileCache(AsyncStorage);
    const authService = createAuthService({
      baseUrl: ONSITE_API_BASE_URLS[ONSITE_ENVIRONMENT],
      vault: createKeychainVault(),
      profiles: cache,
      storage: AsyncStorage,
      onChange: setState,
    });
    return {
      service: authService,
      profiles: cache,
      api: createOnsiteApi({
        baseUrl: ONSITE_API_BASE_URLS[ONSITE_ENVIRONMENT],
        tokens: authService,
      }),
    };
  });

  useEffect(() => {
    let cancelled = false;
    let cached: CachedProfile | null = null;
    profiles
      .read()
      .then(profile => {
        cached = profile;
      })
      .catch(() => undefined);
    const bestKnown = (previous: AuthState | null): AuthState =>
      previous ??
      (cached
        ? { status: SessionStatus.SIGNED_IN, profile: cached }
        : { status: SessionStatus.SIGNED_OUT, profile: null });
    const deadline = setTimeout(() => {
      if (!cancelled) setState(bestKnown);
    }, RESTORE_DEADLINE_MS);
    // The state arrives through `onChange`.
    service.restore().catch(err => {
      logger.error('auth', err);
      if (!cancelled) setState(bestKnown);
    });
    return () => {
      cancelled = true;
      clearTimeout(deadline);
    };
  }, [service, profiles]);

  const value = useMemo<SessionContextValue | null>(
    () =>
      state && {
        state,
        api,
        signIn: async (email, password) => {
          await service.signIn(email, password);
        },
        signOut: () => service.signOut(),
        retryRestore: () => service.retryRestore(),
      },
    [state, api, service],
  );

  return (
    <SessionContext.Provider value={value}>
      {value ? props.children : null}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession needs a SessionProvider above it.');
  return value;
}
