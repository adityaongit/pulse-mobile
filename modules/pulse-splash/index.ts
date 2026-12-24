// The launch screen's theme for the next start (Android 13+): the app's theme choice, so AMOLED black opens on black and
// a fixed light or dark theme ignores the system's. Android draws the splash before any JS runs, so the choice is handed
// to the system, which keeps it across starts (SplashScreen.setSplashScreenTheme). Optional for an older development
// build and for Node tests; below Android 13 the splash follows the system's light or dark.
import { requireOptionalNativeModule } from "expo";

type Native = { setTheme(theme: string): void };
const native = requireOptionalNativeModule<Native>("PulseSplash");

/** `system`, `light`, `dark` or `black` (src/actions/preferences.ts Theme). */
export const setSplashTheme = (theme: string) => {
  try {
    native?.setTheme(theme);
  } catch {
    // A launcher that refuses keeps the system's splash.
  }
};
