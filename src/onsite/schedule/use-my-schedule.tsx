/**
 * «Cómo va la obra» for the Klima stack: the schedule of the signed-in person's own obra, for the card on the home
 * and its screen.
 *
 * - Asked for only once a screen that shows it asks (the home, the screen): until then nothing is opened and nothing is
 *   fetched. Then again when the app comes to the front and when the network comes back. It never holds a report: a
 *   failed or slow ask changes nothing on the home but this card.
 * - **Without signal** the last copy on the phone is shown (its data keep their own date); a failed ask is never an
 *   error on screen, and an answer that is not the schedule of this obra changes nothing.
 * - **A shared phone**: the copy is per person, under her owner key (`sentAsOf`, never the account's own id), and only
 *   for the obra she has now; when another person's copy is loaded, everyone else's goes, and signing out takes hers.
 *
 * `userId` or `projectId` null is a person without an obra to ask about (or a role that does not report): nothing at all.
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
import { openScheduleStore } from './schedule-db';
import { fetchMySchedule } from './schedule-gateway';
import type { ScheduleCopy, ScheduleStore } from './schedule-store';

const LOG_SCOPE = 'schedule';

export interface ScheduleView {
  /** There is an obra to ask about. */
  enabled: boolean;
  /** The server's last schedule of this obra, from this session or kept on the phone; null before any. */
  copy: ScheduleCopy | null;
  /** The copy is the server's answer of this session, not only the phone's. */
  fresh: boolean;
  /** This session's ask has ended, with an answer or without one. */
  settled: boolean;
}

interface ScheduleShared {
  view: ScheduleView;
  refresh(): void;
}

interface State {
  key: string | null;
  copy: ScheduleCopy | null;
  fresh: boolean;
  settled: boolean;
}

const NOTHING: ScheduleView = {
  enabled: false,
  copy: null,
  fresh: false,
  settled: true,
};

/** Who and which obra a state is for: a change of either starts from nothing. */
function keyOf(userId: string | null, projectId: string | null): string | null {
  return userId !== null && projectId !== null
    ? `${userId}|${projectId}`
    : null;
}

function emptyFor(key: string | null): State {
  return { key, copy: null, fresh: false, settled: false };
}

const ScheduleContext = createContext<ScheduleShared | null>(null);

export function ScheduleProvider(props: {
  /** The person's owner key (`sentAsOf`), not the account's id. */
  userId: string | null;
  projectId: string | null;
  children: React.ReactNode;
}): React.JSX.Element {
  const { userId, projectId } = props;
  const key = keyOf(userId, projectId);
  const { api } = useSession();
  const client = useRef(api);
  client.current = api;
  const [state, setState] = useState<State>(() => emptyFor(key));
  const store = useRef<ScheduleStore | null>(null);
  const loadedFor = useRef<string | null>(null);
  const askingFor = useRef<string | null>(null);
  const wanted = useRef(false);
  const current = useRef(key);
  current.current = key;
  const mine = state.key === key ? state : emptyFor(key);

  const openStore = useCallback((): ScheduleStore | null => {
    if (store.current) return store.current;
    try {
      store.current = openScheduleStore();
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
    return store.current;
  }, []);

  /** Says something of this person's obra, on top of what is already known of it. */
  const change = useCallback((forKey: string, what: Partial<State>) => {
    setState(before => ({
      ...(before.key === forKey ? before : emptyFor(forKey)),
      ...what,
    }));
  }, []);

  const refresh = useCallback(() => {
    if (userId === null || projectId === null || key === null) return;
    wanted.current = true;
    const db = openStore();
    if (db && loadedFor.current !== key) {
      loadedFor.current = key;
      try {
        db.forgetAllBut(userId);
        const kept = db.forOwner(userId).copy();
        // A copy of another obra says nothing about this one.
        const copy = kept?.schedule.projectId === projectId ? kept : null;
        change(key, { copy });
      } catch (err) {
        logger.error(LOG_SCOPE, err);
      }
    }
    if (askingFor.current === key) return;
    askingFor.current = key;
    fetchMySchedule(client.current, userId, projectId)
      .then(schedule => {
        if (current.current !== key) return;
        const copy = { schedule, fetchedAt: new Date().toISOString() };
        try {
          db?.forOwner(userId).saveCopy(copy);
        } catch (err) {
          logger.error(LOG_SCOPE, err);
        }
        change(key, { copy, fresh: true, settled: true });
      })
      .catch(err => {
        logger.error(LOG_SCOPE, err);
        if (current.current !== key) return;
        change(key, { settled: true });
      })
      .finally(() => {
        if (askingFor.current === key) askingFor.current = null;
      });
  }, [userId, projectId, key, openStore, change]);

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

  // Signing out: nobody's schedule stays on the phone (only if it was ever opened).
  useBeforeSignOut(async () => {
    try {
      store.current?.forgetAllBut(null);
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
  });

  const view = useMemo<ScheduleView>(
    () =>
      key === null
        ? NOTHING
        : {
            enabled: true,
            copy: mine.copy,
            fresh: mine.fresh,
            settled: mine.settled,
          },
    [key, mine.copy, mine.fresh, mine.settled],
  );
  const shared = useMemo(() => ({ view, refresh }), [view, refresh]);
  return (
    <ScheduleContext.Provider value={shared}>
      {props.children}
    </ScheduleContext.Provider>
  );
}

/** The schedule of her obra, as the provider above knows it — asked for as the screen opens. With no provider, nothing. */
export function useMySchedule(): ScheduleView {
  const shared = useContext(ScheduleContext);
  const refresh = shared?.refresh;
  useEffect(() => {
    refresh?.();
  }, [refresh]);
  return shared?.view ?? NOTHING;
}
