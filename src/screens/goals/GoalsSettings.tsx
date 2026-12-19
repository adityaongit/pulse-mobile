// Settings › Goals `/settings?s=goals` (halo src/screens/settings/goals.tsx and weeklyPlan.tsx), on our kit: each daily
// goal as a row with its target in a box (its unit inside, in the person's units), the weekly Active Zone Minutes
// target, the daily nutrition targets, then the Weekly plan's targets (the evidence behind each default is in the card's
// info). A cleared box turns its goal off; a cleared nutrition target follows Pulse's suggestion, shown in grey in the
// box. Saved as typed (src/state/goals.ts, src/state/nutrition.ts, src/state/weeklyPlan.ts), so the cards and trend
// lines follow at once; an out-of-range number is shown in red and not saved.
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Beef, ChevronDown, Droplets, Flame, Moon, Target, Timer, Wheat, type LucideIcon } from "lucide-react-native";
import { isDefaultPlan, MIN_SESSION, parsePlanTarget, withPlanEnabled, withPlanTarget } from "@/core/algorithms/weeklyPlan";
import { i18n } from "@/i18n/config";
import { GOAL_KEYS, GOAL_META, type GoalKey } from "@/queries/goals";
import { PLAN_KEYS, PLAN_META, type PlanKey } from "@/queries/weeklyPlan";
import { NO_CUSTOM, parseTarget as parseNutritionTarget, TARGET_KEYS as NUTRITION_KEYS, TARGET_LIMITS as NUTRITION_LIMITS, type TargetKey as NutritionKey } from "@/nutrition/targets";
import { getTargets } from "@/queries/nutrition";
import { useScreen } from "@/screens/useScreen";
import { useNutritionTargets } from "@/state/nutrition";
import { STAT_ICON } from "@/screens/_lib/view";
import { BODY, ChoiceMenu, ROW, ROW_LABEL, ROW_RULE, TextField, type SelectOption } from "@/screens/settings/controls";
import { hmm, unitLabel } from "@/lib/format";
import { quantity } from "@/lib/units";
import { useGoals, isDefaultGoals, parseTarget, TARGET_LIMITS, targetText, withEnabled, withTarget, type TargetKey } from "@/state/goals";
import { useWeeklyPlan } from "@/state/weeklyPlan";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { useMenu } from "@/ui/Menu";
import { Press } from "@/ui/Press";
import type { InfoContent } from "@/ui/shells/InfoButton";
import { SectionShell } from "@/ui/shells/SectionShell";
import { Text } from "@/ui/Text";
import { toast } from "@/ui/Toast";
import { SleepGoal } from "./SleepGoal";
import { PLAN_ICON } from "./WeeklyPlan";

/**
 * One goal or habit: one row (icon, name, the target's box), then its error under the row at full width from the
 * name's edge, so a long error never squeezes the row. Off, the icon and name dim and the box reads "Off".
 */
function TargetField({ icon, label, on, error, field, rule }: { icon: LucideIcon; label: string; on: boolean; error?: string; field: ReactNode; rule: boolean }) {
  return (
    <View className={cn(rule && ROW_RULE)}>
      <View className={cn(ROW, "justify-start")}>
        <Icon icon={icon} size={20} tone={on ? "foreground" : "muted-foreground"} />
        <Text className={cn(ROW_LABEL, "min-w-0 flex-1", !on && "text-muted-foreground")}>{label}</Text>
        <View className={BOX_WIDTH}>{field}</View>
      </View>
      {!!error && <Text accessibilityRole="alert" className="pb-2 pl-8 text-[13px] font-medium leading-[18px] text-recovery-red-text">{error}</Text>}
    </View>
  );
}

/** Every target's box: wide enough for "10000 steps" and "2 sessions". */
const BOX_WIDTH = "w-32";

/** Drafts and errors for typed targets: a field shows what is typed until it loses focus, then the stored value. */
function useDrafts<K extends string>() {
  const [drafts, setDrafts] = useState<Partial<Record<K, string>>>({});
  const [errors, setErrors] = useState<Partial<Record<K, string>>>({});
  const type = (k: K, t: string, error: string | null) => {
    setDrafts((d) => ({ ...d, [k]: t }));
    setErrors((e) => ({ ...e, [k]: error ?? undefined }));
  };
  const blur = (k: K) => {
    if (errors[k]) return; // keep the rejected text in view with its error
    setDrafts(({ [k]: _, ...rest }) => rest as Partial<Record<K, string>>);
  };
  const clear = () => (setDrafts({}), setErrors({}));
  return { drafts, errors, type, blur, clear };
}

/**
 * A target's number with its unit inside the box; blank shows `placeholder` with the unit (a nutrition target's
 * suggestion), or "Off" (a cleared goal is off).
 */
function NumberField({ value, unit, onChange, onBlur, invalid, label, decimals, placeholder }: { value: string; unit: string; onChange: (t: string) => void; onBlur: () => void; invalid: boolean; label: string; decimals: number; placeholder?: string }) {
  const { t } = useTranslation("goals");
  return (
    <TextField
      variant="number"
      value={value}
      onChangeText={onChange}
      onBlur={onBlur}
      placeholder={placeholder ?? t("settings.off")}
      keyboardType={decimals ? "decimal-pad" : "number-pad"}
      accessibilityLabel={label}
      invalid={invalid}
      right={value || placeholder ? <Text className="pl-1 pr-2 text-[13px] leading-[18px] text-muted-foreground">{unitLabel(unit)}</Text> : undefined}
    />
  );
}

/** Sleep's goal follows the night's sleep need, or is off; a fixed number of hours set before stays a choice until changed. */
function SleepChoice({ goals, update }: Pick<ReturnType<typeof useGoals>, "goals" | "update">) {
  const { t } = useTranslation("goals");
  const { ref, anchor, open, close } = useMenu();
  const fixed = goals.targets.sleep;
  const value: SleepChoiceKey = !goals.enabled.sleep ? "off" : fixed === null ? "need" : "fixed";
  const options: SelectOption<SleepChoiceKey>[] = [
    { value: "need", label: t("settings.sleepNeed") },
    ...(fixed === null ? [] : [{ value: "fixed" as const, label: t("settings.fixed", { duration: hmm(fixed * 60) }) }]),
    { value: "off", label: t("settings.off") },
  ];
  const on = options.find((o) => o.value === value)!;
  const pick = (v: SleepChoiceKey) => void update((g) => (v === "off" ? withEnabled(g, "sleep", false) : withEnabled(v === "need" ? withTarget(g, "sleep", null) : g, "sleep", true)));
  return (
    <View ref={ref} collapsable={false}>
      <Press activeBg="bg-fill-pressed" accessibilityRole="button" accessibilityLabel={t("settings.sleepChoiceAria", { choice: on.label })} accessibilityState={{ expanded: !!anchor }} onPress={() => (haptic.tap(), open())} className="h-9 flex-row items-center justify-end gap-1 rounded-lg border border-input px-2 dark:bg-input/30">
        <Text numberOfLines={1} className={cn("shrink text-[15px]", value === "off" && "text-muted-foreground")}>{value === "need" ? t("settings.need") : on.label}</Text>
        <Icon icon={ChevronDown} size={16} tone="muted-foreground" strokeWidth={2} />
      </Press>
      <ChoiceMenu anchor={anchor} close={close} value={value} options={options} onChange={pick} />
    </View>
  );
}
type SleepChoiceKey = "need" | "fixed" | "off";

function DailyGoals() {
  const { t } = useTranslation("goals");
  const { goals, update, reset } = useGoals();
  const d = useDrafts<TargetKey>();
  // A goal that is off shows an empty box; its last target is kept for when a number is typed again.
  const text = (k: GoalKey, tk: TargetKey) => d.drafts[tk] ?? (k === tk && !goals.enabled[k] ? "" : targetText(tk, goals.targets[tk]));
  const field = (k: GoalKey, tk: TargetKey, rule: boolean) => {
    const l = TARGET_LIMITS[tk];
    const weekly = tk === "azmWeek";
    const label = weekly ? t("settings.azmWeek") : GOAL_META[k].label;
    return (
      <TargetField
        key={tk}
        rule={rule}
        icon={(k === "sleep" ? Moon : STAT_ICON[k]) ?? Target}
        label={label}
        on={goals.enabled[k]}
        error={d.errors[tk]}
        field={
          k === "sleep" ? (
            <SleepChoice goals={goals} update={update} />
          ) : (
            <NumberField
              value={text(k, tk)}
              unit={quantity(l.unit).unit}
              onChange={(t) => {
                // Cleared: the daily goal goes off. The weekly target belongs to the daily goal's switch, so it needs a number.
                if (!t.trim() && !weekly) {
                  d.type(tk, t, null);
                  void update((g) => withEnabled(g, k, false));
                  return;
                }
                const r = parseTarget(tk, t);
                d.type(tk, t, r.error);
                if (!r.error && r.value !== null) void update((g) => (weekly ? withTarget(g, tk, r.value) : withEnabled(withTarget(g, tk, r.value), k, true)));
              }}
              onBlur={() => d.blur(tk)}
              invalid={!!d.errors[tk]}
              label={t("settings.targetAria", { label })}
              decimals={l.decimals}
            />
          )
        }
      />
    );
  };
  const doReset = async () => {
    await reset();
    d.clear();
    toast.success(t("settings.goalsReset"));
  };
  return (
    <>
      <SectionShell variant="card" title={t("settings.dailyTitle")}>
        <Text className={cn(BODY, "pb-1")}>{t("settings.dailyBody")}</Text>
        <View>{GOAL_KEYS.map((k, i) => field(k, k, i > 0))}</View>
      </SectionShell>
      <SectionShell variant="card" title={t("settings.weeklyTitle")} info={{ title: t("settings.weeklyTitle"), body: t("settings.azmWeekHint") }}>
        {field("azm", "azmWeek", false)}
      </SectionShell>
      <Button variant="outline-pill" disabled={isDefaultGoals(goals)} onPress={() => void doReset()}>{t("settings.resetGoals")}</Button>
    </>
  );
}

const NUTRITION_ICON: Record<NutritionKey, LucideIcon> = { kcal: Flame, protein: Beef, carbs: Wheat, fat: Droplets };

/**
 * Daily nutrition targets (r/Pulse, 2026-12-06: "allow nutrition macros to be edited"). A box holds the person's own
 * number; empty, it shows Pulse's suggestion in grey, worked out from the other boxes (fat and carbs follow the calories
 * and protein), so a change to one moves the grey numbers of the rest. `?section=nutrition` lands here (the Nutrition
 * screen's Edit).
 */
function NutritionTargets() {
  const { t } = useTranslation("goals");
  const { t: tn } = useTranslation("nutrition");
  const { custom, ready, save } = useNutritionTargets();
  const { data: targets } = useScreen((ctx) => getTargets(ctx, custom), ["nutritionTargets", ...NUTRITION_KEYS.map((k) => custom[k])]);
  const d = useDrafts<NutritionKey>();
  const doReset = async () => {
    await save(NO_CUSTOM);
    d.clear();
    toast.success(t("settings.nutritionReset"));
  };
  return (
    <>
      <SectionShell id="nutrition" variant="card" title={t("settings.nutritionTitle")}>
        <Text className={cn(BODY, "pb-1")}>{t("settings.nutritionBody")}</Text>
        <View>
          {NUTRITION_KEYS.map((k, i) => {
            const label = tn(`target.${k}`);
            return (
              <TargetField
                key={k}
                rule={i > 0}
                icon={NUTRITION_ICON[k]}
                label={label}
                on
                error={d.errors[k]}
                field={
                  <NumberField
                    value={d.drafts[k] ?? (custom[k] === null ? "" : String(custom[k]))}
                    placeholder={targets ? String(targets[k].value) : undefined}
                    unit={NUTRITION_LIMITS[k].unit}
                    onChange={(text) => {
                      // Blank is null: the target follows Pulse's suggestion again.
                      const r = parseNutritionTarget(k, text);
                      d.type(k, text, r.error);
                      if (!r.error) void save({ ...custom, [k]: r.value });
                    }}
                    onBlur={() => d.blur(k)}
                    invalid={!!d.errors[k]}
                    label={t("settings.targetAria", { label })}
                    decimals={0}
                  />
                }
              />
            );
          })}
        </View>
      </SectionShell>
      <Button variant="outline-pill" disabled={!ready || NUTRITION_KEYS.every((k) => custom[k] === null)} onPress={() => void doReset()}>
        {t("settings.resetNutrition")}
      </Button>
    </>
  );
}

/** The Weekly plan card's (i): what the targets are for, then the evidence behind each default. */
const planInfo = (): InfoContent => ({
  title: i18n.t("goals:settings.planTitle"),
  body: (
    <>
      <Text className={INFO_P}>{i18n.t("goals:settings.planBody")}</Text>
      {PLAN_KEYS.map((k) => (
        <Text key={k} className={INFO_P}>
          <Text className={cn(INFO_P, "font-semibold")}>{PLAN_META[k].label}. </Text>
          {i18n.t(`goals:planHint.${k}`)}
        </Text>
      ))}
      <Text className={INFO_P}>
        <Text className={cn(INFO_P, "font-semibold")}>{i18n.t("goals:plan.minSession")}. </Text>
        {i18n.t("goals:plan.minSessionHint")}
      </Text>
    </>
  ),
});
const INFO_P = "text-[15px] leading-[22px] text-foreground-body";

function WeeklyTargets() {
  const { t: tr } = useTranslation("goals");
  const { plan, update, reset } = useWeeklyPlan();
  const d = useDrafts<PlanKey | "minSession">();
  const sessions = plan.enabled.runs || plan.enabled.workouts;
  const doReset = async () => {
    await reset();
    d.clear();
    toast.success(tr("settings.planReset"));
  };
  return (
    <>
      <SectionShell variant="card" title={tr("settings.planTitle")} info={planInfo()}>
        <View>
          {PLAN_KEYS.map((k, i) => (
            <TargetField
              key={k}
              rule={i > 0}
              icon={PLAN_ICON[k]}
              label={PLAN_META[k].label}
              on={plan.enabled[k]}
              error={d.errors[k]}
              field={
                <NumberField
                  value={d.drafts[k] ?? (plan.enabled[k] ? String(plan.targets[k]) : "")}
                  unit={tr(`planUnit.${k}`)}
                  onChange={(t) => {
                    // Cleared: the target goes off, its number kept for when one is typed again.
                    if (!t.trim()) {
                      d.type(k, t, null);
                      void update((p) => withPlanEnabled(p, k, false));
                      return;
                    }
                    const r = parsePlanTarget(k, t);
                    d.type(k, t, r.error && i18n.t(`errors:goals.${r.error.code}`, r.error.params));
                    if (r.value !== null) void update((p) => withPlanEnabled(withPlanTarget(p, k, r.value!), k, true));
                  }}
                  onBlur={() => d.blur(k)}
                  invalid={!!d.errors[k]}
                  label={tr("settings.targetAria", { label: PLAN_META[k].label })}
                  decimals={0}
                />
              }
            />
          ))}
          {/* Runs and workouts count sessions of at least this length (#145). */}
          {sessions && (
            <TargetField
              rule
              icon={Timer}
              label={tr("plan.minSession")}
              on
              error={d.errors.minSession}
              field={
                <NumberField
                  value={d.drafts.minSession ?? String(plan.minSessionMin)}
                  unit={tr("planUnit.zone13")}
                  onChange={(t) => {
                    const v = Number(t.trim());
                    const bad = !Number.isInteger(v) || v < MIN_SESSION.min || v > MIN_SESSION.max;
                    d.type("minSession", t, bad ? i18n.t("errors:goals.between", { low: String(MIN_SESSION.min), high: String(MIN_SESSION.max) }) : null);
                    if (!bad) void update((p) => ({ ...p, minSessionMin: v }));
                  }}
                  onBlur={() => d.blur("minSession")}
                  invalid={!!d.errors.minSession}
                  label={tr("settings.targetAria", { label: tr("plan.minSession") })}
                  decimals={0}
                />
              }
            />
          )}
        </View>
      </SectionShell>
      <Button variant="outline-pill" disabled={isDefaultPlan(plan)} onPress={() => void doReset()}>{tr("settings.resetPlan")}</Button>
    </>
  );
}

export function GoalsSettings() {
  return (
    <>
      <SleepGoal />
      <DailyGoals />
      <NutritionTargets />
      <WeeklyTargets />
    </>
  );
}
