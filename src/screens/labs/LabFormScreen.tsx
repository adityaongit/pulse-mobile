// Add or edit blood work `/labs/add` (`?id=` edits): the panel's date, lab and fasting state, then its results. Results
// are typed, or read from a photo or PDF of the report by the person's Coach provider and then checked row by row:
// nothing is saved until they press Save. Pulse-only.
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Camera, FileText, ImagePlus, X } from "lucide-react-native";
import { saveLabPanel, type PanelInput } from "@/actions/labs";
import { coachReady } from "@/coach/providers";
import { deviceModel, useCoachSetup } from "@/coach/session";
import { PROVIDER_KIND } from "@/coach/transport";
import { extractReport, type ExtractProblem, type ReportInput } from "@/labs/extract";
import { markerLabel, markerOf, MARKER_GROUPS, MARKERS, toMarkerUnit } from "@/lib/labs";
import { report } from "@/lib/telemetry";
import { getLabPanel } from "@/queries/labs";
import type { LabVia } from "@/queries/log";
import { DateTimeField } from "@/screens/log/DateTimeField";
import { Chips, Field, FormAlert, Input } from "@/screens/log/fields";
import { num } from "@/screens/log/form";
import { useScreen } from "@/screens/useScreen";
import { actionCtx, dataChanged } from "@/state/app";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { CAPTION } from "@/ui/metrics/primitives";
import { goBack, push } from "@/ui/navigate";
import { Press } from "@/ui/Press";
import { TaskPage, TaskSection } from "@/ui/shells/TaskPage";
import { Text } from "@/ui/Text";
import { toast } from "@/ui/Toast";

type Draft = { n: number; key: string | null; name: string; value: string; unit: string; cmp: "" | "<" | ">"; low: string; high: string };
type Source = "camera" | "gallery" | "pdf";
type Fasting = "yes" | "no" | "";

const OTHER = "__other";

export function LabFormScreen() {
  const { t } = useTranslation("labs");
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data } = useScreen(async (ctx) => ({ today: ctx.today, panel: id ? await getLabPanel(ctx, id) : null }), ["labForm", id]);
  const setup = useCoachSetup();
  const seq = useRef(0);
  const [day, setDay] = useState<string | null>(null);
  const [lab, setLab] = useState("");
  const [fasting, setFasting] = useState<Fasting>("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [via, setVia] = useState<LabVia>("manual");
  // A stored panel's note, kept through an edit (the form doesn't show it).
  const [note, setNote] = useState<string | null>(null);
  const [readerNote, setReaderNote] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<ExtractProblem | "too_large" | "denied" | "failed" | "no_key" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const task = useRef<AbortController | null>(null);
  const loaded = useRef(false);

  const draft = (d: Omit<Draft, "n">): Draft => ({ ...d, n: ++seq.current });

  // Editing: the stored panel fills the form once.
  useEffect(() => {
    const p = data?.panel;
    if (!p || loaded.current) return;
    loaded.current = true;
    setDay(p.day);
    setLab(p.lab ?? "");
    setFasting(p.fasting === true ? "yes" : p.fasting === false ? "no" : "");
    setVia(p.via);
    setNote(p.note);
    setDrafts(
      p.groups.flatMap((g) =>
        g.markers.map((r) =>
          draft({
            key: r.key,
            name: r.key ? "" : r.label,
            value: String(r.value),
            unit: r.unit,
            cmp: r.cmp ?? "",
            low: r.range?.src === "report" && r.range.low != null ? String(r.range.low) : "",
            high: r.range?.src === "report" && r.range.high != null ? String(r.range.high) : "",
          }),
        ),
      ),
    );
  }, [data]);
  useEffect(() => () => task.current?.abort(), []);

  const title = id ? t("form.titleEdit") : t("form.titleNew");
  if (!data) return <TaskPage title={title}><View className="h-40" /></TaskPage>;
  const today = data.today;
  const drawn = day ?? today;

  const set = (n: number, patch: Partial<Draft>) => {
    setDrafts((ds) => ds.map((d) => (d.n === n ? { ...d, ...patch } : d)));
    setError(null);
  };
  const add = (key: string) => {
    const def = markerOf(key === OTHER ? null : key);
    setDrafts((ds) => [...ds, draft({ key: def?.key ?? null, name: "", value: "", unit: def?.unit ?? "", cmp: "", low: "", high: "" })]);
    setError(null);
  };

  const read = async (from: Source) => {
    task.current?.abort();
    const ctl = new AbortController();
    task.current = ctl;
    setProblem(null);
    setError(null);
    // Loaded here: the native pickers stay out of the bundle path the tests import.
    const doc = await import("@/labs/document");
    const file = from === "camera" ? await doc.takeReportPhoto() : from === "gallery" ? await doc.chooseReportPhoto() : await doc.chooseReportPdf();
    if (ctl.signal.aborted) return;
    if (!file.ok) return file.reason === "cancelled" ? undefined : setProblem(file.reason);
    const coach = await deviceModel();
    if (!coach) return setProblem("no_key");
    setReading(true);
    const r = await extractReport(coach.model, file.input as ReportInput, { signal: ctl.signal });
    if (task.current !== ctl) return;
    task.current = null;
    setReading(false);
    if (!r.ok) {
      if (r.problem === "cancelled") return;
      void report("labs.extract.failed", { provider: PROVIDER_KIND[coach.provider] ?? "unknown", reason: r.problem });
      return setProblem(r.problem);
    }
    haptic.success();
    setVia(from === "pdf" ? "pdf" : "photo");
    if (r.report.drawnDay && r.report.drawnDay <= today) setDay(r.report.drawnDay);
    if (r.report.lab) setLab(r.report.lab);
    if (r.report.fasting !== null) setFasting(r.report.fasting ? "yes" : "no");
    setReaderNote(r.report.note);
    setDrafts(
      r.report.markers.map((m) =>
        draft({ key: m.key, name: m.key ? "" : (m.name ?? ""), value: String(m.value), unit: m.unit, cmp: m.cmp ?? "", low: m.refLow != null ? String(m.refLow) : "", high: m.refHigh != null ? String(m.refHigh) : "" }),
      ),
    );
  };

  const save = async () => {
    if (!drafts.length) return setError(t("form.noResults"));
    const markers: PanelInput["markers"] = [];
    for (const d of drafts) {
      const value = num(d.value);
      const low = num(d.low);
      const high = num(d.high);
      if (value === null || Number.isNaN(value) || Number.isNaN(low) || Number.isNaN(high)) return setError(t("error.markers"));
      markers.push({ key: d.key, ...(d.key ? {} : { name: d.name.trim() }), value, unit: d.unit.trim(), ...(d.cmp ? { cmp: d.cmp } : {}), refLow: low, refHigh: high });
    }
    setSaving(true);
    const input: PanelInput = { day: drawn, lab: lab.trim() || null, fasting: fasting === "yes" ? true : fasting === "no" ? false : null, via, markers, ...(note ? { note } : {}) };
    const r = await saveLabPanel(actionCtx(), input, id).catch(() => ({ ok: false as const, error: t("form.saveFailed") }));
    setSaving(false);
    if (!r.ok) {
      haptic.error();
      return setError(r.error);
    }
    dataChanged();
    goBack();
    toast.success(t("form.saved"));
  };

  const ready = coachReady(setup);
  const taken = new Set(drafts.map((d) => d.key).filter(Boolean));
  const fastingOptions = [["yes", t("form.yes")], ["no", t("form.no")]] as const;

  return (
    <TaskPage
      title={title}
      footer={
        <>
          {!!error && <FormAlert>{error}</FormAlert>}
          <Button onPress={() => void save()} disabled={saving || reading}>
            {t("actions.save", { ns: "common" })}
          </Button>
        </>
      }
    >
      <View className="gap-6 pt-2">
        <View className="gap-3">
          <TaskSection>{t("form.read")}</TaskSection>
          {reading ? (
            <View className="flex-row items-center gap-3">
              <ActivityIndicator />
              <Text className="flex-1 text-[15px] leading-[22px]">{t("form.reading")}</Text>
              <Button variant="secondary" size="sm" onPress={() => (task.current?.abort(), (task.current = null), setReading(false))}>
                {t("form.cancel")}
              </Button>
            </View>
          ) : ready ? (
            <View className="flex-row gap-2">
              {(
                [
                  ["camera", Camera, t("form.camera")],
                  ["gallery", ImagePlus, t("form.gallery")],
                  ["pdf", FileText, t("form.pdf")],
                ] as const
              ).map(([from, icon, label]) => (
                <Button key={from} variant="secondary" className="h-14 flex-1 gap-2" onPress={() => void read(from)}>
                  <Icon icon={icon} size={18} strokeWidth={1.75} tone="secondary-foreground" />
                  <Text className="text-[11px] font-bold uppercase tracking-[0.1em] text-secondary-foreground">{label}</Text>
                </Button>
              ))}
            </View>
          ) : (
            <View className="gap-2">
              <Text className={CAPTION}>{t("form.noKey")}</Text>
              <Button variant="secondary" size="sm" className="self-start" onPress={() => push("/coach/settings")}>
                {t("form.coachSettings")}
              </Button>
            </View>
          )}
          {!!problem && <FormAlert>{problem === "no_key" ? t("form.noKey") : t(`problem.${problem}`)}</FormAlert>}
          <Text className={CAPTION}>{t("form.readHint")}</Text>
        </View>

        <View className="gap-3">
          <TaskSection>{t("form.panel")}</TaskSection>
          <Field label={t("form.drawn")}>
            <DateTimeField label={t("form.drawn")} mode="date" value={drawn} max={today} onChange={(d) => setDay(d.slice(0, 10))} />
          </Field>
          <Field label={t("form.lab")} hint={t("form.labHint")}>
            <Input accessibilityLabel={t("form.lab")} value={lab} onChangeText={setLab} maxLength={80} />
          </Field>
          <Field label={t("form.fasting")}>
            <Chips label={t("form.fasting")} options={fastingOptions} value={fasting} onChange={(v) => setFasting(v as Fasting)} />
          </Field>
        </View>

        <View className="gap-3">
          <TaskSection>{t("form.results")}</TaskSection>
          {!!readerNote && <Text className={CAPTION}>{t("form.readNote", { note: readerNote })}</Text>}
          {drafts.length > 0 && <Text className={CAPTION}>{t("form.check")}</Text>}
          {drafts.map((d) => {
            const def = markerOf(d.key);
            const name = def ? markerLabel(def.key) : d.name || t("form.other");
            const v = num(d.value);
            const convertible = !def || !d.unit.trim() || v === null || Number.isNaN(v) || toMarkerUnit(def, v, d.unit) !== null;
            return (
              <Card key={d.n} className="gap-3 p-3">
                <View className="flex-row items-center gap-2">
                  {def ? (
                    <Text className="flex-1 text-[15px] font-medium leading-[22px]">{name}</Text>
                  ) : (
                    <Input accessibilityLabel={t("form.name")} placeholder={t("form.name")} value={d.name} onChangeText={(s) => set(d.n, { name: s })} maxLength={80} className="flex-1" />
                  )}
                  <Press accessibilityRole="button" accessibilityLabel={t("form.remove", { name })} onPress={() => (haptic.tap(), setDrafts((ds) => ds.filter((x) => x.n !== d.n)))} className="h-11 w-11 items-center justify-center rounded-full">
                    <Icon icon={X} size={18} tone="muted-foreground" />
                  </Press>
                </View>
                <View className="flex-row gap-2">
                  <Field label={t("form.value")} className="flex-1">
                    <Input accessibilityLabel={`${name} ${t("form.value")}`} inputMode="decimal" value={`${d.cmp}${d.value}`} onChangeText={(s) => set(d.n, { cmp: s.startsWith("<") ? "<" : s.startsWith(">") ? ">" : "", value: s.replace(/^[<>]\s*/, "") })} className="tabular-nums" />
                  </Field>
                  <Field label={t("form.unit")} className="flex-1">
                    <Input accessibilityLabel={`${name} ${t("form.unit")}`} value={d.unit} onChangeText={(s) => set(d.n, { unit: s })} maxLength={24} />
                  </Field>
                </View>
                <View className="flex-row gap-2">
                  <Field label={t("form.rangeLow")} className="flex-1">
                    <Input accessibilityLabel={`${name} ${t("form.rangeLow")}`} inputMode="decimal" value={d.low} onChangeText={(s) => set(d.n, { low: s })} className="tabular-nums" />
                  </Field>
                  <Field label={t("form.rangeHigh")} className="flex-1">
                    <Input accessibilityLabel={`${name} ${t("form.rangeHigh")}`} inputMode="decimal" value={d.high} onChangeText={(s) => set(d.n, { high: s })} className="tabular-nums" />
                  </Field>
                </View>
                {!convertible && <Text className={CAPTION}>{t("panel.unitUnknown")}</Text>}
              </Card>
            );
          })}
        </View>

        <View className="gap-3">
          <TaskSection>{t("form.addResult")}</TaskSection>
          {MARKER_GROUPS.map((g) => {
            const options = MARKERS.filter((m) => m.group === g && !taken.has(m.key)).map((m) => [m.key, markerLabel(m.key)] as const);
            if (!options.length) return null;
            return (
              <View key={g} className="gap-2">
                <Text className={CAPTION}>{t(`group.${g}`)}</Text>
                <Chips label={t(`group.${g}`)} options={options} value="" onChange={(v) => typeof v === "string" && v && add(v)} />
              </View>
            );
          })}
          <Chips label={t("form.other")} options={[[OTHER, t("form.other")]]} value="" onChange={(v) => typeof v === "string" && v && add(v)} />
        </View>
      </View>
    </TaskPage>
  );
}
