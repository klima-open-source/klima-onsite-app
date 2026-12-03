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
  /**
   * A capture is under way (a recording, the camera): re-reads wait until it is over, so nothing is covered during it.
   * The first read is never held.
   */
  hold: (held: boolean) => void;
}

/**
 * The bridge bounds itself (`ATTENDANCE_BRIDGE_TIMEOUT_MS`); this is the net
 * under it, so a bridge that never answers can still never hold the first
 * screen: `settled` is true at most this long after the app starts.
 */
const READ_DEADLINE_MS = ATTENDANCE_BRIDGE_TIMEOUT_MS + 250;
/** A read that came back unknown is tried again after this long (the first wait)... */
export const ATTENDANCE_RETRY_MS = 2_000;
/** ...then after each of these in turn, and then every `ATTENDANCE_RETRY_MAX_MS`: it never gives up for good. */
const ATTENDANCE_RETRY_BACKOFF_MS = [ATTENDANCE_RETRY_MS, 5_000, 15_000];
export const ATTENDANCE_RETRY_MAX_MS = 30_000;
/** Coming back to the foreground reads again, but not more often than this (a call, a notification shade, a quick app switch). */
export const ATTENDANCE_FOREGROUND_MIN_GAP_MS = 10_000;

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
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const failures = useRef(0);
  const lastStartedAt = useRef<number | null>(null);
  const held = useRef(false);
  const pending = useRef(false);
  const deadlines = useRef(new Set<ReturnType<typeof setTimeout>>());

  const read = useCallback(
    (now: number) => {
      clearTimeout(retryTimer.current);
      lastStartedAt.current = now;
      newest.current += 1;
      const mine = newest.current;
      // From now until it answers, who holds the phone is not known: nothing of an account opens on the old answer
      // (the gate covers what is mounted; it never unmounts it for this).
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
          if (snapshot === null) {
            // Tried again by itself, with a longer wait each time and never for good: the person of the phone is
            // not locked out by a slow or failing read.
            const wait =
              ATTENDANCE_RETRY_BACKOFF_MS[failures.current] ??
              ATTENDANCE_RETRY_MAX_MS;
            failures.current += 1;
            retryTimer.current = setTimeout(() => readNow(), wait);
          } else {
            failures.current = 0;
          }
        },
      );
    },
    // `readNow` is stable (below) and only names this function.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bridge],
  );
  const readNow = useCallback(() => {
    if (held.current) {
      pending.current = true;
      return;
    }
    read(Date.now());
  }, [read]);

  /** Asked by the person or by leaving attendance: always reads (unless a capture holds it). */
  const refresh = readNow;

  const hold = useCallback(
    (isHeld: boolean) => {
      held.current = isHeld;
      if (!isHeld && pending.current) {
        pending.current = false;
        read(Date.now());
      }
    },
    [read],
  );

  useEffect(() => {
    mounted.current = true;
    const timers = deadlines.current;
    read(Date.now());
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      const last = lastStartedAt.current;
      // A quick return does not read again: only a mark made in attendance changes who holds the phone, and that
      // reads on its own when attendance is left.
      if (
        last !== null &&
        failures.current === 0 &&
        Date.now() - last < ATTENDANCE_FOREGROUND_MIN_GAP_MS
      ) {
        return;
      }
      readNow();
    });
    return () => {
      mounted.current = false;
      clearTimeout(retryTimer.current);
      timers.forEach(clearTimeout);
      timers.clear();
      sub.remove();
    };
  }, [read, readNow]);

  return { ...view, refresh, hold };
}

export const AttendanceContext = createContext<AttendanceView>({
  read: AttendanceRead.READING,
  snapshot: null,
  settled: false,
  firstReadUnknown: null,
  refresh: () => undefined,
  hold: () => undefined,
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

/** While `held` (a capture is under way) re-reads of attendance wait; the one that waited runs when it is over. */
export function useAttendanceHold(held: boolean): void {
  const { hold } = useAttendance();
  useEffect(() => {
    hold(held);
    return () => hold(false);
  }, [hold, held]);
}
