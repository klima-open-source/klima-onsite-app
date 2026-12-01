import type { BoundingBox, FaceDetection } from '../types';

// Bilinear resize of RGB pixel buffer
// srcData: Uint8Array of [R,G,B, R,G,B, ...] row-major
export function resizeRGB(
  srcData: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  dstWidth: number,
  dstHeight: number
): Float32Array {
  const dst = new Float32Array(dstWidth * dstHeight * 3);
  const scaleX = srcWidth / dstWidth;
  const scaleY = srcHeight / dstHeight;

  for (let dy = 0; dy < dstHeight; dy++) {
    for (let dx = 0; dx < dstWidth; dx++) {
      const sx = dx * scaleX;
      const sy = dy * scaleY;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(x0 + 1, srcWidth - 1);
      const y1 = Math.min(y0 + 1, srcHeight - 1);
      const fx = sx - x0;
      const fy = sy - y0;

      for (let c = 0; c < 3; c++) {
        const v00 = srcData[(y0 * srcWidth + x0) * 3 + c];
        const v10 = srcData[(y0 * srcWidth + x1) * 3 + c];
        const v01 = srcData[(y1 * srcWidth + x0) * 3 + c];
        const v11 = srcData[(y1 * srcWidth + x1) * 3 + c];
        dst[(dy * dstWidth + dx) * 3 + c] =
          v00 * (1 - fx) * (1 - fy) +
          v10 * fx * (1 - fy) +
          v01 * (1 - fx) * fy +
          v11 * fx * fy;
      }
    }
  }
  return dst;
}

// Mirror a size×size×3 NHWC buffer left↔right (column x ↔ size-1-x).
// A horizontally-flipped face is still a valid face, so embedding both the crop
// and its mirror and averaging (test-time augmentation) cancels left/right pose
// asymmetry and yields a steadier, slightly higher genuine similarity.
export function flipHorizontalNHWC(src: Float32Array, size: number = 112): Float32Array {
  const out = new Float32Array(src.length);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = size - 1 - x;
      const di = (y * size + x) * 3;
      const si = (y * size + sx) * 3;
      out[di]     = src[si];
      out[di + 1] = src[si + 1];
      out[di + 2] = src[si + 2];
    }
  }
  return out;
}

// Normalize for BlazeFace: pixel values [0,255] → [0.0, 1.0]
export function normalizeBlazeFace(pixels: Float32Array): Float32Array {
  const out = new Float32Array(pixels.length);
  for (let i = 0; i < pixels.length; i++) out[i] = pixels[i] / 255.0;
  return out;
}

// Normalize for MobileFaceNet: pixel values [0,255] → [-1.0, 1.0]
export function normalizeMobileFaceNet(pixels: Float32Array): Float32Array {
  const out = new Float32Array(pixels.length);
  for (let i = 0; i < pixels.length; i++) out[i] = pixels[i] / 127.5 - 1.0;
  return out;
}

// Contrast-Limited Adaptive Histogram Equalization on the luminance channel.
// Normalizes lighting on the aligned face crop *before* the model: an office crop
// and a home/backlit crop land in the same brightness/contrast range, so their
// embeddings stay close. Adaptive (per-tile) → it lifts the dark face region
// independently of a bright background (backlight) and handles one-sided shadow
// (cap brim) better than a global stretch. Chroma is preserved by scaling RGB by
// the per-pixel Y'/Y ratio — NO white-balance/gray-world: a tight face crop has a
// skin-coloured (non-neutral) average, so gray-world would wrongly desaturate it.
//
// Applied identically at enrollment and query (both flow through getCropNormalized),
// so stored templates and live queries share the same normalization — no drift.
// pixels: Float32Array length size*size*3, RGB, values in [0,255]. Returns same.
export function equalizeLuminance(
  pixels: Float32Array,
  size: number = 112,
  tiles: number = 8,
  clipLimit: number = 3
): Float32Array {
  const n = size * size;
  const Y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    Y[i] = 0.299 * pixels[i * 3] + 0.587 * pixels[i * 3 + 1] + 0.114 * pixels[i * 3 + 2];
  }

  const tileSize = size / tiles;
  // Per-tile clip count: clipLimit × average bin height (pixels-per-tile / 256).
  const clipAbs = Math.max(1, Math.floor((clipLimit * tileSize * tileSize) / 256));
  // One 256-entry mapping (old luma → new luma) per tile.
  const maps: Float32Array[] = [];
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const hist = new Float32Array(256);
      const x0 = Math.floor(tx * tileSize), x1 = Math.floor((tx + 1) * tileSize);
      const y0 = Math.floor(ty * tileSize), y1 = Math.floor((ty + 1) * tileSize);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const v = Math.min(255, Math.max(0, Math.round(Y[y * size + x])));
          hist[v]++;
        }
      }
      // Clip the histogram and redistribute the clipped mass uniformly.
      let excess = 0;
      for (let i = 0; i < 256; i++) {
        if (hist[i] > clipAbs) { excess += hist[i] - clipAbs; hist[i] = clipAbs; }
      }
      const redist = excess / 256;
      let acc = 0;
      const map = new Float32Array(256);
      for (let i = 0; i < 256; i++) { acc += hist[i] + redist; map[i] = acc; }
      const total = acc > 0 ? acc : 1;
      for (let i = 0; i < 256; i++) map[i] = (map[i] / total) * 255;
      maps.push(map);
    }
  }

  const out = new Float32Array(pixels.length);
  const clampTile = (t: number) => Math.min(Math.max(t, 0), tiles - 1);
  for (let y = 0; y < size; y++) {
    const fy = y / tileSize - 0.5;        // tile-center space
    const ty0 = Math.floor(fy), wy = fy - ty0;
    const tyA = clampTile(ty0), tyB = clampTile(ty0 + 1);
    for (let x = 0; x < size; x++) {
      const fx = x / tileSize - 0.5;
      const tx0 = Math.floor(fx), wx = fx - tx0;
      const txA = clampTile(tx0), txB = clampTile(tx0 + 1);
      const i = y * size + x;
      const v = Math.min(255, Math.max(0, Math.round(Y[i])));
      // Bilinear blend of the 4 surrounding tile mappings → no blocky seams.
      const top = maps[tyA * tiles + txA][v] * (1 - wx) + maps[tyA * tiles + txB][v] * wx;
      const bot = maps[tyB * tiles + txA][v] * (1 - wx) + maps[tyB * tiles + txB][v] * wx;
      const newY = top * (1 - wy) + bot * wy;
      const ratio = newY / (Y[i] > 1 ? Y[i] : 1);   // preserve chroma
      out[i * 3]     = Math.min(255, Math.max(0, pixels[i * 3] * ratio));
      out[i * 3 + 1] = Math.min(255, Math.max(0, pixels[i * 3 + 1] * ratio));
      out[i * 3 + 2] = Math.min(255, Math.max(0, pixels[i * 3 + 2] * ratio));
    }
  }
  return out;
}

// Crop bounding box region from full RGB buffer with optional padding
// bbox values are in normalized coords [0,1]
export function cropFace(
  srcData: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  bbox: BoundingBox,
  paddingFactor: number = 0.2
): { data: Uint8Array; width: number; height: number } {
  const padX = bbox.width * paddingFactor;
  const padY = bbox.height * paddingFactor;
  // Compute padded bbox in pixels
  const bx0 = (bbox.x - padX) * srcWidth;
  const by0 = (bbox.y - padY) * srcHeight;
  const bx1 = (bbox.x + bbox.width + padX) * srcWidth;
  const by1 = (bbox.y + bbox.height + padY) * srcHeight;
  // Force square crop using the larger dimension, centered on the bbox
  const bw = bx1 - bx0;
  const bh = by1 - by0;
  const side = Math.max(bw, bh);
  const cx = (bx0 + bx1) / 2;
  const cy = (by0 + by1) / 2;
  const x0 = Math.max(0, Math.floor(cx - side / 2));
  const y0 = Math.max(0, Math.floor(cy - side / 2));
  const x1 = Math.min(srcWidth, Math.ceil(cx + side / 2));
  const y1 = Math.min(srcHeight, Math.ceil(cy + side / 2));
  const w = x1 - x0;
  const h = y1 - y0;
  const crop = new Uint8Array(w * h * 3);

  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const si = ((y0 + dy) * srcWidth + (x0 + dx)) * 3;
      const di = (dy * w + dx) * 3;
      crop[di] = srcData[si];
      crop[di + 1] = srcData[si + 1];
      crop[di + 2] = srcData[si + 2];
    }
  }
  return { data: crop, width: w, height: h };
}

// Generate 896 BlazeFace anchors for short-range model (128x128 input)
// strides [8, 16] with [2, 6] anchors per stride
export function generateBlazeFaceAnchors(): Array<{ x: number; y: number }> {
  const anchors: Array<{ x: number; y: number }> = [];
  const strides = [8, 16];
  const anchorsPerStride = [2, 6];
  const inputSize = 128;

  for (let s = 0; s < strides.length; s++) {
    const stride = strides[s];
    const numAnchors = anchorsPerStride[s];
    const gridSize = Math.floor(inputSize / stride);
    for (let y = 0; y < gridSize; y++) {
      for (let x = 0; x < gridSize; x++) {
        for (let a = 0; a < numAnchors; a++) {
          anchors.push({
            x: (x + 0.5) / gridSize,
            y: (y + 0.5) / gridSize,
          });
        }
      }
    }
  }
  return anchors;
}

// Decode BlazeFace raw output into best bounding box
// scores: Float32Array [896] (raw logits)
// boxes:  Float32Array [896 * 16] (raw offsets)
export function decodeBlazeFaceOutput(
  scores: Float32Array,
  boxes: Float32Array,
  anchors: Array<{ x: number; y: number }>,
  scoreThreshold: number = 0.3
): BoundingBox | null {
  const det = decodeBlazeFaceDetection(scores, boxes, anchors, scoreThreshold);
  return det ? det.bbox : null;
}

// Full decode including landmarks
// Keypoint layout per anchor (offsets into boxes[i*16]):
//   [0..3] bbox, [4..5] rightEye, [6..7] leftEye, [8..9] nose, [10..15] mouth/ears
export function decodeBlazeFaceDetection(
  scores: Float32Array,
  boxes: Float32Array,
  anchors: Array<{ x: number; y: number }>,
  scoreThreshold: number = 0.3
): FaceDetection | null {
  const inputSize = 128;
  let bestScore = -Infinity;
  let bestDetection: FaceDetection | null = null;

  for (let i = 0; i < 896; i++) {
    const score = 1 / (1 + Math.exp(-scores[i]));
    if (score < scoreThreshold) continue;

    const anchor = anchors[i];
    const o = i * 16;
    const cx = boxes[o] / inputSize + anchor.x;
    const cy = boxes[o + 1] / inputSize + anchor.y;
    const w = boxes[o + 2] / inputSize;
    const h = boxes[o + 3] / inputSize;

    if (score > bestScore) {
      bestScore = score;
      bestDetection = {
        bbox: { x: cx - w / 2, y: cy - h / 2, width: w, height: h },
        landmarks: {
          rightEye: [boxes[o + 4]  / inputSize + anchor.x, boxes[o + 5]  / inputSize + anchor.y],
          leftEye:  [boxes[o + 6]  / inputSize + anchor.x, boxes[o + 7]  / inputSize + anchor.y],
          nose:     [boxes[o + 8]  / inputSize + anchor.x, boxes[o + 9]  / inputSize + anchor.y],
          mouth:    [boxes[o + 10] / inputSize + anchor.x, boxes[o + 11] / inputSize + anchor.y],
        },
      };
    }
  }
  return bestDetection;
}

// Bilinear sample at fractional pixel (sx, sy) from RGB source buffer.
// Returns [r, g, b] or [0,0,0] if out of bounds.
function bilinearSample(
  src: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  sx: number,
  sy: number
): [number, number, number] {
  if (sx < 0 || sy < 0 || sx >= srcWidth - 1 || sy >= srcHeight - 1) {
    return [0, 0, 0];
  }
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const x1 = x0 + 1;
  const y1 = y0 + 1;
  const fx = sx - x0;
  const fy = sy - y0;
  const result: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const v00 = src[(y0 * srcWidth + x0) * 3 + c];
    const v10 = src[(y0 * srcWidth + x1) * 3 + c];
    const v01 = src[(y1 * srcWidth + x0) * 3 + c];
    const v11 = src[(y1 * srcWidth + x1) * 3 + c];
    result[c] = v00 * (1 - fx) * (1 - fy) + v10 * fx * (1 - fy) +
                v01 * (1 - fx) * fy       + v11 * fx * fy;
  }
  return result;
}

// ArcFace canonical landmark positions at 112×112 (InsightFace 5-point standard).
// Eyes + nose + mouth. BlazeFace gives a single mouth-center keypoint, so the
// mouth destination is the midpoint of the two canonical mouth corners
// ([41.5493,92.3655] and [70.7299,92.2041]).
const DST_RIGHT_EYE: [number, number] = [38.2946, 51.6963];
const DST_LEFT_EYE: [number, number]  = [73.5318, 51.5014];
const DST_NOSE: [number, number]      = [56.0252, 71.7366];
const DST_MOUTH: [number, number]     = [56.1396, 92.2848];

// Warp face to canonical 112×112 aligned crop using eye + nose landmarks.
// Falls back to cropFace if landmarks are missing.
export function alignFace(
  srcData: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  detection: FaceDetection
): { data: Uint8Array; width: number; height: number } {
  if (!detection.landmarks) {
    return cropFace(srcData, srcWidth, srcHeight, detection.bbox);
  }

  const { rightEye, leftEye, nose, mouth } = detection.landmarks;

  // Source landmarks → pixel coords, paired with their canonical destinations.
  // Nose + mouth add vertical correspondences so the fit constrains face pitch
  // (head tilt up/down), not just the eye line — closer to the 5-point alignment
  // ArcFace was trained on. Eyes-only left pitch uncorrected, shifting crops out
  // of the model's training distribution and depressing scores. Mouth anchors the
  // lower face so chin-up/down jaw motion no longer skews the warp.
  const src: Array<[number, number]> = [
    [rightEye[0] * srcWidth, rightEye[1] * srcHeight],
    [leftEye[0]  * srcWidth, leftEye[1]  * srcHeight],
    [nose[0]     * srcWidth, nose[1]     * srcHeight],
    [mouth[0]    * srcWidth, mouth[1]    * srcHeight],
  ];
  const dst: Array<[number, number]> = [DST_RIGHT_EYE, DST_LEFT_EYE, DST_NOSE, DST_MOUTH];

  // Eye-distance sanity check — degenerate detection ⇒ fall back to plain crop.
  const srcDx = src[1][0] - src[0][0];
  const srcDy = src[1][1] - src[0][1];
  if (Math.sqrt(srcDx * srcDx + srcDy * srcDy) < 5) {
    return cropFace(srcData, srcWidth, srcHeight, detection.bbox);
  }

  // Least-squares similarity transform (Umeyama: rotation + uniform scale +
  // translation, 4 DOF) mapping src→dst over all landmarks. Solved in closed
  // form on demeaned coords — no SVD. With 2 points this is the exact eye
  // solution; nose + mouth make it an over-determined, noise-robust 4-point fit.
  // Forward model: X' = a·x − b·y + tx,  Y' = b·x + a·y + ty.
  const n = src.length;
  let sumX = 0, sumY = 0, sumDX = 0, sumDY = 0;
  for (let i = 0; i < n; i++) {
    sumX += src[i][0]; sumY += src[i][1];
    sumDX += dst[i][0]; sumDY += dst[i][1];
  }
  const mx = sumX / n, my = sumY / n, mX = sumDX / n, mY = sumDY / n;

  let numA = 0, numB = 0, den = 0;
  for (let i = 0; i < n; i++) {
    const u = src[i][0] - mx, v = src[i][1] - my;
    const U = dst[i][0] - mX, V = dst[i][1] - mY;
    numA += u * U + v * V;
    numB += u * V - v * U;
    den  += u * u + v * v;
  }

  const a = numA / den;
  const b = numB / den;
  const tx = mX - (a * mx - b * my);
  const ty = mY - (b * mx + a * my);

  // Inverse transform coefficients: src = M^-1 * dst
  const det = a * a + b * b;
  const ia = a / det;
  const ib = b / det;

  const OUT = 112;
  const out = new Uint8Array(OUT * OUT * 3);

  for (let dy = 0; dy < OUT; dy++) {
    for (let dx = 0; dx < OUT; dx++) {
      const px = dx - tx;
      const py = dy - ty;
      const sx =  ia * px + ib * py;
      const sy = -ib * px + ia * py;
      const [r, g, bl] = bilinearSample(srcData, srcWidth, srcHeight, sx, sy);
      const idx = (dy * OUT + dx) * 3;
      out[idx]     = r;
      out[idx + 1] = g;
      out[idx + 2] = bl;
    }
  }

  return { data: out, width: OUT, height: OUT };
}
