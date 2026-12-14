import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import app from "../app.json";

const require = createRequire(import.meta.url);
type ExpoConfig = Record<PropertyKey, unknown> & {
  name?: string;
  android?: Record<string, unknown> & { package?: string };
};
const appConfig = require("../app.config.js") as (ctx: { config: ExpoConfig }) => ExpoConfig;

const NON_STANDARD_SYMBOL = Symbol("NON_STANDARD_SYMBOL");

const baseConfig = (): ExpoConfig => ({
  ...app.expo,
  android: { ...app.expo.android },
  [NON_STANDARD_SYMBOL]: true,
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("app.config.js", () => {
  it("returns config unchanged and preserves symbol keys when EXPO_PUBLIC_ANDROID_PACKAGE is unset", () => {
    vi.stubEnv("EXPO_PUBLIC_ANDROID_PACKAGE", undefined);
    const input = baseConfig();
    const out = appConfig({ config: input });
    expect(out).toBe(input);
    expect(out.android?.package).toBe(app.expo.android.package);
    expect(out[NON_STANDARD_SYMBOL]).toBe(true);
  });

  it("overrides android.package with a trimmed valid value while preserving other fields and symbol keys", () => {
    vi.stubEnv("EXPO_PUBLIC_ANDROID_PACKAGE", "  com.alice.pulse  ");
    const input = baseConfig();
    const out = appConfig({ config: input });
    expect(out.android?.package).toBe("com.alice.pulse");
    expect(out.name).toBe(app.expo.name);
    expect(out.android?.permissions).toEqual(app.expo.android.permissions);
    expect(out[NON_STANDARD_SYMBOL]).toBe(true);
    expect(out).not.toHaveProperty("expo");
  });

  it("allows Kotlin-escaped segments like in.portlabs.pulse", () => {
    vi.stubEnv("EXPO_PUBLIC_ANDROID_PACKAGE", "in.portlabs.pulse");
    const out = appConfig({ config: baseConfig() });
    expect(out.android?.package).toBe("in.portlabs.pulse");
  });

  it.each(["pulse", "com.my-app.pulse", "com.123.pulse"])(
    "throws a clear error on invalid package format %j",
    (invalid) => {
      vi.stubEnv("EXPO_PUBLIC_ANDROID_PACKAGE", invalid);
      expect(() => appConfig({ config: baseConfig() })).toThrow(/EXPO_PUBLIC_ANDROID_PACKAGE/);
    },
  );

  it.each(["com.class.pulse", "com.object.pulse", "com.val.pulse"])(
    "throws a clear error on reserved Java/Kotlin keyword %j",
    (reserved) => {
      vi.stubEnv("EXPO_PUBLIC_ANDROID_PACKAGE", reserved);
      expect(() => appConfig({ config: baseConfig() })).toThrow(/EXPO_PUBLIC_ANDROID_PACKAGE.*reserved/i);
    },
  );
});
