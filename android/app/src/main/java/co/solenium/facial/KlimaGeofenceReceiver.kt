package co.solenium.facial

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.location.Location
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.util.Log
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofenceStatusCodes
import com.google.android.gms.location.GeofencingEvent

/**
 * Where Google Play services delivers a geofence transition, with the app open, in the background
 * or killed. It does not judge anything: it hands the reading that triggered it, the transition,
 * the circles that fired, the trusted watch epoch (then moves it: KlimaGeofences.delivered) and the
 * clock and simulation signals to a JobScheduler job
 * (KlimaPresenceJobService), whose JS task judges it with the same rules as a reading taken on
 * screen and drops it. The reading travels in memory only (the job's transient extras): nothing is
 * written, and nothing of it is logged.
 *
 * GEOFENCE_NOT_AVAILABLE (location turned off, the network provider disabled, Play services data
 * cleared): the system dropped every geofence. The module is told, so the next plan adds them all.
 */
class KlimaGeofenceReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val event = GeofencingEvent.fromIntent(intent) ?: return
    if (event.hasError()) {
      if (event.errorCode == GeofenceStatusCodes.GEOFENCE_NOT_AVAILABLE) {
        KlimaGeofences.dropped(context.applicationContext)
      }
      return
    }
    val transition =
      when (event.geofenceTransition) {
        Geofence.GEOFENCE_TRANSITION_ENTER -> TRANSITION_ENTER
        Geofence.GEOFENCE_TRANSITION_EXIT -> TRANSITION_EXIT
        Geofence.GEOFENCE_TRANSITION_DWELL -> TRANSITION_DWELL
        else -> return
      }
    // The trusted epoch this transition came under (none in a process that has not registered the
    // set itself); the epoch moves here, even for a transition that cannot be judged.
    val watchEpoch = KlimaGeofences.delivered(context)
    val location = event.triggeringLocation ?: return
    // Circle ids («inner:<farm id>»…): company data, not a position.
    val circleIds = event.triggeringGeofences?.map { it.requestId }?.toTypedArray() ?: emptyArray()
    val reading =
      Bundle().apply {
        putDouble(KEY_LATITUDE, location.latitude)
        putDouble(KEY_LONGITUDE, location.longitude)
        if (location.hasAccuracy()) putDouble(KEY_ACCURACY_M, location.accuracy.toDouble())
        putDouble(KEY_AT, location.time.toDouble())
        putString(KEY_TRANSITION, transition)
        putStringArray(KEY_CIRCLE_IDS, circleIds)
        // JS trusts it only if the farm was watched in it.
        watchEpoch?.let { putInt(KEY_WATCH_EPOCH, it) }
        // Not positions: the signals that let the server tell a doctored clock or position.
        putBoolean(KEY_MOCKED, isMock(location))
        putDouble(KEY_ELAPSED_MS, location.elapsedRealtimeNanos / NANOS_PER_MS)
        val bootCount = KlimaGeofences.bootCount(context)
        if (bootCount >= 0) putInt(KEY_BOOT_COUNT, bootCount)
        val autoTime = Settings.Global.getInt(context.contentResolver, Settings.Global.AUTO_TIME, -1)
        if (autoTime >= 0) putBoolean(KEY_AUTO_TIME, autoTime == 1)
      }
    if (!KlimaPresenceJobService.schedule(context, reading)) {
      // The system refused the job: this transition is lost, so the watch is broken; the next
      // reading judges again and trusts no silence from before.
      KlimaGeofences.bumpWatch(context)
      Log.w(TAG, "No se pudo programar el registro de un ingreso.")
    }
  }

  @Suppress("DEPRECATION")
  private fun isMock(location: Location): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) location.isMock else location.isFromMockProvider

  companion object {
    private const val TAG = "KlimaGeofence"
    private const val NANOS_PER_MS = 1_000_000.0
    private const val TRANSITION_ENTER = "enter"
    private const val TRANSITION_EXIT = "exit"
    private const val TRANSITION_DWELL = "dwell"
    private const val KEY_LATITUDE = "latitude"
    private const val KEY_LONGITUDE = "longitude"
    private const val KEY_ACCURACY_M = "accuracyM"
    private const val KEY_AT = "at"
    private const val KEY_TRANSITION = "transition"
    private const val KEY_CIRCLE_IDS = "circleIds"
    private const val KEY_WATCH_EPOCH = "watchEpoch"
    private const val KEY_MOCKED = "mocked"
    private const val KEY_ELAPSED_MS = "elapsedMs"
    private const val KEY_BOOT_COUNT = "bootCount"
    private const val KEY_AUTO_TIME = "autoTime"
  }
}
