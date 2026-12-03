import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import {
  ATTENDANCE_BRIDGE_TIMEOUT_MS,
  createAttendanceBridge,
} from '../facial/bridge';
import type { AttendanceSnapshot } from '../facial/bridge';

/** How the LAST read of attendance stands: only `OK` says who holds the phone now; the others say it is not known. */
export enum AttendanceRead {
  /** A read is in flight: what was read before may be another person's moment. */
  READING = 'reading',
  OK = 'ok',
  /** The last read failed or ran out of time. */
  FAILED = 'failed',
}

export interface AttendanceView {
  /** The state of the last read; the lock of an account opens only on `OK`. */
  read: AttendanceRead;
  /** null until the bridge answers, and while it cannot: unknown, which the app treats as «no attendance» and goes on. */
  snapshot: AttendanceSnapshot | null;
  /** True once the first read finished, whatever it said — or ran out of time. */
  settled: boolean;
  /** null until the first read settled; then whether that FIRST read was unknown (timeout or failure). Never changes after. */
  firstReadUnknown: boolean | null;
  refresh: () => void;
}

/**
 * The bridge bounds itself (`ATTENDANCE_BRIDGE_TIMEOUT_MS`); this is the net
 * under it, so a bridge that never answers can still never hold the first
 * screen: `settled` is true at most this long after the app starts.
 */
const READ_DEADLINE_MS = ATTENDANCE_BRIDGE_TIMEOUT_MS + 250;
/** A read that came back unknown is tried once more after this long, besides every return to the foreground. */
export const ATTENDANCE_RETRY_MS = 2_000;
const MAX_UNKNOWN_RETRIES = 1;

/**
 * What the shell knows of attendance, read through the bridge: bounded and
 * never loading the face models. The root renders no first screen for a phone
 * without a session until the first read settles (so a phone with face
 * profiles opens straight on attendance); this is what bounds that wait. An
 * unknown answer is tried once more, and again each time the app returns to
 * the foreground; one that fails later never erases what was already known.
 */
export function useAttendanceSnapshot(): AttendanceView {
  const [bridge] = useState(createAttendanceBridge);
  const [view, setView] = useState<{
    snapshot: AttendanceSnapshot | null;
    settled: boolean;
    firstReadUnknown: boolean | null;
    read: AttendanceRead;
  }>({
    snapshot: null,
    settled: false,
    firstReadUnknown: null,
    read: AttendanceRead.READING,
  });
  /** The newest read: an older one that comes back late says nothing about who holds the phone now. */
  const newest = useRef(0);
  const mounted = useRef(true);
  const retriesLeft = useRef(MAX_UNKNOWN_RETRIES);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const deadlines = useRef(new Set<ReturnType<typeof setTimeout>>());

  const refresh = useCallback(() => {
    newest.current += 1;
    const mine = newest.current;
    // From now until it answers, who holds the phone is not known: nothing of an account opens on the old answer.
    setView(previous => ({ ...previous, read: AttendanceRead.READING }));
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<null>(resolve => {
      deadlineTimer = setTimeout(() => resolve(null), READ_DEADLINE_MS);
      deadlines.current.add(deadlineTimer);
    });
    Promise.race([bridge.snapshot().catch(() => null), deadline]).then(
      snapshot => {
        clearTimeout(deadlineTimer);
        if (deadlineTimer) deadlines.current.delete(deadlineTimer);
        if (!mounted.current || mine !== newest.current) return;
        setView(previous => ({
          read: snapshot === null ? AttendanceRead.FAILED : AttendanceRead.OK,
          snapshot: snapshot ?? previous.snapshot,
          settled: true,
          firstReadUnknown: previous.settled
            ? previous.firstReadUnknown
            : snapshot === null,
        }));
        if (snapshot === null && retriesLeft.current > 0) {
          retriesLeft.current -= 1;
          retryTimer.current = setTimeout(refresh, ATTENDANCE_RETRY_MS);
        }
      },
    );
  }, [bridge]);

  useEffect(() => {
    mounted.current = true;
    const pending = deadlines.current;
    refresh();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => {
      mounted.current = false;
      clearTimeout(retryTimer.current);
      pending.forEach(clearTimeout);
      pending.clear();
      sub.remove();
    };
  }, [refresh]);

  return { ...view, refresh };
}

export const AttendanceContext = createContext<AttendanceView>({
  read: AttendanceRead.READING,
  snapshot: null,
  settled: false,
  firstReadUnknown: null,
  refresh: () => undefined,
});

/**
 * One read of attendance for the whole app, above the session: the bridge
 * read overlaps the Keychain restore, so neither waits for the other.
 */
export function AttendanceProvider(props: {
  children: React.ReactNode;
}): React.JSX.Element {
  const view = useAttendanceSnapshot();
  return (
    <AttendanceContext.Provider value={view}>
      {props.children}
    </AttendanceContext.Provider>
  );
}

/** What the root navigator read, for the screens below it: one read for the whole app, not one per screen. */
export function useAttendance(): AttendanceView {
  return useContext(AttendanceContext);
}
