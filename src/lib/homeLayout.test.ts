import { describe, expect, it } from "vitest";
import { HOME_MODULES, isDefaultLayout, resolveLayout } from "./homeLayout";

describe("resolveLayout", () => {
  it("gives the default for nothing or junk", () => {
    expect(resolveLayout(null)).toEqual({ order: [...HOME_MODULES], hidden: [] });
    expect(resolveLayout({ order: "x", hidden: 3 })).toEqual({ order: [...HOME_MODULES], hidden: [] });
    expect(isDefaultLayout(resolveLayout(null))).toBe(true);
  });

  it("keeps a saved order, drops unknown and repeated keys", () => {
    const order = [...HOME_MODULES].reverse();
    const l = resolveLayout({ order: ["gone", ...order, "energy"], hidden: ["tonight", "tonight", "gone"] });
    expect(l.order).toEqual(order);
    expect(l.hidden).toEqual(["tonight"]);
    expect(isDefaultLayout(l)).toBe(false);
  });

  it("places a module missing from a saved layout after the one it follows by default", () => {
    const saved = HOME_MODULES.filter((k) => k !== "journal" && k !== "alert");
    const l = resolveLayout({ order: ["energy", ...saved.filter((k) => k !== "energy")], hidden: [] });
    expect(l.order[0]).toBe("alert"); // a layout saved before the alert was a module gets it on top
    expect(l.order.indexOf("journal")).toBe(l.order.indexOf("tonight") + 1);
    expect(l.order).toHaveLength(HOME_MODULES.length);
  });
});
