package co.solenium.facial

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import org.json.JSONArray
import org.json.JSONObject

/**
 * The farm-entry record's geofences (src/onsite/presence/geofence-plan.ts decides them; this only
 * hands them to Google Play services' GeofencingClient and keeps them for a reboot).
 *
 * Every circle is a FARM's point and radius: company data, never a person's position. They are
 * kept in this app's SharedPreferences only so that a reboot (which clears every geofence) can put
 * them back; JS clears them on sign-out, on «Ahora no» and when the account does not record entries.
 *
 * Only what changed is sent to the system: re-adding an unchanged circle would fire its initial
 * trigger again and wake the app for nothing.
 */
object KlimaGeofences {
  private const val PREFS = "klima_geofences"
  private const val KEY_REGIONS = "regions"
  private const val KEY_DWELL_MS = "dwell_ms"
  private const val WATCH_DEPARTURE = "departure"
  private const val REQUEST_CODE = 4107

  data class Region(
    val id: String,
    val latitude: Double,
    val longitude: Double,
    val radiusM: Double,
    val watch: String,
  ) {
    val departure: Boolean
      get() = watch == WATCH_DEPARTURE

    fun toJson(): JSONObject =
      JSONObject()
        .put("id", id)
        .put("latitude", latitude)
        .put("longitude", longitude)
        .put("radiusM", radiusM)
        .put("watch", watch)

    companion object {
      fun fromJson(json: JSONObject): Region =
        Region(
          json.getString("id"),
          json.getDouble("latitude"),
          json.getDouble("longitude"),
          json.getDouble("radiusM"),
          json.getString("watch"),
        )
    }
  }

  private fun pendingIntent(context: Context): PendingIntent {
    val intent = Intent(context, KlimaGeofenceReceiver::class.java)
    // Play services fills the intent with the transition: it must be mutable on Android 12+.
    val flags =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
      } else {
        PendingIntent.FLAG_UPDATE_CURRENT
      }
    return PendingIntent.getBroadcast(context, REQUEST_CODE, intent, flags)
  }

  private fun stored(context: Context): List<Region> {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val raw = prefs.getString(KEY_REGIONS, null) ?: return emptyList()
    return try {
      val array = JSONArray(raw)
      (0 until array.length()).map { Region.fromJson(array.getJSONObject(it)) }
    } catch (e: Exception) {
      emptyList()
    }
  }

  private fun storedDwellMs(context: Context): Int =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt(KEY_DWELL_MS, 0)

  private fun store(context: Context, regions: List<Region>, dwellMs: Int) {
    val array = JSONArray()
    regions.forEach { array.put(it.toJson()) }
    context
      .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit()
      .putString(KEY_REGIONS, array.toString())
      .putInt(KEY_DWELL_MS, dwellMs)
      .apply()
  }

  private fun geofenceOf(region: Region, dwellMs: Int): Geofence {
    val builder =
      Geofence.Builder()
        .setRequestId(region.id)
        .setCircularRegion(region.latitude, region.longitude, region.radiusM.toFloat())
        .setExpirationDuration(Geofence.NEVER_EXPIRE)
    return if (region.departure) {
      builder.setTransitionTypes(Geofence.GEOFENCE_TRANSITION_EXIT).build()
    } else {
      builder
        .setTransitionTypes(
          Geofence.GEOFENCE_TRANSITION_ENTER or
            Geofence.GEOFENCE_TRANSITION_DWELL or
            Geofence.GEOFENCE_TRANSITION_EXIT
        )
        .setLoiteringDelay(dwellMs)
        .build()
    }
  }

  /**
   * Makes the system's geofences these, sending only what changed. Arrival circles fire at once if
   * the phone is already inside; departure circles if it is already outside. Throws a
   * SecurityException without the location permission.
   */
  @SuppressLint("MissingPermission")
  fun replace(
    context: Context,
    regions: List<Region>,
    dwellMs: Int,
    onDone: (Exception?) -> Unit,
  ) {
    val before = if (storedDwellMs(context) == dwellMs) stored(context) else emptyList()
    val unchanged = before.toSet()
    val gone = (before.map { it.id }.toSet() - regions.map { it.id }.toSet()).toList()
    val changed = regions.filter { it !in unchanged }
    val client = LocationServices.getGeofencingClient(context)
    val intent = pendingIntent(context)
    val steps = mutableListOf<() -> com.google.android.gms.tasks.Task<Void>>()
    if (gone.isNotEmpty()) steps.add { client.removeGeofences(gone) }
    val arrivals = changed.filter { !it.departure }
    val departures = changed.filter { it.departure }
    if (arrivals.isNotEmpty()) {
      steps.add {
        client.addGeofences(
          GeofencingRequest.Builder()
            .setInitialTrigger(
              GeofencingRequest.INITIAL_TRIGGER_ENTER or GeofencingRequest.INITIAL_TRIGGER_DWELL
            )
            .addGeofences(arrivals.map { geofenceOf(it, dwellMs) })
            .build(),
          intent,
        )
      }
    }
    if (departures.isNotEmpty()) {
      steps.add {
        client.addGeofences(
          GeofencingRequest.Builder()
            .setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_EXIT)
            .addGeofences(departures.map { geofenceOf(it, dwellMs) })
            .build(),
          intent,
        )
      }
    }
    runInOrder(steps) { error ->
      // Kept only once the system took them: after a failure, the next call sends them all again.
      if (error == null) {
        store(context, regions, dwellMs)
      } else {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
      }
      onDone(error)
    }
  }

  private fun runInOrder(
    steps: List<() -> com.google.android.gms.tasks.Task<Void>>,
    onDone: (Exception?) -> Unit,
  ) {
    if (steps.isEmpty()) {
      onDone(null)
      return
    }
    try {
      steps
        .first()()
        .addOnCompleteListener { task ->
          if (task.isSuccessful) runInOrder(steps.drop(1), onDone) else onDone(task.exception)
        }
    } catch (e: Exception) {
      onDone(e)
    }
  }

  /**
   * Removes every geofence of the record from the system (also any a failed call may have left
   * half-added) and forgets them. Writes no file when there were none to forget.
   */
  fun clear(context: Context, onDone: (Exception?) -> Unit) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    if (prefs.contains(KEY_REGIONS) || prefs.contains(KEY_DWELL_MS)) prefs.edit().clear().apply()
    try {
      LocationServices.getGeofencingClient(context)
        .removeGeofences(pendingIntent(context))
        .addOnCompleteListener { task -> onDone(if (task.isSuccessful) null else task.exception) }
    } catch (e: Exception) {
      onDone(e)
    }
  }

  /** After a reboot (or an update of the app) every geofence is gone: the kept ones go back. */
  fun restore(context: Context, onDone: (Exception?) -> Unit) {
    val regions = stored(context)
    if (regions.isEmpty()) {
      onDone(null)
      return
    }
    val dwellMs = storedDwellMs(context)
    // Nothing is "unchanged" for a system that just lost them all.
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
    replace(context, regions, dwellMs, onDone)
  }
}
