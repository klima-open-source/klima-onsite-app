/**
 * The hours of this phone's marks, for the whole Klima stack: one read for
 * the home's card, «Jornada» and «Mi registro». Only the marks the attendance
 * module already keeps, read through its bridge (read-only, bounded, local):
 * nothing about hours leaves the phone, and nothing is written anywhere.
 *
 * National holidays have no estimated extra, as a Sunday (`isColombianHoliday`).
 *
 * Whose: the attendance module's current profile (`ownerPersonaId`); with
 * none, nothing is read and nothing is shown. Read when the stack mounts
 * (marking returns to a new one), when the owner or the day changes, when the
 * app comes to the front and when a screen asks (`refresh`). The running
 * hours follow the clock every minute, with the screen in front; nothing
 * runs in the background.
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { logger } from '~/core/logger';
import { isColombianHoliday } from '~/utils/holidays';
import { jornadaOf, marksRange } from '../../day/month-overtime';
import type { Jornada } from '../../day/month-overtime';
import type { DayMark } from '../../day/types';
import { createAttendanceBridge } from '../../facial/bridge';
import { bogotaDay } from '../version';

const LOG_SCOPE = 'jornada';
const TICK_MS = 60_000;

export interface JornadaView {
  /** Null while unread, and for nobody. */
  jornada: Jornada | null;
  /** The Bogotá day it is for (`YYYY-MM-DD`). */
  today: string;
  /** Reads the marks again (a screen that opens). */
  refresh(): void;
}

const JornadaContext = createContext<JornadaView | null>(null);

interface Read {
  owner: number;
  today: string;
  marks: readonly DayMark[];
}

export function JornadaProvider(props: {
  ownerPersonaId: number | null;
  children: React.ReactNode;
}): React.JSX.Element {
  const { ownerPersonaId } = props;
  const [bridge] = useState(createAttendanceBridge);
  const [now, setNow] = useState(() => new Date());
  const [read, setRead] = useState<Read | null>(null);
  const [asked, setAsked] = useState(0);
  const today = bogotaDay(now);

  const refresh = useCallback(() => {
    setNow(new Date());
    setAsked(count => count + 1);
  }, []);

  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), TICK_MS);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => {
      clearInterval(tick);
      sub.remove();
    };
  }, [refresh]);

  useEffect(() => {
    if (ownerPersonaId === null) return undefined;
    let cancelled = false;
    const { from, to } = marksRange(today);
    Promise.resolve()
      .then(() => bridge.marks(ownerPersonaId, from, to))
      .then(marks => {
        if (!cancelled) setRead({ owner: ownerPersonaId, today, marks });
      })
      .catch(err => logger.error(LOG_SCOPE, err));
    return () => {
      cancelled = true;
    };
  }, [bridge, ownerPersonaId, today, asked]);

  const jornada = useMemo(
    () =>
      read !== null && read.owner === ownerPersonaId && read.today === today
        ? jornadaOf({
            marks: read.marks,
            today,
            now,
            isHoliday: isColombianHoliday,
          })
        : null,
    [read, ownerPersonaId, today, now],
  );
  const value = useMemo(
    () => ({ jornada, today, refresh }),
    [jornada, today, refresh],
  );
  return (
    <JornadaContext.Provider value={value}>
      {props.children}
    </JornadaContext.Provider>
  );
}

/** The hours, as the provider above knows them; with no provider, nothing (and nothing is read). */
export function useJornada(): JornadaView {
  const shared = useContext(JornadaContext);
  return (
    shared ?? { jornada: null, today: bogotaDay(), refresh: () => undefined }
  );
}
