// The set logger `/workout/strength/[id]` (Strength Trainer): the exercises of a workout and each one's sets (reps,
// weight in the person's units, optional RPE), saved as a whole. `?start=` is the workout's start (Unix seconds), the
// time sets logged afterwards carry; with `?live=1` (from a workout being recorded) each set carries the time it was
// added. Pulse-only; docs/algorithms/muscular-load.md.
import { useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Plus, X } from "lucide-react-native";
import { saveSets, type SetInput } from "@/actions/strength";
import { customId, EQUIPMENT, EXERCISES, exerciseName, exerciseOf, isCustom, muscleName, type Equipment } from "@/lib/exercises";
import { getSetLogger } from "@/queries/strength";
import { NOTE } from "@/screens/labs/parts";
import { Chips, Field, FormAlert, Input } from "@/screens/log/fields";
import { num } from "@/screens/log/form";
import { useScreen } from "@/screens/useScreen";
import { actionCtx, dataChanged } from "@/state/app";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { CAPTION } from "@/ui/metrics/primitives";
import { goBack } from "@/ui/navigate";
import { Press } from "@/ui/Press";
import { TaskPage, TaskSection } from "@/ui/shells/TaskPage";
import { Text } from "@/ui/Text";
import { toast } from "@/ui/Toast";
import { fromKg, toKg, weightText, weightUnit } from "./parts";

type DraftSet = { n: number; reps: string; weight: string; rpe: string; ts?: number };
type Block = { n: number; exerciseId: string; sets: DraftSet[] };

const nowS = () => Math.floor(Date.now() / 1000);
/** A stored weight as the input shows it: the person's unit, up to 2 decimals, no grouping. */
const shown = (kg: number | null) => (kg == null ? "" : String(Math.round(fromKg(kg) * 100) / 100));
const fold = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function SetLoggerScreen() {
  const { t } = useTranslation("strength");
  const params = useLocalSearchParams<{ id: string; start?: string; live?: string }>();
  const id = params.id;
  const live = params.live === "1";
  const { data } = useScreen((ctx) => getSetLogger(ctx, id), ["setLogger", id]);
  const seq = useRef(0);
  const loaded = useRef(false);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [query, setQuery] = useState("");
  const [equipment, setEquipment] = useState<Equipment>("barbell");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const next = () => ++seq.current;

  // The stored sets fill the form once, grouped by exercise in the order first logged.
  useEffect(() => {
    if (!data || loaded.current) return;
    loaded.current = true;
    const out: Block[] = [];
    for (const s of data.sets) {
      let b = out.find((x) => x.exerciseId === s.exerciseId);
      if (!b) out.push((b = { n: next(), exerciseId: s.exerciseId, sets: [] }));
      b.sets.push({ n: next(), reps: String(s.reps), weight: shown(s.weightKg), rpe: s.rpe == null ? "" : String(s.rpe), ts: s.ts });
    }
    setBlocks(out);
  }, [data]);

  const matches = useMemo(() => {
    const q = fold(query.trim());
    if (!q) return EXERCISES.filter((e) => e.equipment === equipment).map((e) => e.key);
    return EXERCISES.filter((e) => fold(exerciseName(e.key)).includes(q) || [...e.primary, ...e.secondary].some((m) => fold(muscleName(m)).includes(q)))
      .slice(0, 24)
      .map((e) => e.key);
  }, [query, equipment]);

  if (!data) return <TaskPage title={t("log.title")}><View className="h-40" /></TaskPage>;
  const start = Number(params.start) || data.sets[0]?.ts || data.nowS;
  const unit = weightUnit();
  const taken = new Set(blocks.map((b) => b.exerciseId));

  const newSet = (prev?: DraftSet): DraftSet => ({ n: next(), reps: prev?.reps ?? "", weight: prev?.weight ?? "", rpe: "", ...(live ? { ts: nowS() } : {}) });
  const addExercise = (exerciseId: string) => {
    if (!exerciseId || taken.has(exerciseId)) return;
    haptic.tap();
    setBlocks((bs) => [...bs, { n: next(), exerciseId, sets: [newSet()] }]);
    setQuery("");
    setError(null);
  };
  const patchSet = (bn: number, sn: number, patch: Partial<DraftSet>) => {
    setBlocks((bs) => bs.map((b) => (b.n !== bn ? b : { ...b, sets: b.sets.map((s) => (s.n === sn ? { ...s, ...patch } : s)) })));
    setError(null);
  };
  const addSet = (bn: number) => setBlocks((bs) => bs.map((b) => (b.n !== bn ? b : { ...b, sets: [...b.sets, newSet(b.sets.at(-1))] })));
  const removeSet = (bn: number, sn: number) => setBlocks((bs) => bs.flatMap((b) => (b.n !== bn ? [b] : b.sets.length > 1 ? [{ ...b, sets: b.sets.filter((s) => s.n !== sn) }] : [])));

  const save = async () => {
    const sets: SetInput[] = [];
    for (const b of blocks) {
      for (const s of b.sets) {
        const reps = num(s.reps);
        const weight = num(s.weight);
        const rpe = num(s.rpe);
        if (reps === null || Number.isNaN(reps) || reps < 1 || !Number.isInteger(reps) || Number.isNaN(weight) || (weight !== null && weight < 0) || Number.isNaN(rpe) || (rpe !== null && (rpe < 1 || rpe > 10))) {
          haptic.error();
          return setError(t("log.invalid"));
        }
        sets.push({ exerciseId: b.exerciseId, reps, weightKg: weight === null ? null : Math.round(toKg(weight) * 100) / 100, rpe, ...(s.ts ? { ts: s.ts } : {}) });
      }
    }
    setSaving(true);
    const r = await saveSets(actionCtx(), id, start, sets).catch(() => ({ ok: false as const, error: t("error.invalid") }));
    setSaving(false);
    if (!r.ok) {
      haptic.error();
      return setError(r.error);
    }
    dataChanged();
    goBack();
    toast.success(sets.length ? t("log.saved") : t("log.cleared"));
  };

  const q = query.trim();
  const custom = q && !EXERCISES.some((e) => fold(exerciseName(e.key)) === fold(q)) ? customId(q) : null;
  const recent = data.recent.filter((x) => !taken.has(x) && (exerciseOf(x) || isCustom(x)));
  const options = (keys: string[]) => keys.filter((k) => !taken.has(k)).map((k) => [k, exerciseName(k)] as const);

  return (
    <TaskPage
      title={t("log.title")}
      footer={
        <>
          {!!error && <FormAlert>{error}</FormAlert>}
          <Button onPress={() => void save()} disabled={saving}>
            {t("actions.save", { ns: "common" })}
          </Button>
        </>
      }
    >
      <View className="gap-6 pt-2">
        {blocks.length === 0 && <Text className={NOTE}>{t("log.empty")}</Text>}
        {blocks.map((b) => {
          const ex = exerciseOf(b.exerciseId);
          const name = exerciseName(b.exerciseId);
          const bodyweight = ex?.bodyweight != null;
          return (
            <Card key={b.n} className="gap-3 p-3">
              <View className="flex-row items-center gap-2">
                <Text className="flex-1 text-[15px] font-medium leading-[22px]">{name}</Text>
                <Press accessibilityRole="button" accessibilityLabel={t("log.removeExercise", { name })} onPress={() => (haptic.tap(), setBlocks((bs) => bs.filter((x) => x.n !== b.n)))} className="h-11 w-11 items-center justify-center rounded-full">
                  <Icon icon={X} size={18} tone="muted-foreground" />
                </Press>
              </View>
              {bodyweight && (
                <Text className={NOTE}>
                  {data.bodyKg != null ? t("log.bodyweight", { share: `${Math.round(ex!.bodyweight! * 100)} %`, weight: weightText(data.bodyKg) }) : t("log.noBody")}
                </Text>
              )}
              {!ex && <Text className={NOTE}>{t("log.customNote")}</Text>}
              <View className="flex-row items-center gap-2">
                <View className="w-9" />
                <Text className={`${CAPTION} flex-1`}>{t("log.reps")}</Text>
                <Text className={`${CAPTION} flex-1`}>{bodyweight ? t("log.added", { unit }) : t("log.weight", { unit })}</Text>
                <Text className={`${CAPTION} flex-1`}>{t("log.rpe")}</Text>
                <View className="w-11" />
              </View>
              {b.sets.map((s, i) => (
                <View key={s.n} className="flex-row items-center gap-2">
                  <Text className="w-9 text-center font-numeric text-[15px] tabular-nums text-muted-foreground">{i + 1}</Text>
                  <Input accessibilityLabel={`${t("log.set", { n: i + 1 })} ${t("log.reps")}`} inputMode="numeric" value={s.reps} onChangeText={(v) => patchSet(b.n, s.n, { reps: v })} className="flex-1 tabular-nums" />
                  <Input accessibilityLabel={`${t("log.set", { n: i + 1 })} ${bodyweight ? t("log.added", { unit }) : t("log.weight", { unit })}`} inputMode="decimal" value={s.weight} onChangeText={(v) => patchSet(b.n, s.n, { weight: v })} className="flex-1 tabular-nums" />
                  <Input accessibilityLabel={`${t("log.set", { n: i + 1 })} ${t("log.rpe")}`} inputMode="decimal" value={s.rpe} onChangeText={(v) => patchSet(b.n, s.n, { rpe: v })} className="flex-1 tabular-nums" />
                  <Press accessibilityRole="button" accessibilityLabel={t("log.removeSet", { n: i + 1 })} onPress={() => (haptic.tap(), removeSet(b.n, s.n))} className="h-11 w-11 items-center justify-center rounded-full">
                    <Icon icon={X} size={16} tone="muted-foreground" />
                  </Press>
                </View>
              ))}
              <Button variant="secondary" size="sm" className="self-start gap-1.5" onPress={() => (haptic.tap(), addSet(b.n))}>
                <Icon icon={Plus} size={16} tone="secondary-foreground" />
                <Text className="text-[13px] font-medium text-secondary-foreground">{t("log.addSet")}</Text>
              </Button>
            </Card>
          );
        })}
        {blocks.length > 0 && <Text className={CAPTION}>{t("log.rpeHint")}</Text>}

        <View className="gap-3">
          <TaskSection>{t("log.addExercise")}</TaskSection>
          <Field label={t("log.search")}>
            <Input accessibilityLabel={t("log.search")} placeholder={t("log.search")} value={query} onChangeText={setQuery} maxLength={60} autoCorrect={false} />
          </Field>
          {!q && recent.length > 0 && (
            <View className="gap-2">
              <Text className={CAPTION}>{t("log.recent")}</Text>
              <Chips label={t("log.recent")} options={options(recent)} value="" onChange={(v) => typeof v === "string" && addExercise(v)} />
            </View>
          )}
          {!q && (
            <View className="gap-2">
              <Text className={CAPTION}>{t("log.all")}</Text>
              <Chips label={t("log.all")} options={EQUIPMENT.map((e) => [e, t(`equipment.${e}`)] as const)} value={equipment} onChange={(v) => typeof v === "string" && v && setEquipment(v as Equipment)} />
            </View>
          )}
          <Chips label={t("log.addExercise")} options={options(matches)} value="" onChange={(v) => typeof v === "string" && addExercise(v)} />
          {!!custom && !taken.has(custom) && <Chips label={t("log.custom", { name: q })} options={[[custom, t("log.custom", { name: q })]]} value="" onChange={(v) => typeof v === "string" && addExercise(v)} />}
        </View>
      </View>
    </TaskPage>
  );
}
