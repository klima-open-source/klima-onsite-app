/**
 * @jest-environment node
 *
 * The recorder over react-native-nitro-sound (root mock: the file it leaves
 * is real, on a temporary disk), the phone's real capture folder
 * (`createOnsiteFiles` over Node's fs), and the platform's events told by the
 * test: the app going to the background, the library's timer ticks.
 */
import fs from 'fs';
import path from 'path';
import { AppState, Platform, Vibration } from 'react-native';
import type { AppStateStatus } from 'react-native';
import { MAX_VOICE_NOTE_SECONDS } from '~/features/reports/media';
import { MIN_AUDIO_MS } from '~/features/reports/recording';
import { CaptureExtension } from '../../../src/onsite/outbox/files';
import {
  AUDIO_NEEDS_BYTES,
  createRecorder,
  levelOf,
  RecorderError,
  RecorderProblem,
  RecordingDrop,
  RecordingEnd,
  STALL_AFTER_MS,
  STALL_WHILE_ACTIVE_MS,
  START_DEADLINE_MS,
  STOP_DEADLINE_MS,
  LATE_ANSWER_BOUND_MS,
} from '../../../src/onsite/report/recorder';
import type {
  RecordedAudioFile,
  RecorderDeps,
} from '../../../src/onsite/report/recorder';
import {
  createCaptureKeeper,
  KeepStatus,
} from '../../../src/onsite/report/capture-keeper';
import { MediaKind } from '~/features/reports/types';
import { OWNER } from '../../../test-support/outbox-rules';
import { newPhone } from '../../../test-support/sqlite-phone';
import type { Phone } from '../../../test-support/sqlite-phone';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

interface SoundCall {
  method: string;
  args: unknown[];
}
interface SoundFake {
  __failStart(error: Error | null): void;
  __failStop(error: Error | null): void;
  __leaves(content: string | null): void;
  __emit(meta: { currentPosition: number; currentMetering?: number }): void;
  __hangStart(value: boolean): void;
  __releaseStart(): void;
  __hangStop(value: boolean): void;
  __stopLate(value: boolean): void;
  __finishStop(tail?: string): void;
  __created(): number;
  __isRecording(): boolean;
  __calls(): SoundCall[];
  __reset(): void;
}
interface CameraFake {
  __setPermission(kind: string, status: string, afterAsking?: string): void;
  __asked(kind: string): number;
  __reset(): void;
}
interface KeepAwakeFake {
  __isOn(): boolean;
  __calls(): string[];
  __reset(): void;
}
const sound: SoundFake = require('react-native-nitro-sound');
const camera: CameraFake = require('react-native-vision-camera');
const keepAwake: KeepAwakeFake = require('@sayem314/react-native-keep-awake');

const appStateHandlers: Array<(state: AppStateStatus) => void> = [];
const original = Object.getOwnPropertyDescriptor(AppState, 'currentState');

let phone: Phone;
let ids = 0;

function recorder(overrides: Partial<RecorderDeps> = {}) {
  return createRecorder({
    files: phone.files,
    newId: () => `m${(ids += 1)}`,
    ...overrides,
  });
}

const calls = (method: string) =>
  sound.__calls().filter(call => call.method === method);

function appGoes(state: AppStateStatus): void {
  appStateHandlers.forEach(handler => handler(state));
}

/** Lets the recorder's promise chains settle (fake timers leave these alone). */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await new Promise(resolve => setImmediate(resolve));
  }
}

beforeEach(() => {
  phone = newPhone();
  ids = 0;
  sound.__reset();
  camera.__reset();
  keepAwake.__reset();
  appStateHandlers.length = 0;
  Object.defineProperty(AppState, 'currentState', {
    value: 'active',
    configurable: true,
    writable: true,
  });
  jest.mocked(AppState.addEventListener).mockImplementation((_, handler) => {
    appStateHandlers.push(handler);
    return {
      remove: jest.fn(() => {
        const at = appStateHandlers.indexOf(handler);
        if (at >= 0) appStateHandlers.splice(at, 1);
      }),
    };
  });
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.useFakeTimers({
    now: new Date('2026-12-01T15:00:00.000Z'),
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  jest.clearAllMocks();
  if (original) Object.defineProperty(AppState, 'currentState', original);
});

describe('what it records, and where', () => {
  it('an AAC m4a, mono, 22.05 kHz, 32 kbps, written straight into its capture path, with no location at all', async () => {
    const rec = recorder();
    await rec.start();

    const tmp = phone.files.tmpPathFor('m1', CaptureExtension.M4A);
    expect(calls('startRecorder')).toEqual([
      {
        method: 'startRecorder',
        args: [
          tmp,
          {
            AudioSourceAndroid: 1, // MIC
            OutputFormatAndroid: 2, // MPEG_4
            AudioEncoderAndroid: 3, // AAC (LC)
            AVFormatIDKeyIOS: 'aac',
            AVNumberOfChannelsKeyIOS: 1,
            AVSampleRateKeyIOS: 22_050,
            AVEncoderAudioQualityKeyIOS: 0x60, // high: encoder effort, at the same bitrate
            AudioQuality: 'low',
            AudioChannels: 1,
            AudioSamplingRate: 22_050,
            AudioEncodingBitRate: 32_000,
          },
          true,
        ],
      },
    ]);
    // Nothing the library could turn into a place in the file (©xyz, loci, meta).
    const options = JSON.stringify(calls('startRecorder')[0].args);
    expect(options).not.toMatch(/loc|lat|lon|gps|geo/i);
    // The level meter, ten times a second at most (UX §6.6).
    expect(calls('setSubscriptionDuration')).toEqual([
      { method: 'setSubscriptionDuration', args: [0.1] },
    ]);
  });

  it('stop gives the file at tmpPathFor(id) exactly, its type and how long it is', async () => {
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(5_000);

    const audio = await rec.stop();

    const tmp = phone.files.tmpPathFor('m1', CaptureExtension.M4A);
    expect(audio).toEqual({
      mediaId: 'm1',
      tmpPath: tmp,
      mime: 'audio/mp4',
      durationS: 5,
    });
    expect(fs.readFileSync(tmp, 'utf8')).toBe('aac audio bytes');
  });

  it('each recording gets a new media id and its own file', async () => {
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(2_000);
    const first = await rec.stop();
    await rec.start();
    await jest.advanceTimersByTimeAsync(2_000);
    const second = await rec.stop();

    expect([first?.mediaId, second?.mediaId]).toEqual(['m1', 'm2']);
    expect(fs.existsSync(first?.tmpPath ?? '')).toBe(true);
    expect(fs.existsSync(second?.tmpPath ?? '')).toBe(true);
  });
});

describe('interruptions keep what was recorded', () => {
  it('going to the background stops and keeps what was recorded', async () => {
    const rec = recorder();
    const ended: RecordingEnd[] = [];
    rec.onEnd(cause => ended.push(cause));
    await rec.start();
    await jest.advanceTimersByTimeAsync(4_000);

    appGoes('background');
    await settle();

    expect(ended).toEqual([RecordingEnd.INTERRUPTED]);
    expect(sound.__isRecording()).toBe(false);
    expect(keepAwake.__isOn()).toBe(false);
    // The caller's own stop() gets that same recording.
    const audio = await rec.stop();
    expect(audio).toMatchObject({ mediaId: 'm1', durationS: 4 });
    expect(fs.existsSync(audio?.tmpPath ?? '')).toBe(true);
    expect(calls('stopRecorder')).toHaveLength(1);
  });

  it('a sheet over the app (inactive) does not stop it', async () => {
    const rec = recorder();
    await rec.start();
    appGoes('inactive');
    await settle();
    expect(sound.__isRecording()).toBe(true);
    await rec.stop();
  });

  it('iOS: a call that silences the recorder (its ticks stop) ends it and keeps what was heard', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const rec = recorder();
    const ended: RecordingEnd[] = [];
    rec.onEnd(cause => ended.push(cause));
    await rec.start();
    for (let ms = 100; ms <= 3_200; ms += 100) {
      await jest.advanceTimersByTimeAsync(100);
      sound.__emit({ currentPosition: ms, currentMetering: -30 });
    }

    // A full-screen call: the app is not active, the system paused the recorder, no more ticks.
    Object.defineProperty(AppState, 'currentState', {
      value: 'inactive',
      configurable: true,
      writable: true,
    });
    await jest.advanceTimersByTimeAsync(STALL_AFTER_MS + 500);
    await settle();

    expect(ended).toEqual([RecordingEnd.INTERRUPTED]);
    // What the recorder itself counted, not the time the call took.
    expect(await rec.stop()).toMatchObject({ durationS: 3 });
  });

  it('iOS: a library that never ticks is not taken for a silenced recorder: the recording runs on', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(STALL_AFTER_MS * 4);
    expect(sound.__isRecording()).toBe(true);
    expect((await rec.stop())?.durationS).toBe(10);
  });

  it('Android: ticks are not watched (a busy phone must not cut a recording short)', async () => {
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(STALL_AFTER_MS * 4);
    expect(sound.__isRecording()).toBe(true);
    expect((await rec.stop())?.durationS).toBe(10);
  });

  it('the limit of 180 s stops it and the caller gets the same result', async () => {
    const rec = recorder();
    const ended: RecordingEnd[] = [];
    rec.onEnd(cause => ended.push(cause));
    await rec.start();

    jest.advanceTimersByTime(MAX_VOICE_NOTE_SECONDS * 1_000);
    // The caller's stop(), asked while the limit's own stop is under way.
    const pending = rec.stop();
    const audio = await pending;

    expect(ended).toEqual([RecordingEnd.LIMIT]);
    expect(audio).toMatchObject({ mediaId: 'm1', durationS: 180 });
    expect(await rec.stop()).toBe(audio);
    expect(calls('stopRecorder')).toHaveLength(1);
  });

  it('an ended recording nobody collected is never lost: a new start waits until stop() hands it over', async () => {
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(3_000);
    appGoes('background');
    await settle();

    await expect(rec.start()).rejects.toMatchObject({
      problem: RecorderProblem.BUSY,
    });
    expect(calls('startRecorder')).toHaveLength(1);

    expect(await rec.stop()).toMatchObject({ mediaId: 'm1' });
    await rec.start();
    expect(calls('startRecorder')).toHaveLength(2);
    await rec.stop();
  });
});

describe('what is not kept, and what fails', () => {
  it('a recording shorter than MIN_AUDIO_MS is dropped, never saved as empty', async () => {
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(MIN_AUDIO_MS - 100);

    expect(await rec.stop()).toBeNull();
    expect(rec.lastDrop()).toBe(RecordingDrop.TOO_SHORT);
    expect(
      fs.existsSync(phone.files.tmpPathFor('m1', CaptureExtension.M4A)),
    ).toBe(false);
  });

  it.each([
    ['an empty file', ''],
    ['no file at all', null],
  ])('a recording that left %s is dropped and said so', async (_, leaves) => {
    sound.__leaves(leaves);
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(5_000);

    expect(await rec.stop()).toBeNull();
    expect(rec.lastDrop()).toBe(RecordingDrop.EMPTY);
    expect(
      fs.existsSync(phone.files.tmpPathFor('m1', CaptureExtension.M4A)),
    ).toBe(false);
  });

  it('a stop the library refuses still keeps a file that holds what was said', async () => {
    sound.__failStop(new Error('stop failed.'));
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(6_000);

    expect(await rec.stop()).toMatchObject({ mediaId: 'm1', durationS: 6 });
    expect(keepAwake.__isOn()).toBe(false);
  });

  it('a denied microphone reports DENIED', async () => {
    camera.__setPermission('microphone', 'denied', 'denied');
    const rec = recorder();

    const failure = await rec.start().catch((err: unknown) => err);

    expect(failure).toBeInstanceOf(RecorderError);
    expect((failure as RecorderError).problem).toBe(RecorderProblem.DENIED);
    expect(calls('startRecorder')).toEqual([]);
    expect(keepAwake.__calls()).toEqual([]);
    expect(await rec.stop()).toBeNull();
  });

  it('iOS refusing inside the library (asked there too) is DENIED as well', async () => {
    sound.__failStart(
      new Error(
        'Recording permission denied. Please enable microphone access in Settings.',
      ),
    );
    await expect(recorder().start()).rejects.toMatchObject({
      problem: RecorderProblem.DENIED,
    });
  });

  it('a microphone that will not open is FAILED: nothing held on, no file left', async () => {
    sound.__failStart(new Error('Failed to start recording after 3 attempts.'));
    const rec = recorder();

    await expect(rec.start()).rejects.toMatchObject({
      problem: RecorderProblem.FAILED,
    });
    expect(keepAwake.__calls()).toEqual([]);
    expect(calls('removeRecordBackListener')).toHaveLength(1);
    expect(appStateHandlers).toEqual([]);
    // A later tap tries again.
    sound.__failStart(null);
    await rec.start();
    expect(calls('startRecorder')).toHaveLength(2);
    await rec.stop();
  });

  it('a phone without room says so before anyone speaks', async () => {
    const rec = recorder({ freeBytes: async () => AUDIO_NEEDS_BYTES - 1 });

    await expect(rec.start()).rejects.toMatchObject({
      problem: RecorderProblem.NO_SPACE,
    });
    expect(calls('startRecorder')).toEqual([]);
  });

  it('a phone that cannot tell its free space records anyway', async () => {
    const rec = recorder({ freeBytes: async () => null });
    await rec.start();
    expect(calls('startRecorder')).toHaveLength(1);
    await rec.stop();
  });
});

describe('taps and the screen', () => {
  it('a second start is ignored; stop is idempotent', async () => {
    const rec = recorder();
    await Promise.all([rec.start(), rec.start()]);
    await rec.start();
    await jest.advanceTimersByTimeAsync(2_000);

    const [a, b] = await Promise.all([rec.stop(), rec.stop()]);

    expect(calls('startRecorder')).toHaveLength(1);
    expect(calls('stopRecorder')).toHaveLength(1);
    expect(a).toBe(b);
    expect(await rec.stop()).toBe(a);
  });

  it('a stop while the microphone is still opening waits for it, then stops it', async () => {
    let allow: (value: boolean) => void = () => undefined;
    const rec = recorder({
      mayRecord: () =>
        new Promise<boolean>(resolve => {
          allow = resolve;
        }),
    });
    const starting = rec.start();
    const stopping = rec.stop();
    allow(true);
    await starting;

    expect(await stopping).toBeNull(); // nothing said yet
    expect(calls('stopRecorder')).toHaveLength(1);
    expect(sound.__isRecording()).toBe(false);
    expect(keepAwake.__isOn()).toBe(false);
  });

  it('the screen stays on only while recording', async () => {
    const rec = recorder();
    expect(keepAwake.__isOn()).toBe(false);
    await rec.start();
    expect(keepAwake.__isOn()).toBe(true);
    await jest.advanceTimersByTimeAsync(2_000);
    await rec.stop();
    expect(keepAwake.__calls()).toEqual(['activate', 'deactivate']);
  });

  it('vibrates as the web: a long buzz at start, two short ones at stop (Android counts a wait first)', async () => {
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(2_000);
    await rec.stop();

    expect(jest.mocked(Vibration.vibrate).mock.calls).toEqual([
      [100],
      [[0, 80, 60, 80]],
    ]);
  });

  it('iOS vibrates with its own fixed buzz: the pattern is only the pause between the two', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(2_000);
    for (let ms = 100; ms <= 2_000; ms += 100) {
      sound.__emit({ currentPosition: ms });
    }
    await rec.stop();

    expect(jest.mocked(Vibration.vibrate).mock.calls).toEqual([
      [100],
      [[0, 60]],
    ]);
  });

  it('the level meter follows the library, from silence to full scale; a listener can leave', async () => {
    const rec = recorder();
    const levels: number[] = [];
    const leave = rec.onLevel(level => levels.push(level));
    await rec.start();

    sound.__emit({ currentPosition: 100, currentMetering: -160 });
    sound.__emit({ currentPosition: 200, currentMetering: -20 });
    sound.__emit({ currentPosition: 300, currentMetering: 0 });
    leave();
    sound.__emit({ currentPosition: 400, currentMetering: 0 });

    expect(levels).toEqual([0, 0.25, 1]);
    await rec.stop();
  });

  it('a level listener that throws never breaks the recording', async () => {
    const rec = recorder();
    rec.onLevel(() => {
      throw new Error('a broken meter');
    });
    await rec.start();
    sound.__emit({ currentPosition: 100, currentMetering: -10 });
    await jest.advanceTimersByTimeAsync(2_000);
    expect((await rec.stop())?.durationS).toBe(2);
  });

  it('abandon (the screen going away) stops a recording and hands it back once', async () => {
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(3_000);

    const audio = await rec.abandon();

    expect(audio).toMatchObject({ mediaId: 'm1', durationS: 3 });
    expect(sound.__isRecording()).toBe(false);
    expect(keepAwake.__isOn()).toBe(false);
    // Already handed over: nothing to hand twice.
    expect(await rec.abandon()).toBeNull();
  });

  it('abandon hands back an ended recording nobody collected, and nothing the screen already took', async () => {
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(3_000);
    appGoes('background');
    await settle();
    expect(await rec.abandon()).toMatchObject({ mediaId: 'm1' });

    await rec.start();
    await jest.advanceTimersByTimeAsync(3_000);
    await rec.stop();
    expect(await rec.abandon()).toBeNull();
  });
});

describe('a tap the recorder cannot honour is told, never a silent start', () => {
  it('AUDIO tapped while the last recording is still being saved is refused as BUSY; the next stop is not the old recording', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const rec = recorder({
      files: {
        ...phone.files,
        // A slow size probe after the library stopped (up to 10 s).
        sizeOfUri: async uri => {
          await gate;
          return phone.files.sizeOfUri(uri);
        },
      },
    });
    await rec.start();
    await jest.advanceTimersByTimeAsync(5_000);
    const first = rec.stop();

    const refused = await rec.start().catch((err: unknown) => err);

    expect(refused).toBeInstanceOf(RecorderError);
    expect((refused as RecorderError).problem).toBe(RecorderProblem.BUSY);
    expect(calls('startRecorder')).toHaveLength(1);
    release();
    expect(await first).toMatchObject({ mediaId: 'm1' });

    // Once saved, the next tap records a new one, and its stop gives that one.
    await rec.start();
    await jest.advanceTimersByTimeAsync(3_000);
    expect(await rec.stop()).toMatchObject({ mediaId: 'm2', durationS: 3 });
  });

  it('a tap while recording is the same recording (nothing to lose): the next stop gives it all', async () => {
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(2_000);
    await rec.start();
    await jest.advanceTimersByTimeAsync(2_000);
    expect(await rec.stop()).toMatchObject({ mediaId: 'm1', durationS: 4 });
    expect(calls('startRecorder')).toHaveLength(1);
  });
});

describe('a native call that never answers ends at its deadline', () => {
  it('a stop the phone never answers: the screen lets go, the recorder is free again, and what was recorded is kept', async () => {
    sound.__hangStop(true);
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(5_000);

    const stopping = rec.stop();
    await jest.advanceTimersByTimeAsync(STOP_DEADLINE_MS);
    // The screen and the meter are let go at once; the recorder stays busy.
    expect(keepAwake.__isOn()).toBe(false);
    expect(calls('removeRecordBackListener')).toHaveLength(1);
    await expect(rec.start()).rejects.toMatchObject({
      problem: RecorderProblem.BUSY,
    });
    await jest.advanceTimersByTimeAsync(LATE_ANSWER_BOUND_MS);
    const audio = await stopping;

    // Handed over marked unsettled: the keeper attaches it only once its size holds.
    expect(audio).toMatchObject({
      mediaId: 'm1',
      durationS: 5,
      unsettled: true,
    });
    expect(fs.existsSync(audio?.tmpPath ?? '')).toBe(true);
    // Free again, on a fresh Sound: the stuck one is left behind.
    sound.__hangStop(false);
    await rec.start();
    expect(calls('startRecorder')).toHaveLength(2);
    expect(sound.__created()).toBe(2);
    await rec.stop();
  });

  it('a stop that never answers deletes nothing, even before any byte is on disk: the file may still be finishing', async () => {
    sound.__hangStop(true);
    sound.__leaves(null);
    const discarded: string[] = [];
    const rec = recorder({
      files: {
        ...phone.files,
        discardTemp: async file => {
          discarded.push(file);
        },
      },
    });
    await rec.start();
    await jest.advanceTimersByTimeAsync(4_000);

    const stopping = rec.stop();
    await jest.advanceTimersByTimeAsync(
      STOP_DEADLINE_MS + LATE_ANSWER_BOUND_MS,
    );

    // Kept for the keeper to read again (it holds an unsettled file pending).
    expect(await stopping).toMatchObject({
      mediaId: 'm1',
      durationS: 4,
      unsettled: true,
    });
    expect(discarded).toEqual([]);
  });

  it('a stop that answers after its deadline: busy until the file is finished, then the whole file is handed over and kept readable', async () => {
    sound.__stopLate(true);
    const rec = recorder();
    await rec.start();
    await jest.advanceTimersByTimeAsync(6_000);
    let handedOver = false;
    const stopping = rec.stop().then(audio => {
      handedOver = true;
      return audio;
    });

    await jest.advanceTimersByTimeAsync(STOP_DEADLINE_MS);

    // Not handed over while the native stop may still be writing (MPEG-4 writes its index last).
    expect(handedOver).toBe(false);
    expect(keepAwake.__isOn()).toBe(false);
    await expect(rec.start()).rejects.toMatchObject({
      problem: RecorderProblem.BUSY,
    });

    sound.__finishStop('+moov');
    const audio = await stopping;
    expect(audio).toEqual({
      mediaId: 'm1',
      tmpPath: phone.files.tmpPathFor('m1', CaptureExtension.M4A),
      mime: 'audio/mp4',
      durationS: 6,
    });
    const kept = await createCaptureKeeper({
      open: () => ({ store: phone.unbound, files: phone.files }),
      afterCapture: async () => undefined,
      freeBytes: async () => null,
    }).keep(
      { kind: MediaKind.AUDIO, ...(audio as RecordedAudioFile) },
      {
        ownerId: OWNER,
        projectId: 'p1',
        location: null,
        startedAt: new Date(Date.now()),
      },
    );
    expect(kept.status).toBe(KeepStatus.KEPT);
    const blob = await phone.as(OWNER).readBlob('m1');
    expect(blob).not.toBeNull();
    expect(
      fs.readFileSync(blob?.uri.replace('file://', '') ?? '', 'utf8'),
    ).toBe('aac audio bytes+moov');
  });

  it('a short recording whose stop answers late is dropped as too short, and nothing is deleted', async () => {
    sound.__stopLate(true);
    const discarded: string[] = [];
    const rec = recorder({
      files: {
        ...phone.files,
        discardTemp: async file => {
          discarded.push(file);
        },
      },
    });
    await rec.start();
    await jest.advanceTimersByTimeAsync(500);
    const stopping = rec.stop();
    await jest.advanceTimersByTimeAsync(STOP_DEADLINE_MS);
    sound.__finishStop();

    expect(await stopping).toBeNull();
    expect(rec.lastDrop()).toBe(RecordingDrop.TOO_SHORT);
    expect(discarded).toEqual([]);
  });

  it('a start the phone never answers fails at its deadline as FAILED: the screen never held on, nothing deleted, the microphone told to stop — also when it answers late', async () => {
    sound.__hangStart(true);
    const discarded: string[] = [];
    const rec = recorder({
      files: {
        ...phone.files,
        discardTemp: async file => {
          discarded.push(file);
        },
      },
    });

    const starting = rec.start().catch((err: unknown) => err);
    await jest.advanceTimersByTimeAsync(START_DEADLINE_MS);
    const failure = await starting;

    expect((failure as RecorderError).problem).toBe(RecorderProblem.FAILED);
    expect(keepAwake.__calls()).toEqual([]);
    expect(discarded).toEqual([]);
    expect(calls('stopRecorder')).toHaveLength(1);
    // Until the stuck start answers, a new tap is BUSY: the abandoned Sound
    // finishing late (iOS deactivates the shared audio session) must not stop it.
    await expect(rec.start()).rejects.toMatchObject({
      problem: RecorderProblem.BUSY,
    });
    // The stuck start finishes late: the microphone is stopped again, not left on.
    sound.__releaseStart();
    await settle();
    expect(calls('stopRecorder')).toHaveLength(2);
    expect(sound.__isRecording()).toBe(false);

    // The next tap gets a fresh Sound and records.
    sound.__hangStart(false);
    await rec.start();
    expect(sound.__created()).toBe(2);
    await jest.advanceTimersByTimeAsync(2_000);
    expect(await rec.stop()).toMatchObject({ mediaId: 'm2' });
  });
});

describe('a late answer from an abandoned Sound never touches the next recording', () => {
  it('a tick from the Sound left behind after a stuck start is ignored by the recording that followed', async () => {
    /** Two native recorders; the first one's start is stuck until released. */
    const added: Array<(meta: { currentPosition: number }) => void> = [];
    let releaseFirst: () => void = () => undefined;
    let made = 0;
    const fake = () => {
      made += 1;
      const stuck = made === 1;
      return {
        setSubscriptionDuration: () => undefined,
        // Kept even after removal: a library that ticks late into an old callback.
        addRecordBackListener: (
          cb: (meta: { currentPosition: number }) => void,
        ) => {
          added.push(cb);
        },
        removeRecordBackListener: () => undefined,
        startRecorder: (uri: string) =>
          stuck
            ? new Promise<string>(resolve => {
                releaseFirst = () => resolve(uri);
              })
            : Promise.resolve(uri),
        stopRecorder: async () => {
          const at = phone.files.tmpPathFor(`m${made}`, CaptureExtension.M4A);
          fs.mkdirSync(path.dirname(at), { recursive: true });
          fs.writeFileSync(at, 'aac');
          return at;
        },
      };
    };
    const rec = recorder({
      sound: fake as unknown as RecorderDeps['sound'],
    });
    const first = rec.start().catch((err: unknown) => err);
    await jest.advanceTimersByTimeAsync(START_DEADLINE_MS);
    expect((await first) as RecorderError).toMatchObject({
      problem: RecorderProblem.FAILED,
    });
    releaseFirst();
    await settle();

    await rec.start();
    await jest.advanceTimersByTimeAsync(2_000);
    // The abandoned Sound's callback fires late, with its own idea of time.
    added[0]({ currentPosition: 99_000 });

    expect(await rec.stop()).toMatchObject({ mediaId: 'm2', durationS: 2 });
  });
});

describe('iOS: a pause in the ticks is not taken for a call while the app is on screen', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'ios');
  });

  async function ticksFor(rec: unknown, fromMs: number, ms: number) {
    for (let at = fromMs + 100; at <= fromMs + ms; at += 100) {
      await jest.advanceTimersByTimeAsync(100);
      sound.__emit({ currentPosition: at, currentMetering: -30 });
    }
  }

  it('a scroll and fling of 5 s (the main run loop pauses the library’s timer) does not end a healthy recording', async () => {
    const rec = recorder();
    const ended: RecordingEnd[] = [];
    rec.onEnd(cause => ended.push(cause));
    await rec.start();
    await ticksFor(rec, 0, 2_000);

    // The person drags and flings the screen: no tick for 5 s, the app still active.
    await jest.advanceTimersByTimeAsync(5_000);
    expect(ended).toEqual([]);
    await ticksFor(rec, 7_000, 3_000);

    expect(sound.__isRecording()).toBe(true);
    expect(await rec.stop()).toMatchObject({ durationS: 10 });
  });

  it('on screen, ticks gone longer than the long bound end it, and keep what the recorder counted', async () => {
    const rec = recorder();
    const ended: RecordingEnd[] = [];
    rec.onEnd(cause => ended.push(cause));
    await rec.start();
    await ticksFor(rec, 0, 3_000);

    await jest.advanceTimersByTimeAsync(STALL_WHILE_ACTIVE_MS + 500);
    await settle();

    expect(ended).toEqual([RecordingEnd.INTERRUPTED]);
    expect(await rec.stop()).toMatchObject({ durationS: 3 });
  });

  it('the bounds: short only when the app is not on screen, long enough for a scroll otherwise', () => {
    expect(STALL_AFTER_MS).toBe(2_500);
    expect(STALL_WHILE_ACTIVE_MS).toBe(8_000);
  });
});

describe('levelOf', () => {
  it('turns the metering (dB, -160 to 0) into 0..1, stretched as the web stretches speech', () => {
    expect(levelOf(-160)).toBe(0);
    expect(levelOf(Number.NaN)).toBe(0);
    expect(levelOf(-20)).toBeCloseTo(0.25);
    expect(levelOf(-6)).toBe(1);
    expect(levelOf(3)).toBe(1);
  });
});

describe('from the microphone to the outbox', () => {
  it('a recording goes into the report of the person fixed at the tap, from the file the recorder wrote', async () => {
    // The keeper reads no session at all: the owner is only what the context
    // carries, fixed when AUDIO was tapped (T2.10 builds it then). This checks
    // the whole road from the microphone to that person's report.
    const rec = recorder();
    const keeper = createCaptureKeeper({
      open: () => ({ store: phone.unbound, files: phone.files }),
      afterCapture: async () => undefined,
      freeBytes: async () => null,
    });

    // The tap: who and when are fixed now.
    const context = {
      ownerId: OWNER,
      projectId: 'p1',
      location: null,
      startedAt: new Date(Date.now()),
    };
    await rec.start();
    await jest.advanceTimersByTimeAsync(3_000);
    const audio = await rec.stop();
    if (!audio) throw new Error('nothing recorded');

    const kept = await keeper.keep(
      { kind: MediaKind.AUDIO, ...audio },
      context,
    );

    expect(kept.status).toBe(KeepStatus.KEPT);
    const [report] = await phone.as(OWNER).list();
    expect(report.ownerId).toBe(OWNER);
    expect(report.media).toEqual([
      {
        id: 'm1',
        kind: MediaKind.AUDIO,
        mime: 'audio/mp4',
        uploaded: false,
        location: null,
        durationS: 3,
      },
    ]);
    expect((await phone.as(OWNER).readBlob('m1'))?.mime).toBe('audio/mp4');
    expect(fs.existsSync(audio.tmpPath)).toBe(false);
  });
});
