/**
 * «Reportes a tiempo» for the Klima stack: the signed-in person's own count of
 * the month, for the «Mi registro» card and its screen.
 *
 * - Asked for only once a screen that shows it asks (the home, «Mi registro»):
 *   until then nothing is opened and nothing is fetched. Then again when the
 *   app comes to the front and when the network comes back.
 * - **Without signal** the last copy on the phone is shown, with its date;
 *   a failed ask is never an error on screen, and an answer that is not a
 *   count changes nothing.
 * - **A shared phone**: the copy is per person; when another person's copy is
 *   loaded, everyone else's goes, and signing out takes hers.
 *
 * `userId` is null for whoever has no count to see (a role that does not
 * report): nothing at all.
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { logger } from '~/core/logger';
import { onConnectivityRegained } from '../../platform/net-state';
import { useSession } from '../auth/SessionProvider';
import { useBeforeSignOut } from '../home/sign-out';
import { openOnTimeStore } from './on-time-db';
import { fetchMyOnTime } from './on-time-gateway';
import type { OnTimeCopy, OnTimeStore } from './on-time-store';

const LOG_SCOPE = 'on-time';

export interface OnTimeView {
  /** The server's last count, from this session or kept on the phone; null before any. */
  copy: OnTimeCopy | null;
  /** The copy is the server's answer of this session, not only the phone's. */
  fresh: boolean;
}

interface OnTimeShared {
  view: OnTimeView;
  refresh(): void;
}

interface State extends OnTimeView {
  userId: string | null;
}

const NOTHING: OnTimeView = { copy: null, fresh: false };

function emptyFor(userId: string | null): State {
  return { userId, ...NOTHING };
}

const OnTimeContext = createContext<OnTimeShared | null>(null);

export function OnTimeProvider(props: {
  userId: string | null;
  children: React.ReactNode;
}): React.JSX.Element {
  const { userId } = props;
  const { api } = useSession();
  // The latest client, without being a reason to ask again: only the person is.
  const client = useRef(api);
  client.current = api;
  const [state, setState] = useState<State>(() => emptyFor(userId));
  const store = useRef<OnTimeStore | null>(null);
  const loadedFor = useRef<string | null>(null);
  const askingFor = useRef<string | null>(null);
  const wanted = useRef(false);
  const current = useRef(userId);
  current.current = userId;
  const mine = state.userId === userId ? state : emptyFor(userId);

  const openStore = useCallback((): OnTimeStore | null => {
    if (store.current) return store.current;
    try {
      store.current = openOnTimeStore();
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
    return store.current;
  }, []);

  const refresh = useCallback(() => {
    if (userId === null) return;
    wanted.current = true;
    const db = openStore();
    if (db && loadedFor.current !== userId) {
      loadedFor.current = userId;
      try {
        db.forgetAllBut(userId);
        const copy = db.forOwner(userId).copy();
        setState({ userId, copy, fresh: false });
      } catch (err) {
        logger.error(LOG_SCOPE, err);
      }
    }
    if (askingFor.current === userId) return;
    askingFor.current = userId;
    fetchMyOnTime(client.current, userId)
      .then(count => {
        if (current.current !== userId) return;
        const copy = { count, fetchedAt: new Date().toISOString() };
        try {
          db?.forOwner(userId).saveCopy(copy);
        } catch (err) {
          logger.error(LOG_SCOPE, err);
        }
        setState({ userId, copy, fresh: true });
      })
      .catch(err => logger.error(LOG_SCOPE, err))
      .finally(() => {
        if (askingFor.current === userId) askingFor.current = null;
      });
  }, [userId, openStore]);

  useEffect(() => {
    const again = () => {
      if (wanted.current) refresh();
    };
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active') again();
    });
    const stopWatchingNetwork = onConnectivityRegained(again);
    return () => {
      sub.remove();
      stopWatchingNetwork();
    };
  }, [refresh]);

  // Signing out: nobody's count stays on the phone (only if it was ever opened).
  useBeforeSignOut(async () => {
    try {
      store.current?.forgetAllBut(null);
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
  });

  const view = useMemo(
    () => ({ copy: mine.copy, fresh: mine.fresh }),
    [mine.copy, mine.fresh],
  );
  const shared = useMemo(() => ({ view, refresh }), [view, refresh]);
  return (
    <OnTimeContext.Provider value={shared}>
      {props.children}
    </OnTimeContext.Provider>
  );
}

/** Her count of the month, as the provider above knows it — asked for as the screen opens. With no provider, nothing. */
export function useMyOnTime(): OnTimeView {
  const shared = useContext(OnTimeContext);
  const refresh = shared?.refresh;
  useEffect(() => {
    refresh?.();
  }, [refresh]);
  return shared?.view ?? NOTHING;
}
