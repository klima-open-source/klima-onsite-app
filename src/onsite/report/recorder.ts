/**
 * One voice note from the microphone, on the phone (spec §5.1): the native
 * twin of the web's `useRecorder`, over `react-native-nitro-sound`.
 *
 * - **Where:** straight into the capture's own file,
 *   `Documents/onsite/tmp/<mediaId>.m4a` (`tmpPathFor`), a fresh media id per
 *   recording: never a folder the system purges, never a path the library
 *   chose. iOS picks the container from the extension, so the file carries it.
 * - **What:** AAC-LC in MPEG-4 (`audio/mp4`), mono, 22.05 kHz, 32 kbps
 *   (`RECORDING_OPTIONS`). No location: neither the options nor the library
 *   set one (Android's `MediaRecorder.setLocation` is never called; iOS's
 *   recorder writes none), so the file carries no `©xyz`/`loci` atom.
 * - **Nothing said is lost.** The app going to the background (a call
 *   answered, the screen locked by hand), the recorder going silent under it
 *   (iOS: a call interrupts it and its ticks stop) and the 180 s limit all stop
 *   the recording and keep what was said; the caller's `stop()` then returns
 *   that same recording, as the web's "ending" promise does. A recording that
 *   ended by itself and was not collected blocks the next start: it is never
 *   dropped to make room for another.
 * - **Dropped, and said so:** shorter than `MIN_AUDIO_MS`, or a file with no
 *   bytes — nothing anyone said. Those are the only files this deletes.
 * - The screen stays on only while recording; it buzzes as the web does.
 *
 * The microphone is asked for at the first tap (`mayUse`): denied is
 * `RecorderProblem.DENIED`, never a crash. Before recording, a phone without
 * room says so (`NO_SPACE`), so no one talks into a recording that cannot be
 * written.
 */
import { AppState, Platform, Vibration } from 'react-native';
import type { NativeEventSubscription } from 'react-native';
import {
  AudioEncoderAndroidType,
  AudioSourceAndroidType,
  AVEncoderAudioQualityIOSType,
  createSound,
  OutputFormatAndroidType,
} from 'react-native-nitro-sound';
import type { AudioSet, RecordBackType } from 'react-native-nitro-sound';
import { AppError } from '~/core/errors';
import type { ErrorCode } from '~/core/errors';
import { logger } from '~/core/logger';
import { MAX_VOICE_NOTE_SECONDS } from '~/features/reports/media';
import {
  keepsAudio,
  VIBRATE_START_MS,
  VIBRATE_STOP_PATTERN,
} from '~/features/reports/recording';
import { CaptureDevice, mayUse } from '../../platform/capture-permissions';
import { freeBytes } from '../../platform/free-space';
import { randomUuid } from '../../platform/polyfills';
import { keepScreenOn } from '../../platform/screen-awake';
import { CaptureExtension, createOnsiteFiles } from '../outbox/files';
import type { OnsiteFiles } from '../outbox/sqlite-store';
import { CAPTURE_COPIED_TEXTS, CAPTURE_TEXTS } from './texts';

const LOG_SCOPE = 'recorder';

/** One Sound of the library (its `Sound` name is also a value, the legacy singleton). */
type Sound = ReturnType<typeof createSound>;

/** The type of every voice note the app records (`mediaExtension` gives `m4a`). */
export const AUDIO_MIME = 'audio/mp4';
const SAMPLE_RATE_HZ = 22_050;
const CHANNELS = 1;
const BIT_RATE_BPS = 32_000;

/**
 * What the library is told, exactly (spec §5.1): AAC-LC in MPEG-4, mono,
 * 22.05 kHz, 32 kbps, from the main microphone. `AudioQuality: 'low'` makes
 * the library's own fallbacks mono 22.05 kHz too; on iOS the encoder works
 * hard (`high`) within the same bitrate. Nothing here can carry a place.
 */
export const RECORDING_OPTIONS: AudioSet = {
  AudioSourceAndroid: AudioSourceAndroidType.MIC,
  OutputFormatAndroid: OutputFormatAndroidType.MPEG_4,
  AudioEncoderAndroid: AudioEncoderAndroidType.AAC,
  AVFormatIDKeyIOS: 'aac',
  AVNumberOfChannelsKeyIOS: CHANNELS,
  AVSampleRateKeyIOS: SAMPLE_RATE_HZ,
  AVEncoderAudioQualityKeyIOS: AVEncoderAudioQualityIOSType.high,
  AudioQuality: 'low',
  AudioChannels: CHANNELS,
  AudioSamplingRate: SAMPLE_RATE_HZ,
  AudioEncodingBitRate: BIT_RATE_BPS,
};

/** How often the library tells the level (seconds): ten frames a second at most (UX §6.6). */
const LEVEL_EVERY_S = 0.1;
/**
 * iOS, app not on screen (`inactive`: a full-screen call): this long without
 * a tick means the system paused the recorder; it is ended and kept.
 */
export const STALL_AFTER_MS = 2_500;
/**
 * iOS, app on screen: the library's ticks come from a main-run-loop timer
 * that does not fire while a scroll is dragged or decelerating, or the main
 * thread is busy — seconds, not more. A paused recorder never ticks again,
 * and its duration is the one it counted, so waiting longer loses nothing
 * already recorded; cutting a healthy recording would lose what comes next.
 */
export const STALL_WHILE_ACTIVE_MS = 8_000;
const STALL_CHECK_EVERY_MS = 500;
/** The native start answers within this (iOS retries up to 3 times, ~0.6 s of waits); past it, FAILED. */
export const START_DEADLINE_MS = 10_000;
/** The native stop answers within this (Android's `MediaRecorder.stop()` can block); past it, the screen is let go. */
export const STOP_DEADLINE_MS = 5_000;
/**
 * How long a native call that missed its deadline is still waited for, the
 * recorder busy meanwhile (`BUSY`). A late stop may still be writing the file
 * (an MPEG-4 file gets its index last), so the recording is handed over only
 * once it answers; and a late answer from a Sound left behind — iOS
 * deactivates the shared audio session when it stops — must not land on the
 * next recording. Past this bound the recording is handed over `unsettled`.
 */
export const LATE_ANSWER_BOUND_MS = 60_000;
/** Room a voice note needs: 180 s at 32 kbps is about 720 KB, plus its row and the database's journal. */
export const AUDIO_NEEDS_BYTES = 2 * 1024 * 1024;
/** Speech sits well below full scale; stretched so the meter moves (as the web's `LEVEL_GAIN`). */
const LEVEL_GAIN = 2.5;
/** The library's digital silence. */
const SILENCE_DB = -160;

/** Why the microphone did not record. */
export enum RecorderProblem {
  /** The person, or the phone's settings, said no. */
  DENIED = 'denied',
  /** The phone has no room for a recording. */
  NO_SPACE = 'no_space',
  /** The microphone did not open (in use by a call, the library failed). */
  FAILED = 'failed',
  /** The last recording is still being saved, or ended and waits to be collected (`stop()`). */
  BUSY = 'busy',
}

const PROBLEMS: Record<RecorderProblem, { code: ErrorCode; message: string }> =
  {
    [RecorderProblem.DENIED]: {
      code: 'FORBIDDEN',
      message: CAPTURE_TEXTS.microphoneDenied,
    },
    [RecorderProblem.NO_SPACE]: {
      code: 'UNKNOWN',
      message: CAPTURE_TEXTS.noSpaceToRecord,
    },
    [RecorderProblem.FAILED]: {
      code: 'UNKNOWN',
      message: CAPTURE_COPIED_TEXTS.microphoneFailed,
    },
    [RecorderProblem.BUSY]: {
      code: 'CONFLICT',
      message: CAPTURE_TEXTS.stillSaving,
    },
  };

/** A recording that did not start. Its message is the line the screen shows. */
export class RecorderError extends AppError {
  readonly problem: RecorderProblem;

  constructor(problem: RecorderProblem) {
    super(PROBLEMS[problem].code, PROBLEMS[problem].message);
    this.name = 'RecorderError';
    this.problem = problem;
  }
}

/** Why `stop()` gave nothing: the screen says it (`dropLine`). */
export enum RecordingDrop {
  /** Shorter than `MIN_AUDIO_MS`. */
  TOO_SHORT = 'too_short',
  /** The file has no bytes, or there is none. */
  EMPTY = 'empty',
}

const DROP_LINES: Record<RecordingDrop, string> = {
  [RecordingDrop.TOO_SHORT]: CAPTURE_COPIED_TEXTS.nothingRecorded,
  [RecordingDrop.EMPTY]: CAPTURE_COPIED_TEXTS.audioEmpty,
};

/** The line for a recording that was dropped. */
export function dropLine(drop: RecordingDrop): string {
  return DROP_LINES[drop];
}

/** Why a recording ended without anyone asking: call `stop()` to get it. */
export enum RecordingEnd {
  /** `MAX_VOICE_NOTE_SECONDS`. */
  LIMIT = 'limit',
  /** The app went to the background, or the system paused the recorder. */
  INTERRUPTED = 'interrupted',
}

/** A voice note on disk, ready to be kept: exactly at `tmpPathFor(mediaId, M4A)`. */
export interface RecordedAudioFile {
  mediaId: string;
  tmpPath: string;
  mime: typeof AUDIO_MIME;
  durationS: number;
  /**
   * The native stop never answered, even after `LATE_ANSWER_BOUND_MS`: the file
   * may still change. The keeper attaches it only once its size holds.
   */
  unsettled?: true;
}

export interface Recorder {
  /**
   * Opens the microphone and records. While opening, the same promise; while
   * recording, nothing new (the recording goes on). Rejects with
   * `RecorderError` — `BUSY` while the last recording is being saved or waits
   * to be collected: never a start that did not happen.
   */
  start(): Promise<void>;
  /** Ends the recording and gives it; null when nothing was kept (`lastDrop`). Idempotent: the same answer until the next start. */
  stop(): Promise<RecordedAudioFile | null>;
  /** The level, 0 to 1, while recording. Returns the unsubscribe. */
  onLevel(listener: (level: number) => void): () => void;
  /** A recording ended by itself (the limit, an interruption). Returns the unsubscribe. */
  onEnd(listener: (cause: RecordingEnd) => void): () => void;
  /** Why the last `stop()` gave nothing; null when it gave a recording. */
  lastDrop(): RecordingDrop | null;
  /**
   * For a screen going away: stops a recording under way (or opening) and
   * gives it, or gives one that ended and nobody collected; null otherwise.
   * Never gives the same recording twice.
   */
  abandon(): Promise<RecordedAudioFile | null>;
}

export interface RecorderDeps {
  /** A Sound of the library: created at the first start, never at import. */
  sound: () => Sound;
  files: OnsiteFiles;
  /** Whether the microphone may be used, asking the system if it still can. */
  mayRecord: () => Promise<boolean>;
  freeBytes: () => Promise<number | null>;
  keepScreenOn: (on: boolean) => void;
  newId: () => string;
  /** Milliseconds from a clock that never jumps (durations and the iOS watch). */
  now: () => number;
}

enum Phase {
  IDLE = 'idle',
  STARTING = 'starting',
  RECORDING = 'recording',
  STOPPING = 'stopping',
}

/** The library's metering (dB, -160 to 0) as 0..1. */
export function levelOf(db: number): number {
  if (!Number.isFinite(db) || db <= SILENCE_DB) return 0;
  return Math.min(1, Math.max(0, 10 ** (db / 20) * LEVEL_GAIN));
}

/**
 * The web's buzz (vibrate, pause, vibrate…) as React Native wants it:
 * Android counts a wait first; iOS buzzes for a fixed time and the pattern is
 * only the pauses between buzzes.
 */
function vibrate(pattern: number | readonly number[]): void {
  try {
    if (typeof pattern === 'number') {
      Vibration.vibrate(pattern);
    } else if (Platform.OS === 'android') {
      Vibration.vibrate([0, ...pattern]);
    } else {
      Vibration.vibrate([0, ...pattern.filter((_, i) => i % 2 === 1)]);
    }
  } catch (err) {
    // Felt through a glove, but never worth a recording.
    logger.error(LOG_SCOPE, err);
  }
}

/** A native call that did not answer in time. */
class NoAnswer extends Error {
  constructor(call: string) {
    super(`${call} did not answer in time.`);
    this.name = 'NoAnswer';
  }
}

/** `work`, or `NoAnswer` once `ms` passed: no native call is waited for forever. */
async function withinDeadline<T>(
  work: Promise<T>,
  ms: number,
  call: string,
): Promise<T> {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    deadline = setTimeout(() => reject(new NoAnswer(call)), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(deadline);
  }
}

/** A clock that never jumps (`performance.now`, which Hermes provides); the wall clock if there is none. */
function monotonicNow(): number {
  const clock = (globalThis as { performance?: { now?: () => number } })
    .performance;
  return typeof clock?.now === 'function' ? clock.now() : Date.now();
}

/** A start the library refused: the permission (iOS asks inside the library too), else a failure. */
function problemOf(err: unknown): RecorderProblem {
  if (err instanceof RecorderError) return err.problem;
  const message = err instanceof Error ? err.message : String(err);
  return /permission/i.test(message)
    ? RecorderProblem.DENIED
    : RecorderProblem.FAILED;
}

function defaults(): RecorderDeps {
  return {
    sound: createSound,
    files: createOnsiteFiles(),
    mayRecord: () => mayUse(CaptureDevice.MICROPHONE),
    freeBytes,
    keepScreenOn,
    newId: randomUuid,
    now: monotonicNow,
  };
}

export function createRecorder(
  overrides: Partial<RecorderDeps> = {},
): Recorder {
  const deps: RecorderDeps = { ...defaults(), ...overrides };
  const levelListeners = new Set<(level: number) => void>();
  const endListeners = new Set<(cause: RecordingEnd) => void>();

  let phase = Phase.IDLE;
  let sound: Sound | null = null;
  let current: { mediaId: string; tmpPath: string } | null = null;
  let startedAt = 0;
  let lastTickAt = 0;
  /** At least one tick arrived: only then can their stopping mean the recorder went silent. */
  let ticking = false;
  /** Bumped by each start: a callback of an earlier Sound is never this recording's. */
  let generation = 0;
  /** A Sound left behind after a call that missed its deadline, until it answers or the bound passes: `BUSY`. */
  let lingering: Promise<void> | null = null;
  let lastPosition = 0;
  /** The system paused the recorder: what it counted is what was recorded. */
  let silenced = false;
  let starting: Promise<void> | null = null;
  let ending: Promise<RecordedAudioFile | null> | null = null;
  /** Someone has `ending` (stop or abandon): it is never given twice by `abandon`. */
  let collected = true;
  let drop: RecordingDrop | null = null;
  let limit: ReturnType<typeof setTimeout> | undefined;
  let stall: ReturnType<typeof setInterval> | undefined;
  let appState: NativeEventSubscription | null = null;

  function tell<T>(listeners: Set<(value: T) => void>, value: T): void {
    listeners.forEach(listener => {
      try {
        listener(value);
      } catch (err) {
        logger.error(LOG_SCOPE, err);
      }
    });
  }

  function onTick(meta: RecordBackType, of: number): void {
    if (of !== generation || phase !== Phase.RECORDING) return;
    ticking = true;
    lastTickAt = deps.now();
    if (Number.isFinite(meta.currentPosition)) {
      lastPosition = meta.currentPosition;
    }
    tell(levelListeners, levelOf(meta.currentMetering ?? SILENCE_DB));
  }

  function letGoOfLibrary(): void {
    try {
      sound?.removeRecordBackListener();
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
  }

  /**
   * A start that did not answer: the microphone is told to stop now, and again
   * if the start answers late, so it is never left on with nobody listening.
   */
  function giveUpOn(used: Sound, started: Promise<string>): void {
    const stopIt = () =>
      used.stopRecorder().then(
        () => undefined,
        err => logger.error(LOG_SCOPE, err),
      );
    const now = stopIt();
    const later = started.then(stopIt, () => undefined);
    lingerUntil(Promise.all([now, later]).then(() => undefined));
  }

  /** Busy until `work` (a Sound left behind) settles, or `LATE_ANSWER_BOUND_MS` passes. */
  function lingerUntil(work: Promise<void>): void {
    const bounded = withinDeadline(
      work,
      LATE_ANSWER_BOUND_MS,
      'a Sound left behind',
    ).catch(err => {
      logger.error(LOG_SCOPE, err);
    });
    lingering = bounded;
    bounded.then(() => {
      if (lingering === bounded) lingering = null;
    });
  }

  async function discard(tmpPath: string): Promise<void> {
    try {
      await deps.files.discardTemp(tmpPath);
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
  }

  async function begin(): Promise<void> {
    try {
      if (!(await deps.mayRecord())) {
        throw new RecorderError(RecorderProblem.DENIED);
      }
      const free = await deps.freeBytes();
      if (free !== null && free < AUDIO_NEEDS_BYTES) {
        throw new RecorderError(RecorderProblem.NO_SPACE);
      }
      await deps.files.prepareTmpDir();
      const mediaId = deps.newId();
      current = {
        mediaId,
        tmpPath: deps.files.tmpPathFor(mediaId, CaptureExtension.M4A),
      };
      sound = sound ?? deps.sound();
      const used = sound;
      used.setSubscriptionDuration(LEVEL_EVERY_S);
      const of = (generation += 1);
      used.addRecordBackListener(meta => onTick(meta, of));
      const started = used.startRecorder(
        current.tmpPath,
        RECORDING_OPTIONS,
        true,
      );
      try {
        await withinDeadline(started, START_DEADLINE_MS, 'startRecorder');
      } catch (err) {
        if (err instanceof NoAnswer) giveUpOn(used, started);
        throw err;
      }
    } catch (err) {
      phase = Phase.IDLE;
      letGoOfLibrary();
      // A start that failed holds nothing anyone said: whatever file it began
      // is empty — unless the phone never answered, and then nothing is
      // deleted: it may still be writing (the folder's sweep, T2.12, takes it).
      if (current && !(err instanceof NoAnswer)) await discard(current.tmpPath);
      if (err instanceof NoAnswer) sound = null;
      current = null;
      const problem = problemOf(err);
      if (problem === RecorderProblem.FAILED) logger.error(LOG_SCOPE, err);
      throw new RecorderError(problem);
    }
    phase = Phase.RECORDING;
    startedAt = deps.now();
    lastTickAt = startedAt;
    deps.keepScreenOn(true);
    vibrate(VIBRATE_START_MS);
    limit = setTimeout(
      () => endBy(RecordingEnd.LIMIT),
      MAX_VOICE_NOTE_SECONDS * 1_000,
    );
    // Android's library ticks on its own timer whatever the microphone does:
    // only iOS's stop when the system pauses the recorder. And only once they
    // came at all: a library that never ticks must not end every recording.
    if (Platform.OS === 'ios') {
      stall = setInterval(() => {
        if (!ticking) return;
        const bound =
          AppState.currentState === 'active'
            ? STALL_WHILE_ACTIVE_MS
            : STALL_AFTER_MS;
        if (deps.now() - lastTickAt < bound) return;
        silenced = true;
        endBy(RecordingEnd.INTERRUPTED);
      }, STALL_CHECK_EVERY_MS);
    }
    appState = AppState.addEventListener('change', next => {
      // `inactive` (a sheet over the app) is not leaving it.
      if (next === 'background') endBy(RecordingEnd.INTERRUPTED);
    });
    // It may have gone while the microphone was opening.
    if (AppState.currentState === 'background') {
      endBy(RecordingEnd.INTERRUPTED);
    }
  }

  async function conclude(
    file: { mediaId: string; tmpPath: string },
    stoppedAt: number,
  ): Promise<RecordedAudioFile | null> {
    const stopping = sound ? sound.stopRecorder() : null;
    let unanswered = false;
    let unsettled = false;
    try {
      if (stopping) {
        await withinDeadline(stopping, STOP_DEADLINE_MS, 'stopRecorder');
      }
    } catch (err) {
      // What was written may still hold what was said: judged by the file.
      unanswered = err instanceof NoAnswer;
      logger.error(LOG_SCOPE, err);
    } finally {
      letGoOfLibrary();
      deps.keepScreenOn(false);
      // A stop that never answered leaves that Sound behind: the next start makes a fresh one.
      if (unanswered) sound = null;
    }
    if (unanswered && stopping) {
      // Still stopping (a start answers BUSY): the native stop may still be
      // writing the file, so it is waited for before anything is handed over.
      try {
        await withinDeadline(
          stopping,
          LATE_ANSWER_BOUND_MS,
          'stopRecorder, late',
        );
      } catch (err) {
        unsettled = err instanceof NoAnswer;
        logger.error(LOG_SCOPE, err);
      }
    }
    const durationMs = silenced
      ? lastPosition
      : Math.max(lastPosition, stoppedAt - startedAt);
    if (!keepsAudio(durationMs)) {
      drop = RecordingDrop.TOO_SHORT;
      // Nothing anyone said; deleted only when the phone answered the stop.
      if (!unanswered) await discard(file.tmpPath);
      return null;
    }
    if (unsettled) {
      // Never answered at all: handed over for the keeper, which attaches it
      // only once its size holds; nothing is deleted.
      return keptAs(file, durationMs, true);
    }
    let size: number | null;
    try {
      size = await deps.files.sizeOfUri(file.tmpPath);
    } catch (err) {
      // The phone did not say: kept, never deleted on a guess. Keeping it
      // reads the size again.
      logger.error(LOG_SCOPE, err);
      return keptAs(file, durationMs);
    }
    if (size === null || size <= 0) {
      drop = RecordingDrop.EMPTY;
      // Deleted only when the phone answered the stop in time.
      if (!unanswered) await discard(file.tmpPath);
      return null;
    }
    return keptAs(file, durationMs);
  }

  function keptAs(
    file: { mediaId: string; tmpPath: string },
    durationMs: number,
    unsettled = false,
  ): RecordedAudioFile {
    return {
      mediaId: file.mediaId,
      tmpPath: file.tmpPath,
      mime: AUDIO_MIME,
      durationS: Math.round(durationMs / 1_000),
      ...(unsettled ? { unsettled: true as const } : {}),
    };
  }

  /** Ends the recording under way. Only from RECORDING. */
  function endNow(): Promise<RecordedAudioFile | null> {
    phase = Phase.STOPPING;
    clearTimeout(limit);
    clearInterval(stall);
    appState?.remove();
    appState = null;
    vibrate(VIBRATE_STOP_PATTERN);
    const stoppedAt = deps.now();
    const file = current;
    current = null;
    const result = file ? conclude(file, stoppedAt) : Promise.resolve(null);
    return result.finally(() => {
      phase = Phase.IDLE;
    });
  }

  function endBy(cause: RecordingEnd): void {
    if (phase !== Phase.RECORDING || ending) return;
    collected = false;
    ending = endNow();
    tell(endListeners, cause);
  }

  function stop(): Promise<RecordedAudioFile | null> {
    collected = true;
    if (ending) return ending;
    if (phase === Phase.STARTING && starting) {
      ending = starting.then(
        () => (phase === Phase.RECORDING ? endNow() : null),
        () => null,
      );
      return ending;
    }
    if (phase !== Phase.RECORDING) return Promise.resolve(null);
    ending = endNow();
    return ending;
  }

  return {
    start() {
      if (phase === Phase.STARTING && starting) return starting;
      // Recording: the recording goes on; the next stop gives all of it.
      if (phase === Phase.RECORDING) return Promise.resolve();
      // The last one is being saved, ended and nobody has it yet, or a Sound
      // left behind has not answered: never replaced, and never a start that
      // looks like it happened.
      if (phase !== Phase.IDLE || !collected || lingering) {
        return Promise.reject(new RecorderError(RecorderProblem.BUSY));
      }
      phase = Phase.STARTING;
      ending = null;
      drop = null;
      silenced = false;
      ticking = false;
      lastPosition = 0;
      const run = begin();
      starting = run;
      run
        .finally(() => {
          if (starting === run) starting = null;
        })
        .catch(() => undefined);
      return run;
    },

    stop,

    onLevel(listener) {
      levelListeners.add(listener);
      return () => {
        levelListeners.delete(listener);
      };
    },

    onEnd(listener) {
      endListeners.add(listener);
      return () => {
        endListeners.delete(listener);
      };
    },

    lastDrop: () => drop,

    async abandon() {
      if (phase === Phase.STARTING || phase === Phase.RECORDING) return stop();
      if (ending && !collected) {
        collected = true;
        return ending;
      }
      return null;
    },
  };
}
