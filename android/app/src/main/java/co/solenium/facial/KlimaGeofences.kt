package co.solenium.facial

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.tasks.Task
import org.json.JSONArray
import org.json.JSONObject

/**
 * The farm-entry record's geofences (src/onsite/presence/geofence-plan.ts decides them; this only
 * hands them to Google Play services' GeofencingClient and keeps them for a reboot).
 *
 * Every circle is a FARM's point and radius: company data, never a person's position. They are
 * kept in this app's SharedPreferences only so that a reboot (which clears every geofence) can put
 * them back. What is kept says as little as possible about where the phone was:
 * - sorted by farm id, never in the order they were chosen (that order would rank the farms by
 *   distance from the phone);
 * - written only when the set (or a circle of it) changes, so the file's time says no more than
 *   when the set last changed;
 * - no time, no distance, no reading. What remains is which farms were chosen: with more farms in
 *   the catalog than slots, the coarse region they surround — Play services keeps the same set.
 *
 * Only what changed is sent to the system (re-adding an unchanged circle fires its initial trigger
 * again). The first call in a process, and any call after the system dropped them
 * (GEOFENCE_NOT_AVAILABLE: location turned off, Play services data cleared) or after a failure,
 * removes everything first and adds the whole set: the system's state is unknown then.
 *
 * Every operation runs one at a time on the main thread, in order: two plans (the app and a
 * transition) or a plan and a boot restore never interleave between reading and writing the list.
 *
 * The WATCH EPOCH (a counter in its own small prefs file, with the boot it moved in; not a time, not
 * a position) moves whenever the system's geofences may have stopped watching, or a transition may
 * not be judged in order: every registration from nothing (the first plan of a process, after a
 * failure, after GEOFENCE_NOT_AVAILABLE), every restore after a reboot or an update, a changed
 * departure circle, every clear that had something to remove, every transition delivered, and every
 * transition whose job was lost or refused. A plan resolves with the epoch it left (none when a
 * transition was delivered while it ran: nothing is confirmed under it). A reading or a
 * transition carries the TRUSTED epoch (`trustedEpoch`), which is none at all until this process has
 * registered the set itself, and none after a reboot: a force-stop, an OEM kill, a reboot whose boot
 * receiver never ran or a silent Play services drop leave no trace a new process could read, so a
 * new process inherits no trust. JS trusts an exit, or a silence, only under the epoch a farm's
 * circles were registered in right after the phone was seen on it: the initial EXIT a
 * re-registration fires for a phone already outside never dates a departure, and a transition that
 * runs late (or never) cannot let a stay bridge it, since everything after its delivery is a new
 * epoch.
 *
 * Nothing is created for a phone that never handed geofences to the system (attendance only, no
 * Klima session, «Ahora no»): `clear` then writes no file, moves no epoch and leaves the boot
 * receiver as it shipped, and reading the epoch never creates its file.
 */
object KlimaGeofences {
  private const val PREFS = "klima_geofences"
  private const val KEY_REGIONS = "regions"
  private const val KEY_DWELL_MS = "dwell_ms"
  /**
   * A removal was asked for and Play services has not confirmed it: at the next boot (or update) the
   * list is forgotten and the boot receiver switches itself off, and nothing is put back.
   */
  private const val KEY_REMOVE_PENDING = "remove_pending"
  private const val WATCH_PREFS = "klima_geofence_watch"
  private const val KEY_WATCH_EPOCH = "epoch"
  /** The boot count when the epoch last moved: a reboot breaks the watch even if nothing here ran. */
  private const val KEY_WATCH_BOOT = "boot"
  /** src/platform/geofences.ts, `GeofenceWatch`. */
  private const val WATCH_ARRIVAL = "arrival"
  private const val WATCH_INNER = "inner"
  private const val REQUEST_CODE = 4107

  data class Region(
    val id: String,
    val latitude: Double,
    val longitude: Double,
    val radiusM: Double,
    val watch: String,
  ) {
    /** Inner and outer circles wait for an exit from the start; arrival circles for an entry. */
    val departure: Boolean
      get() = watch != WATCH_ARRIVAL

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

  private val main = Handler(Looper.getMainLooper())
  private val queue = ArrayDeque<(() -> Unit) -> Unit>()
  private var running = false

  /**
   * Whether the system's geofences are known to match the kept list, because THIS process registered
   * them (from nothing, moving the epoch): only then is any epoch trusted.
   */
  @Volatile private var synced = false

  /**
   * This process handed geofences to the system, or the system delivered one of theirs: a clear has
   * something to remove.
   */
  @Volatile private var touched = false

  /** GEOFENCE_NOT_AVAILABLE seen in this process (main thread only): a plan that spans one failed. */
  private var drops = 0

  /** Transitions delivered in this process (main thread only): a plan that spans one confirms nothing. */
  private var deliveries = 0

  /** Runs `operation` after every earlier one finished; `operation` calls its argument when done. */
  private fun enqueue(operation: (() -> Unit) -> Unit) {
    main.post {
      queue.addLast(operation)
      if (!running) next()
    }
  }

  private fun next() {
    val operation = queue.removeFirstOrNull()
    if (operation == null) {
      running = false
      return
    }
    running = true
    var finished = false
    val done = {
      main.post {
        if (!finished) {
          finished = true
          next()
        }
      }
    }
    try {
      operation { done() }
    } catch (e: Exception) {
      done()
    }
  }

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun watchPrefs(context: Context) = context.getSharedPreferences(WATCH_PREFS, Context.MODE_PRIVATE)

  /** The phone's boot count (Android 7+), or -1. Not a position: it tells a reboot. */
  fun bootCount(context: Context): Int =
    Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, -1)

  /** The watch epoch now (0 before the first registration). Reading it creates no file. */
  private fun watchEpoch(context: Context): Int = watchPrefs(context).getInt(KEY_WATCH_EPOCH, 0)

  /**
   * The epoch a reading or a transition may be trusted under now, or null when none may be: this
   * process has not registered the set itself (a new process inherits no trust), or the phone booted
   * again since the epoch last moved. Reading it creates no file.
   */
  fun trustedEpoch(context: Context): Int? {
    if (!synced) return null
    val boot = bootCount(context)
    if (boot >= 0 && watchPrefs(context).getInt(KEY_WATCH_BOOT, -1) != boot) return null
    return watchEpoch(context)
  }

  /** The trusted epoch, in order with the plans (for JS: src/platform/geofences.ts). */
  fun readTrustedEpoch(context: Context, onDone: (Int?) -> Unit) {
    enqueue { finished ->
      onDone(trustedEpoch(context))
      finished()
    }
  }

  /** The watch may have broken: every exit or silence before this is no longer trusted. */
  fun bumpWatch(context: Context) {
    val watch = watchPrefs(context)
    watch
      .edit()
      .putInt(KEY_WATCH_EPOCH, watch.getInt(KEY_WATCH_EPOCH, 0) + 1)
      .putInt(KEY_WATCH_BOOT, bootCount(context))
      .apply()
  }

  /**
   * A transition was delivered (main thread, by the receiver): the epoch it came under, or null when
   * none is trusted; then the epoch moves. Its job may run after a newer reading, or never: no reading
   * after this delivery is trusted until the farm is seen and registered again.
   */
  fun delivered(context: Context): Int? {
    val epoch = trustedEpoch(context)
    deliveries += 1
    // A delivery proves something is registered: a clear in this process must remove it.
    touched = true
    bumpWatch(context)
    return epoch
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

  /** The kept list, or null when there is none or it cannot be read (the system's state is unknown). */
  private fun stored(context: Context): List<Region>? {
    val raw = prefs(context).getString(KEY_REGIONS, null) ?: return null
    return try {
      val array = JSONArray(raw)
      (0 until array.length()).map { Region.fromJson(array.getJSONObject(it)) }
    } catch (e: Exception) {
      null
    }
  }

  private fun storedDwellMs(context: Context): Int = prefs(context).getInt(KEY_DWELL_MS, 0)

  /** Writes the list only if it differs from the kept one: the file changes no more often than the set. */
  private fun store(context: Context, regions: List<Region>, dwellMs: Int) {
    if (stored(context) == regions && storedDwellMs(context) == dwellMs) return
    val array = JSONArray()
    regions.forEach { array.put(it.toJson()) }
    prefs(context).edit().putString(KEY_REGIONS, array.toString()).putInt(KEY_DWELL_MS, dwellMs).apply()
  }

  private fun hasStored(context: Context): Boolean {
    val kept = prefs(context)
    return kept.contains(KEY_REGIONS) || kept.contains(KEY_DWELL_MS) || kept.contains(KEY_REMOVE_PENDING)
  }

  private fun removePending(context: Context): Boolean = prefs(context).getBoolean(KEY_REMOVE_PENDING, false)

  private fun forgetStored(context: Context) {
    if (hasStored(context)) prefs(context).edit().clear().apply()
  }

  private fun bootReceiver(context: Context) = ComponentName(context, KlimaGeofenceBootReceiver::class.java)

  private fun bootRestoreEnabled(context: Context): Boolean =
    try {
      context.packageManager.getComponentEnabledSetting(bootReceiver(context)) ==
        PackageManager.COMPONENT_ENABLED_STATE_ENABLED
    } catch (e: Exception) {
      false
    }

  /**
   * The boot receiver wakes the app at boot only while there are geofences to put back. Its state is
   * written only when it changes, and switching it off returns it to the manifest's default (off).
   */
  private fun bootRestore(context: Context, enabled: Boolean) {
    if (bootRestoreEnabled(context) == enabled) return
    val state =
      if (enabled) {
        PackageManager.COMPONENT_ENABLED_STATE_ENABLED
      } else {
        PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
      }
    try {
      context.packageManager.setComponentEnabledSetting(bootReceiver(context), state, PackageManager.DONT_KILL_APP)
    } catch (e: Exception) {
      // A build without the receiver (the background build switched off): nothing to wake.
    }
  }

  private fun geofenceOf(region: Region, dwellMs: Int): Geofence {
    val builder =
      Geofence.Builder()
        .setRequestId(region.id)
        .setCircularRegion(region.latitude, region.longitude, region.radiusM.toFloat())
        .setExpirationDuration(Geofence.NEVER_EXPIRE)
    return if (region.watch == WATCH_INNER) {
      // The farm's radius once entered: its exit is the crossing, its entry a quick return.
      builder
        .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_EXIT or Geofence.GEOFENCE_TRANSITION_ENTER)
        .build()
    } else if (region.departure) {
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

  private fun runInOrder(steps: List<() -> Task<Void>>, onDone: (Exception?) -> Unit) {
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

  @SuppressLint("MissingPermission")
  private fun apply(
    context: Context,
    wanted: List<Region>,
    dwellMs: Int,
    onDone: (Exception?) -> Unit,
  ) {
    val regions = wanted.sortedBy { it.id }
    touched = true
    val dropsAtStart = drops
    val kept = if (synced && storedDwellMs(context) == dwellMs) stored(context) else null
    val client = LocationServices.getGeofencingClient(context)
    val intent = pendingIntent(context)
    val steps = mutableListOf<() -> Task<Void>>()
    val toAdd: List<Region>
    if (kept == null) {
      // Unknown state: start from nothing, so no stale geofence survives (and none is missing).
      // The watch starts over: what fires from now on (initial triggers included) is a new epoch.
      bumpWatch(context)
      steps.add { client.removeGeofences(intent) }
      toAdd = regions
    } else {
      val gone = (kept.map { it.id }.toSet() - regions.map { it.id }.toSet()).toList()
      if (gone.isNotEmpty()) steps.add { client.removeGeofences(gone) }
      val unchanged = kept.toSet()
      toAdd = regions.filter { it !in unchanged }
      // A departure circle that changed (an admin corrected a radius) fires its initial EXIT again
      // with no crossing behind it: it must not come under the epoch the farm is watched in.
      val keptIds = kept.map { it.id }.toSet()
      if (toAdd.any { it.departure && it.id in keptIds }) bumpWatch(context)
    }
    val arrivals = toAdd.filter { !it.departure }
    val departures = toAdd.filter { it.departure }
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
    runInOrder(steps) { stepError ->
      // The system dropped them while this plan ran (GEOFENCE_NOT_AVAILABLE): it did not take.
      val error = stepError ?: if (drops != dropsAtStart) IllegalStateException("dropped") else null
      if (error == null) {
        synced = true
        if (regions.isEmpty()) {
          forgetStored(context)
        } else {
          store(context, regions, dwellMs)
          // A new set from nothing replaced whatever a removal left pending.
          if (removePending(context)) prefs(context).edit().remove(KEY_REMOVE_PENDING).apply()
        }
        bootRestore(context, regions.isNotEmpty())
      } else {
        // The system's state is unknown now: the next call starts from nothing. The list is kept
        // (the system may hold part of it), so a later clear or restore knows there is something.
        synced = false
        bumpWatch(context)
        if (regions.isNotEmpty()) store(context, regions, dwellMs)
      }
      onDone(error)
    }
  }

  /**
   * Makes the system's geofences these (see the class comment for what is sent and kept). Arrival
   * circles fire at once if the phone is already inside; departure circles if it is already
   * outside. Fails without the location permission or Play services.
   *
   * Resolves with the epoch they are registered under, or null when a transition was delivered while
   * the plan ran: that delivery moved the epoch, and its job may run after the farm's next sighting,
   * so nothing may be confirmed under the epoch it left (the next plan confirms).
   */
  fun replace(context: Context, regions: List<Region>, dwellMs: Int, onDone: (Exception?, Int?) -> Unit) {
    enqueue { finished ->
      val deliveriesAtStart = deliveries
      apply(context, regions, dwellMs) { error ->
        onDone(error, if (deliveries == deliveriesAtStart) watchEpoch(context) else null)
        finished()
      }
    }
  }

  /**
   * Removes every geofence of the record from the system and forgets them. When none was ever handed
   * to the system here (nothing kept, none sent or delivered in this process, the boot receiver as it
   * shipped), it does nothing at all: no file, no epoch, no component state, no call to Play services.
   * The kept list is forgotten only once Play services confirms the removal: after a failure it stays,
   * so a clear in any later process tries again. Until that confirmation the removal is marked
   * pending and the boot receiver stays on, but only to finish it: at the next boot (when Play
   * services has dropped every geofence anyway, and no transition would ever come to retry) it
   * forgets the list and switches itself off, and puts nothing back.
   */
  fun clear(context: Context, onDone: (Exception?) -> Unit) {
    enqueue { finished ->
      if (!touched && !hasStored(context) && !bootRestoreEnabled(context)) {
        onDone(null)
        finished()
        return@enqueue
      }
      if (!removePending(context)) prefs(context).edit().putBoolean(KEY_REMOVE_PENDING, true).apply()
      bootRestore(context, true)
      bumpWatch(context)
      // Nothing registered by this process any more: the next plan starts from nothing.
      synced = false
      try {
        LocationServices.getGeofencingClient(context).removeGeofences(pendingIntent(context)).addOnCompleteListener { task ->
          if (task.isSuccessful) {
            // The list and the pending mark go together; the boot receiver back to the manifest's off.
            forgetStored(context)
            bootRestore(context, false)
            touched = false
          }
          onDone(if (task.isSuccessful) null else task.exception)
          finished()
        }
      } catch (e: Exception) {
        onDone(e)
        finished()
      }
    }
  }

  /**
   * The system dropped every geofence (GEOFENCE_NOT_AVAILABLE). The kept list no longer matches:
   * the next plan — the next reading on screen, or the next start of the app — adds them all again.
   */
  fun dropped(context: Context) {
    main.post {
      drops += 1
      synced = false
      bumpWatch(context)
    }
  }

  /** After a reboot (or an update of the app) every geofence is gone: the kept ones go back. */
  fun restore(context: Context, onDone: (Exception?) -> Unit) {
    enqueue { finished ->
      if (removePending(context)) {
        // A removal that never got its answer: nothing goes back. Forgotten either way, the receiver
        // off; anything that survived (an update keeps them) is removed by the next transition's clear.
        val settle = { error: Exception? ->
          forgetStored(context)
          bootRestore(context, false)
          onDone(error)
          finished()
        }
        try {
          LocationServices.getGeofencingClient(context).removeGeofences(pendingIntent(context)).addOnCompleteListener { task ->
            settle(if (task.isSuccessful) null else task.exception)
          }
        } catch (e: Exception) {
          settle(e)
        }
        return@enqueue
      }
      val regions = stored(context)
      if (regions == null) {
        bootRestore(context, false)
        onDone(null)
        finished()
        return@enqueue
      }
      synced = false
      // apply() starts from nothing and moves the epoch: a reboot broke the watch.
      apply(context, regions, storedDwellMs(context)) { error ->
        onDone(error)
        finished()
      }
    }
  }
}
