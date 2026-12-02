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
/** iOS: this long without a tick means the system paused the recorder (a call): it is ended and kept. */
export const STALL_AFTER_MS = 2_500;
const STALL_CHECK_EVERY_MS = 500;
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
}

export interface Recorder {
  /** Opens the microphone and records. Ignored while one is recording, or one that ended waits to be collected. Rejects with `RecorderError`. */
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
    now: Date.now,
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

  function onTick(meta: RecordBackType): void {
    if (phase !== Phase.RECORDING) return;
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
      sound.setSubscriptionDuration(LEVEL_EVERY_S);
      sound.addRecordBackListener(onTick);
      await sound.startRecorder(current.tmpPath, RECORDING_OPTIONS, true);
    } catch (err) {
      phase = Phase.IDLE;
      letGoOfLibrary();
      // A start that failed holds nothing anyone said: whatever file it began is empty.
      if (current) await discard(current.tmpPath);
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
        if (!ticking || deps.now() - lastTickAt < STALL_AFTER_MS) return;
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
    try {
      await sound?.stopRecorder();
    } catch (err) {
      // What was written may still hold what was said: judged by the file.
      logger.error(LOG_SCOPE, err);
    } finally {
      letGoOfLibrary();
      deps.keepScreenOn(false);
    }
    const durationMs = silenced
      ? lastPosition
      : Math.max(lastPosition, stoppedAt - startedAt);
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
      await discard(file.tmpPath);
      return null;
    }
    if (!keepsAudio(durationMs)) {
      drop = RecordingDrop.TOO_SHORT;
      await discard(file.tmpPath);
      return null;
    }
    return keptAs(file, durationMs);
  }

  function keptAs(
    file: { mediaId: string; tmpPath: string },
    durationMs: number,
  ): RecordedAudioFile {
    return {
      mediaId: file.mediaId,
      tmpPath: file.tmpPath,
      mime: AUDIO_MIME,
      durationS: Math.round(durationMs / 1_000),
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
      // A recording under way, or one that ended and nobody has yet: never replaced.
      if (phase !== Phase.IDLE || !collected) return Promise.resolve();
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
