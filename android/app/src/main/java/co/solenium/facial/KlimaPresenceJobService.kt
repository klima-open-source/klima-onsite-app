package co.solenium.facial

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.common.LifecycleState
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.jstasks.HeadlessJsTaskEventListener
import com.facebook.react.ReactInstanceEventListener

/**
 * Judges one geofence transition with the app closed: the platform's JobScheduler runs this job,
 * which starts React if needed and runs the JS task `KlimaPresenceTransition`
 * (src/onsite/presence/background.ts). Scheduling a job from a broadcast is always allowed, unlike
 * starting a service from the background (Android 8+), and JobScheduler holds the wake lock while
 * the job runs: the app needs no WAKE_LOCK of its own.
 *
 * The reading travels in the job's TRANSIENT extras: kept only in memory (by the system until the
 * job runs, then by this process), never written to disk — a transient extra cannot go with a
 * persisted job, and this job is not persisted. If the system or a process death drops it, the
 * transition is lost; the next reading (on screen, or the next transition) judges the farms again,
 * and the tracker never dates a fact at a time no reading supports.
 */
class KlimaPresenceJobService : JobService(), HeadlessJsTaskEventListener {
  private val main = Handler(Looper.getMainLooper())
  private var params: JobParameters? = null
  private var taskId: Int? = null
  private var taskContext: HeadlessJsTaskContext? = null

  override fun onStartJob(params: JobParameters): Boolean {
    val extras = params.transientExtras
    if (extras.isEmpty) return false
    val reactHost = (application as? ReactApplication)?.reactHost ?: return false
    this.params = params
    val config = HeadlessJsTaskConfig(TASK_NAME, Arguments.fromBundle(extras), TASK_TIMEOUT_MS, true)
    // Whatever happens to React, the job ends: never a wake lock held until the system's limit.
    main.postDelayed({ finish() }, TASK_TIMEOUT_MS + GRACE_MS)
    val current = reactHost.currentReactContext
    if (current != null) {
      start(current, config)
    } else {
      reactHost.addReactInstanceEventListener(
        object : ReactInstanceEventListener {
          override fun onReactContextInitialized(context: ReactContext) {
            reactHost.removeReactInstanceEventListener(this)
            start(context, config)
          }
        }
      )
      reactHost.start()
    }
    return true
  }

  private fun start(context: ReactContext, config: HeadlessJsTaskConfig) {
    UiThreadUtil.runOnUiThread {
      try {
        val headless = HeadlessJsTaskContext.getInstance(context)
        headless.addTaskEventListener(this)
        taskContext = headless
        taskId = headless.startTask(config)
      } catch (e: Exception) {
        finish()
      }
    }
  }

  override fun onHeadlessJsTaskStart(taskId: Int) = Unit

  override fun onHeadlessJsTaskFinish(taskId: Int) {
    if (taskId == this.taskId) finish()
  }

  private fun finish() {
    main.removeCallbacksAndMessages(null)
    taskContext?.removeTaskEventListener(this)
    taskContext = null
    val ended = params ?: return
    params = null
    // Never rescheduled: the reading is not kept anywhere to run it again.
    jobFinished(ended, false)
  }

  override fun onStopJob(params: JobParameters): Boolean {
    val running = taskId
    val headless = taskContext
    if (running != null && headless != null && headless.isTaskRunning(running)) {
      UiThreadUtil.runOnUiThread { headless.finishTask(running) }
    }
    main.removeCallbacksAndMessages(null)
    taskContext?.removeTaskEventListener(this)
    taskContext = null
    this.params = null
    return false
  }

  companion object {
    /** src/onsite/presence/background.ts, `PRESENCE_TRANSITION_TASK`. */
    private const val TASK_NAME = "KlimaPresenceTransition"
    /** Longer than the task's own deadline (`BACKGROUND_TASK_DEADLINE_MS`), which normally ends it first. */
    private const val TASK_TIMEOUT_MS = 30_000L
    private const val GRACE_MS = 5_000L
    /** Job ids of the record: one per transition, spread so that two close transitions do not replace each other. */
    private const val JOB_ID_BASE = 41_070_000
    private const val JOB_ID_SPREAD = 10_000L

    /** Schedules the job for one transition, its reading in memory only. False when the system refused it. */
    fun schedule(context: Context, reading: Bundle): Boolean {
      val scheduler = context.getSystemService(JobScheduler::class.java) ?: return false
      val id = JOB_ID_BASE + (SystemClock.elapsedRealtime() % JOB_ID_SPREAD).toInt()
      val component = ComponentName(context, KlimaPresenceJobService::class.java)
      fun build(expedited: Boolean): JobInfo {
        val builder = JobInfo.Builder(id, component).setTransientExtras(reading)
        if (expedited && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          builder.setExpedited(true)
        } else {
          builder.setOverrideDeadline(0)
        }
        return builder.build()
      }
      return try {
        scheduler.schedule(build(true)) == JobScheduler.RESULT_SUCCESS ||
          scheduler.schedule(build(false)) == JobScheduler.RESULT_SUCCESS
      } catch (e: Exception) {
        // Out of expedited quota throws on some versions: a plain job, as soon as the system allows.
        try {
          scheduler.schedule(build(false)) == JobScheduler.RESULT_SUCCESS
        } catch (again: Exception) {
          false
        }
      }
    }
  }
}
