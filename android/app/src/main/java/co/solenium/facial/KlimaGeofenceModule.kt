package co.solenium.facial

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray

/**
 * The farm-entry record's geofences, for JS (src/platform/geofences.ts). Three calls: make the
 * system's geofences these (only what changed is sent; resolves with the watch epoch, or null when a
 * transition arrived meanwhile), remove them all (nothing at all when there are none), and read the
 * trusted watch epoch (null until this process registered them itself). The circles are farms'
 * points and radii; no position of the person crosses this bridge in this direction.
 */
class KlimaGeofenceModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName() = NAME

  @ReactMethod
  fun replace(regions: ReadableArray, dwellMs: Double, promise: Promise) {
    val parsed =
      try {
        (0 until regions.size()).map { index ->
          val region = regions.getMap(index) ?: throw IllegalArgumentException("region $index")
          KlimaGeofences.Region(
            region.getString("id") ?: throw IllegalArgumentException("id $index"),
            region.getDouble("latitude"),
            region.getDouble("longitude"),
            region.getDouble("radiusM"),
            region.getString("watch") ?: throw IllegalArgumentException("watch $index"),
          )
        }
      } catch (e: Exception) {
        promise.reject(ERROR_BAD_REGIONS, e)
        return
      }
    try {
      KlimaGeofences.replace(reactContext.applicationContext, parsed, dwellMs.toInt()) { error, epoch ->
        if (error == null) promise.resolve(epoch) else promise.reject(ERROR_SYSTEM, error)
      }
    } catch (e: Exception) {
      // A SecurityException without the location permission, or Play services missing.
      promise.reject(ERROR_SYSTEM, e)
    }
  }

  /** The trusted watch epoch now, or null when none is (see KlimaGeofences.trustedEpoch). */
  @ReactMethod
  fun watchEpoch(promise: Promise) {
    KlimaGeofences.readTrustedEpoch(reactContext.applicationContext) { epoch -> promise.resolve(epoch) }
  }

  @ReactMethod
  fun clear(promise: Promise) {
    KlimaGeofences.clear(reactContext.applicationContext) { error ->
      if (error == null) promise.resolve(null) else promise.reject(ERROR_SYSTEM, error)
    }
  }

  companion object {
    const val NAME = "KlimaGeofence"
    private const val ERROR_BAD_REGIONS = "GEOFENCE_BAD_REGIONS"
    private const val ERROR_SYSTEM = "GEOFENCE_SYSTEM"
  }
}
