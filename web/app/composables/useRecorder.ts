/**
 * Records one voice note from the microphone, with a level meter for the
 * screen. Client-only: call `start` and `stop` from handlers.
 *
 * `start` must run inside the person's tap: iPhone Safari only lets the
 * AudioContext sound its meter when it is created or resumed from a gesture.
 */
import { normalizeError } from '~/core/errors'
import {
  firstAudioMime,
  MAX_VOICE_NOTE_SECONDS,
  mediaExtension,
  MicrophoneProblem,
  microphoneProblemOf,
} from '~/features/reports/media'
import { VIBRATE_START_MS, VIBRATE_STOP_PATTERN } from '~/features/reports/recording'
import { MediaKind } from '~/features/reports/types'
import { UsageEvent } from '~/features/usage/events'

export interface RecordedAudio {
  blob: Blob
  mime: string
  durationS: number
}

/** Speech needs little: 24 kbps keeps three minutes around half a megabyte. */
const AUDIO_BITS_PER_SECOND = 24_000
/** Filter the noise of a work site and even out how close the phone is held. */
const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
}
const METER_FFT_SIZE = 256
/** Speech sits well below full scale; stretch it so the meter moves. */
const LEVEL_GAIN = 2.5

export function useRecorder() {
  const isRecording = ref(false)
  const seconds = ref(0)
  const level = ref(0)
  const { track } = useUsage()

  let stream: MediaStream | null = null
  let recorder: MediaRecorder | null = null
  let audioContext: AudioContext | null = null
  let meterFrame = 0
  let timer: ReturnType<typeof setInterval> | undefined
  let startedAt = 0
  let chunks: Blob[] = []
  let finished: ((audio: RecordedAudio | null) => void) | null = null
  /** The result of a stop already under way, so the auto-stop at the limit is not lost. */
  let ending: Promise<RecordedAudio | null> | null = null

  /** Created and resumed synchronously inside the tap, before any await: Safari insists on it. */
  function openAudioContext() {
    try {
      audioContext = new window.AudioContext()
      void audioContext.resume().catch(() => undefined)
    } catch {
      audioContext = null
    }
  }

  function startMeter(source: MediaStream) {
    if (!audioContext) return
    const analyser = audioContext.createAnalyser()
    analyser.fftSize = METER_FFT_SIZE
    audioContext.createMediaStreamSource(source).connect(analyser)

    const samples = new Uint8Array(analyser.fftSize)
    const tick = () => {
      analyser.getByteTimeDomainData(samples)
      let peak = 0
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128) / 128)
      level.value = Math.min(1, peak * LEVEL_GAIN)
      meterFrame = requestAnimationFrame(tick)
    }
    tick()
  }

  /** Releases the microphone, or the phone keeps showing it as in use. */
  function release() {
    clearInterval(timer)
    cancelAnimationFrame(meterFrame)
    stream?.getTracks().forEach((track) => track.stop())
    stream = null
    void audioContext?.close().catch(() => undefined)
    audioContext = null
    recorder = null
    isRecording.value = false
    level.value = 0
  }

  async function start(): Promise<void> {
    if (isRecording.value) return
    openAudioContext()
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS })
      chunks = []
      ending = null
      recorder = new MediaRecorder(stream, { audioBitsPerSecond: AUDIO_BITS_PER_SECOND })
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data)
      }
      recorder.onstop = () => {
        // The audio's own type first: Firefox empties the recorder's once it stops.
        const mime = firstAudioMime([chunks[0]?.type, recorder?.mimeType])
        const durationS = Math.round((Date.now() - startedAt) / 1000)
        const usable = chunks.length > 0 && mediaExtension(MediaKind.AUDIO, mime) !== null
        const audio = usable ? { blob: new Blob(chunks, { type: mime }), mime, durationS } : null
        release()
        // Nobody asked to stop — a call took the microphone, the phone cut it:
        // keep what was recorded for the caller's `stop()` instead of losing it.
        if (finished) finished(audio)
        else ending = Promise.resolve(audio)
        finished = null
      }

      try {
        startMeter(stream)
      } catch {
        // The meter is cosmetic: recording goes on without it.
        level.value = 0
      }
      recorder.start()
      startedAt = Date.now()
      seconds.value = 0
      isRecording.value = true
      navigator.vibrate?.(VIBRATE_START_MS)
      timer = setInterval(() => {
        seconds.value += 1
        // The limit ends it; the caller's own `stop()` then returns this same result.
        if (seconds.value >= MAX_VOICE_NOTE_SECONDS) void stop()
      }, 1000)
    } catch (err) {
      release()
      if (microphoneProblemOf(err) === MicrophoneProblem.DENIED) track(UsageEvent.MIC_DENIED, {})
      throw normalizeError(err)
    }
  }

  /** Ends the recording; null when the phone produced nothing usable. */
  function stop(): Promise<RecordedAudio | null> {
    if (ending) return ending
    const active = recorder
    if (!active || active.state !== 'recording') return Promise.resolve(null)
    ending = new Promise((resolve) => {
      finished = resolve
      navigator.vibrate?.([...VIBRATE_STOP_PATTERN])
      active.stop()
    })
    return ending
  }

  onScopeDispose(() => {
    if (recorder?.state === 'recording') {
      // Nobody is waiting for it any more: drop the result and free the microphone.
      recorder.onstop = null
      recorder.stop()
    }
    release()
  })

  return { isRecording, seconds, level, start, stop }
}
