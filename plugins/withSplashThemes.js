// The launch screen in the app's own theme (modules/pulse-splash): three splash styles with a fixed ground beside
// expo-splash-screen's Theme.App.SplashScreen, which follows the system's light or dark. The grounds are app.json's
// expo-splash-screen colours and AMOLED black's. The module picks one by name, so a keep file stops the release build's
// resource shrinking from dropping them.
const fs = require("fs");
const path = require("path");
const { withAndroidStyles, withDangerousMod } = require("expo/config-plugins");

const GROUNDS = { Light: "#f6f8f9", Dark: "#101518", Black: "#000000" };

module.exports = function withSplashThemes(config) {
  config = withAndroidStyles(config, (c) => {
    const styles = c.modResults.resources.style ?? [];
    for (const [k, color] of Object.entries(GROUNDS)) {
      const name = `Theme.App.SplashScreen.${k}`;
      if (styles.some((s) => s.$.name === name)) continue;
      styles.push({ $: { name, parent: "Theme.App.SplashScreen" }, item: [{ $: { name: "windowSplashScreenBackground" }, _: color }] });
    }
    c.modResults.resources.style = styles;
    return c;
  });
  return withDangerousMod(config, [
    "android",
    (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, "app/src/main/res/raw");
      fs.mkdirSync(dir, { recursive: true });
      const keep = Object.keys(GROUNDS).map((k) => `@style/Theme.App.SplashScreen.${k}`).join(",");
      fs.writeFileSync(path.join(dir, "pulse_splash_keep.xml"), `<?xml version="1.0" encoding="utf-8"?>\n<resources xmlns:tools="http://schemas.android.com/tools" tools:keep="${keep}" />\n`);
      return c;
    },
  ]);
};
