/**
 * Signing out, for all of Klima at once. It can take ~16 s and the session
 * says SIGNED_OUT only at the end, so while it runs every screen shows
 * «Cerrando sesión…», nothing takes a tap and back goes nowhere — the
 * session is about to go. Before it starts, whatever must not be cut is
 * finished: a recording under way is stopped and kept (`useBeforeSignOut`),
 * within a bound; past it, the recorder's own hand-over still keeps it.
 */
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { BackHandler } from 'react-native';
import { logger } from '~/core/logger';
import { SIGN_OUT_SCREEN_DEADLINE_MS, useSignOut } from './use-sign-out';

const LOG_SCOPE = 'sign-out';

/** How long a sign-out waits for what must be finished first (a recording to stop and keep). */
export const PREPARE_SIGN_OUT_MS = 10_000;

interface SignOutState {
  signingOut: boolean;
  run: () => Promise<void>;
}

interface SignOutShared extends SignOutState {
  before: Set<() => Promise<void>>;
}

const SignOutContext = createContext<SignOutShared | null>(null);

async function finishFirst(
  work: ReadonlySet<() => Promise<void>>,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.all(
        [...work].map(task =>
          task().catch(err => logger.error(LOG_SCOPE, err)),
        ),
      ),
      new Promise<void>(resolve => {
        timer = setTimeout(resolve, PREPARE_SIGN_OUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** One sign-out for every screen below it; while it runs, the phone's back does nothing. */
export function SignOutProvider(props: {
  signOut: () => Promise<void>;
  children: React.ReactNode;
}): React.JSX.Element {
  const [before] = useState(() => new Set<() => Promise<void>>());
  const latest = useRef(props.signOut);
  latest.current = props.signOut;
  // The band holds for what is finished first and for the sign-out itself: it never lifts early.
  const state = useSignOut(async () => {
    await finishFirst(before);
    await latest.current();
  }, PREPARE_SIGN_OUT_MS + SIGN_OUT_SCREEN_DEADLINE_MS);
  const { signingOut } = state;
  useEffect(() => {
    if (!signingOut) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [signingOut]);
  return (
    <SignOutContext.Provider value={{ ...state, before }}>
      {props.children}
    </SignOutContext.Provider>
  );
}

/** The shared sign-out when there is one; otherwise this screen's own, over `signOut`. */
export function useSignOutState(signOut: () => Promise<void>): SignOutState {
  const local = useSignOut(signOut);
  const shared = useContext(SignOutContext);
  return shared ?? local;
}

/** Work a sign-out finishes before it starts, while this screen is there. */
export function useBeforeSignOut(work: () => Promise<void>): void {
  const shared = useContext(SignOutContext);
  const latest = useRef(work);
  latest.current = work;
  useEffect(() => {
    if (!shared) return undefined;
    const task = () => latest.current();
    shared.before.add(task);
    return () => {
      shared.before.delete(task);
    };
  }, [shared]);
}
