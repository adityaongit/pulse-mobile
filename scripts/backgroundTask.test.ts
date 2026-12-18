// #53: background syncs never completed while Pulse was closed. Both fixes live outside the JavaScript, so nothing else
// would notice if a dependency update dropped them: R8 stripped Expo's headless app loader before expo-modules-core
// 57.0.25 (expo/expo#52109), and expo-background-task's job waited for a network Pulse never uses.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const PATCH = "patches/expo-background-task@57.0.21.patch";

describe("background sync's native fixes (#53)", () => {
  it("resolves expo-modules-core to 57.0.25 or later", () => {
    const versions = [...readFileSync("pnpm-lock.yaml", "utf8").matchAll(/^ {2}expo-modules-core@(\d+)\.(\d+)\.(\d+)/gm)];
    expect(versions.length).toBeGreaterThan(0);
    for (const [v, major, minor, patch] of versions) {
      expect(+major * 1e6 + +minor * 1e3 + +patch, v).toBeGreaterThanOrEqual(57_000_025);
    }
  });

  it("still patches expo-background-task to run without a network", () => {
    expect(readFileSync("pnpm-workspace.yaml", "utf8")).toContain(`expo-background-task@57.0.21: ${PATCH}`);
    expect(readFileSync(PATCH, "utf8")).toContain("+      .setRequiredNetworkType(NetworkType.NOT_REQUIRED)");
    const bg = JSON.parse(readFileSync("package.json", "utf8")).dependencies["expo-background-task"];
    expect(bg).toBe("~57.0.21");
  });
});
