# Facial — Attendance by Face Recognition

Offline-first React Native attendance tracker. Workers clock in/out via facial recognition — no taps, no badges. Fully on-device. Target: low-tech workers on Android at construction/labor sites. All UI in Spanish.

**Repository:** `gitlab.com/solenium/ops/plataforma-interna-minigranjas/fingerprint` — branch `facial`

---

## Machine Setup (One-Time)

### 1. Android SDK

**Download Android Studio** from [developer.android.com/studio](https://developer.android.com/studio). During setup, install the Android SDK via **SDK Manager** (Tools → SDK Manager). Note the SDK path shown there — typically:

| OS | Default path |
|---|---|
| Linux | `$HOME/Android/Sdk` |
| macOS | `$HOME/Library/Android/sdk` |
| Windows | `%LOCALAPPDATA%\Android\Sdk` |

Add to your shell profile (`~/.bashrc`, `~/.zshrc`, etc.):

```bash
export ANDROID_HOME=$HOME/Android/Sdk          # adjust to your actual path
export PATH=$PATH:$ANDROID_HOME/platform-tools:$ANDROID_HOME/tools
```

Reload:
```bash
source ~/.bashrc
```

Update `android/local.properties` to match your SDK path:
```
sdk.dir=/home/youruser/Android/Sdk
```

> **Critical:** Without `ANDROID_HOME` set, the Gradle daemon caches the wrong SDK path and Java compilation fails with `android.os does not exist`.

### 2. Java

Uses system OpenJDK 17:
```bash
java -version   # must show openjdk 17
```

If not installed:
```bash
sudo apt install openjdk-17-jdk
```

### 3. Node / npm

Node 18+ required. Check:
```bash
node --version
npm --version
```

### 4. ADB (Android Debug Bridge)

Included in `$ANDROID_HOME/platform-tools`. Connect phone via USB, enable USB Debugging:
```bash
adb devices   # should list your device
```

---

## Project Setup

### Clone and install

```bash
git clone git@gitlab.com:solenium/ops/plataforma-interna-minigranjas/fingerprint.git
cd fingerprint
git checkout facial
npm install --legacy-peer-deps
```

### Apply Gradle 9 patch (required after every npm install)

`onnxruntime-react-native` uses a Gradle API (`VersionNumber`) removed in Gradle 9. Patch it:

```bash
python3 -c "
path = 'node_modules/onnxruntime-react-native/android/build.gradle'
content = open(path).read()
# Remove buildscript block (uses AGP 7.4.2 which conflicts with SDK 36)
import re
content = re.sub(r'buildscript \{.*?\}\n', '', content, flags=re.DOTALL)
# Patch VersionNumber usage
old = 'if (VersionNumber.parse(REACT_NATIVE_VERSION) < VersionNumber.parse(\"0.71\")) {'
new = 'if (false) { // VersionNumber removed in Gradle 9'
content = content.replace(old, new)
open(path, 'w').write(content)
print('Patched OK')
"
```

> This patch is lost on every `npm install` — must re-apply each time.

### Configure backend credentials

`src/facial/constants/backend.ts` is gitignored (contains API tokens). Create it from the example:

```bash
cp src/facial/constants/backend.example.ts src/facial/constants/backend.ts
```

Then edit `backend.ts` and fill in real values:
- `PUBLISH_TOKEN` — auth token for the check-in/out API
- `PUBLISH_ENDPOINT` — check-in/out registration endpoint
- `PROJECT_LIST_ENDPOINT` — project list sync endpoint
- `PROJECT_LIST_AUTHORIZATION` — auth token for project list

Without this file the build will fail with a TypeScript import error.

---

## Build and Run (Development)

### First time or after native module changes

```bash
ANDROID_HOME=$HOME/Android/Sdk npx react-native run-android
```

This compiles native modules, installs the debug APK, and starts Metro bundler.

### Subsequent JS-only changes

```bash
npx react-native start --reset-cache
adb reverse tcp:8081 tcp:8081
adb shell am start -n com.zentrackasistencia/.MainActivity
```

### TypeScript + lint check

```bash
npx tsc --noEmit
npm run lint
npm test -- --runInBand
```

---

## Build Release APK

```bash
cd android
./gradlew assembleRelease
```

APK output: `android/app/build/outputs/apk/release/app-release.apk`

> Requires a keystore configured in `android/app/build.gradle` under `signingConfigs`.

---

## ML Models

Model files are **not stored in git** (too large). The two active models below must be placed in both locations before building. Disabled / not-loaded entries are listed for reference only and do not need to be obtained.

```
assets/models/                  # iOS bundle source
android/app/src/main/assets/    # Android APK assets
```

| File | Size | Source | Status |
|---|---|---|---|
| `blazeface.tflite` | 225 KB | [MediaPipe model card](https://developers.google.com/mediapipe/solutions/vision/face_detector) — download the "BlazeFace short-range" TFLite model | Active — face detection |
| `w600k_r50.onnx` | 166 MB | InsightFace **buffalo_l** ResNet50 ArcFace — mirrored on [Immich's HuggingFace repo](https://huggingface.co/immich-app/buffalo_l) (`recognition/model.onnx`) | Active — primary embedding |
| `w600k_mbf.onnx` | 13 MB | InsightFace `buffalo_s` — MobileFaceNet | **Retired** (replaced by r50 for accuracy; auto-deleted on device) |
| `antispoofing.tflite` | 4 MB | Internal — not publicly available | Disabled (skin tone bias) |

### Download the recognition model (`w600k_r50.onnx`)

Fetch it directly with `curl` — same file the app expects, no browser needed:

```bash
curl -fL --retry 2 \
  -o android/app/src/main/assets/w600k_r50.onnx \
  "https://huggingface.co/immich-app/buffalo_l/resolve/main/recognition/model.onnx?download=true"
```

Verify the download (guards against an HTML error page being saved instead of the model):

```bash
sha256sum android/app/src/main/assets/w600k_r50.onnx
# expected: 4c06341c33c2ca1f86781dab0e829f88ad5b64be9fba56e56bc9ebdefc619e43
```

> Browser fallback: open the HuggingFace link above, download `recognition/model.onnx`, rename to `w600k_r50.onnx`, and move it into `android/app/src/main/assets/`.

### Copy to both model directories

```bash
cp assets/models/*.tflite android/app/src/main/assets/    # blazeface for Android
cp android/app/src/main/assets/w600k_r50.onnx assets/models/   # r50 for the iOS bundle source
```

On first launch, `w600k_r50.onnx` is copied from assets to `DocumentDirectoryPath` for fast loading, and any leftover `w600k_mbf.onnx` is deleted to reclaim space.

> **APK size:** the r50 model makes the build ~166 MB. Ship a **Play Store AAB** — a bare APK is capped at 150 MB. Switching the recognition model invalidates all stored embeddings; the v11 DB migration wipes personas so everyone re-enrolls on first launch.

---

## Debugging

### Monitor JS errors live

```bash
adb logcat -s ReactNativeJS AndroidRuntime | grep -E "(Error|Running|Loading|FATAL)"
```

### Monitor recognition scores

Check-in (1:N identification) and face-login (1:1 verify) log one line per attempt:

```bash
adb logcat -s ReactNativeJS | grep -E "\[findMatch\]|\[verifyPersona\]"
```

```
[findMatch] best=0.712 second=0.341 margin=0.371 matched=true detScore=0.943 candidates=[3:0.712 1:0.341]
[verifyPersona] persona=3 best=0.655 threshold=0.5 matched=true detScore=0.951 [q0=0.655 q1=0.601 q2=0.587 qflip=0.648]
```

Check-in (`[findMatch]`) scores the fused multi-frame query against each persona's **max over templates** (per-pose embeddings + centroid). Login (`[verifyPersona]`) scores shadow variants + a flip-augmented query (`qflip`) against one persona's templates, at the looser `LOGIN_THRESHOLD` (0.50) vs check-in's `RECOGNITION_THRESHOLD` (0.60).

Failure triage: `no face detected` = detection problem (lighting/orientation/distance). `best` just under threshold = near-miss (appearance/environment change). `has no stored embedding` = persona row missing or zeroed. The verify error screen also shows the similarity % so field support can triage without log access.

### Check DB embeddings on device

```bash
adb shell "run-as com.zentrackasistencia cat /data/data/com.zentrackasistencia/databases/zentrack.db" > /tmp/zentrack.db
adb shell "run-as com.zentrackasistencia cat /data/data/com.zentrackasistencia/databases/zentrack.db-wal" > /tmp/zentrack.db-wal

python3 -c "
import sqlite3
conn = sqlite3.connect('/tmp/zentrack.db')
conn.execute('PRAGMA wal_checkpoint(TRUNCATE)')
rows = conn.execute('SELECT id, nombre, length(embedding), embedding_norm FROM personas').fetchall()
for r in rows:
    print(f'id={r[0]} nombre={r[1]!r} embedding_len={r[2]} norm={r[3]:.4f}')
"
# embedding_len=2048 → Float32 ArcFace (512 floats × 4 bytes). Correct.
```

### Wipe all users + registros from device DB

SQLite WAL mode splits data across two files — must wipe both:

```bash
adb shell "run-as com.zentrackasistencia cat /data/data/com.zentrackasistencia/databases/zentrack.db" > /tmp/zentrack.db
adb shell "run-as com.zentrackasistencia cat /data/data/com.zentrackasistencia/databases/zentrack.db-wal" > /tmp/zentrack.db-wal

python3 -c "
import sqlite3
conn = sqlite3.connect('/tmp/zentrack.db')
conn.execute('PRAGMA wal_checkpoint(TRUNCATE)')
conn.execute('DELETE FROM registros_asistencia')
conn.execute('DELETE FROM personas')
conn.commit()
conn.execute('PRAGMA wal_checkpoint(TRUNCATE)')
conn.commit()
conn.close()
print('done')
"

adb push /tmp/zentrack.db /data/local/tmp/zentrack.db
adb shell "run-as com.zentrackasistencia cp /data/local/tmp/zentrack.db /data/data/com.zentrackasistencia/databases/zentrack.db"
> /tmp/zentrack.db-wal
adb push /tmp/zentrack.db-wal /data/local/tmp/zentrack.db-wal
adb shell "run-as com.zentrackasistencia cp /data/local/tmp/zentrack.db-wal /data/data/com.zentrackasistencia/databases/zentrack.db-wal"

# Wipe AsyncStorage session
adb shell "run-as com.zentrackasistencia cat /data/data/com.zentrackasistencia/databases/RKStorage" > /tmp/RKStorage
python3 -c "
import sqlite3
conn = sqlite3.connect('/tmp/RKStorage')
conn.execute('DELETE FROM catalystLocalStorage')
conn.commit()
conn.close()
"
adb push /tmp/RKStorage /data/local/tmp/RKStorage
adb shell "run-as com.zentrackasistencia cp /data/local/tmp/RKStorage /data/data/com.zentrackasistencia/databases/RKStorage"

adb shell am force-stop com.zentrackasistencia
adb shell am start -n com.zentrackasistencia/.MainActivity
```

---

## Architecture

### Tech Stack

| Layer | Library |
|---|---|
| Framework | React Native 0.85.3 (New Architecture / Fabric) |
| Language | TypeScript strict |
| Camera | react-native-vision-camera v4 |
| ML — Detection | react-native-fast-tflite v3 (BlazeFace) |
| ML — Embedding | onnxruntime-react-native (ArcFace w600k_r50.onnx, ResNet50) |
| DB | op-sqlite (WAL, `zentrack.db`) |
| UI | Custom design system (`src/facial/constants/theme.ts`) — Feather icons |
| Navigation | React Navigation v7 (NativeStack) — single flat stack + navRef |
| GPS | react-native-geolocation-service |

### ML Pipeline

```
Camera snapshot (JPEG)
  → ImageResizer 360×720 (native decode — bakes in EXIF orientation)
  → jpeg-js decode → NHWC uint8
  → BlazeFace TFLite → face bbox + eye/nose landmarks
  → alignFace() → 3-point (eyes+nose) least-squares similarity transform → 112×112 NCHW float32 [-1,1]
  → ArcFace ONNX (w600k_r50) → 512-dim embedding, averaged with its horizontal flip (TTA)
  → cosine similarity vs each persona's templates (max over per-pose + centroid)
  → check-in: threshold 0.60 + margin 0.12 / login: threshold 0.50 → match/no-match
```

All three image paths — enrollment, face-login verify, check-in scan — use this same ImageResizer step with identical parameters. The native resize matters beyond speed: jpeg-js ignores the EXIF orientation tag, so without it a rotated iOS snapshot (phone held landscape / lying flat) feeds sideways pixels to the detector and recognition fails outright.

**Enrollment templates:** registration captures 6 poses. Each pose embedding (flip-averaged, unit-normalized) is stored individually in `persona_embeddings`, and their averaged centroid is stored on the `personas` row. Matching takes the **max similarity over all of a persona's templates + centroid**, so an off-angle check-in still hits a matching pose instead of being washed out by the average. Embeddings are fixed at registration time — users enrolled before a pipeline change must delete their profile and re-register (the DB migration forces this automatically on model/pipeline changes).

**Recognition robustness:** the check-in scan fuses the last few frame embeddings before matching (denoises a single bad frame), and both check-in and login average each query with its horizontal mirror (flip TTA).

### Key Constants (`src/facial/utils/cosineSimilarity.ts`)

```typescript
RECOGNITION_THRESHOLD = 0.60   // check-in (1:N) cosine cutoff
LOGIN_THRESHOLD       = 0.50   // login (1:1 verify) cutoff — looser, single-shot
RECOGNITION_MARGIN    = 0.12   // min gap between best and 2nd best match
LIVENESS_THRESHOLD    = 0.65   // anti-spoof cutoff (model currently disabled)
```

### Database Schema

```sql
personas(id, nombre, cedula UNIQUE, rol, embedding BLOB, embedding_norm REAL, foto_frente TEXT, created_at,
         consent_accepted_at TEXT, consent_version TEXT)
persona_embeddings(id, persona_id, embedding BLOB, created_at)   -- per-pose templates (multi-template gallery)
proyectos(id, nombre, remote_id TEXT, latitud, longitud, radio_metros, created_at)
registros_asistencia(id, persona_id, proyecto_id, tipo CHECK('Entrada','Salida'),
                     fecha, hora, nombre_snapshot, cedula_snapshot, latitud, longitud,
                     enviado INTEGER NOT NULL DEFAULT 0,
                     foto_path TEXT,
                     -- v14 time-integrity (anti clock-tampering)
                     wall_ms REAL, elapsed_ms REAL, boot_count INTEGER,
                     mocked INTEGER NOT NULL DEFAULT 0,
                     auto_time_off INTEGER NOT NULL DEFAULT 0,
                     clock_suspect INTEGER NOT NULL DEFAULT 0)
```

---

## Known Issues

- **onnxruntime Gradle 9 patch** — `VersionNumber` API removed in Gradle 9. Patch `node_modules/onnxruntime-react-native/android/build.gradle` after every `npm install` (see setup above).
- **ANDROID_HOME must be set** — Gradle daemon caches SDK path. If missing, compilation fails with `android.os does not exist`. Fix: `source ~/.bashrc` before building.
- **async-storage pinned to v2** — v3.0.x requires Maven artifact not yet published. Do NOT upgrade.
- **Liveness disabled** — `antispoofing.tflite` biased against dark skin tones. Replace with MiniFASNet.
- **RN Fabric text clipping** — Single long `<Text>` nodes get silently clipped. Fix: split into multiple short `<Text>` nodes (1–2 sentences each).
- **Pre-existing enrollments use the old centroid** — Users registered before the unit-normalized averaging fix (June 2026) keep magnitude-skewed centroids and pre-EXIF-fix enrollment photos. If a registered user stops being recognized (especially on iOS), have them delete the profile and re-register. The `[verifyPersona]` log line / on-screen similarity % tells you whether it's a near-miss or a detection failure.
- **iOS** — Needs Mac + Xcode. See `deploy_apple.md`.

---

## Design Docs

- [`time-integrity anti-tamper`](docs/superpowers/specs/2026-06-26-time-integrity-antitamper-design.md) — clock-spoofing defense (monotonic cross-check + auto-time flag); incl. backend contract
- [`face-metered auto-exposure`](docs/superpowers/specs/2026-06-26-face-metered-exposure-design.md) — EV-bias to recover backlit / darker-skin faces
- [`check-in identity guard`](docs/superpowers/specs/2026-06-17-checkin-identity-guard-design.md)
- [`iOS build`](docs/superpowers/specs/2026-05-30-ios-build-design.md) · also `deploy_apple.md`

---

## Remaining Tasks

- [ ] **Backend: implement the time-integrity cross-check** — reconstruct true time from `elapsed_ms` + publish anchor, segment by `boot_count`; see the time-integrity design doc
- [ ] **Decide on adaptive templates** — fights recognition drift over time; design in [`adaptive-templates.md`](adaptive-templates.md) (proposed, not implemented)
- [ ] Switch `PUBLISH_ENDPOINT` to production in `src/facial/constants/backend.ts`
- [ ] Replace liveness model with MiniFASNet
- [ ] iOS testing (needs Mac + Xcode)
- [ ] Add `postinstall` script or `patch-package` to persist onnxruntime Gradle patch
