package co.solenium.facial

import android.os.SystemClock
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Time-integrity signals for tamper-resistant attendance.
 *
 * The phone wall clock is user-settable, so an offline user can wind it to fake a
 * check-in time. Two tamper-resistant signals defend against that — neither needs
 * a satellite lock or network, so they work on any device, indoors, offline:
 *
 *  - getClockAnchor: pairs the spoofable wall clock with the MONOTONIC clock
 *    (SystemClock.elapsedRealtime — ms since boot, counts through deep sleep, has
 *    no user/app API to change) and the BOOT_COUNT (increments every reboot, needs
 *    WRITE_SECURE_SETTINGS to alter). The backend compares wall-vs-monotonic across
 *    a user's check-ins (same boot) and reconstructs the true time from one online
 *    anchor, so a faked wall clock is detected/corrected. elapsedRealtime also
 *    gives an unspoofable "freshness" age for the cached GPS fix.
 *  - getTimeSettings: whether "automatic date & time" is ON. Setting the clock by
 *    hand requires turning it OFF, so autoTime=false is a tamper flag.
 *
 * Android-only. iOS exposes neither the auto-time setting nor BOOT_COUNT.
 */
class TimeIntegrityModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName() = NAME

  /**
   * Whether the system keeps date/time (and zone) automatically. Manual clock
   * changes require auto-time OFF, so autoTime=false flags a tampered clock.
   */
  @ReactMethod
  fun getTimeSettings(promise: Promise) {
    try {
      val cr = reactContext.contentResolver
      // Default to 1 (auto on) when unreadable so we don't false-flag.
      val autoTime = Settings.Global.getInt(cr, Settings.Global.AUTO_TIME, 1) == 1
      val autoTimeZone = Settings.Global.getInt(cr, Settings.Global.AUTO_TIME_ZONE, 1) == 1
      val map = Arguments.createMap()
      map.putBoolean("autoTime", autoTime)
      map.putBoolean("autoTimeZone", autoTimeZone)
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("TIME_SETTINGS_ERROR", e)
    }
  }

  /**
   * One snapshot, same instant: the wall clock (spoofable), the monotonic clock
   * (tamper-proof, ms since boot), and the boot counter (so the backend knows when
   * the monotonic clock reset). Used for the backend cross-check and for measuring
   * GPS-fix freshness with a clock the user can't wind.
   */
  @ReactMethod
  fun getClockAnchor(promise: Promise) {
    try {
      val cr = reactContext.contentResolver
      val map = Arguments.createMap()
      map.putDouble("wallMs", System.currentTimeMillis().toDouble())
      map.putDouble("elapsedMs", SystemClock.elapsedRealtime().toDouble())
      map.putInt("bootCount", Settings.Global.getInt(cr, Settings.Global.BOOT_COUNT, -1))
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("CLOCK_ANCHOR_ERROR", e)
    }
  }

  companion object {
    const val NAME = "TimeIntegrity"
  }
}
