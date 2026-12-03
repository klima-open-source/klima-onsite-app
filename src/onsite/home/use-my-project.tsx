/**
 * The signed-in person's project, for whoever's home it decides: someone who
 * reports, with the native report on.
 *
 * - **With a copy on the phone**, the home opens with it at once and the server
 *   is asked in the background. If the server names another project (or none),
 *   the home switches at the next safe moment: never while a recording, a
 *   capture or a report with captures not sent is on screen (`useProjectHold`).
 * - **Without a copy**, the home waits on «Buscando tu obra…» — never «Usa la
 *   web» — until the server has answered whether there is a single project.
 *   A failed ask is tried again by itself (5 s, doubling to 2 min), when the
 *   network comes back and when the app comes to the front.
 * - **The copy is its owner's**: removed on a real sign-out (a person signed
 *   in, then signed out — also while the session shown was still the
 *   provisional one; never the provisional signed-out of a slow cold start,
 *   nor the restore's own «try later»), and a copy of someone else is removed
 *   when it is read.
 * - **A role changed at a session refresh** (the home it opens: the
 *   resident's, the SST's, the storekeeper's) waits for the same safe moment
 *   (`useHeldWhileReporting`).
 * - **A capture under way** is the strongest hold (`HomeHold.CAPTURE`): the
 *   same signal tells the farm-entry record to show no system dialog until it
 *   is over (`useCaptureUnderWay`).
 *
 * Nothing is read or asked for anyone else.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { normalizeError } from '~/core/errors';
import { logger } from '~/core/logger';
import { onConnectivityRegained } from '../../platform/net-state';
import { canOpen } from '../auth/access';
import { SessionStatus } from '../auth/auth-service';
import { ownerKeyOf } from '../auth/session-kind';
import { useSession } from '../auth/SessionProvider';
import { OnsiteScreen } from '../navigation/screens';
import { createMyProjectCache, fetchMyProject } from './my-project';
import type { HomeProject } from './my-project';

const LOG_SCOPE = 'my-project';

/** The copy on the phone never holds the home longer than this: past it, the home looks for the project as if there were none. */
export const PROJECT_READ_DEADLINE_MS = 1_000;
/** The first wait after a failed ask; it doubles up to `PROJECT_RETRY_MAX_MS`. */
export const PROJECT_RETRY_FIRST_MS = 5_000;
export const PROJECT_RETRY_MAX_MS = 120_000;

/** Why the last ask did not get through: said differently, tried again the same way. */
export enum ProjectProblem {
  NO_CONNECTION = 'no_connection',
  SERVER = 'server',
}

/** How much a home holds on to what is on its screen (`useProjectHold`). */
export enum HomeHold {
  /** Nothing: a change the server made applies at once. */
  NONE = 'none',
  /** A report on screen (captures not sent, its own screen open, «Enviado» just shown): a changed project or role waits. */
  REPORT = 'report',
  /**
   * A capture under way (the microphone opening, open or saving; the camera
   * open; a photo being kept): that too, and nothing may show a system dialog.
   */
  CAPTURE = 'capture',
}

export enum ProjectStatus {
  /** Nobody here needs a project: the home does not depend on one. */
  NOT_NEEDED = 'not_needed',
  /** The copy on the phone is being read (bounded): one neutral moment. */
  READING = 'reading',
  /** No copy: waiting for the server to say. */
  LOOKING = 'looking',
  /** From a copy, or from the server. */
  KNOWN = 'known',
}

interface MyProjectView {
  project: HomeProject | null;
  status: ProjectStatus;
  /** Why the last ask did not get through; null when it did (or none was made). It is tried again by itself. */
  problem: ProjectProblem | null;
}

interface MyProjectShared extends MyProjectView {
  hold(level: HomeHold): void;
  /** Asks the server for the project again, now: the person was told it is being set. */
  askAgain(): void;
  /** The home holds a report on screen: what the home is built from waits. */
  held: boolean;
  /** A capture is under way on the home (`HomeHold.CAPTURE`). */
  capturing: boolean;
}

const NOT_NEEDED: MyProjectShared = {
  project: null,
  status: ProjectStatus.NOT_NEEDED,
  problem: null,
  hold: () => undefined,
  askAgain: () => undefined,
  held: false,
  capturing: false,
};

const MyProjectContext = createContext<MyProjectShared>(NOT_NEEDED);

interface State {
  userId: string | null;
  project: HomeProject | null;
  status: ProjectStatus;
  problem: ProjectProblem | null;
  /** What the server said while the home was held: applied once it is safe. */
  next: { project: HomeProject | null } | null;
}

export function MyProjectProvider(props: {
  children: React.ReactNode;
}): React.JSX.Element {
  const { state, api, provisional, epoch } = useSession();
  const [cache] = useState(() => createMyProjectCache(AsyncStorage));
  // The latest client, without being a reason to ask again: only the person is.
  const client = useRef(api);
  client.current = api;
  const userId =
    state.status === SessionStatus.SIGNED_IN &&
    state.profile.client.reportScreen &&
    canOpen(state.profile.user, OnsiteScreen.HOY)
      ? ownerKeyOf(state.profile)
      : null;
  const [view, setView] = useState<State>({
    userId: null,
    project: null,
    status: ProjectStatus.NOT_NEEDED,
    problem: null,
    next: null,
  });
  const [asked, setAsked] = useState(0);
  const askAgain = useCallback(() => setAsked(count => count + 1), []);
  const [level, setLevel] = useState(HomeHold.NONE);
  const held = level !== HomeHold.NONE;
  /** Read by a late answer: set at once by `hold`, not a render later. */
  const heldNow = useRef(false);
  const hold = useCallback((value: HomeHold) => {
    heldNow.current = value !== HomeHold.NONE;
    setLevel(value);
  }, []);

  // The copy is its owner's: it goes with a real sign-out — a person the service
  // itself had signed in, then signed out; or a person shown signed in before the
  // service answered (provisional), then signed out: a sign-out moves the session's
  // epoch. A cold start that shows signed out while storage is slow is not one, nor
  // the restore's own «try later», which moves no epoch.
  const signedInSeen = useRef(false);
  /** The epoch when a provisional signed-in was shown; null when none was. */
  const provisionalSignedInAt = useRef<number | null>(null);
  useEffect(() => {
    if (state.status === SessionStatus.SIGNED_IN) {
      if (provisional) provisionalSignedInAt.current = epoch();
      else signedInSeen.current = true;
      return;
    }
    if (state.status !== SessionStatus.SIGNED_OUT) return;
    const signedOutFromProvisional =
      !provisional &&
      provisionalSignedInAt.current !== null &&
      provisionalSignedInAt.current !== epoch();
    if (!signedInSeen.current && !signedOutFromProvisional) return;
    signedInSeen.current = false;
    provisionalSignedInAt.current = null;
    cache.clear().catch(err => logger.error(LOG_SCOPE, err));
  }, [state.status, provisional, cache, epoch]);

  useEffect(() => {
    if (userId === null) {
      setView({
        userId: null,
        project: null,
        status: ProjectStatus.NOT_NEEDED,
        problem: null,
        next: null,
      });
      return undefined;
    }
    let cancelled = false;
    let answered = false;
    let asking = false;
    let wait = PROJECT_RETRY_FIRST_MS;
    let retry: ReturnType<typeof setTimeout> | undefined;
    setView({
      userId,
      project: null,
      status: ProjectStatus.READING,
      problem: null,
      next: null,
    });

    const noCopy = () =>
      setView(current =>
        current.userId === userId && current.status === ProjectStatus.READING
          ? { ...current, status: ProjectStatus.LOOKING }
          : current,
      );
    const deadline = setTimeout(() => {
      if (!cancelled) noCopy();
    }, PROJECT_READ_DEADLINE_MS);

    cache
      .read(userId)
      .then(copy => {
        // The server answered first: its word stands.
        if (cancelled || answered) return;
        if (copy === undefined) {
          noCopy();
          return;
        }
        setView(current =>
          current.userId === userId
            ? { ...current, project: copy, status: ProjectStatus.KNOWN }
            : current,
        );
      })
      .catch(err => {
        logger.error(LOG_SCOPE, err);
        if (!cancelled) noCopy();
      });

    const ask = () => {
      if (cancelled || answered || asking) return;
      asking = true;
      clearTimeout(retry);
      fetchMyProject(client.current, userId)
        .then(project => {
          if (cancelled) return;
          answered = true;
          setView(current => {
            if (current.userId !== userId) return current;
            const changes =
              current.status === ProjectStatus.KNOWN &&
              current.project?.id !== project?.id;
            // A different project while the home holds a report: later.
            if (changes && heldNow.current) {
              return { ...current, problem: null, next: { project } };
            }
            return {
              userId,
              project,
              status: ProjectStatus.KNOWN,
              problem: null,
              next: null,
            };
          });
          return cache.write(userId, project);
        })
        .catch(err => {
          logger.error(LOG_SCOPE, err);
          if (cancelled || answered) return;
          const problem =
            normalizeError(err).code === 'NETWORK'
              ? ProjectProblem.NO_CONNECTION
              : ProjectProblem.SERVER;
          setView(current =>
            current.userId === userId ? { ...current, problem } : current,
          );
          retry = setTimeout(ask, wait);
          wait = Math.min(PROJECT_RETRY_MAX_MS, wait * 2);
        })
        .finally(() => {
          asking = false;
        });
    };
    ask();

    // Until the server answers once: the network back, or the app in front, asks again at once.
    const again = () => {
      wait = PROJECT_RETRY_FIRST_MS;
      ask();
    };
    const stopWatchingNetwork = onConnectivityRegained(again);
    const appState = AppState.addEventListener('change', next => {
      if (next === 'active') again();
    });
    return () => {
      cancelled = true;
      clearTimeout(deadline);
      clearTimeout(retry);
      stopWatchingNetwork();
      appState.remove();
    };
  }, [userId, cache, asked]);

  // Safe again: what the server said meanwhile is applied now.
  useEffect(() => {
    if (held || heldNow.current || view.next === null) return;
    const { project } = view.next;
    setView(current =>
      current.next === null
        ? current
        : { ...current, project, status: ProjectStatus.KNOWN, next: null },
    );
  }, [held, view.next]);

  const value: MyProjectShared =
    view.userId === userId
      ? {
          project: view.project,
          status: view.status,
          problem: view.problem,
          hold,
          askAgain,
          held,
          capturing: level === HomeHold.CAPTURE,
        }
      : {
          ...NOT_NEEDED,
          status:
            userId === null ? ProjectStatus.NOT_NEEDED : ProjectStatus.READING,
          hold,
          askAgain,
          held,
          capturing: level === HomeHold.CAPTURE,
        };
  return (
    <MyProjectContext.Provider value={value}>
      {props.children}
    </MyProjectContext.Provider>
  );
}

/** The signed-in person's project, as the provider above knows it. */
export function useMyProject(): MyProjectView & { askAgain(): void } {
  const { project, status, problem, askAgain } = useContext(MyProjectContext);
  return { project, status, problem, askAgain };
}

/**
 * While the home holds (`level` is not `NONE`), a project the server changed
 * is not applied: the home has a report on screen. The returned `holdNow`
 * holds at once as a capture under way, from the tap that starts one, before
 * the render that would say so.
 */
export function useProjectHold(level: HomeHold): () => void {
  const { hold } = useContext(MyProjectContext);
  // Every render says what is true now: a tap that held at once and started nothing lets go here.
  useEffect(() => {
    hold(level);
  });
  useEffect(() => () => hold(HomeHold.NONE), [hold]);
  return useCallback(() => hold(HomeHold.CAPTURE), [hold]);
}

/** Whether a capture is under way on the home: the one signal the farm-entry record waits on. */
export function useCaptureUnderWay(): boolean {
  return useContext(MyProjectContext).capturing;
}

/**
 * `value` as it was when the home last let go: while the home holds a report
 * on screen (`useProjectHold`), a change waits, as a changed project does —
 * the room reads the home it opens through it, so a role changed at a session
 * refresh never swaps the home under a recording or captures not sent.
 */
export function useHeldWhileReporting<T>(value: T): T {
  const { held } = useContext(MyProjectContext);
  const [applied, setApplied] = useState(value);
  if (!held && applied !== value) setApplied(value);
  return held ? applied : value;
}
