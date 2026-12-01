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
 * Restores the session from the Keychain and the cached profile, with or
 * without signal, and renders its children only once that is known: nothing
 * below ever sees a status that is about to change.
 */
export function SessionProvider(props: {
  children: React.ReactNode;
}): React.JSX.Element {
  const [state, setState] = useState<AuthState | null>(null);

  const { service, vault, api } = useMemo(() => {
    const keychainVault = createKeychainVault();
    const authService = createAuthService({
      baseUrl: ONSITE_API_BASE_URLS[ONSITE_ENVIRONMENT],
      vault: keychainVault,
      profiles: createProfileCache(AsyncStorage),
      onChange: setState,
    });
    return {
      service: authService,
      vault: keychainVault,
      api: createOnsiteApi({
        baseUrl: ONSITE_API_BASE_URLS[ONSITE_ENVIRONMENT],
        tokens: authService,
      }),
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await forgetSessionAfterReinstall(vault, AsyncStorage);
        const restored = await service.restore();
        if (!cancelled) setState(restored);
      } catch (err) {
        logger.error('auth', err);
        if (!cancelled) {
          setState({ status: SessionStatus.SIGNED_OUT, profile: null });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [service, vault]);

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
