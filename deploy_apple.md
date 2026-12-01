# iOS Debug Setup — ZenTrack Asistencia

## Requirements

- Mac with Xcode 15+
- iPhone with iOS 15+ (Lightning or USB-C cable)
- Ruby + Bundler (`gem install bundler`)
- Node 18+ and npm
- CocoaPods (`sudo gem install cocoapods`)
- Apple Developer account (free account works for device testing, 7-day cert)

---

## 1. Clone and install JS deps

```bash
git clone <repo-url>
cd ZenTrackAsistencia
npm install --legacy-peer-deps
```

---

## 2. Apply Gradle patch (Android only — skip for iOS)

Not needed for iOS.

---

## 3. Install iOS pods

```bash
cd ios
bundle install       # installs fastlane/cocoapods gems if Gemfile exists
pod install
cd ..
```

If `pod install` fails with `ffi` error:
```bash
sudo arch -x86_64 gem install ffi
bundle exec pod install
```

---

## 4. ML model files

The Xcode project (`ios/Facial.xcodeproj`) **already references both models** in Copy Bundle Resources — you do **not** need to add them in Xcode manually:

- `blazeface.tflite` — face detection
- `w600k_r50.onnx` — ResNet50 ArcFace, the active recognition model

> **iOS is now wired for r50.** The retired `w600k_mbf.onnx` (MobileFaceNet) is no longer referenced by the project. iOS runs the same r50 model as Android, so their embeddings are compatible.

The model files are **not stored in git** (too large), so you must place them on disk before building, or the build fails with a missing file reference:

1. Download `w600k_r50.onnx` per the README "ML Models" section.
2. Ensure both files exist in `assets/models/` (the exact path the project references):
   - `assets/models/blazeface.tflite`
   - `assets/models/w600k_r50.onnx`
3. Build, then verify: target → **Build Phases** → **Copy Bundle Resources** — both files appear there.

> **Fallback** — if a file reference ever goes missing (shows red in the Xcode navigator): right-click the project group → **Add Files to "Facial"**, select the file from `assets/models/`, check **Copy items if needed** + the app target, **Add**.

> Note: `antispoofing.tflite` is disabled in code (skin tone bias) and is not included in the repo. Do not add it.

---

## 4.1 TimeIntegrity native module (REQUIRED — must be added to the Xcode target)

The app ships a small **local** Swift native module, `TimeIntegrity`, used for
tamper-resistant attendance timestamps (see the anti-tamper notes below). The two
source files already exist on disk under `ios/Facial/`:

- `ios/Facial/TimeIntegrity.swift`
- `ios/Facial/TimeIntegrity.m`

Because it is a local module (not a CocoaPod), Xcode does **not** pick these up
automatically — they must be members of the **Facial** target, or the build
compiles fine but the module is missing at runtime and iOS silently loses the
anti-tamper layer (`getClockAnchor` falls back to `wallMs = Date.now()`,
`elapsedMs = null`).

### Add the files to the target

1. Open `ios/Facial.xcworkspace` (the **workspace**, not the `.xcodeproj`).
2. Project Navigator (`Cmd+1`) → expand the blue **Facial** project → the **Facial**
   group (the one containing `AppDelegate.swift`, `Info.plist`).
3. Right-click the **Facial** group → **Add Files to "Facial"…**
   (or drag both files from Finder `ios/Facial/` into that group).
4. In the dialog:
   - **Copy items if needed** → **unchecked** (files are already on disk).
   - **Add to targets** → **Facial** ✓ checked.
   - **Add**.
5. If Xcode prompts **"Would you like to configure an Objective-C bridging
   header?"** → **Create Bridging Header**.
6. Verify membership: select `TimeIntegrity.swift` → File Inspector
   (`Cmd+Opt+1`) → **Target Membership** → **Facial** ✓. Repeat for
   `TimeIntegrity.m`. (Empty checkbox = not in the build = module won't load.)

### Bridging header (only if the build fails)

The Swift file uses `import React`. If the build errors on `RCTPromiseResolveBlock`
/ `RCTPromiseRejectBlock`, open the generated `Facial-Bridging-Header.h` and add:

```objc
#import <React/RCTBridgeModule.h>
```

### Privacy manifest — already done

`ios/Facial/PrivacyInfo.xcprivacy` already declares the required-reason API used by
the module: `NSPrivacyAccessedAPICategorySystemBootTime` with reason **`35F9.1`**
(measure elapsed time between in-app events — covers `mach_continuous_time`). No
change needed.

### App Store Connect — Data collection labels

The privacy manifest's `NSPrivacyCollectedDataTypes` is filled in
(`PreciseLocation`, `SensitiveInfo`, `OtherDataTypes`). Mirror this in **App Store
Connect → App Privacy → Data Collection**. For EACH type set:

| Data type (ASC) | Covers | Linked to identity | Tracking | Purpose |
|-----------------|--------|--------------------|----------|---------|
| Location → **Precise Location** | geofence lat/lon | Yes | **No** | App Functionality |
| **Sensitive Info** | biometric / face data | Yes | **No** | App Functionality |
| Other Data → **Other Data Types** | clock-integrity metadata (clocks, boot, flags) | Yes | **No** | App Functionality |

Flow: the first screen is just the checklist (select the types) → **Save** → Apple
then asks, per type, Purpose (App Functionality), Linked (Yes), Tracking (No).
Reopen later via the **Edit** button on the App Privacy summary to add a type.

### What iOS gets vs Android

`getClockAnchor` returns:
- `wallMs` — phone clock (spoofable).
- `elapsedMs` — `mach_continuous_time()`, monotonic and counts through sleep (the
  iOS equivalent of Android `elapsedRealtime`; the real tamper detector).
- `bootCount` — **-1** (iOS has no boot counter; the backend infers a reboot from
  `elapsedMs` resetting).

`getTimeSettings` returns nulls (iOS exposes no "automatic date & time" setting, and
there is no mock-location flag). So iOS keeps the monotonic cross-check (the actual
defense) but not the cheap `auto_time_off` / `mocked` early flags — acceptable, since
iOS is harder to tamper with and the cross-check detects the manipulation itself.

---

## 4.2 Camera exposure (cross-platform — no extra setup)

The face-metered auto-exposure (`src/facial/utils/exposureControl.ts` + the `exposure` prop
on the `<Camera>`) is pure JS plus a vision-camera prop that exists on **both**
platforms (iOS maps it to `AVCaptureDevice.exposureTargetBias`). It works on iOS
with no native setup. **Not yet device-tested on iOS** — the EV range differs from
Android, so field-tune if needed. Note the screen **fill-light** brightness boost is
Android-only (`ScreenBrightnessModule`); iOS has no equivalent native module.

---

## 5. Configure signing

1. In Xcode, select the `Facial` target → **Signing & Capabilities**
2. Team: select your Apple ID
3. Bundle Identifier: `co.solenium.facial`
4. Xcode will auto-manage provisioning profile

---

## 6. Trust developer on iPhone

First time only:

1. Settings → General → VPN & Device Management
2. Find your Apple ID → **Trust**

---

## 7. Connect iPhone and run

```bash
# Start Metro bundler
npx react-native start --reset-cache

# In a separate terminal — run on connected iPhone
npx react-native run-ios --device
```

Or open `ios/Facial.xcworkspace` in Xcode, select your iPhone as the target device, press **Run**.

---

## 8. Monitor JS errors

```bash
# Via Metro — errors show in the Metro terminal directly

# Or via device logs in Xcode:
# Window → Devices and Simulators → select iPhone → Open Console
# Filter by: Facial
```

---

## Known iOS Issues

| Issue | Status | Fix |
|-------|--------|-----|
| ONNX model loading | Fixed | `RNFS.MainBundlePath` used on iOS |
| TFLite BlazeFace model | Needs testing | Must be in Copy Bundle Resources |
| Antispoofing model | N/A | Disabled in code — not loaded or required |
| `op-sqlite` WAL mode | Needs testing | Should work, verify on device |
| Camera permission | Configured | `NSCameraUsageDescription` already present |
| GPS permission | Configured | `NSLocationWhenInUseUsageDescription` already present |
| Photo storage (`DocumentDirectoryPath/registros/`) | Needs testing | Photos saved locally before upload; verify path is writable |

### Check Info.plist permissions

Open `ios/Facial/Info.plist` and verify these keys exist:

```xml
<key>NSCameraUsageDescription</key>
<string>ZenTrack necesita acceso a la cámara para el reconocimiento facial</string>

<key>NSLocationWhenInUseUsageDescription</key>
<string>ZenTrack necesita tu ubicación para validar que el registro se haga dentro del proyecto seleccionado.</string>
```

Both keys are already present in the current `Info.plist`. The app only requests `whenInUse` location authorization — `NSLocationAlwaysAndWhenInUseUsageDescription` is not needed.

---

## Features Added After Initial iOS Setup

### Photo capture
When a worker checks in/out, the app takes a JPEG snapshot and saves it to `DocumentDirectoryPath/registros/<cedula>-<timestamp>.jpg`. The photo is attached to the API POST as a `file` field and deleted locally after a successful upload.

### Biometric consent fields
When a persona has accepted consent, the API POST includes:
- `biometric_authorization: true`
- `biometric_consent_at: <ISO timestamp>`
- `biometric_consent_version: <version string>`

These fields are stored in the `personas` table (columns added in DB migration v8).

### Tamper-resistant attendance time (anti-clock-spoofing)

Each check-in/out sends a clock anchor so the backend can verify/reconstruct the
true time even if the user winds the offline wall clock: `checkin_wall_ms`,
`checkin_elapsed_ms` (monotonic), `checkin_boot_count`, plus `publish_elapsed_ms` /
`publish_boot_count` at publish time, and the `mocked` / `auto_time_off` /
`clock_suspect` flags. On iOS the monotonic value comes from the `TimeIntegrity`
native module (`mach_continuous_time`); see section 4.1 for the REQUIRED Xcode
target setup. DB columns added in migration v14 (`wall_ms`, `elapsed_ms`,
`boot_count`, `mocked`, `auto_time_off`, `clock_suspect`).

### Location cache (instant check-in)

A foreground `watchPosition` keeps the latest GPS fix cached so check-in doesn't
cold-start a fix. Freshness is gated by the monotonic clock (≤20 s) so a stale fix
from another location can't be reused. Cross-platform; no iOS-specific setup.

---

## Troubleshooting

**`pod install` fails with onnxruntime error:**
```bash
# onnxruntime-react-native has iOS support — if pod fails, check version compatibility
# Try: cd ios && pod repo update && pod install
```

**App crashes on launch (model not found):**
- Verify both model files appear in Build Phases → Copy Bundle Resources
- Clean build: Xcode → Product → Clean Build Folder (⇧⌘K), then run again

**`CodeSign` error:**
- Xcode → Preferences → Accounts → add your Apple ID
- Select your team in Signing & Capabilities

**Metro connection refused on device:**
```bash
# iPhone must be on same WiFi as Mac, or use USB
# USB: trust the Mac on the iPhone prompt, then run again
```
