import Foundation
import React

/**
 * Time-integrity signals for tamper-resistant attendance (iOS).
 *
 * The phone wall clock is user-settable, so offline a user can wind it to fake a
 * check-in time. `getClockAnchor` pairs the spoofable wall clock with the MONOTONIC
 * clock (`mach_continuous_time`, which advances at real speed AND keeps counting
 * through sleep — the iOS equivalent of Android's `elapsedRealtime`, with no
 * user/app API to change it). The backend cross-checks wall-vs-monotonic across a
 * user's check-ins and reconstructs the true time from one online anchor, so a
 * faked wall clock is detected/corrected. The same monotonic value gives an
 * unspoofable freshness age for the cached GPS fix.
 *
 * iOS has NO boot counter (Android BOOT_COUNT) — bootCount is -1; the backend
 * infers a reboot from `elapsedMs` resetting (it restarts at boot). iOS also
 * exposes NO "automatic date & time" setting, so `getTimeSettings` returns nulls.
 */
@objc(TimeIntegrity)
class TimeIntegrity: NSObject {

  @objc static func requiresMainQueueSetup() -> Bool { return false }

  /// Monotonic milliseconds that keep counting through sleep (≈ elapsedRealtime).
  private func continuousMs() -> Double {
    var info = mach_timebase_info_data_t()
    mach_timebase_info(&info)
    let ticks = mach_continuous_time()
    let nanos = Double(ticks) * Double(info.numer) / Double(info.denom)
    return nanos / 1_000_000.0
  }

  /// One snapshot, same instant: wall clock (spoofable) + monotonic clock
  /// (tamper-proof). bootCount is -1 (iOS has no boot counter).
  @objc(getClockAnchor:rejecter:)
  func getClockAnchor(_ resolve: RCTPromiseResolveBlock,
                      rejecter reject: RCTPromiseRejectBlock) {
    let wallMs = Date().timeIntervalSince1970 * 1000.0
    resolve([
      "wallMs": wallMs,
      "elapsedMs": continuousMs(),
      "bootCount": -1
    ])
  }

  /// iOS exposes neither the auto-time nor auto-time-zone setting to apps; return
  /// nulls so JS treats them as unknown (the monotonic cross-check is the real
  /// detector, so this flag isn't required on iOS).
  @objc(getTimeSettings:rejecter:)
  func getTimeSettings(_ resolve: RCTPromiseResolveBlock,
                       rejecter reject: RCTPromiseRejectBlock) {
    resolve([
      "autoTime": NSNull(),
      "autoTimeZone": NSNull()
    ])
  }
}
