package co.solenium.facial

import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Runs the JS task `KlimaPresenceTransition` for one geofence transition, starting React if the app
 * was killed. The task has a hard timeout; the wake lock taken by the receiver is released when the
 * task ends.
 */
class KlimaPresenceTaskService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
    val extras = intent?.extras ?: return null
    return HeadlessJsTaskConfig(TASK_NAME, Arguments.fromBundle(extras), TASK_TIMEOUT_MS, true)
  }

  companion object {
    /** src/onsite/presence/background.ts, `PRESENCE_TRANSITION_TASK`. */
    private const val TASK_NAME = "KlimaPresenceTransition"
    /** Longer than the task's own deadline (`BACKGROUND_TASK_DEADLINE_MS`), which normally ends it first. */
    private const val TASK_TIMEOUT_MS = 30_000L
  }
}
