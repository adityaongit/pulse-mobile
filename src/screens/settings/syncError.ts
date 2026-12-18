// A failed sync's message in the person's words. The app state keeps the raw message (an Error's text, often a native
// exception); screens show one of a few coded sentences instead, by the same coarse kind telemetry reports
// (errorKind, docs/telemetry.md). The raw text stays in development builds, after the sentence.
import { i18n } from "@/i18n/config";
import { errorKind } from "@/lib/telemetry";

const KINDS = new Set(["permission", "timeout", "storage", "remote"]);

export function syncErrorText(error: string): string {
  // Pulse's own message, already in the person's language.
  if (error === i18n.t("errors:state.permissionsDenied")) return error;
  const kind = errorKind(error);
  const text = i18n.t(`settings:syncError.${KINDS.has(kind) ? (kind as "permission") : "other"}`);
  return typeof __DEV__ !== "undefined" && __DEV__ ? `${text} (${error})` : text;
}
