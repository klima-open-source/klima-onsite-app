import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { logger } from '~/core/logger';
import { canOpen } from '../auth/access';
import { SessionStatus } from '../auth/auth-service';
import { useSession } from '../auth/SessionProvider';
import { OnsiteScreen } from '../navigation/screens';
import { createMyProjectCache, fetchMyProject } from './my-project';
import type { HomeProject } from './my-project';

const LOG_SCOPE = 'my-project';

/** The copy on the phone never holds the home longer than this: past it, the home opens as if there were none. */
export const PROJECT_READ_DEADLINE_MS = 1_000;

export interface MyProjectView {
  project: HomeProject | null;
  /** False only while the copy on the phone is being read for someone whose home it decides. */
  settled: boolean;
}

const SETTLED_NONE: MyProjectView = { project: null, settled: true };

const MyProjectContext = createContext<MyProjectView>(SETTLED_NONE);

/**
 * The signed-in person's project, for whoever's home it decides: someone who
 * reports, with the native report on. The copy on the phone first (bounded),
 * then the server; a later answer replaces it, a failed one leaves it. Nothing
 * is read or asked for anyone else.
 */
export function MyProjectProvider(props: {
  children: React.ReactNode;
}): React.JSX.Element {
  const { state, api } = useSession();
  const [cache] = useState(() => createMyProjectCache(AsyncStorage));
  // The latest client, without being a reason to read again: only the person is.
  const client = useRef(api);
  client.current = api;
  const userId =
    state.status === SessionStatus.SIGNED_IN &&
    state.profile.client.reportScreen &&
    canOpen(state.profile.user, OnsiteScreen.HOY)
      ? state.profile.user.id
      : null;
  const [view, setView] = useState<MyProjectView & { userId: string | null }>({
    ...SETTLED_NONE,
    userId: null,
  });

  useEffect(() => {
    if (userId === null) {
      setView({ ...SETTLED_NONE, userId: null });
      return undefined;
    }
    let cancelled = false;
    let answered = false;
    setView({ project: null, settled: false, userId });
    const settle = () =>
      setView(current =>
        current.userId === userId ? { ...current, settled: true } : current,
      );
    const deadline = setTimeout(() => {
      if (!cancelled) settle();
    }, PROJECT_READ_DEADLINE_MS);
    cache
      .read(userId)
      .then(copy => {
        // The server answered first: its word stands.
        if (cancelled || answered) return;
        setView({ project: copy, settled: true, userId });
      })
      .catch(err => {
        logger.error(LOG_SCOPE, err);
        if (!cancelled) settle();
      });
    fetchMyProject(client.current, userId)
      .then(project => {
        if (cancelled) return;
        answered = true;
        setView({ project, settled: true, userId });
        return cache.write(userId, project);
      })
      // Without signal: the copy stays.
      .catch(err => logger.error(LOG_SCOPE, err));
    return () => {
      cancelled = true;
      clearTimeout(deadline);
    };
  }, [userId, cache]);

  const value =
    view.userId === userId
      ? { project: view.project, settled: view.settled }
      : { project: null, settled: userId === null };
  return (
    <MyProjectContext.Provider value={value}>
      {props.children}
    </MyProjectContext.Provider>
  );
}

/** The signed-in person's project, as the provider above knows it. */
export function useMyProject(): MyProjectView {
  return useContext(MyProjectContext);
}
