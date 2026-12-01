# iOS Build Design — Facial

**Date:** 2026-05-30
**Approach:** A (CLI debug) + B (Xcode Archive release)

---

## Goal

1. Run debug build on physical iPhone via CLI (daily dev loop)
2. Build release IPA via Xcode Archive wizard (Ad Hoc or TestFlight)

---

## Phase 1: Setup — Fix Blockers

Five blockers must be resolved before any build succeeds, in order.

### 1. Download ML models

Place both files in `assets/models/`:

| File | Size | Source |
|---|---|---|
| `blazeface.tflite` | 225 KB | [MediaPipe BlazeFace short-range TFLite](https://developers.google.com/mediapipe/solutions/vision/face_detector) |
| `w600k_mbf.onnx` | 13 MB | [InsightFace model zoo — buffalo_s pack](https://github.com/deepinsight/insightface/tree/master/model_zoo) |

`antispoofing.tflite` and `mobilefacenet.tflite` — do NOT obtain. Not loaded in code.

### 2. Fix `ios/Facial.xcodeproj/project.pbxproj`

Current pbxproj has two errors in Copy Bundle Resources:
- References `mobilefacenet.tflite` — code actually loads `w600k_mbf.onnx`. Swap the file reference.
- References `antispoofing.tflite` — disabled in code, file won't exist. Remove the entry.

Both errors will cause build failure or missing-file warnings without the fix.

### 3. Create `src/constants/backend.ts`

```bash
cp src/constants/backend.example.ts src/constants/backend.ts
```

Fill in real values: `PUBLISH_TOKEN`, `PUBLISH_ENDPOINT`, `PROJECT_LIST_ENDPOINT`, `PROJECT_LIST_AUTHORIZATION`.

Without this file the TypeScript build fails with an import error.

### 4. Install JS dependencies

```bash
npm install --legacy-peer-deps
```

The `postinstall` script applies the onnxruntime Gradle 9 patch automatically. Re-run after every `npm install`.

### 5. Install iOS pods

```bash
cd ios
bundle install
pod install
cd ..
```

Generates `ios/Facial.xcworkspace`. Build commands must use `.xcworkspace`, not `.xcodeproj`.

If pod install fails with `ffi` error:
```bash
sudo arch -x86_64 gem install ffi
bundle exec pod install
```

---

## Phase 2: Debug Build (Approach A — CLI)

### One-time: configure signing in Xcode

Open `ios/Facial.xcworkspace` in Xcode (not `.xcodeproj`). Select the `Facial` target → Signing & Capabilities → set Team to your Apple ID. Xcode auto-manages the provisioning profile. Close Xcode after.

### Daily dev loop

```bash
# Terminal 1 — Metro bundler
npx react-native start --reset-cache

# Terminal 2 — build, install, launch on connected iPhone
npx react-native run-ios --device
```

### First launch on iPhone

Settings → General → VPN & Device Management → find your Apple ID → Trust.

### Monitoring (equivalent of adb logcat)

JS errors appear directly in Metro terminal output.

Native crash logs via Xcode:
- Window → Devices and Simulators → select iPhone → Open Console → filter by `Facial`

---

## Phase 3: Release Build (Approach B — Xcode Archive)

Requires paid Apple Developer account ($99/yr).

### Archive via CLI

```bash
# Clean
xcodebuild clean -workspace ios/Facial.xcworkspace -scheme Facial

# Archive
xcodebuild archive \
  -workspace ios/Facial.xcworkspace \
  -scheme Facial \
  -configuration Release \
  -archivePath build/Facial.xcarchive
```

### Export via Xcode Organizer (GUI)

1. Xcode → Window → Organizer → select `Facial.xcarchive`
2. Click **Distribute App**
3. Choose distribution method:
   - **Ad Hoc** — install directly on registered devices
   - **TestFlight** — Apple review queue + beta testers via TestFlight app

### Ad Hoc install on iPhone

```bash
brew install ideviceinstaller
ideviceinstaller -i Facial.ipa
```

Or via Apple Configurator 2 (Mac App Store, free).

### TestFlight

Xcode Organizer wizard uploads directly. Testers receive email invite and install via the TestFlight app.

---

## Known Issues (iOS-specific)

| Issue | Status |
|---|---|
| ONNX model loaded from `MainBundlePath` on iOS | Fixed in code |
| BlazeFace model must be in Copy Bundle Resources | Resolved by pbxproj fix |
| Camera permission `NSCameraUsageDescription` | Already in Info.plist |
| GPS permission `NSLocationWhenInUseUsageDescription` | Already in Info.plist |
| `op-sqlite` WAL mode | Needs testing on device |
| Photo storage at `DocumentDirectoryPath/registros/` | Needs testing on device |
