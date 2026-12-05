// Edit Home (/edit-home): which blocks Home shows under the dials and in what order, as Zepp's "Edit data cards". "On Home"
// holds the shown modules, dragged by their handle and hidden with the minus; "Hidden" holds the rest, a tap puts one back
// at the end. Reset returns the default layout; Save stores it (src/actions/homeLayout.ts) and Home redraws.
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { BatteryCharging, BookOpen, CalendarRange, ChartLine, HeartPulse, LayoutList, Lightbulb, Moon, Plus, ShieldCheck, Sun, TriangleAlert, type LucideIcon } from "lucide-react-native";
import { homeLayout, saveHomeLayout } from "@/actions/homeLayout";
import { HOME_MODULES, TODAY_ONLY, type HomeModule } from "@/lib/homeLayout";
import { i18n } from "@/i18n/config";
import { dataChanged } from "@/state/app";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { goBack } from "@/ui/navigate";
import { Press } from "@/ui/Press";
import { TaskPage, TaskSection } from "@/ui/shells/TaskPage";
import { Text } from "@/ui/Text";
import { toast } from "@/ui/Toast";
import { CARD, moveTo, NAME, PITCH, SortableRow } from "./EditDashboard";

const ICON: Record<HomeModule, LucideIcon> = {
  alert: TriangleAlert,
  heartRate: HeartPulse,
  monitor: ShieldCheck,
  insights: Lightbulb,
  myDay: Sun,
  tonight: Moon,
  journal: BookOpen,
  energy: BatteryCharging,
  dashboard: LayoutList,
  strainRecovery: ChartLine,
  weekReview: CalendarRange,
};

/** The module's name on Home, read when drawn so it follows the language. */
function moduleLabel(m: HomeModule): string {
  switch (m) {
    case "alert": return i18n.t("home:layout.alert");
    case "heartRate": return i18n.t("home:heartRate.title");
    case "monitor": return `${i18n.t("home:monitor.title")} · ${i18n.t("home:stress.title")}`;
    case "insights": return i18n.t("home:insights.label");
    case "myDay": return i18n.t("home:section.myDay");
    case "tonight": return i18n.t("home:section.tonight");
    case "journal": return i18n.t("home:section.myJournal");
    case "energy": return i18n.t("home:section.energyBank");
    case "dashboard": return i18n.t("home:section.myDashboard");
    case "strainRecovery": return i18n.t("home:section.strainRecovery");
    case "weekReview": return i18n.t("home:section.weekReview");
  }
}

const iconOf = (m: HomeModule) => <Icon icon={ICON[m]} size={20} tone="foreground-secondary" strokeWidth={1.75} />;

export function EditHomePage() {
  const { t } = useTranslation("home");
  const [shown, setShown] = useState<HomeModule[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => {
    void homeLayout().then((l) => setShown(l.order.filter((k) => !l.hidden.includes(k))));
  }, []);

  const list = shown ?? [];
  const hidden = HOME_MODULES.filter((m) => !list.includes(m));
  const label = moduleLabel;

  const move = (from: number, to: number) => {
    if (to < 0 || to >= list.length || to === from) return;
    setShown(moveTo(list, from, to));
    setStatus(t("edit.moved", { label: label(list[from]), position: to + 1, total: list.length }));
  };
  const remove = (i: number) => {
    haptic.tap();
    setShown(list.filter((_, j) => j !== i));
    setStatus(t("layout.hiddenNow", { label: label(list[i]) }));
  };
  const add = (m: HomeModule) => {
    haptic.tap();
    setShown([...list, m]);
    setStatus(t("edit.added", { label: label(m), position: list.length + 1 }));
  };
  const reset = () => {
    haptic.tap();
    setShown([...HOME_MODULES]);
    setStatus(t("layout.resetDone"));
  };
  const save = async () => {
    setSaving(true);
    setFailed(false);
    // Hidden modules keep their place after the shown ones, so putting one back later starts at the end.
    const ok = await saveHomeLayout({ order: [...list, ...hidden], hidden })
      .then(() => true)
      .catch(() => false);
    setSaving(false);
    if (!ok) {
      haptic.error();
      return setFailed(true);
    }
    dataChanged();
    toast.success(t("layout.saved"));
    goBack();
  };

  return (
    <TaskPage
      title={t("layout.title")}
      footer={
        <>
          {failed && <Text accessibilityRole="alert" className="text-center text-[15px] leading-[22px] text-destructive">{t("layout.saveFailed")}</Text>}
          <Button variant="outline-pill" onPress={save} disabled={saving || !shown}>
            {saving ? t("edit.saving") : t("actions.save", { ns: "common" })}
          </Button>
        </>
      }
    >
      <View className="mt-4 flex-row items-center justify-between">
        <Text accessibilityRole="header" className="text-[22px] font-semibold leading-7">{t("layout.onHome")}</Text>
        <Press activeBg="bg-fill-faint" accessibilityRole="button" onPress={reset} hitSlop={{ top: 6, bottom: 6 }} className="-mr-2 h-8 justify-center rounded-full px-2">
          <Text className="text-xs font-bold uppercase leading-4 tracking-[0.1em]">{t("layout.reset")}</Text>
        </Press>
      </View>
      {shown && list.length === 0 ? (
        <Text className="py-4 text-[15px] leading-[22px] text-foreground-secondary">{t("layout.empty")}</Text>
      ) : (
        <GestureHandlerRootView>
          <View accessibilityRole="list" className="mt-4" style={{ height: Math.max(0, list.length * PITCH - 12) }}>
            {list.map((m, i) => (
              <SortableRow key={m} label={label(m)} icon={iconOf(m)} glyph={TODAY_ONLY.has(m) ? <TodayOnly /> : undefined} index={i} count={list.length} onMove={move} onRemove={() => remove(i)} />
            ))}
          </View>
        </GestureHandlerRootView>
      )}

      {hidden.length > 0 && (
        <View className="mt-8 gap-3">
          <TaskSection>{t("layout.hidden")}</TaskSection>
          {hidden.map((m) => (
            <Press activeScale={0.98} key={m} accessibilityRole="button" accessibilityLabel={t("edit.add", { label: label(m) })} onPress={() => add(m)} className={cn(CARD, "w-full pr-3")}>
              <View accessibilityElementsHidden className="size-5 shrink-0 items-center justify-center">{iconOf(m)}</View>
              <Text className={NAME}>{label(m)}</Text>
              <Icon icon={Plus} size={24} tone="foreground" strokeWidth={2} />
            </Press>
          ))}
        </View>
      )}
      <Text accessibilityLiveRegion="polite" className="absolute h-px w-px opacity-0">{status}</Text>
    </TaskPage>
  );
}

function TodayOnly() {
  const { t } = useTranslation("home");
  return <Text className="text-xs font-medium leading-4 text-muted-foreground">{t("layout.todayOnly")}</Text>;
}
