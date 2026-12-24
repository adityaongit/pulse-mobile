package app.pulse.splash

import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Sets the splash theme Android uses from the next start (API 33+; the system persists it). The styles come from
 * plugins/withSplashThemes.js: Theme.App.SplashScreen follows the system, .Light, .Dark and .Black are fixed.
 */
class PulseSplashModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PulseSplash")
    Function("setTheme") { theme: String ->
      if (Build.VERSION.SDK_INT < 33) return@Function
      val activity = appContext.currentActivity ?: return@Function
      val name = when (theme) {
        "light" -> "Theme.App.SplashScreen.Light"
        "dark" -> "Theme.App.SplashScreen.Dark"
        "black" -> "Theme.App.SplashScreen.Black"
        else -> "Theme.App.SplashScreen"
      }
      val id = activity.resources.getIdentifier(name, "style", activity.packageName)
      if (id != 0) activity.splashScreen.setSplashScreenTheme(id)
    }
  }
}
