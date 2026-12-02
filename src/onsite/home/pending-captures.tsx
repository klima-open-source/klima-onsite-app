/**
 * The captures the phone could not keep — each a `PendingCapture` with its
 * «Reintentar» and «Descartar» — held per person for as long as the app runs,
 * above every screen. The reporter's home only shows them: when it goes away
 * (a sign-out, an expired session, the neutral moment while the project is
 * read) they stay here, and a keep that settles after it went away still lands
 * here. They are their author's: the next person signed in never sees them, and
 * the author finds them again on coming back. After the app is killed they are
 * only files in `onsite/tmp`, which T2.12 recovers or sweeps.
 */
import React, {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
} from 'react';
import type { PendingCapture } from '../report/capture-keeper';

export interface PendingCaptures {
  /** The person's pending captures, oldest first; the same array until it changes. */
  of(ownerId: string): readonly PendingCapture[];
  /** Holds a pending capture, in place of an earlier one of the same media. */
  hold(ownerId: string, pending: PendingCapture): void;
  /** It was kept or let go: it is not pending any more. */
  release(ownerId: string, mediaId: string): void;
  subscribe(listener: () => void): () => void;
}

const NONE: readonly PendingCapture[] = [];

export function createPendingCaptures(): PendingCaptures {
  let byOwner = new Map<string, readonly PendingCapture[]>();
  const listeners = new Set<() => void>();

  function set(ownerId: string, list: readonly PendingCapture[]): void {
    const next = new Map(byOwner);
    if (list.length === 0) next.delete(ownerId);
    else next.set(ownerId, list);
    byOwner = next;
    listeners.forEach(listener => listener());
  }

  return {
    of: ownerId => byOwner.get(ownerId) ?? NONE,
    hold(ownerId, pending) {
      const list = byOwner.get(ownerId) ?? NONE;
      const at = list.findIndex(
        item => item.capture.mediaId === pending.capture.mediaId,
      );
      set(
        ownerId,
        at < 0
          ? [...list, pending]
          : list.map((item, index) => (index === at ? pending : item)),
      );
    },
    release(ownerId, mediaId) {
      const list = byOwner.get(ownerId) ?? NONE;
      if (!list.some(item => item.capture.mediaId === mediaId)) return;
      set(
        ownerId,
        list.filter(item => item.capture.mediaId !== mediaId),
      );
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const PendingCapturesContext = createContext<PendingCaptures | null>(null);

/** One holder for the whole app, mounted once above the screens (with the outbox's lifetime). */
export function PendingCapturesProvider(props: {
  children: React.ReactNode;
}): React.JSX.Element {
  const [holder] = useState(createPendingCaptures);
  return (
    <PendingCapturesContext.Provider value={holder}>
      {props.children}
    </PendingCapturesContext.Provider>
  );
}

/** The holder, and this person's pending captures as they change. */
export function usePendingCaptures(ownerId: string): {
  holder: PendingCaptures;
  pendings: readonly PendingCapture[];
} {
  const holder = useContext(PendingCapturesContext);
  if (!holder) {
    throw new Error('usePendingCaptures needs a PendingCapturesProvider.');
  }
  const pendings = useSyncExternalStore(holder.subscribe, () =>
    holder.of(ownerId),
  );
  return { holder, pendings };
}
