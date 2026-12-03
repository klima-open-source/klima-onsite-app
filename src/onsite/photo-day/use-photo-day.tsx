/**
 * «Foto del día» for the Klima stack: what the card on the home says, and the way the flows tell it something
 * changed (a frame queued, a point created).
 *
 * - Asked for only once a home that shows the card asks: until then nothing is opened or fetched. Then again when
 *   the app comes to the front, when the network comes back and when a flow says so.
 * - **Without signal** the last answer on the phone is shown, and a failed ask is never an error on screen.
 * - **A shared phone**: the copy is per person; when another person's copy is loaded everyone else's goes, and
 *   signing out takes hers. What the person has waiting to go out, and what the server refused, is read from her
 *   own queue only.
 * - **The reference photos** are downloaded to the phone's disk in the background, once, when the server's answer
 *   arrives with signal (`reference-cache.ts`): opening the camera never downloads anything.
 *
 * `user` is null for whoever is not asked for the photo (a role that is not one of the three that report on an
 * obra): nothing at all.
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
import { hasPermission } from '~/core/permissions';
import { logger } from '~/core/logger';
import { ROLE_PERMISSIONS } from '~/config/permissions';
import type { PhotoRefusal } from '~/features/fotograma/rules';
import type { TodayPhotoPoints } from '~/features/fotograma/types';
import type { User } from '~/types/user';
import { onConnectivityRegained } from '../../platform/net-state';
import { useSession } from '../auth/SessionProvider';
import { ownerKeyOf } from '../auth/session-kind';
import { useBeforeSignOut } from '../home/sign-out';
import { openOnsiteDb } from '../outbox/db';
import { bogotaDay } from '../version';
import { createOnsiteFiles } from '../outbox/files';
import { createFramesQueue } from './frames-queue';
import { photoCardOf, PhotoCardState } from './photo-day';
import type { PhotoCard } from './photo-day';
import { createPhotoDayStore } from './photo-day-store';
import type { PhotoDayStore } from './photo-day-store';
import { createPhotoDayApi } from './photo-gateway';
import { openReferenceCache } from './reference-cache-db';

const LOG_SCOPE = 'photo-day';

/** The people asked for the photo of the day: whoever reports on an obra. */
export function isAskedForPhoto(user: Pick<User, 'role'> | null): boolean {
  return user !== null && hasPermission(ROLE_PERMISSIONS, user.role, 'photos:capture');
}

/**
 * Whose everything of «Foto del día» is on this phone — the queue, the copy of the day, the reference photos — as the
 * rest of the person's data is: the PERSON the server says the account holds, not the account (`ownerKeyOf`). A frame
 * of person P goes out only with a session of P, and under nobody else. Null for an account with no owner yet.
 */
export function photoOwnerOf(user: User): string | null {
  return ownerKeyOf({ user });
}

/** The resident of the obra creates its points. */
export function mayCreatePoint(user: Pick<User, 'role'>): boolean {
  return hasPermission(ROLE_PERMISSIONS, user.role, 'photos:create');
}

export interface PhotoDayState {
  card: PhotoCard;
  /** The server's last answer, or its copy on the phone. */
  answer: TodayPhotoPoints | null;
  /** Lets go of the first photo the server refused, once the person has read why: its file goes with it. */
  discardRefused(): void;
}

interface PhotoDayShared {
  state: PhotoDayState;
  refresh(): void;
}

const NOTHING: PhotoDayState = {
  card: { state: PhotoCardState.HIDDEN, point: null, refusal: null },
  answer: null,
  discardRefused: () => undefined,
};

const PhotoDayContext = createContext<PhotoDayShared | null>(null);

export function PhotoDayProvider(props: {
  user: User | null;
  children: React.ReactNode;
}): React.JSX.Element {
  const { api } = useSession();
  const asked = isAskedForPhoto(props.user);
  // The key of the person, not of the account; an account that holds no person yet is asked about nothing.
  const userId = asked && props.user ? photoOwnerOf(props.user) : null;
  const canCreate = props.user ? mayCreatePoint(props.user) : false;
  const client = useRef(api);
  client.current = api;
  const [answer, setAnswer] = useState<{
    userId: string | null;
    value: TodayPhotoPoints | null;
  }>({ userId, value: null });
  const [queued, setQueued] = useState<{
    userId: string | null;
    points: string[];
    refused: PhotoRefusal[];
  }>({ userId, points: [], refused: [] });
  const [day, setDay] = useState(() => bogotaDay());
  const store = useRef<PhotoDayStore | null>(null);
  const loadedFor = useRef<string | null>(null);
  const askingFor = useRef<string | null>(null);
  const wanted = useRef(false);
  const current = useRef(userId);
  current.current = userId;

  const refresh = useCallback(() => {
    if (userId === null) return;
    wanted.current = true;
    const today = bogotaDay();
    setDay(today);
    let db: ReturnType<typeof openOnsiteDb> | null = null;
    try {
      db = openOnsiteDb();
      if (store.current === null) store.current = createPhotoDayStore(db);
      if (loadedFor.current !== userId) {
        loadedFor.current = userId;
        store.current.forgetAllBut(userId);
        setAnswer({ userId, value: store.current.forOwner(userId).copy() });
      }
      const mine = createFramesQueue(db).forOwner(userId);
      setQueued({
        userId,
        points: mine.pointsQueuedOn(today),
        refused: mine.refused().flatMap(frame => (frame.refusal ? [frame.refusal] : [])),
      });
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
    if (askingFor.current === userId) return;
    askingFor.current = userId;
    createPhotoDayApi(client.current)
      .fetchToday(userId)
      .then(value => {
        if (current.current !== userId) return;
        try {
          store.current?.forOwner(userId).saveCopy(value);
        } catch (err) {
          logger.error(LOG_SCOPE, err);
        }
        setAnswer({ userId, value });
        // With the server's word in hand, the reference photos come down to the phone, once, in the background.
        openReferenceCache(client.current, userId)
          .sync(value.points)
          .catch(err => logger.error(LOG_SCOPE, err));
      })
      // Without signal the copy stays: a failed ask is never an error on screen.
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

  useBeforeSignOut(async () => {
    try {
      store.current?.forgetAllBut(null);
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
  });

  const discardRefused = useCallback(() => {
    if (userId === null) return;
    try {
      const mine = createFramesQueue(openOnsiteDb()).forOwner(userId);
      const [first] = mine.refused();
      if (!first) return;
      mine.remove(first.id);
      createOnsiteFiles()
        .remove(first.relPath)
        .catch(err => logger.error(LOG_SCOPE, err));
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
    refresh();
  }, [userId, refresh]);

  const mineAnswer = answer.userId === userId ? answer.value : null;
  const state = useMemo<PhotoDayState>(
    () =>
      userId === null
        ? NOTHING
        : {
            answer: mineAnswer,
            card: photoCardOf({
              canCreate,
              answer: mineAnswer,
              today: day,
              queuedPointIds: queued.userId === userId ? queued.points : [],
              refusals: queued.userId === userId ? queued.refused : [],
            }),
            discardRefused,
          },
    [userId, canCreate, mineAnswer, day, queued, discardRefused],
  );
  const shared = useMemo(() => ({ state, refresh }), [state, refresh]);
  return (
    <PhotoDayContext.Provider value={shared}>
      {props.children}
    </PhotoDayContext.Provider>
  );
}

/** The card's state — asked for as the home opens. With no provider (or no person asked), nothing. */
export function usePhotoDay(): PhotoDayState {
  const shared = useContext(PhotoDayContext);
  const refresh = shared?.refresh;
  useEffect(() => {
    refresh?.();
  }, [refresh]);
  return shared?.state ?? NOTHING;
}

/** For a flow: tell the card that something changed. */
export function usePhotoDayRefresh(): () => void {
  const shared = useContext(PhotoDayContext);
  return shared?.refresh ?? (() => undefined);
}
