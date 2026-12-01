# Lighting Robustness — Plan (#1 Photometric Normalization + #2 Auto Screen-Flash)

**Status:** approved 2026-06-24, not yet implemented.

## Problem

Recognition similarity decays when the live capture lighting differs from the
enrollment lighting. Concrete report: a user enrolled in an office (good, even
light) now checks in at home (poor / uneven light) and at sites with strong
**backlight** (bright window/sky behind the face). The stored templates are
frozen at office light; the home/backlit query embedding drifts away from them
and the score falls. The model + alignment + TTA pipeline is already correct
(preprocessing for `w600k_r50` verified clean: RGB, [-1,1], NCHW, 112×112,
InsightFace canonical alignment; enrollment and query share the identical
`processFaceForEmbedding` path). The remaining loss is purely a **lighting-delta**
problem, attacked on two layers:

- **#2 (capture layer)** — put light *onto* the face before the pixels exist.
- **#1 (post-capture layer)** — normalize the light that *is* in the pixels.

They compound: in severe backlight #1 alone is useless (face crushed to near-black,
no detail to stretch); #2 lifts the face out of the clipping zone so #1 then has
real detail to equalize. Moderate cases: #1 helps on its own.

---

## #1 — Photometric Normalization (CLAHE + gray-world)

### What

Before the face crop is fed to the model, normalize its illumination so an
office crop and a home/backlit crop land in the same brightness/contrast/colour
range → their embeddings stay close.

- **CLAHE** (Contrast-Limited Adaptive Histogram Equalization) on the **luminance**
  channel. Adaptive per-tile → it brightens the dark face region independently of
  a bright background, and handles local shadow (cap brim, one-sided light) better
  than a global histogram stretch.
- **Gray-world white-balance** to remove global colour casts (warm indoor bulb vs
  cool daylight).

### Where (exact)

Insert in `MLService.getCropNormalized` (`src/facial/services/MLService.ts:300`), between
the aligned crop (line 308) and `normalizeMobileFaceNet` (line 312):

```
crop (alignFace, 112×112 RGB Uint8)
  → equalizeLuminance(crop)        ← NEW (CLAHE on Y + gray-world)
  → normalizeMobileFaceNet         (existing [-1,1])
```

New pure function in `src/facial/utils/imageUtils.ts`, e.g. `equalizeLuminance(rgb112)`:
1. RGB → YUV (or YCbCr); 2. CLAHE on Y (8×8 tiles, clip-limit ~2-3); 3. gray-world
scale on chroma / RGB; 4. back to RGB Uint8.

### Why it fits here cleanly

Enrollment **and** query both flow through `getCropNormalized`, so the
normalization is applied to **both sides automatically** — symmetry for free, no
divergence between stored templates and live queries.

### Cost / risk

- Deterministic, ~tens of lines, CPU-cheap (one pass over 112×112).
- **No poisoning risk** (unlike adaptive templates).
- ⚠️ Changes the embedding of every stored template → **requires re-enrollment
  (DB wipe → migration v12)**, same as every prior pipeline change.

---

## #2 — Auto Screen-Flash (front fill light)

### What

The Moto/most Android front cameras have no hardware flash. Use the **screen** as
a fill light: momentarily paint a bright white overlay at max screen brightness
just before capture, so the face is lit from the front — this is the real fix for
**backlight**, where the face would otherwise be a dark silhouette.

### Auto trigger (NOT always on)

Always-on would wash out faces in good light, annoy users, and drain battery.
Fire only when needed, driven by a brightness measure of the face region:

```
measure mean luma of the detected face crop (reuse BlazeFace bbox) per preview tick
  face dark         (luma_face < DARK_THRESHOLD)          → flash ON
  backlight         (luma_face << luma_frame, ratio gate) → flash ON  (face dark even if scene bright)
  good light        otherwise                              → flash OFF
```

Key for backlight: do **not** gate on whole-frame brightness (the bright
background fools it) — compare **face luma vs frame luma**. Face much darker than
the scene = backlit → flash on even though the overall frame is bright.

### Where

`src/facial/screens/proyectos/ReconocimientoFacialScreen.tsx`, in the capture path
(`runInference`, around the `takeSnapshot` at line 172) plus a white overlay
`View` in the render tree. Sequence: detect low-light/backlight from the preview
→ raise screen brightness + show white overlay → `takeSnapshot` → restore.

Brightness control needs a native brightness module (e.g. `react-native-device-brightness`
or expo-brightness equivalent) OR, minimally, a full-screen near-white overlay
above the camera (cheaper, no native dep, still adds front light).

### Cost / risk

- UI/capture only → **no DB wipe**, independent of #1, testable immediately.
- Modes: always-on (rejected), **auto (chosen)**, manual toggle (optional fallback).

### Consistency note

Intermittent flash is fine. Enroll in good light (no flash) + query in dark (flash)
→ the flash makes the dark query *resemble* the enrollment light, which is exactly
the goal. Multi-template gallery + #1 absorb the rest.

---

## Suggested order

1. **#2 first** — no wipe, improves UX immediately, attacks backlight at the source.
2. **#1 second** — bigger structural win for office-vs-home, but forces a re-enroll
   (wipe → v12); do it when ready to bump the migration and re-enroll users.

## Decision log

- 2026-06-24: #1 + #2 approved (auto-flash mode). Backlight confirmed as a target
  case; #1+#2 together cover moderate (CLAHE) and severe (screen-flash + CLAHE).
