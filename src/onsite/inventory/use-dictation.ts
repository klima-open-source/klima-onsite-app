/**
 * The recorder of «Dictar movimientos»: the app's own recorder (`useRecorder`: the same microphone rules, the same
 * 180 s limit, the same «what was said is never lost»), whose recording is kept in the outbox's folder and queued for the
 * person who tapped (`dictation-queue.ts`), to go out with the next run of the outbox — now with signal, later without.
 *
 * - **Who:** the person is fixed at the tap: a sign-out while recording leaves the recording with its author.
 * - **Kept, never sent, is what «guardada» means:** the file and its row are written first; the outbox is asked after,
 *   and never waited for.
 * - **Going away while recording** (the screen lost under it) keeps what was said, through `useRecorder`'s hand-over.
 */
import { useEffect, useRef, useState } from 'react';
import { normalizeError } from '~/core/errors';
import { logger } from '~/core/logger';
import { acceptsStartTap, acceptsStopTap } from '~/features/reports/recording';
import { RecorderPhase } from '../home/use-report';
import { openOutboxDb } from '../outbox/outbox-db';
import type { OutboxDb } from '../outbox/runner';
import { CaptureExtension } from '../outbox/files';
import { CAPTURE_COPIED_TEXTS } from '../report/texts';
import { dropLine, RecorderError, RecorderProblem } from '../report/recorder';
import type { RecordedAudioFile, RecorderDeps } from '../report/recorder';
import { useRecorder } from '../report/useRecorder';
import { INVENTORY_TEXTS } from './texts';

const LOG_SCOPE = 'inventory';
const RECORDING_TICK_MS = 1_000;

export interface DictationDeps {
  /** `onsite.db` and the outbox's folder. */
  open: () => Pick<OutboxDb, 'files' | 'dictations'>;
  /** The recorder's own parts (tests give their files and ids). */
  recorder?: Partial<RecorderDeps>;
  now?: () => Date;
}

const APP_DEPS: DictationDeps = { open: openOutboxDb };

export interface Dictation {
  phase: RecorderPhase;
  /** Seconds since the recording started. */
  seconds: number;
  /** What went wrong, or what to do; null when all is well. */
  problem: string | null;
  /** Tap on «Dictar movimientos» / «Terminar». */
  toggle(): void;
  /** Stops a recording under way and keeps it, before a sign-out or a way out. */
  finish(): Promise<void>;
}

export function useDictation(input: {
  ownerId: string;
  /** A recording was kept on the phone (its file and its row): the outbox is asked after it. */
  onKept: () => void;
  deps?: DictationDeps;
}): Dictation {
  const { ownerId } = input;
  const [deps] = useState(() => input.deps ?? APP_DEPS);
  const kept = useRef(input.onKept);
  kept.current = input.onKept;
  const [phase, setPhase] = useState(RecorderPhase.IDLE);
  const [seconds, setSeconds] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const mounted = useRef(true);
  const phaseNow = useRef(RecorderPhase.IDLE);
  const recordingSince = useRef(0);
  const stoppedAt = useRef<number | null>(null);
  /** Fixed at the tap: the recording is its author's whatever happens after. */
  const author = useRef<string | null>(null);
  const stopping = useRef<Promise<void> | null>(null);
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

  useEffect(() => {
    if (phase !== RecorderPhase.RECORDING) return undefined;
    const timer = setInterval(
      () =>
        setSeconds(
          Math.max(0, Math.floor((Date.now() - recordingSince.current) / 1000)),
        ),
      RECORDING_TICK_MS,
    );
    return () => {
      clearInterval(timer);
      setSeconds(0);
    };
  }, [phase]);

  /** Keeps a recording for its author: the file in the outbox's folder, then the row. */
  const keep = async (audio: RecordedAudioFile, owner: string) => {
    const { files, dictations } = deps.open();
    if (!dictations || audio.unsettled) {
      // A file that may still change is never attached: said, and let go.
      await files.discardTemp(audio.tmpPath).catch(() => undefined);
      throw new Error('The recording could not be kept as it was.');
    }
    const saved = await files.saveFrom(
      audio.tmpPath,
      audio.mediaId,
      CaptureExtension.M4A,
    );
    dictations.forOwner(owner).enqueue({
      id: audio.mediaId,
      ownerId: owner,
      spokenAt: (deps.now?.() ?? new Date()).toISOString(),
      relPath: saved.relPath,
      mime: audio.mime,
      size: saved.size,
    });
    kept.current();
  };

  const keepOrSay = async (audio: RecordedAudioFile, owner: string) => {
    try {
      await keep(audio, owner);
    } catch (err) {
      logger.error(LOG_SCOPE, normalizeError(err));
      if (mounted.current) setProblem(INVENTORY_TEXTS.saveFailed);
    }
  };

  // Going away while recording: `useRecorder` stops it and hands the recording here, to be kept.
  const recorder = useRecorder(audio => {
    if (author.current) keepOrSay(audio, author.current).catch(() => undefined);
  }, deps.recorder);

  /** Stops the recording under way and keeps it: once, whoever asks. */
  const stopAndKeep = () => {
    if (stopping.current) return stopping.current;
    const owner = author.current;
    author.current = null;
    moveTo(RecorderPhase.STOPPING);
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
        if (owner) await keepOrSay(audio, owner);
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

  const startProblemLine = (err: unknown): string => {
    if (!(err instanceof RecorderError)) {
      return CAPTURE_COPIED_TEXTS.microphoneFailed;
    }
    if (err.problem === RecorderProblem.BUSY && startFailed.current) {
      return CAPTURE_COPIED_TEXTS.microphoneFailed;
    }
    return err.message;
  };

  const start = async () => {
    if (!acceptsStartTap(stoppedAt.current, Date.now())) return;
    setProblem(null);
    author.current = ownerId;
    moveTo(RecorderPhase.STARTING);
    try {
      await recorder.start();
      recordingSince.current = Date.now();
      startFailed.current = false;
      moveTo(RecorderPhase.RECORDING);
    } catch (err) {
      author.current = null;
      moveTo(RecorderPhase.IDLE);
      startFailed.current = !(
        err instanceof RecorderError && err.problem === RecorderProblem.BUSY
      );
      if (mounted.current) setProblem(startProblemLine(err));
    }
  };

  return {
    phase,
    seconds,
    problem,
    toggle() {
      if (phaseNow.current === RecorderPhase.IDLE) {
        start().catch(err => logger.error(LOG_SCOPE, err));
        return;
      }
      if (
        phaseNow.current === RecorderPhase.RECORDING &&
        acceptsStopTap(recordingSince.current, Date.now())
      ) {
        stopAndKeep().catch(() => undefined);
      }
      // Opening or closing: the tap is not taken.
    },
    async finish() {
      if (phaseNow.current === RecorderPhase.RECORDING) await stopAndKeep();
      else if (stopping.current) await stopping.current;
    },
  };
}
