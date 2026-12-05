// Home's modules (Edit Home): every block below the dials, in the default order. Stored keys are these keys; never rename
// one. A module added in a later release is not in anyone's saved layout, so `resolveLayout` places it after the module
// it follows by default.
export const HOME_MODULES = ["alert", "heartRate", "monitor", "insights", "myDay", "tonight", "journal", "energy", "dashboard", "strainRecovery", "weekReview"] as const;
export type HomeModule = (typeof HOME_MODULES)[number];

/** Modules Home shows only on today (the live heart rate, tonight's plan). */
export const TODAY_ONLY: ReadonlySet<HomeModule> = new Set(["heartRate", "tonight"]);

export type HomeLayout = { order: HomeModule[]; hidden: HomeModule[] };

export const DEFAULT_LAYOUT: HomeLayout = { order: [...HOME_MODULES], hidden: [] };

export const isHomeModule = (k: unknown): k is HomeModule => typeof k === "string" && (HOME_MODULES as readonly string[]).includes(k);

/** A saved layout made whole: unknown and repeated keys dropped, missing modules placed after their default predecessor. */
export function resolveLayout(raw: unknown): HomeLayout {
  const v = (raw ?? {}) as { order?: unknown; hidden?: unknown };
  const order = [...new Set(Array.isArray(v.order) ? v.order.filter(isHomeModule) : [])];
  for (const [i, k] of HOME_MODULES.entries()) {
    if (order.includes(k)) continue;
    const prev = HOME_MODULES.slice(0, i).findLast((p) => order.includes(p));
    order.splice(prev ? order.indexOf(prev) + 1 : 0, 0, k);
  }
  const hidden = Array.isArray(v.hidden) ? [...new Set(v.hidden.filter(isHomeModule))] : [];
  return { order, hidden };
}

export const isDefaultLayout = (l: HomeLayout) => l.hidden.length === 0 && l.order.every((k, i) => k === HOME_MODULES[i]);
