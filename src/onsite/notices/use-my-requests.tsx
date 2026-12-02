/**
 * «Lo que pediste» for the Klima stack: what the signed-in person asked for in
 * her reports and what became of it, for the Avisos card and its screen.
 *
 * - Asked for only once a screen that shows it asks (the home, «Avisos»): until
 *   then nothing is opened and nothing is fetched. Then again when the app
 *   comes to the front and when the network comes back.
 * - **Without signal** the last copy on the phone is shown, with its date;
 *   a failed ask is never an error on screen.
 * - **What she has seen**: the first copy ever is the baseline, set silently
 *   (nothing already resolved counts as new); opening «Avisos» marks every
 *   request in sight as seen; the card counts the closings since
 *   (`changedSince`).
 * - **A shared phone**: the copy is per person; when another person's copy is
 *   loaded, everyone else's goes, and signing out takes hers.
 *
 * `userId` is null for whoever has no requests to see (a role that does not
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
import type { MyBlocker } from '~/features/reports/types';
import { onConnectivityRegained } from '../../platform/net-state';
import { useSession } from '../auth/SessionProvider';
import { useBeforeSignOut } from '../home/sign-out';
import { changedSince, seenOf } from './requests';
import type { SeenRequests } from './requests';
import { openRequestsStore } from './requests-db';
import { fetchMyRequests } from './requests-gateway';
import type { RequestsCopy, RequestsStore } from './requests-store';

const LOG_SCOPE = 'requests';

export interface RequestsView {
  /** There is someone whose requests these are: without, there is nothing to show at all. */
  available: boolean;
  /** The server's last answer, from this session or kept on the phone; null before any. */
  copy: RequestsCopy | null;
  /** The requests closed since she last opened «Avisos», newest first. */
  changed: readonly MyBlocker[];
  /** The copy is the server's answer of this session, not only the phone's. */
  fresh: boolean;
  /** The last ask did not get through; it is tried again by itself. */
  failed: boolean;
}

interface RequestsShared {
  view: RequestsView;
  refresh(): void;
  markSeen(): void;
}

interface State {
  userId: string | null;
  copy: RequestsCopy | null;
  seen: SeenRequests | null;
  fresh: boolean;
  failed: boolean;
}

const NOTHING: RequestsView = {
  available: false,
  copy: null,
  changed: [],
  fresh: false,
  failed: false,
};

function emptyFor(userId: string | null): State {
  return { userId, copy: null, seen: null, fresh: false, failed: false };
}

const RequestsContext = createContext<RequestsShared | null>(null);

export function RequestsProvider(props: {
  userId: string | null;
  children: React.ReactNode;
}): React.JSX.Element {
  const { userId } = props;
  const { api } = useSession();
  // The latest client, without being a reason to ask again: only the person is.
  const client = useRef(api);
  client.current = api;
  const [state, setState] = useState<State>(() => emptyFor(userId));
  const store = useRef<RequestsStore | null>(null);
  const loadedFor = useRef<string | null>(null);
  const askingFor = useRef<string | null>(null);
  const wanted = useRef(false);
  /** What the person has seen, as last known here (read, set as a baseline, or marked): set at once, not a render later. */
  const seenFor = useRef<{ userId: string; seen: SeenRequests | null } | null>(
    null,
  );
  const current = useRef(userId);
  current.current = userId;
  const mine = state.userId === userId ? state : emptyFor(userId);
  const latest = useRef(mine);
  latest.current = mine;

  /** Changes to `userId`'s state; whatever is held for someone else is dropped first. */
  const update = useCallback(
    (forUser: string, patch: Partial<State>) =>
      setState(previous => ({
        ...(previous.userId === forUser ? previous : emptyFor(forUser)),
        ...patch,
      })),
    [],
  );

  const openStore = useCallback((): RequestsStore | null => {
    if (store.current) return store.current;
    try {
      store.current = openRequestsStore();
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
        const kept = db.forOwner(userId);
        const copy = kept.copy();
        let seen = kept.seen();
        // A copy from before anything was seen: what it holds is the baseline, not news.
        if (seen === null && copy !== null) {
          seen = seenOf(copy.items);
          kept.saveSeen(seen);
        }
        seenFor.current = { userId, seen };
        update(userId, { copy, seen });
      } catch (err) {
        logger.error(LOG_SCOPE, err);
      }
    }
    if (askingFor.current === userId) return;
    askingFor.current = userId;
    fetchMyRequests(client.current, userId)
      .then(items => {
        if (current.current !== userId) return;
        const copy = { items, fetchedAt: new Date().toISOString() };
        const patch: Partial<State> = { copy, fresh: true, failed: false };
        // The first look ever sets the baseline silently: nothing already resolved counts as new.
        const firstLook =
          seenFor.current?.userId !== userId || seenFor.current.seen === null;
        if (firstLook) {
          patch.seen = seenOf(items);
          seenFor.current = { userId, seen: patch.seen };
        }
        try {
          const kept = db?.forOwner(userId);
          kept?.saveCopy(copy);
          if (patch.seen) kept?.saveSeen(patch.seen);
        } catch (err) {
          logger.error(LOG_SCOPE, err);
        }
        update(userId, patch);
      })
      .catch(err => {
        logger.error(LOG_SCOPE, err);
        if (current.current === userId) update(userId, { failed: true });
      })
      .finally(() => {
        if (askingFor.current === userId) askingFor.current = null;
      });
  }, [userId, openStore, update]);

  const markSeen = useCallback(() => {
    const { userId: owner, copy } = latest.current;
    if (owner === null || copy === null) return;
    const seen = seenOf(copy.items);
    seenFor.current = { userId: owner, seen };
    try {
      openStore()?.forOwner(owner).saveSeen(seen);
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
    update(owner, { seen });
  }, [openStore, update]);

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

  // Signing out: nobody's copy stays on the phone (only if it was ever opened).
  useBeforeSignOut(async () => {
    try {
      store.current?.forgetAllBut(null);
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
  });

  const view = useMemo(
    () => ({
      available: userId !== null,
      copy: mine.copy,
      changed: changedSince(mine.copy?.items ?? [], mine.seen),
      fresh: mine.fresh,
      failed: mine.failed,
    }),
    [userId, mine.copy, mine.seen, mine.fresh, mine.failed],
  );
  const shared = useMemo(
    () => ({ view, refresh, markSeen }),
    [view, refresh, markSeen],
  );
  return (
    <RequestsContext.Provider value={shared}>
      {props.children}
    </RequestsContext.Provider>
  );
}

/**
 * What she asked for, as the provider above knows it — asked for as the
 * screen opens. `seeing`: the screen shows the requests themselves («Avisos»),
 * so whatever is in sight is marked as seen. With no provider, nothing.
 */
export function useMyRequests(options: { seeing?: boolean } = {}): RequestsView {
  const shared = useContext(RequestsContext);
  const seeing = options.seeing === true;
  const refresh = shared?.refresh;
  const markSeen = shared?.markSeen;
  const copy = shared?.view.copy ?? null;
  useEffect(() => {
    refresh?.();
  }, [refresh]);
  useEffect(() => {
    if (seeing && copy !== null) markSeen?.();
  }, [seeing, copy, markSeen]);
  return shared?.view ?? NOTHING;
}
