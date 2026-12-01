/**
 * How the AUDIO button takes taps. Pure: `RecordButton` reads the clock and
 * asks here.
 *
 * Gloves tap twice. The second tap of a double tap lands a fraction of a second
 * after the first, while the recording has just started: taken as "stop", it
 * would leave the resident talking to a recorder that is off.
 */

/** For this long after the recording starts, a tap on the button does nothing. */
export const STOP_GUARD_MS = 1500

/**
 * For this long after a recording stops, a tap does not start another: it is
 * the second tap of a double tap on "stop", or a tap on a screen still moving.
 */
export const START_GUARD_MS = 1000

/**
 * Something that replaces the screen just tapped — the confirmation after
 * ENVIAR — takes no taps for this long: the second tap of a double tap would
 * land on whatever is there now.
 */
export const SCREEN_SETTLE_MS = 1000

/** Shorter than this, a recording holds nothing anyone said: it is dropped, not saved. */
export const MIN_AUDIO_MS = 1000

/** Felt through a glove: a long buzz when it starts, two short ones when it stops. */
export const VIBRATE_START_MS = 100
export const VIBRATE_STOP_PATTERN: readonly number[] = [80, 60, 80]

/** Whether a tap at `nowMs` stops a recording that started at `recordingSinceMs`. */
export function acceptsStopTap(recordingSinceMs: number, nowMs: number): boolean {
  return nowMs - recordingSinceMs >= STOP_GUARD_MS
}

/** Whether a tap at `nowMs` starts a recording; `stoppedAtMs` is when the last one stopped. */
export function acceptsStartTap(stoppedAtMs: number | null, nowMs: number): boolean {
  return stoppedAtMs === null || nowMs - stoppedAtMs >= START_GUARD_MS
}

/** Whether a recording this long is worth keeping. */
export function keepsAudio(durationMs: number): boolean {
  return durationMs >= MIN_AUDIO_MS
}
