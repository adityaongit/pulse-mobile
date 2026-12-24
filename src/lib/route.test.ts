import { describe, expect, it } from "vitest";
import { matchRoute } from "./route";

const PATTERNS = ["/", "/sleep", "/health/monitor", "/metric/[key]", "/activity/[id]"];

describe("matchRoute", () => {
  it("matches a static route and reads its search params, ignoring the hash", () => {
    const m = matchRoute(PATTERNS, "/sleep?d=2026-09-26#planner")!;
    expect(m.pattern).toBe("/sleep");
    expect(m.q("d")).toBe("2026-09-26");
    expect(m.q("r")).toBeUndefined();
  });

  it("matches the root and a nested route by every segment", () => {
    expect(matchRoute(PATTERNS, "/")?.pattern).toBe("/");
    expect(matchRoute(PATTERNS, "/?d=2026-09-26")?.q("d")).toBe("2026-09-26");
    expect(matchRoute(PATTERNS, "/health/monitor")?.pattern).toBe("/health/monitor");
    expect(matchRoute(PATTERNS, "/health")).toBeNull();
    expect(matchRoute(PATTERNS, "/health/monitor/more")).toBeNull();
  });

  it("reads a dynamic segment decoded once, as the router hands it to the screen", () => {
    expect(matchRoute(PATTERNS, "/metric/steps?r=w")).toMatchObject({ pattern: "/metric/[key]", path: { key: "steps" } });
    expect(matchRoute(PATTERNS, `/activity/${encodeURIComponent("users/me/sessions/a b")}`)?.path.id).toBe("users/me/sessions/a b");
    // A stray percent sign is kept as it is, not thrown on.
    expect(matchRoute(PATTERNS, "/metric/50%")?.path.key).toBe("50%");
  });

  it("keeps an empty search param apart from a missing one", () => {
    expect(matchRoute(PATTERNS, "/sleep?d=")?.q("d")).toBe("");
  });
});
