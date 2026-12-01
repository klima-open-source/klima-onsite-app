import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { createAttendanceBridge } from '../facial/bridge';
import type { AttendanceSnapshot } from '../facial/bridge';

export interface AttendanceView {
  /** null until the bridge answers, and after it failed or timed out: «no attendance», and the app goes on. */
  snapshot: AttendanceSnapshot | null;
  /** True once the first read finished, whatever it said. */
  settled: boolean;
  refresh: () => void;
}

/**
 * What the shell knows of attendance, read through the bridge: bounded (1.5 s)
 * and never loading the face models. Nothing waits for it — the first render
 * happens with `null`, and the answer only changes what is shown afterwards.
 * It is read again each time the app returns to the foreground.
 */
export function useAttendanceSnapshot(): AttendanceView {
  const [bridge] = useState(createAttendanceBridge);
  const [view, setView] = useState<{
    snapshot: AttendanceSnapshot | null;
    settled: boolean;
  }>({ snapshot: null, settled: false });
  const mounted = useRef(true);

  const refresh = useCallback(() => {
    bridge
      .snapshot()
      .catch(() => null)
      .then(snapshot => {
        if (mounted.current) setView({ snapshot, settled: true });
      });
  }, [bridge]);

  useEffect(() => {
    mounted.current = true;
    refresh();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => {
      mounted.current = false;
      sub.remove();
    };
  }, [refresh]);

  return { ...view, refresh };
}

export const AttendanceContext = createContext<AttendanceView>({
  snapshot: null,
  settled: false,
  refresh: () => undefined,
});

/** What the root navigator read, for the screens below it: one read for the whole app, not one per screen. */
export function useAttendance(): AttendanceView {
  return useContext(AttendanceContext);
}
