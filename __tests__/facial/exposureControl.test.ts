import {
  regionLuma,
  nextExposure,
  staticBrightenBias,
  effectiveBounds,
  EXPOSURE_TARGET_LUMA,
  FACE_REGION,
} from '../../src/facial/utils/exposureControl';

// Build a width×height RGBA buffer filled with a uniform gray value `v`.
function grayRGBA(width: number, height: number, v: number): Uint8Array {
  const buf = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    buf[i * 4] = v;
    buf[i * 4 + 1] = v;
    buf[i * 4 + 2] = v;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

describe('regionLuma', () => {
  it('returns the uniform gray level of the region', () => {
    const buf = grayRGBA(100, 100, 120);
    const l = regionLuma(buf, 100, 100, 0, 0, 1, 1);
    expect(Math.round(l)).toBe(120);
  });

  it('returns -1 for an empty/invalid rect', () => {
    const buf = grayRGBA(100, 100, 120);
    expect(regionLuma(buf, 100, 100, 0.5, 0.5, 0.5, 0.5)).toBe(-1);
  });

  it('measures only the requested sub-rectangle', () => {
    // Left half dark (0), right half bright (200).
    const w = 100, h = 10;
    const buf = grayRGBA(w, h, 0);
    for (let y = 0; y < h; y++) {
      for (let x = 50; x < w; x++) {
        const i = (y * w + x) * 4;
        buf[i] = buf[i + 1] = buf[i + 2] = 200;
      }
    }
    expect(Math.round(regionLuma(buf, w, h, 0, 0, 0.5, 1))).toBe(0);
    expect(Math.round(regionLuma(buf, w, h, 0.5, 0, 1, 1))).toBe(200);
  });
});

describe('nextExposure', () => {
  const bounds = { min: -8, max: 8 }; // iOS-like wide range

  it('raises exposure when the face reads dark', () => {
    const next = nextExposure(0, 40, bounds);
    expect(next).toBeGreaterThan(0);
  });

  it('lowers exposure when the face is blown out', () => {
    const next = nextExposure(0, 250, bounds);
    expect(next).toBeLessThan(0);
  });

  it('holds inside the deadband around target', () => {
    expect(nextExposure(0.5, EXPOSURE_TARGET_LUMA, bounds)).toBe(0.5);
    expect(nextExposure(0.5, EXPOSURE_TARGET_LUMA - 5, bounds)).toBe(0.5);
  });

  it('never moves more than the per-step EV cap', () => {
    const next = nextExposure(0, 0, bounds); // maximally dark
    expect(Math.abs(next)).toBeLessThanOrEqual(0.6 + 1e-9);
  });

  it('clamps to the sane operating window, not the raw device range', () => {
    let e = 0;
    for (let i = 0; i < 50; i++) e = nextExposure(e, 0, bounds); // drive to ceiling
    expect(e).toBeLessThanOrEqual(4 + 1e-9); // EV_CEIL, not device max 8
  });

  it('no-ops when the device reports no usable range', () => {
    expect(nextExposure(0, 0, { min: 0, max: 0 })).toBe(0);
  });

  it('no-ops on an invalid luma read', () => {
    expect(nextExposure(0.3, -1, bounds)).toBe(0.3);
  });
});

describe('effectiveBounds', () => {
  it('intersects the device range with the sane window', () => {
    expect(effectiveBounds({ min: -8, max: 8 })).toEqual({ min: -2, max: 4 });
    expect(effectiveBounds({ min: -1, max: 2 })).toEqual({ min: -1, max: 2 });
  });
});

describe('staticBrightenBias', () => {
  it('is positive within the capped window for a wide-range device', () => {
    const b = staticBrightenBias({ min: -8, max: 8 });
    expect(b).toBeGreaterThan(0);
    expect(b).toBeLessThanOrEqual(3);
  });

  it('returns 0 when there is no positive headroom', () => {
    expect(staticBrightenBias({ min: 0, max: 0 })).toBe(0);
  });
});

describe('FACE_REGION', () => {
  it('is a centered sub-rectangle', () => {
    expect(FACE_REGION.x0).toBeGreaterThan(0);
    expect(FACE_REGION.x1).toBeLessThan(1);
    expect(FACE_REGION.x1).toBeGreaterThan(FACE_REGION.x0);
    expect(FACE_REGION.y1).toBeGreaterThan(FACE_REGION.y0);
  });
});
