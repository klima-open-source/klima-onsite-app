package co.solenium.facial

import android.view.WindowManager
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Sets the app window's screen brightness so the on-screen "fill light" actually
 * emits maximum light. Painting the screen white is not enough on its own: in a
 * dark room Android auto-brightness drops the panel to near-minimum, so a white
 * overlay over a dimmed panel emits almost no light. Forcing screenBrightness = 1.0
 * at the WINDOW level (no WRITE_SETTINGS permission needed) raises the actual panel
 * output. reset() returns control to the system (BRIGHTNESS_OVERRIDE_NONE).
 */
class ScreenBrightnessModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName() = NAME

  /** level in [0,1]; any negative value restores system-controlled brightness. */
  @ReactMethod
  fun setBrightness(level: Double) {
    val activity = reactContext.currentActivity ?: return
    activity.runOnUiThread {
      val lp = activity.window.attributes
      lp.screenBrightness =
        if (level < 0) WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
        else level.toFloat().coerceIn(0f, 1f)
      activity.window.attributes = lp
    }
  }

  @ReactMethod
  fun reset() {
    setBrightness(-1.0)
  }

  companion object {
    const val NAME = "ScreenBrightness"
  }
}
