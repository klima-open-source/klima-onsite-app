package co.solenium.facial

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * A reboot (or an update of the app) clears every geofence: the kept ones go back. Shipped disabled
 * (android:enabled="false"): KlimaGeofences enables it only while there are geofences to put back,
 * or a removal Play services never confirmed (then it only forgets the list and switches itself
 * off), so a phone without the record (attendance only, signed out, «Ahora no») is never woken at
 * boot for long.
 */
class KlimaGeofenceBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED &&
      intent.action != Intent.ACTION_MY_PACKAGE_REPLACED
    ) {
      return
    }
    val pending = goAsync()
    try {
      KlimaGeofences.restore(context.applicationContext) { error ->
        if (error != null) Log.w(TAG, "No se pudieron volver a poner las geocercas: ${error.javaClass.simpleName}")
        pending.finish()
      }
    } catch (e: Exception) {
      // Without the permission any more: nothing to put back.
      Log.w(TAG, "No se pudieron volver a poner las geocercas: ${e.javaClass.simpleName}")
      pending.finish()
    }
  }

  companion object {
    private const val TAG = "KlimaGeofence"
  }
}
