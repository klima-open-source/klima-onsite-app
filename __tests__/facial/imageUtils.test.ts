import { equalizeLuminance } from '../../src/facial/utils/imageUtils';

// Build a size×size×3 RGB Float32Array where every pixel has luma `v` (gray).
function grayCrop(size: number, v: number): Float32Array {
  const buf = new Float32Array(size * size * 3);
  for (let i = 0; i < size * size; i++) {
    buf[i * 3] = v; buf[i * 3 + 1] = v; buf[i * 3 + 2] = v;
  }
  return buf;
}

function meanLuma(buf: Float32Array): number {
  let s = 0;
  const n = buf.length / 3;
  for (let i = 0; i < n; i++) s += 0.299 * buf[i * 3] + 0.587 * buf[i * 3 + 1] + 0.114 * buf[i * 3 + 2];
  return s / n;
}

describe('equalizeLuminance (CLAHE)', () => {
  it('returns a buffer of the same length, values within [0,255]', () => {
    const size = 112;
    // Dark left half, bright right half — has contrast to equalize.
    const buf = new Float32Array(size * size * 3);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const v = x < size / 2 ? 30 : 200;
        const i = (y * size + x) * 3;
        buf[i] = v; buf[i + 1] = v; buf[i + 2] = v;
      }
    }
    const out = equalizeLuminance(buf, size);
    expect(out.length).toBe(buf.length);
    for (let i = 0; i < out.length; i++) {
      expect(out[i]).toBeGreaterThanOrEqual(0);
      expect(out[i]).toBeLessThanOrEqual(255);
    }
  });

  it('lifts a uniformly dark crop toward mid-range (brightens shadows)', () => {
    const size = 112;
    const dark = grayCrop(size, 20);
    const out = equalizeLuminance(dark, size);
    // Histogram equalization maps a single populated bin toward the top of its
    // CDF, so a dark flat field gets pushed brighter, not darker.
    expect(meanLuma(out)).toBeGreaterThanOrEqual(meanLuma(dark));
  });

  it('preserves chroma direction (gray stays gray)', () => {
    const size = 112;
    const out = equalizeLuminance(grayCrop(size, 40), size);
    // R, G, B scaled by the same per-pixel ratio → channels stay equal.
    for (let i = 0; i < 5; i++) {
      expect(out[i * 3]).toBeCloseTo(out[i * 3 + 1], 5);
      expect(out[i * 3 + 1]).toBeCloseTo(out[i * 3 + 2], 5);
    }
  });
});
