// react-native-nitro-sound in Jest: one Sound per `createSound()`, over the
// part the recorder uses — `startRecorder`, `stopRecorder`, the level
// listener and its interval — with the ways a phone fails, set by the test:
//
// - `__failStart(error)`: `startRecorder` rejects (the microphone refused, or
//   busy with a call; iOS rejects a denied permission this way);
// - `__failStop(error)`: `stopRecorder` rejects (Android's MediaRecorder
//   throws on a stop right after start, with nothing recorded);
// - `__leaves(content | null)`: what the recording leaves on disk when it
//   stops — the bytes, '' for an empty file, or null for no file at all;
// - `__emit(meta)`: the library's timer tick (position in ms, metering in dB);
// - `__hangStart(true)` / `__hangStop(true)`: a native call that never answers
//   (`__releaseStart()` lets a held start finish late);
// - `__stopLate(true)`: the stop writes part of the file, blocks (an encoder
//   flush), and `__finishStop(tail)` later appends the rest — the MPEG-4
//   index (`moov`) goes last — through the descriptor it kept open, so the
//   bytes land in the file even after it was moved (as on a phone).
//
// Like the native code, the file goes exactly where `startRecorder` was told:
// written with Node's fs, so a test can look at it. Plain functions, not
// `jest.fn` (see the react-native-fs mock): another suite's `resetAllMocks`
// must not turn them into silent `undefined`s.
const fs = require('fs');
const path = require('path');

const DEFAULT_CONTENT = 'aac audio bytes';

let startFailure = null;
let stopFailure = null;
let leaves = DEFAULT_CONTENT;
let calls = [];
let listener = null;
let recordingAt = null;
let hangStart = false;
let hangStop = false;
let releaseStart = null;
let created = 0;
let stopLate = false;
let finishStop = null;

function reset() {
  startFailure = null;
  stopFailure = null;
  leaves = DEFAULT_CONTENT;
  calls = [];
  listener = null;
  recordingAt = null;
  hangStart = false;
  hangStop = false;
  releaseStart = null;
  created = 0;
  stopLate = false;
  finishStop = null;
}

function createSound() {
  created += 1;
  return {
    async startRecorder(uri, audioSets, meteringEnabled) {
      calls.push({
        method: 'startRecorder',
        args: [uri, audioSets, meteringEnabled],
      });
      if (startFailure) throw startFailure;
      if (hangStart) {
        // The native start that does not answer; `__releaseStart()` lets it
        // finish late, as a stuck encoder sometimes does.
        await new Promise(resolve => {
          releaseStart = resolve;
        });
      }
      recordingAt = uri;
      return `file://${uri}`;
    },
    async stopRecorder() {
      calls.push({ method: 'stopRecorder', args: [] });
      const at = recordingAt;
      recordingAt = null;
      if (at && leaves !== null) {
        fs.mkdirSync(path.dirname(at), { recursive: true });
        fs.writeFileSync(at, leaves);
      }
      // A native stop that never answers (MediaRecorder.stop() blocking):
      // what was written so far is on disk.
      if (hangStop) return new Promise(() => undefined);
      if (stopLate && at) {
        const fd = fs.openSync(at, 'a');
        return new Promise(resolve => {
          finishStop = tail => {
            fs.writeSync(fd, tail);
            fs.closeSync(fd);
            finishStop = null;
            resolve(`file://${at}`);
          };
        });
      }
      if (stopFailure) throw stopFailure;
      if (!at) throw new Error('Recorder not started or path is unavailable.');
      return `file://${at}`;
    },
    setSubscriptionDuration(sec) {
      calls.push({ method: 'setSubscriptionDuration', args: [sec] });
    },
    addRecordBackListener(callback) {
      calls.push({ method: 'addRecordBackListener', args: [] });
      listener = callback;
    },
    removeRecordBackListener() {
      calls.push({ method: 'removeRecordBackListener', args: [] });
      listener = null;
    },
  };
}

module.exports = {
  createSound,
  // The enums the recorder names, with the library's values (src/specs/Sound.nitro.ts).
  AudioSourceAndroidType: {
    DEFAULT: 0,
    MIC: 1,
    VOICE_RECOGNITION: 6,
    VOICE_COMMUNICATION: 7,
  },
  OutputFormatAndroidType: { DEFAULT: 0, THREE_GPP: 1, MPEG_4: 2 },
  AudioEncoderAndroidType: { DEFAULT: 0, AMR_NB: 1, AMR_WB: 2, AAC: 3 },
  AVEncoderAudioQualityIOSType: {
    min: 0,
    low: 0x20,
    medium: 0x40,
    high: 0x60,
    max: 0x7f,
  },
  __failStart(error) {
    startFailure = error;
  },
  __failStop(error) {
    stopFailure = error;
  },
  __leaves(content) {
    leaves = content;
  },
  __hangStart(value) {
    hangStart = value;
  },
  __releaseStart() {
    if (releaseStart) releaseStart();
  },
  __hangStop(value) {
    hangStop = value;
  },
  __stopLate(value) {
    stopLate = value;
  },
  /** The late stop finishes: `tail` is appended to the file it was writing, wherever it is now. */
  __finishStop(tail = '+moov') {
    if (finishStop) finishStop(tail);
  },
  /** How many Sound objects were made: a fresh one after a call that never answered. */
  __created: () => created,
  /** One tick of the library's timer, as the native side sends it. */
  __emit(meta) {
    if (listener) listener({ isRecording: true, ...meta });
  },
  __isRecording: () => recordingAt !== null,
  __calls: () => calls,
  __reset: reset,
};
