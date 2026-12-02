package co.solenium.facial

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.util.Log
import com.facebook.react.HeadlessJsTaskService
import com.google.android.gms.location.GeofencingEvent

/**
 * Where Google Play services delivers a geofence transition, with the app open, in the background
 * or killed. It does not judge anything: it hands the reading that triggered it to JS (the headless
 * task of src/onsite/presence/background.ts), which judges it with the same rules as a reading taken
 * on screen and drops it. The reading travels in the service's Intent, in memory: nothing is
 * written, and nothing of it is logged.
 */
class KlimaGeofenceReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val event = GeofencingEvent.fromIntent(intent) ?: return
    if (event.hasError()) return
    val location = event.triggeringLocation ?: return
    val reading =
      Bundle().apply {
        putDouble(KEY_LATITUDE, location.latitude)
        putDouble(KEY_LONGITUDE, location.longitude)
        if (location.hasAccuracy()) putDouble(KEY_ACCURACY_M, location.accuracy.toDouble())
        putDouble(KEY_AT, location.time.toDouble())
      }
    val service = Intent(context, KlimaPresenceTaskService::class.java).putExtras(reading)
    try {
      context.startService(service)
      // Held until the task ends (or its timeout): what the delivery needs, no more.
      HeadlessJsTaskService.acquireWakeLockNow(context)
    } catch (e: IllegalStateException) {
      // Android refused to start a service from the background: this transition is lost (the next
      // reading on screen, or the next transition, judges again). No position in the message.
      Log.w(TAG, "No se pudo despertar la app para un ingreso: ${e.javaClass.simpleName}")
    }
  }

  companion object {
    private const val TAG = "KlimaGeofence"
    const val KEY_LATITUDE = "latitude"
    const val KEY_LONGITUDE = "longitude"
    const val KEY_ACCURACY_M = "accuracyM"
    const val KEY_AT = "at"
  }
}
