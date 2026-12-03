/**
 * «Inventario hablado» on the phone, end to end: the recording (`useDictation`), the proposals the server made once the
 * outbox has sent it, what the person does to them (edit, discard, «Guardar todo»), and the day's movements and the
 * stock. The views (`InventoryHomeView`, `ReviewView`, `EditMovementView`, `SavedView`) show what this holds.
 *
 * - **Offline:** recording and the queued upload work as the reports' do. Proposals appear when the server answers — this
 *   asks for them when the screen opens, when the signal returns, when the app comes to the front and when what was
 *   waiting has been sent. Saving needs signal, and says so.
 * - **A shared phone:** all of it is the person's (`sentAsOf`), never the account's.
 * - **Never a number nobody gave:** a proposal without its quantity cannot be saved until she types it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler } from 'react-native';
import { normalizeError } from '~/core/errors';
import { logger } from '~/core/logger';
import type { Page } from '~/features/assignments/types';
import type { InventoryMovement, Proposals } from '~/features/inventory/types';
import { onConnectivityRegained } from '../../platform/net-state';
import { useSession } from '../auth/SessionProvider';
import { sentAsOf } from '../auth/session-kind';
import { useBeforeSignOut } from '../home/sign-out';
import { CASA_COPIED_TEXTS } from '../home/texts';
import { RecorderPhase } from '../home/use-report';
import { openOutboxDb } from '../outbox/outbox-db';
import type { OutboxDb } from '../outbox/runner';
import { useOutbox } from '../outbox/useOutbox';
import { createInventoryApi } from './dictation-gateway';
import type { InventoryApi } from './dictation-gateway';
import { useDictation } from './use-dictation';
import type { Dictation, DictationDeps } from './use-dictation';
import { emptyListing } from './listing';
import type { Listing } from './listing';
import {
  confirmationOf,
  editOf,
  editProblemOf,
  rowAfter,
} from './inventory-rows';
import type { EditProblem, ReviewRow, RowEdit } from './inventory-rows';
import { INVENTORY_TEXTS } from './texts';
import { useInventoryRefresh } from './use-inventory-state';
import type { User } from '~/types/user';
import type { ItemBalance } from '~/features/inventory/types';
import type { DictationRefusal } from './dictation-verdict';

const LOG_SCOPE = 'inventory';
/** While recordings are waiting on the phone, how often the screen looks whether they went. */
const QUEUE_LOOK_MS = 4_000;

export enum InventoryStep {
  HOME = 'home',
  REVIEW = 'review',
  EDIT = 'edit',
  SAVED = 'saved',
}

export interface InventoryFlowDeps extends DictationDeps {
  /** Overrides the app's own client (tests give their own answers). */
  api?: InventoryApi;
  open: () => Pick<OutboxDb, 'files' | 'dictations'>;
}

const APP_DEPS: InventoryFlowDeps = { open: openOutboxDb };

export interface InventoryFlow {
  step: InventoryStep;
  dictation: Dictation;
  /** The outbox is sending right now. */
  sending: boolean;
  queued: number;
  refusal: DictationRefusal | null;
  unread: number;
  /** Recordings the server gave up after three tries: «díctala de nuevo». */
  unreadable: number;
  nothingUnderstood: boolean;
  /** What is shown to review: the proposals with her edits, without what she threw away. */
  rows: readonly ReviewRow[];
  discarded: number;
  today: Listing<InventoryMovement>;
  balances: Listing<ItemBalance>;
  /** The line over the home (leaving while recording, a recording that could not be let go). */
  homeProblem: string | null;
  reviewProblem: string | null;
  saving: boolean;
  /** The row being edited, and what cannot be kept yet (after she tried). */
  editing: { edit: RowEdit; problem: EditProblem | null } | null;
  saved: { kept: number; discarded: number } | null;
  openReview(): void;
  discardRow(id: string): void;
  editRow(id: string): void;
  changeEdit(changes: Partial<RowEdit>): void;
  finishEdit(): void;
  cancelEdit(): void;
  saveAll(): void;
  discardRefused(): void;
  moreToday(): void;
  moreBalances(): void;
  /** The back of the screen: one step back, or out; says why while the microphone is busy. */
  back(): void;
  /** Done with «Guardado»: out. */
  finish(): void;
}

function toRow(movement: InventoryMovement): ReviewRow {
  return {
    id: movement.id,
    kind: movement.kind,
    adjustDirection: movement.adjustDirection,
    itemName: movement.itemName,
    itemKey: movement.itemKey,
    quantity: movement.quantity,
    unit: movement.unit,
    unitOther: movement.unitOther,
    place: movement.place,
    note: movement.note,
  };
}

/** Pages a listing: the first page replaces, the next ones add. The newest ask wins. */
function usePagedListing<T>(
  load: (offset: number) => Promise<Page<T>>,
): [Listing<T>, (reset: boolean) => void] {
  const [listing, setListing] = useState<Listing<T>>(emptyListing);
  const latest = useRef(listing);
  latest.current = listing;
  const token = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  const run = useCallback((reset: boolean) => {
    const current = latest.current;
    if (current.loading && !reset) return;
    token.current += 1;
    const mine = token.current;
    const offset = reset ? 0 : current.items.length;
    setListing(was => ({ ...was, loading: true, failed: false }));
    loader
      .current(offset)
      .then(page => {
        if (mine !== token.current) return;
        setListing(was => ({
          items: reset ? page.items : [...was.items, ...page.items],
          hasMore: page.hasMore,
          loading: false,
          failed: false,
        }));
      })
      .catch(err => {
        logger.error(LOG_SCOPE, err);
        if (mine === token.current) {
          setListing(was => ({ ...was, loading: false, failed: true }));
        }
      });
  }, []);
  return [listing, run];
}

export function useInventoryFlow(input: {
  user: User;
  onExit: () => void;
  deps?: InventoryFlowDeps;
}): InventoryFlow {
  const [deps] = useState(() => input.deps ?? APP_DEPS);
  const owner = sentAsOf(input.user);
  const outbox = useOutbox();
  const session = useSession();
  const [api] = useState(
    () => deps.api ?? createInventoryApi(session.api),
  );
  const refreshCard = useInventoryRefresh();
  const exit = useRef(input.onExit);
  exit.current = input.onExit;

  const [step, setStep] = useState(InventoryStep.HOME);
  const [queued, setQueued] = useState(0);
  const [refusal, setRefusal] = useState<DictationRefusal | null>(null);
  const [proposals, setProposals] = useState<Proposals>({
    proposals: [],
    unreadDictations: 0,
    unreadableDictations: 0,
  });
  const [drafts, setDrafts] = useState<Record<string, ReviewRow>>({});
  const [discarded, setDiscarded] = useState<string[]>([]);
  const [nothingUnderstood, setNothingUnderstood] = useState(false);
  const [homeProblem, setHomeProblem] = useState<string | null>(null);
  const [reviewProblem, setReviewProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [edit, setEdit] = useState<RowEdit | null>(null);
  const [editTried, setEditTried] = useState(false);
  const [saved, setSaved] = useState<InventoryFlow['saved']>(null);
  const mounted = useRef(true);
  const previousQueued = useRef<number | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** What this person has waiting on the phone, read from her own queue only. */
  const readQueue = useCallback(() => {
    try {
      const mine = deps.open().dictations?.forOwner(owner);
      if (!mine || !mounted.current) return;
      setQueued(mine.pendingCount());
      setRefusal(mine.refused()[0]?.refusal ?? null);
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
  }, [deps, owner]);

  const [today, loadToday] = usePagedListing(offset =>
    api.fetchToday(owner, offset),
  );
  const [balances, loadBalances] = usePagedListing(offset =>
    api.fetchBalances(owner, offset),
  );

  const loadProposals = useCallback(
    (afterSending: boolean) => {
      api
        .fetchProposals(owner)
        .then(answer => {
          if (!mounted.current) return;
          setProposals(answer);
          if (afterSending) {
            setNothingUnderstood(
              answer.proposals.length === 0 &&
                answer.unreadDictations === 0 &&
                answer.unreadableDictations === 0,
            );
          }
          refreshCard();
        })
        // Without signal what is shown stays as it was: a failed ask is never an error on screen.
        .catch(err => logger.error(LOG_SCOPE, err));
    },
    [api, owner, refreshCard],
  );

  const reloadAll = useCallback(() => {
    readQueue();
    loadProposals(false);
    loadToday(true);
    loadBalances(true);
  }, [readQueue, loadProposals, loadToday, loadBalances]);

  // As the screen opens, when the app comes to the front and when the signal returns.
  useEffect(() => {
    reloadAll();
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active') reloadAll();
    });
    const stopWatchingNetwork = onConnectivityRegained(reloadAll);
    return () => {
      sub.remove();
      stopWatchingNetwork();
      refreshCard();
    };
  }, [reloadAll, refreshCard]);

  // The outbox moved: what waits on the phone is looked at again.
  const { snapshot } = outbox;
  useEffect(() => {
    readQueue();
  }, [readQueue, snapshot]);

  // While recordings wait, the screen looks for them to go; the moment the last one has, what the server made of it is asked.
  useEffect(() => {
    if (previousQueued.current !== null && previousQueued.current > 0 && queued === 0) {
      loadProposals(true);
    }
    previousQueued.current = queued;
    if (queued === 0) return undefined;
    const timer = setInterval(readQueue, QUEUE_LOOK_MS);
    return () => clearInterval(timer);
  }, [queued, readQueue, loadProposals]);

  const dictation = useDictation({
    ownerId: owner,
    onKept: () => {
      setNothingUnderstood(false);
      // She is saying it again: what was given up no longer needs saying.
      setProposals(was => ({ ...was, unreadableDictations: 0 }));
      readQueue();
      // Asked, never awaited: the screen does not wait for the signal.
      outbox.afterCapture().catch(err => logger.error(LOG_SCOPE, err));
    },
    deps,
  });
  useBeforeSignOut(dictation.finish);

  // The rows she sees: what the server proposed with her edits, minus what she threw away.
  const rows = proposals.proposals
    .filter(movement => !discarded.includes(movement.id))
    .map(movement => drafts[movement.id] ?? toRow(movement));

  const leaveLine =
    dictation.phase === RecorderPhase.IDLE
      ? null
      : dictation.phase === RecorderPhase.STOPPING
      ? CASA_COPIED_TEXTS.waitForAudio
      : CASA_COPIED_TEXTS.finishRecording;

  const goBack = () => {
    if (step === InventoryStep.EDIT) {
      setEditingId(null);
      setEdit(null);
      setStep(InventoryStep.REVIEW);
      return;
    }
    if (step === InventoryStep.REVIEW) {
      setReviewProblem(null);
      setStep(InventoryStep.HOME);
      return;
    }
    if (leaveLine) {
      setHomeProblem(leaveLine);
      return;
    }
    exit.current();
  };
  const backRef = useRef(goBack);
  backRef.current = goBack;

  // The phone's back does what the arrow does.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      backRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  return {
    step,
    dictation,
    sending: snapshot.sendingNow,
    queued,
    refusal,
    unread: proposals.unreadDictations,
    unreadable: proposals.unreadableDictations,
    nothingUnderstood,
    rows,
    discarded: discarded.length,
    today,
    balances,
    homeProblem: dictation.problem ?? homeProblem,
    reviewProblem,
    saving,
    editing: edit
      ? { edit, problem: editTried ? editProblemOf(edit) : null }
      : null,
    saved,

    openReview() {
      setReviewProblem(null);
      setStep(InventoryStep.REVIEW);
    },

    discardRow(id) {
      setDiscarded(was => (was.includes(id) ? was : [...was, id]));
    },

    editRow(id) {
      const row = rows.find(item => item.id === id);
      if (!row) return;
      setEditingId(id);
      setEdit(editOf(row));
      setEditTried(false);
      setStep(InventoryStep.EDIT);
    },

    changeEdit(changes) {
      setEdit(was => (was ? { ...was, ...changes } : was));
    },

    finishEdit() {
      const row = rows.find(item => item.id === editingId);
      if (!row || !edit) return;
      if (editProblemOf(edit) !== null) {
        setEditTried(true);
        return;
      }
      setDrafts(was => ({ ...was, [row.id]: rowAfter(row, edit) }));
      setEditingId(null);
      setEdit(null);
      setStep(InventoryStep.REVIEW);
    },

    cancelEdit() {
      setEditingId(null);
      setEdit(null);
      setStep(InventoryStep.REVIEW);
    },

    saveAll() {
      const confirmation = confirmationOf(rows, discarded);
      if (!confirmation || saving) return;
      setSaving(true);
      setReviewProblem(null);
      api
        .confirm(owner, confirmation)
        .then(() => {
          if (!mounted.current) return;
          setSaved({ kept: rows.length, discarded: discarded.length });
          setDrafts({});
          setDiscarded([]);
          setProposals(was => ({ ...was, proposals: [] }));
          setStep(InventoryStep.SAVED);
          reloadAll();
        })
        .catch(err => {
          logger.error(LOG_SCOPE, normalizeError(err));
          if (!mounted.current) return;
          setReviewProblem(
            normalizeError(err).code === 'NETWORK'
              ? INVENTORY_TEXTS.needSignal
              : INVENTORY_TEXTS.notSaved,
          );
        })
        .finally(() => {
          if (mounted.current) setSaving(false);
        });
    },

    discardRefused() {
      try {
        const mine = deps.open();
        const first = mine.dictations?.forOwner(owner).refused()[0];
        if (!first) return;
        mine.dictations?.forOwner(owner).remove(first.id);
        mine.files.remove(first.relPath).catch(err => logger.error(LOG_SCOPE, err));
      } catch (err) {
        logger.error(LOG_SCOPE, err);
        setHomeProblem(INVENTORY_TEXTS.discardFailed);
      }
      readQueue();
      refreshCard();
    },

    moreToday: () => loadToday(false),
    moreBalances: () => loadBalances(false),
    back: goBack,

    finish() {
      setSaved(null);
      setStep(InventoryStep.HOME);
    },
  };
}
