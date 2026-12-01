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
import {
  createProfileCache,
  forgetSessionAfterReinstall,
} from './profile-cache';
import type { CachedProfile } from './profile-cache';
import { createKeychainVault } from './session-store';

export interface SessionContextValue {
  status: SessionStatus;
  profile: CachedProfile | null;
  api: OnsiteApi;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/**
 * How long the app waits for the stored session before it opens with what it
 * knows. Attendance is mounted under this provider: it must never wait on a
 * Keychain or a storage that does not answer.
 */
const RESTORE_DEADLINE_MS = 3_000;

/**
 * Restores the session from the Keychain and the cached profile, with or
 * without signal, and renders its children as soon as it is known — or, at
 * the latest, after `RESTORE_DEADLINE_MS` with the best known state (the
 * cached profile, signed in). `RESTORING` means the profile is being brought
 * back by a renewal: it is neither signed out nor a role.
 */
export function SessionProvider(props: {
  children: React.ReactNode;
}): React.JSX.Element {
  const [state, setState] = useState<AuthState | null>(null);

  const [{ service, vault, profiles, api }] = useState(() => {
    const keychainVault = createKeychainVault();
    const cache = createProfileCache(AsyncStorage);
    const authService = createAuthService({
      baseUrl: ONSITE_API_BASE_URLS[ONSITE_ENVIRONMENT],
      vault: keychainVault,
      profiles: cache,
      onChange: setState,
    });
    return {
      service: authService,
      vault: keychainVault,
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
    // What is known when the stored session does not answer: the cached
    // profile, signed in; with none, the session is still being restored.
    const bestKnown = (previous: AuthState | null): AuthState =>
      previous ??
      (cached
        ? { status: SessionStatus.SIGNED_IN, profile: cached }
        : { status: SessionStatus.RESTORING, profile: null });
    const deadline = setTimeout(() => {
      if (!cancelled) setState(bestKnown);
    }, RESTORE_DEADLINE_MS);
    (async () => {
      try {
        await forgetSessionAfterReinstall(vault, AsyncStorage);
        // The state arrives through `onChange`.
        await service.restore();
      } catch (err) {
        logger.error('auth', err);
        if (!cancelled) setState(bestKnown);
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(deadline);
    };
  }, [service, vault, profiles]);

  const value = useMemo<SessionContextValue | null>(
    () =>
      state && {
        status: state.status,
        profile: state.profile,
        api,
        signIn: async (email, password) => {
          await service.signIn(email, password);
        },
        signOut: () => service.signOut(),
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
