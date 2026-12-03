/**
 * The outbox in the app: one controller for the whole runtime, mounted under
 * the session, and wired to what sets it going (spec §5.3, «Cuándo corre»):
 *
 * - the app starting with a session, a sign-in, a restored session (the person
 *   becomes known);
 * - the app coming to the front (`AppState` → `active`); going to the
 *   background stops the retry timer;
 * - the network coming back (NetInfo: from none to some);
 * - a capture saved and «Enviar ahora» (`useOutbox`, for the screens).
 *
 * `onsite.db` is opened by the first run or read that has a person to do it
 * for: a phone that only marks attendance never creates it. Nothing here waits
 * for the outbox or looks at the app's version: a report is never held back.
 */
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { AppState } from 'react-native';
import { createAttendanceBridge } from '../../facial/bridge';
import { isConnected, onConnectivityRegained } from '../../platform/net-state';
import { randomUuid } from '../../platform/polyfills';
import { filesReadable } from '../../platform/protected-data';
import { logger } from '~/core/logger';
import { SessionStatus } from '../auth/auth-service';
import { ownerKeyOf } from '../auth/session-kind';
import { useSession } from '../auth/SessionProvider';
import { bogotaDay } from '../version';
import { createAttendanceSender } from './attendance-sender';
import { createOutboxController } from './outbox-controller';
import type { OutboxController, OutboxSnapshot } from './outbox-controller';
import { openOutboxDb } from './outbox-db';
import { createOnsiteRunner } from './runner';

/** Who holds the lease: this app's runtime (the background task brings its own, T2.13). */
enum LeaseHolderRole {
  APP = 'app',
}

const OutboxContext = createContext<OutboxController | null>(null);

export function OutboxProvider(props: {
  children: React.ReactNode;
}): React.JSX.Element {
  const { state, api, epoch } = useSession();
  // Only a live session sends: an expired one has no token, a restoring one no person yet.
  const ownerId =
    state.status === SessionStatus.SIGNED_IN ? ownerKeyOf(state.profile) : null;
  // What a phone's account kept under its own id (before the server said which person it holds) is hers: adopted once.
  const adopt =
    state.status === SessionStatus.SIGNED_IN && state.profile.user.personId
      ? { from: state.profile.user.id, to: state.profile.user.personId }
      : null;
  const owner = useRef(ownerId);

  const [controller] = useState(() =>
    createOutboxController({
      runner: events =>
        createOnsiteRunner({
          open: openOutboxDb,
          api,
          tokens: { epoch },
          ownerId: () => owner.current,
          isConnected,
          filesReadable,
          today: () => bogotaDay(),
          holder: `${LeaseHolderRole.APP}:${randomUuid()}`,
          events,
        }),
      ownerId: () => owner.current,
      isActive: () => AppState.currentState === 'active',
      sendAttendance: createAttendanceSender({
        bridge: createAttendanceBridge(),
        isConnected,
      }),
    }),
  );

  // The person: the app starting with one, a sign-in, a restore, a sign-out.
  useEffect(() => {
    owner.current = ownerId;
    controller.sessionChanged();
  }, [controller, ownerId]);

  const adoptFrom = adopt?.from;
  const adoptTo = adopt?.to;
  useEffect(() => {
    if (adoptFrom === undefined || adoptTo === undefined) return;
    try {
      const outbox = openOutboxDb();
      // The photos of the day a phone's account kept before it knew its person are hers too.
      const frames =
        (outbox.frames?.adoptOwner(adoptFrom, adoptTo) ?? 0) +
        // And the recordings of the spoken inventory.
        (outbox.dictations?.adoptOwner(adoptFrom, adoptTo) ?? 0);
      outbox.store
        .adoptOwner(adoptFrom, adoptTo)
        .then(moved => {
          if (moved + frames > 0) controller.sessionChanged();
        })
        .catch(err => logger.error('outbox', err));
    } catch (err) {
      logger.error('outbox', err);
    }
  }, [controller, adoptFrom, adoptTo]);

  useEffect(() => {
    controller.attach();
    const appState = AppState.addEventListener('change', next => {
      // `inactive` (a system sheet over the app) is neither.
      if (next === 'active') controller.setActive(true);
      if (next === 'background') controller.setActive(false);
    });
    const stopWatchingNetwork = onConnectivityRegained(() => {
      controller.trigger().catch(() => undefined);
    });
    return () => {
      appState.remove();
      stopWatchingNetwork();
      // Never terminal: StrictMode rehearses this cleanup and Fast Refresh
      // runs it, then this same controller is attached again.
      controller.detach();
    };
  }, [controller]);

  return (
    <OutboxContext.Provider value={controller}>
      {props.children}
    </OutboxContext.Provider>
  );
}

export interface OutboxView {
  snapshot: OutboxSnapshot;
  /** «Enviar ahora». */
  sendNow(): Promise<void>;
  /** After a capture is saved (its file and its entry): send it, or queue it for when there is signal. */
  afterCapture(): Promise<void>;
}

/** What the screens show of the outbox, and the two ways they ask it to send. */
export function useOutbox(): OutboxView {
  const controller = useContext(OutboxContext);
  if (!controller)
    throw new Error('useOutbox needs an OutboxProvider above it.');
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.snapshot,
  );
  return {
    snapshot,
    sendNow: controller.sendNow,
    afterCapture: controller.afterCapture,
  };
}
