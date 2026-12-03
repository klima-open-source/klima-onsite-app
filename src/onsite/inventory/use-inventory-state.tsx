/**
 * What the storekeeper's home knows about the spoken inventory, for the card: the recordings this person has waiting on
 * the phone, the one the server refused for good, and how many movements the server proposed that wait for her word.
 *
 * - Asked for only once a home that shows the card asks: until then nothing is opened or fetched. Then again when the app
 *   comes to the front, when the network comes back and when the flow says something changed.
 * - **Without signal** the last answer is kept and a failed ask is never an error on screen.
 * - **A shared phone:** all of it is per person (`sentAsOf`); when the person changes everything of the last one goes.
 *
 * `user` is null for whoever has no spoken inventory (every role but the storekeeper): nothing at all.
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
import { hasPermission } from '~/core/permissions';
import { ROLE_PERMISSIONS } from '~/config/permissions';
import type { User } from '~/types/user';
import { onConnectivityRegained } from '../../platform/net-state';
import { useSession } from '../auth/SessionProvider';
import { sentAsOf } from '../auth/session-kind';
import { openOnsiteDb } from '../outbox/db';
import { createDictationQueue } from './dictation-queue';
import { createInventoryApi } from './dictation-gateway';
import { inventoryCardOf } from './inventory-card';
import type { InventoryCard, InventoryCardInput } from './inventory-card';

const LOG_SCOPE = 'inventory';

/** The people who speak the stock of their obra: whoever holds `inventory:record`. */
export function speaksInventory(user: Pick<User, 'role'> | null): boolean {
  return (
    user !== null &&
    hasPermission(ROLE_PERMISSIONS, user.role, 'inventory:record')
  );
}

export interface InventoryState {
  card: InventoryCard;
}

interface InventoryShared {
  state: InventoryState;
  refresh(): void;
}

const NOTHING: InventoryState = {
  card: inventoryCardOf({ queued: 0, waiting: null, refusal: null }),
};

/** Where there is no provider (a test, the gallery): nothing to refresh, and the same function every render. */
const NO_REFRESH = () => undefined;

const InventoryContext = createContext<InventoryShared | null>(null);

export function InventoryProvider(props: {
  user: User | null;
  children: React.ReactNode;
}): React.JSX.Element {
  const { api } = useSession();
  const asked = speaksInventory(props.user);
  // The key of the person, never of the account.
  const userId = asked && props.user ? sentAsOf(props.user) : null;
  const client = useRef(api);
  client.current = api;
  const [local, setLocal] = useState<{
    userId: string | null;
    queued: number;
    refusal: InventoryCardInput['refusal'];
  }>({ userId, queued: 0, refusal: null });
  const [waiting, setWaiting] = useState<{
    userId: string | null;
    count: number | null;
  }>({ userId, count: null });
  const wanted = useRef(false);
  const askingFor = useRef<string | null>(null);
  const current = useRef(userId);
  current.current = userId;

  const refresh = useCallback(() => {
    if (userId === null) return;
    wanted.current = true;
    try {
      const mine = createDictationQueue(openOnsiteDb()).forOwner(userId);
      setLocal({
        userId,
        queued: mine.pendingCount(),
        refusal: mine.refused()[0]?.refusal ?? null,
      });
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
    if (askingFor.current === userId) return;
    askingFor.current = userId;
    createInventoryApi(client.current)
      .fetchProposals(userId)
      .then(answer => {
        if (current.current !== userId) return;
        setWaiting({ userId, count: answer.proposals.length });
      })
      // Without signal the last answer stays: a failed ask is never an error on screen.
      .catch(err => logger.error(LOG_SCOPE, err))
      .finally(() => {
        if (askingFor.current === userId) askingFor.current = null;
      });
  }, [userId]);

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

  const state = useMemo<InventoryState>(
    () =>
      userId === null
        ? NOTHING
        : {
            card: inventoryCardOf({
              queued: local.userId === userId ? local.queued : 0,
              refusal: local.userId === userId ? local.refusal : null,
              waiting: waiting.userId === userId ? waiting.count : null,
            }),
          },
    [userId, local, waiting],
  );
  const shared = useMemo(() => ({ state, refresh }), [state, refresh]);
  return (
    <InventoryContext.Provider value={shared}>
      {props.children}
    </InventoryContext.Provider>
  );
}

/** The card's state — asked for as the home opens. With no provider (or no person who speaks), nothing. */
export function useInventoryCard(): InventoryState {
  const shared = useContext(InventoryContext);
  const refresh = shared?.refresh;
  useEffect(() => {
    refresh?.();
  }, [refresh]);
  return shared?.state ?? NOTHING;
}

/** For the flow: tell the card that something changed. */
export function useInventoryRefresh(): () => void {
  const shared = useContext(InventoryContext);
  return shared?.refresh ?? NO_REFRESH;
}
