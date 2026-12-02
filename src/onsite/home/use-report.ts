/**
 * The report on the reporter's home: what it holds, the recorder, the photos
 * and ENVIAR — the native twin of the web's `useVoiceReport`, over the outbox
 * on the phone.
 *
 * - **Which report:** the one in progress for the project
 *   (`entryInProgress`, read from the outbox), or the one the next capture
 *   starts. Its moment is its first capture's.
 * - **Captures go in one at a time** (`inTurn`), each with the context fixed
 *   at its tap (who, which project, when): two captures never start two
 *   reports, and a sign-out while recording leaves the recording with its
 *   author. «Guardado» means kept on the phone — never sent: the keeper
 *   answers KEPT once the file and the entry are written, and tells the
 *   outbox without waiting for it (`keep()` does not await `afterCapture`).
 *   Nothing here waits for an upload.
 * - **The recorder is touched once per tap.** AUDIO takes no tap while the
 *   recorder is opening or closing (a slow native stop can take about a
 *   minute: «Guardando el audio…»), a recording is stopped and kept exactly
 *   once — the tap, the limit or an interruption, whichever comes first — and
 *   one the screen loses by going away is kept by `useRecorder`'s hand-over.
 *   An audio whose native stop never answered goes to the keeper marked
 *   `unsettled`, so a file that may still grow is never attached.
 * - **Nothing is lost to a failure.** A capture the phone could not keep is
 *   held per person above the screen (`PendingCaptures`), so it outlives this
 *   home — and a keep that settles after the home went away still lands there.
 *   It offers what its reason allows («Reintentar», «Descartar»); only the
 *   keeper's own discard deletes it, only when the person asks, and a capture
 *   a report already holds is said to be kept, never discarded.
 * - **ENVIAR** marks the report finished on the phone (the web's `finish`) and
 *   asks the outbox to send now, without waiting: it never waits for a review,
 *   a position or the signal.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { normalizeError } from '~/core/errors';
import { logger } from '~/core/logger';
import { hasSomethingSaid } from '~/features/reports/outbox';
import type { OutboxEntry } from '~/features/reports/outbox';
import { acceptsStartTap, acceptsStopTap } from '~/features/reports/recording';
import {
  CaptureFailure,
  captureFailureOf,
  storageFailureLine,
} from '~/features/reports/report-screen';
import { entryInProgress } from '~/features/reports/today';
import { MediaKind } from '~/features/reports/types';
import { freeBytes as phoneFreeBytes } from '../../platform/free-space';
import { openOutboxDb } from '../outbox/outbox-db';
import type { OutboxView } from '../outbox/useOutbox';
import type { OutboxDb } from '../outbox/runner';
import {
  createCaptureKeeper,
  DiscardOutcome,
  KeepStatus,
} from '../report/capture-keeper';
import type {
  CaptureContext,
  CaptureFile,
  KeepOutcome,
  PendingCapture,
} from '../report/capture-keeper';
import type { CapturedPhoto } from '../report/photo';
import { dropLine, RecorderError, RecorderProblem } from '../report/recorder';
import type { RecordedAudioFile, RecorderDeps } from '../report/recorder';
import { CAPTURE_COPIED_TEXTS } from '../report/texts';
import { useRecorder } from '../report/useRecorder';
import { sentStateOf } from './casa';
import { usePendingCaptures } from './pending-captures';
import type { SentState } from './casa';
import { CASA_TEXTS } from './texts';

const LOG_SCOPE = 'report';

/** While recording, the clock moves every second. */
const RECORDING_TICK_MS = 1_000;
/** Otherwise every few seconds (the web's `DAY_CHECK_MS`): a report left half an hour stops being the one in progress. */
const IDLE_TICK_MS = 15_000;

export enum RecorderPhase {
  IDLE = 'idle',
  STARTING = 'starting',
  RECORDING = 'recording',
  STOPPING = 'stopping',
}

export interface ReportDeps {
  /** `onsite.db` and the outbox's folder. */
  open: () => Pick<OutboxDb, 'store' | 'files'>;
  freeBytes: () => Promise<number | null>;
  /** The recorder's own parts (tests give their files and ids). */
  recorder?: Partial<RecorderDeps>;
}

const APP_DEPS: ReportDeps = { open: openOutboxDb, freeBytes: phoneFreeBytes };

export interface ReportView {
  /** The report being recorded on this phone for the project, if any. */
  inProgress: OutboxEntry | undefined;
  /** The report ENVIAR just finished, and how it stands; null once a new one starts. */
  sent: { entry: OutboxEntry | undefined; state: SentState | null } | null;
  phase: RecorderPhase;
  /** Seconds since the recording started. */
  recordingSeconds: number;
  /** The captures of this person the phone could not keep, oldest first. */
  pendings: readonly PendingCapture[];
  /** The line that says what went wrong, or what to do; null when all is well. */
  problem: string | null;
  /** ENVIAR takes a tap: something said, nothing being captured, kept or finished. */
  canSend: boolean;
  /** Something is being kept or finished. */
  busy: boolean;
  toggleRecording(): void;
  keepPhoto(photo: CapturedPhoto, openedAt: Date): void;
  send(): void;
  retryPending(pending: PendingCapture): void;
  discardPending(pending: PendingCapture): void;
  /** Says why something cannot happen now (leaving while recording). */
  tell(line: string): void;
  /** Stops a recording under way and keeps it, and waits for the captures being kept (before a sign-out). */
  finishCaptures(): Promise<void>;
}

export function useReport(input: {
  ownerId: string;
  projectId: string;
  outbox: OutboxView;
  deps?: ReportDeps;
  /** ENVIAR finished the report on the phone (the store's report screen goes back home). */
  onSent?: () => void;
}): ReportView {
  const { ownerId, projectId, outbox } = input;
  const [deps] = useState(() => input.deps ?? APP_DEPS);
  const afterCapture = useRef(outbox.afterCapture);
  afterCapture.current = outbox.afterCapture;
  const onSent = useRef(input.onSent);
  onSent.current = input.onSent;
  const [keeper] = useState(() =>
    createCaptureKeeper({
      open: deps.open,
      afterCapture: () => afterCapture.current(),
      freeBytes: deps.freeBytes,
    }),
  );

  const [entries, setEntries] = useState<OutboxEntry[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [phase, setPhase] = useState(RecorderPhase.IDLE);
  const { holder, pendings } = usePendingCaptures(ownerId);
  const [problem, setProblem] = useState<string | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);
  const [keeping, setKeeping] = useState(0);
  const [finishing, setFinishing] = useState(false);

  const mounted = useRef(true);
  const turn = useRef<Promise<unknown>>(Promise.resolve());
  /** Fixed at the tap on AUDIO: the recording belongs to it whatever happens after. */
  const recordingContext = useRef<CaptureContext | null>(null);
  /** The context of a recording still opening: the hand-over keeps what it caught under it. */
  const startingContext = useRef<CaptureContext | null>(null);
  const recordingSince = useRef(0);
  const stoppedAt = useRef<number | null>(null);
  const phaseNow = useRef(RecorderPhase.IDLE);
  /** The one stop of the recording under way: the tap, the limit and an interruption share it. */
  const stopping = useRef<Promise<void> | null>(null);
  /** The last start failed on its own (no answer, a refusal): a «busy» after it is not a previous audio being saved. */
  const startFailed = useRef(false);

  const moveTo = (next: RecorderPhase) => {
    phaseNow.current = next;
    if (mounted.current) setPhase(next);
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    try {
      const listed = await deps.open().store.forOwner(ownerId).list();
      if (mounted.current) {
        setEntries(listed);
        setNow(Date.now());
      }
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
  }, [deps, ownerId]);

  // The outbox moved (sent, saved, refused): what the screen shows is read again.
  const { snapshot } = outbox;
  useEffect(() => {
    reload().catch(() => undefined);
  }, [reload, snapshot]);

  const recordingNow = phase === RecorderPhase.RECORDING;
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(
      () => setNow(Date.now()),
      recordingNow ? RECORDING_TICK_MS : IDLE_TICK_MS,
    );
    return () => clearInterval(timer);
  }, [recordingNow]);

  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = turn.current.then(work, work);
    turn.current = next.catch(() => undefined);
    return next;
  }

  /** Whatever a try ended in, the holder knows it — whether or not this home is still there. */
  const settleOutcome = (
    ownerOf: string,
    mediaId: string,
    outcome: KeepOutcome,
  ) => {
    if (outcome.status === KeepStatus.PENDING) holder.hold(ownerOf, outcome);
    else holder.release(ownerOf, mediaId);
  };

  /** Keeps a capture in the outbox, in its turn; one the phone could not keep is held for its author. */
  const keep = (capture: CaptureFile, context: CaptureContext) => {
    setKeeping(count => count + 1);
    return inTurn(async () => {
      try {
        const outcome = await keeper.keep(capture, context);
        settleOutcome(context.ownerId, capture.mediaId, outcome);
        if (mounted.current) await reload();
      } finally {
        if (mounted.current) setKeeping(count => count - 1);
      }
    });
  };

  // The whole recording, `unsettled` included: a file whose native stop never answered may still grow.
  const keepAudio = (audio: RecordedAudioFile, context: CaptureContext) =>
    keep({ ...audio, kind: MediaKind.AUDIO }, context);

  // Going away while recording: `useRecorder` stops it and hands the recording here, to be kept.
  const recorder = useRecorder(audio => {
    const context = startingContext.current ?? recordingContext.current;
    if (!context) return;
    keepAudio(audio, context).catch(err => logger.error(LOG_SCOPE, err));
  }, deps.recorder);

  /** Stops the recording under way and keeps it: once, whoever asks. */
  const stopAndKeep = () => {
    if (stopping.current) return stopping.current;
    const context = recordingContext.current;
    // Collected now: no later hand-over may carry this recording's context.
    recordingContext.current = null;
    moveTo(RecorderPhase.STOPPING);
    // What was said about the recording (leaving while it ran) is over with it.
    if (mounted.current) setProblem(null);
    stopping.current = (async () => {
      try {
        const audio = await recorder.stop();
        stoppedAt.current = Date.now();
        moveTo(RecorderPhase.IDLE);
        if (!audio) {
          const drop = recorder.lastDrop();
          if (mounted.current) setProblem(drop ? dropLine(drop) : null);
          return;
        }
        if (context) await keepAudio(audio, context);
      } catch (err) {
        logger.error(LOG_SCOPE, normalizeError(err));
        moveTo(RecorderPhase.IDLE);
      } finally {
        stopping.current = null;
      }
    })();
    return stopping.current;
  };
  const stopRef = useRef(stopAndKeep);
  stopRef.current = stopAndKeep;

  // The limit, or an interruption: the recording ended by itself and is collected now.
  useEffect(
    () =>
      recorder.onEnd(() => {
        if (phaseNow.current === RecorderPhase.RECORDING) {
          stopRef.current().catch(() => undefined);
        }
      }),
    [recorder],
  );

  /** What a start that did not happen says: a «busy» right after a start that failed is not an audio being saved. */
  const startProblemLine = (err: unknown): string => {
    if (!(err instanceof RecorderError)) {
      return CAPTURE_COPIED_TEXTS.microphoneFailed;
    }
    if (err.problem === RecorderProblem.BUSY && startFailed.current) {
      return CAPTURE_COPIED_TEXTS.microphoneFailed;
    }
    return err.message;
  };

  const startRecording = async () => {
    const tappedAt = Date.now();
    if (!acceptsStartTap(stoppedAt.current, tappedAt)) return;
    // Fixed at the tap, but only the recording's once it really started.
    const context: CaptureContext = {
      ownerId,
      projectId,
      location: null,
      startedAt: new Date(tappedAt),
    };
    setProblem(null);
    startingContext.current = context;
    moveTo(RecorderPhase.STARTING);
    try {
      await recorder.start();
      startingContext.current = null;
      recordingContext.current = context;
      recordingSince.current = Date.now();
      startFailed.current = false;
      moveTo(RecorderPhase.RECORDING);
      // A new report starts: the one just sent leaves the screen.
      if (mounted.current) setSentId(null);
    } catch (err) {
      startingContext.current = null;
      moveTo(RecorderPhase.IDLE);
      const line = startProblemLine(err);
      startFailed.current = !(
        err instanceof RecorderError && err.problem === RecorderProblem.BUSY
      );
      if (mounted.current) setProblem(line);
    }
  };

  const toggleRecording = () => {
    if (phaseNow.current === RecorderPhase.IDLE) {
      // Only starting waits for a pending capture or a send: stopping never does.
      if (pendings.length > 0 || finishing) return;
      startRecording().catch(err => logger.error(LOG_SCOPE, err));
      return;
    }
    if (
      phaseNow.current === RecorderPhase.RECORDING &&
      acceptsStopTap(recordingSince.current, Date.now())
    ) {
      stopAndKeep().catch(() => undefined);
    }
    // Opening or closing: the tap is not taken.
  };

  const keepPhoto = (photo: CapturedPhoto, openedAt: Date) => {
    setProblem(null);
    setSentId(null);
    keep(
      {
        kind: MediaKind.PHOTO,
        mediaId: photo.mediaId,
        tmpPath: photo.tmpPath,
        mime: photo.mime,
      },
      { ownerId, projectId, location: null, startedAt: openedAt },
    ).catch(err => logger.error(LOG_SCOPE, err));
  };

  const inProgress = entryInProgress(entries, projectId, new Date(now));
  const capturing = phase !== RecorderPhase.IDLE || keeping > 0;
  const canSend =
    !capturing &&
    !finishing &&
    pendings.length === 0 &&
    !!inProgress &&
    hasSomethingSaid(inProgress);

  const send = () => {
    if (!canSend || !inProgress) return;
    const reportId = inProgress.submission.id;
    setFinishing(true);
    inTurn(async () => {
      await deps
        .open()
        .store.forOwner(ownerId)
        .update(reportId, entry => {
          entry.capturing = false;
        });
    })
      .then(async () => {
        if (!mounted.current) return;
        setSentId(reportId);
        setProblem(null);
        onSent.current?.();
        // Asked, never awaited: the screen does not wait for the signal.
        outbox.sendNow().catch(err => logger.error(LOG_SCOPE, err));
        await reload();
      })
      .catch(err => {
        logger.error(LOG_SCOPE, normalizeError(err));
        const failure = captureFailureOf(err);
        if (mounted.current) {
          setProblem(
            storageFailureLine(
              failure === CaptureFailure.REFUSED
                ? CaptureFailure.STORAGE
                : failure,
              null,
            ),
          );
        }
      })
      .finally(() => {
        if (mounted.current) setFinishing(false);
      });
  };

  const retryPending = (held: PendingCapture) => {
    setProblem(null);
    setKeeping(count => count + 1);
    inTurn(async () => {
      try {
        const outcome = await held.retry();
        settleOutcome(ownerId, held.capture.mediaId, outcome);
        if (mounted.current) await reload();
      } finally {
        if (mounted.current) setKeeping(count => count - 1);
      }
    }).catch(err => logger.error(LOG_SCOPE, err));
  };

  /** The keeper's own discard, awaited: a capture a report already holds is said to be kept, not discarded. */
  const discardPending = (held: PendingCapture) => {
    held
      .discard()
      .then(async outcome => {
        holder.release(ownerId, held.capture.mediaId);
        if (!mounted.current) return;
        if (outcome === DiscardOutcome.ALREADY_KEPT) {
          setProblem(CASA_TEXTS.alreadyKept);
          await reload();
        } else {
          setProblem(null);
        }
      })
      .catch(err => {
        // Nothing was let go: the card stays, with why.
        logger.error(LOG_SCOPE, err);
        if (mounted.current) setProblem(CASA_TEXTS.discardFailed);
      });
  };

  const finishCaptures = async () => {
    if (phaseNow.current === RecorderPhase.RECORDING) await stopAndKeep();
    else if (stopping.current) await stopping.current;
    await turn.current;
  };

  const sentEntry = sentId
    ? entries.find(entry => entry.submission.id === sentId)
    : undefined;

  return {
    inProgress,
    sent: sentId
      ? {
          entry: sentEntry,
          state: sentStateOf(sentEntry, snapshot.sendingNow),
        }
      : null,
    phase,
    recordingSeconds:
      phase === RecorderPhase.RECORDING
        ? Math.max(0, Math.floor((now - recordingSince.current) / 1000))
        : 0,
    pendings,
    problem,
    canSend,
    busy: capturing || finishing,
    toggleRecording,
    keepPhoto,
    send,
    retryPending,
    discardPending,
    tell: setProblem,
    finishCaptures,
  };
}
