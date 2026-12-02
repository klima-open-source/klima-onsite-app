package co.solenium.facial

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Local native module: forces window screen brightness for the fill light.
          add(ScreenBrightnessPackage())
          // Local native module: clock anchor (monotonic + boot count) + auto-time
          // flag for tamper-resistant attendance timestamps.
          add(TimeIntegrityPackage())
          // Local native module: the farm-entry record's geofences (src/platform/geofences.ts),
          // only in builds with the background half on (Gradle `klimaPresenceBackground`).
          if (BuildConfig.KLIMA_PRESENCE_BACKGROUND) add(KlimaGeofencePackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
