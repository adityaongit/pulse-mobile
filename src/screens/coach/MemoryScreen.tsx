// The coach's memory `/coach/memory` (spec §7.21 Settings › Coach): the facts the coach remembers, grouped by category
// in the rank the injection uses (condition/medication/injury, goal, preference, other). Each fact can be edited (save on
// blur) or deleted, and new ones added; the switch turns remembering on and off, and "Delete all" forgets everything.
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { generateId } from "ai";
import { SquarePen, Trash2 } from "lucide-react-native";
import { selectedMemories } from "@/coach/memory";
import { useMemories, useMemoryEnabled } from "@/coach/session";
import { forgetAllMemories, forgetMemories, putCoachMemory, setMemory } from "@/coach/storage";
import type { CoachMemoryRow, MemoryCategory } from "@/data/store";
import { queryCtx } from "@/state/app";
import { Card } from "@/ui/Card";
import { cn } from "@/ui/cn";
import { Icon } from "@/ui/Icon";
import { Press } from "@/ui/Press";
import { Text } from "@/ui/Text";
import { toast } from "@/ui/Toast";
import { DetailShell } from "@/ui/shells/DetailShell";
import { BODY, ConfirmDialog, HINT, SmallButton, SwitchRow, TextField } from "@/screens/settings/controls";

const RANK: Record<MemoryCategory, number> = { condition: 0, medication: 0, injury: 0, goal: 1, preference: 2, other: 3 };

function compareRows(a: CoachMemoryRow, b: CoachMemoryRow): number {
  return RANK[a.category] - RANK[b.category] || b.createdAt - a.createdAt || a.id.localeCompare(b.id);
}

/** The person's zone's today, safe before onboarding: the screen never shows there, but never crash either. */
function today(): string {
  try {
    return queryCtx().today;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

type Draft = { id: string; text: string; isNew: boolean };

export function MemoryScreen() {
  const { t } = useTranslation("coach");
  const enabled = useMemoryEnabled();
  const rows = useMemories();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [doomed, setDoomed] = useState<CoachMemoryRow | null>(null);
  const [allDoomed, setAllDoomed] = useState(false);
  const [pending, setPending] = useState(false);

  const todayValue = today();
  const sorted = useMemo(() => (rows ? [...rows].sort(compareRows) : []), [rows]);
  // Off means nothing is sent, so no row may claim it is in use while the switch is off.
  const inUse = useMemo(() => {
    if (!rows || enabled !== true) return new Set<string>();
    return new Set(selectedMemories(rows, todayValue).map((m) => m.id));
  }, [rows, todayValue, enabled]);

  const saveDraft = () => {
    const d = draft;
    if (!d) return;
    const text = d.text.trim();
    setDraft(null);
    if (!text) return;
    const now = Math.floor(Date.now() / 1000);
    if (d.isNew) {
      const row: CoachMemoryRow = {
        id: d.id,
        text,
        category: "other",
        status: "active",
        supersededBy: null,
        sourceChat: null,
        sourceDay: todayValue,
        createdAt: now,
        updatedAt: now,
        expiresDay: null,
      };
      void putCoachMemory(row).then(() => toast.success(t("memory.saved")), () => toast.error(t("memory.saveFailed")));
    } else {
      const row = rows?.find((r) => r.id === d.id);
      if (!row || text === row.text) return;
      void putCoachMemory({ ...row, text, updatedAt: now }).then(() => toast.success(t("memory.saved")), () => toast.error(t("memory.saveFailed")));
    }
  };

  const remove = async () => {
    if (!doomed) return;
    setPending(true);
    try {
      await forgetMemories([doomed.id]);
      toast.success(t("memory.deleted"));
    } catch {
      toast.error(t("memory.deleteFailed"));
    }
    setPending(false);
    setDoomed(null);
  };

  const removeAll = async () => {
    setPending(true);
    try {
      await forgetAllMemories();
      toast.success(t("memory.deleted"));
    } catch {
      toast.error(t("memory.deleteFailed"));
    }
    setPending(false);
    setAllDoomed(false);
  };

  const body =
    enabled === undefined || rows === undefined ? null : (
      <View className="gap-6">
        {enabled === false && <Text className={BODY}>{t("memory.off")}</Text>}

        <SwitchRow
          rule={false}
          label={t("settings.remember")}
          hint={t("settings.rememberHint")}
          value={enabled}
          onChange={(on) => void setMemory(on).catch(() => toast.error(t("memory.saveFailed")))}
        />

        <View className="gap-2">
          <Text className={BODY}>{t("memory.intro")}</Text>
          {sorted.length === 0 ? (
            <Text className={BODY}>{t("memory.empty")}</Text>
          ) : (
            <Card>
              {sorted.map((row, i) => {
                // A row the coach no longer uses says why, and cannot be edited back into service; delete stays.
                const live = row.status === "active" && (row.expiresDay === null || row.expiresDay >= todayValue);
                return (
                  <View key={row.id} className={cn(i > 0 && "border-t border-border")}>
                    {draft && !draft.isNew && draft.id === row.id ? (
                      <View className="px-4 py-3">
                        <TextField
                          accessibilityLabel={t("memory.editLabel", { text: row.text })}
                          value={draft.text}
                          onChangeText={(text) => setDraft({ id: row.id, text, isNew: false })}
                          onBlur={saveDraft}
                          multiline
                          autoFocus
                          placeholder={t("memory.addPlaceholder")}
                        />
                      </View>
                    ) : (
                      <View className="flex-row items-start">
                        <View className="min-w-0 flex-1 justify-center gap-1 py-3 pl-4 pr-1">
                          <Text className="text-[15px] leading-5">{row.text}</Text>
                          {row.status === "superseded" ? (
                            <Text className={HINT}>{t("memory.replaced")}</Text>
                          ) : row.expiresDay !== null ? (
                            <Text className={HINT}>{row.expiresDay < todayValue ? t("memory.expired") : t("memory.until", { date: row.expiresDay })}</Text>
                          ) : null}
                          {inUse.has(row.id) && <Text className={cn(HINT, "font-medium text-optimal-text")}>{t("memory.inUse")}</Text>}
                        </View>
                        {live && (
                          <Press accessibilityRole="button" accessibilityLabel={t("memory.editLabel", { text: row.text })} onPress={() => setDraft({ id: row.id, text: row.text, isNew: false })} className="size-11 items-center justify-center">
                            <Icon icon={SquarePen} size={16} tone="muted-foreground" />
                          </Press>
                        )}
                        <Press accessibilityRole="button" accessibilityLabel={t("memory.deleteLabel", { text: row.text })} onPress={() => setDoomed(row)} className="size-11 items-center justify-center">
                          <Icon icon={Trash2} size={16} tone="muted-foreground" />
                        </Press>
                      </View>
                    )}
                  </View>
                );
              })}
            </Card>
          )}

          {draft?.isNew ? (
            <Card className="p-4">
              <TextField
                accessibilityLabel={t("memory.add")}
                value={draft.text}
                onChangeText={(text) => setDraft({ id: draft.id, text, isNew: true })}
                onBlur={saveDraft}
                multiline
                autoFocus
                placeholder={t("memory.addPlaceholder")}
              />
            </Card>
          ) : (
            <View className="flex-row flex-wrap gap-2">
              <SmallButton label={t("memory.add")} onPress={() => setDraft({ id: generateId(), text: "", isNew: true })} />
              {sorted.length > 0 && <SmallButton label={t("memory.deleteAll")} onPress={() => setAllDoomed(true)} />}
            </View>
          )}
        </View>

        <ConfirmDialog
          open={!!doomed}
          title={t("memory.delete")}
          description={t("memory.deleteLabel", { text: doomed?.text ?? "" })}
          confirmLabel={t("memory.delete")}
          pendingLabel={t("memory.delete")}
          pending={pending}
          onCancel={() => setDoomed(null)}
          onConfirm={() => void remove()}
        />
        <ConfirmDialog
          open={allDoomed}
          title={t("memory.deleteAllTitle")}
          description={t("memory.deleteAllBody")}
          confirmLabel={t("memory.deleteAllConfirm")}
          pendingLabel={t("memory.deleteAllConfirm")}
          pending={pending}
          onCancel={() => setAllDoomed(false)}
          onConfirm={() => void removeAll()}
        />
      </View>
    );

  return <DetailShell title={t("memoryTitle")} backHref="/coach/settings" loading={body === null} primary={body} />;
}
