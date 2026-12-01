/**
 * Face-metered auto-exposure.
 *
 * Front cameras meter auto-exposure over the WHOLE frame. With a bright
 * background (window, sky, backlight) that metering pulls the face dark — worst
 * on darker skin, exactly the field case reported. We measure luma over the
 * center region (where the capture UI's oval guide holds the face) and bias the
 * camera's `exposure` to bring that region to a target brightness. This recovers
 * real sensor signal *before* CLAHE / alignment / embedding ever see the pixels;
 * CLAHE only stretches contrast — it cannot un-clip a crushed-black face.
 *
 * vision-camera's `exposure` prop is an EV BIAS on top of (not a replacement
 * for) hardware auto-exposure, ranged device.minExposure..device.maxExposure
 * with 0 neutral. Units are EV on both platforms.
 */

export interface ExposureBounds {
  min: number;
  max: number;
}

// Target mean luma (0..255) for the face region. ~150 lifts darker skin further
// off the noise floor; lighter skin is protected by the deadband + EV ceiling.
export const EXPOSURE_TARGET_LUMA = 150;

// Errors smaller than this (luma units) don't move exposure — kills the 2 Hz
// pump/flicker the loop would otherwise produce around the target.
const DEADBAND = 16;

// Luma-error (normalized to /255) → fraction-of-range gain, before clamps.
const GAIN = 1.1;

// Largest fraction of the device EV range to move per update.
const MAX_STEP_FRACTION = 0.12;

// Hard EV ceilings so wide-range devices (iOS reports ±8) neither jump nor pump.
const ABS_MAX_STEP_EV = 0.6; // per-update move cap
const EV_FLOOR = -2.0; // never darken the face more than this
const EV_CEIL = 4.0; // never brighten past this (noise/blowout guard)

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Intersect the device's reported EV range with our sane operating window so a
 * device that exposes a huge range can't be driven to extreme, noisy biases.
 */
export function effectiveBounds(b: ExposureBounds): ExposureBounds {
  return { min: Math.max(b.min, EV_FLOOR), max: Math.min(b.max, EV_CEIL) };
}

/** Center region (fractions of W/H) covering the face under the oval guide. */
export const FACE_REGION = { x0: 0.3, y0: 0.22, x1: 0.7, y1: 0.64 } as const;

/**
 * Mean Rec.601 luma of a sub-rectangle of an RGBA buffer, the rect given as
 * fractions (0..1) of width/height. Subsamples to ~32×32 taps so it stays cheap
 * inside the 500 ms loop. Returns -1 for an empty/invalid rect.
 */
export function regionLuma(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  fx0: number,
  fy0: number,
  fx1: number,
  fy1: number,
): number {
  const x0 = clamp(Math.floor(fx0 * width), 0, width);
  const y0 = clamp(Math.floor(fy0 * height), 0, height);
  const x1 = clamp(Math.ceil(fx1 * width), 0, width);
  const y1 = clamp(Math.ceil(fy1 * height), 0, height);
  if (x1 <= x0 || y1 <= y0) return -1;
  const stepX = Math.max(1, Math.floor((x1 - x0) / 32));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 32));
  let sum = 0;
  let n = 0;
  for (let y = y0; y < y1; y += stepY) {
    for (let x = x0; x < x1; x += stepX) {
      const i = (y * width + x) * 4;
      sum += 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      n++;
    }
  }
  return n ? sum / n : -1;
}

/**
 * Next exposure-bias value from the current bias and the measured region luma.
 * Proportional controller with deadband + per-update clamp; no-ops when the
 * device reports no usable EV range or the luma read was invalid.
 */
export function nextExposure(
  current: number,
  regionLumaValue: number,
  bounds: ExposureBounds,
): number {
  const b = effectiveBounds(bounds);
  const range = b.max - b.min;
  if (!(range > 0) || regionLumaValue < 0) return current;
  const err = EXPOSURE_TARGET_LUMA - regionLumaValue; // + → too dark → brighten
  if (Math.abs(err) < DEADBAND) return current;
  let stepEv = (err / 255) * GAIN * range;
  stepEv = clamp(stepEv, -range * MAX_STEP_FRACTION, range * MAX_STEP_FRACTION);
  stepEv = clamp(stepEv, -ABS_MAX_STEP_EV, ABS_MAX_STEP_EV);
  return clamp(current + stepEv, b.min, b.max);
}

/**
 * Static positive bias for one-shot capture (enrollment / login) where there is
 * no preview loop to meter against: nudge brighter so a backlit face doesn't
 * enroll/verify dark. Fraction of the device's positive EV headroom, capped to
 * the sane window so it never overexposes a normal frontal scene.
 */
export function staticBrightenBias(bounds: ExposureBounds, fraction = 0.4): number {
  const b = effectiveBounds(bounds);
  if (!(b.max > 0)) return 0;
  return clamp(b.max * fraction, 0, b.max);
}
