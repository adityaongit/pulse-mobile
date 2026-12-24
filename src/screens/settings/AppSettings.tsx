// Settings › App (display: theme, units and clock; notifications). Ported from pulse (app)/settings/SettingsView.tsx (Appearance), SettingsClient
// `ThemePicker` and AppSettings.tsx. The theme is system, light, dark or AMOLED black, kept on the device (AsyncStorage `pulse.theme`, applied
// at launch by src/state/app.ts boot). The notification toggles live in Settings › Notifications & background
// (NotificationsSection.tsx); this section links there.
import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { applyTheme } from "@/ui/theme";
import { Bell, Monitor, Moon, MoonStar, Sun } from "lucide-react-native";
import { saveTheme, type Theme } from "@/actions/preferences";
import { displayPrefs, type UnitSystem } from "@/lib/units";
import type { BpGuideline } from "@/core/scoring/bloodPressure";
import { i18n, LANGUAGES, PSEUDO, REVIEWED, showPseudo, type LanguageChoice } from "@/i18n/config";
import { readChoice } from "@/i18n/language";
import { rememberTheme, setDisplay, setLanguage, useApp } from "@/state/app";
import { LinkList } from "@/ui/shells/LinkList";
import { SectionShell } from "@/ui/shells/SectionShell";
import { APP_VERSION } from "@/queries/settings";
import { setJournalShown, useJournalShown } from "@/state/journalShown";
import { checkForUpdate, getUpdate, setUpdateCheck, useUpdate } from "@/state/update";
import { setShakeEnabled, setTelemetryEnabled, shakeSetting, telemetryEnabled } from "@/lib/telemetry";
import { cn } from "@/ui/cn";
import { Text } from "@/ui/Text";
import { toast } from "@/ui/Toast";
import { WidgetSettings } from "./WidgetSettings";
import { ROW, ROW_LABEL, ROW_RULE, ROW_VALUE, SelectRow, SmallButton, SwitchRow, type SelectOption } from "./controls";

// The labels resolve when a row draws (never at import), so a language switch reaches them.
const themes = (): SelectOption<Theme>[] => [
  { value: "system", label: i18n.t("settings:app.themeSystem"), icon: Monitor },
  { value: "light", label: i18n.t("settings:app.themeLight"), icon: Sun },
  { value: "dark", label: i18n.t("settings:app.themeDark"), icon: Moon },
  { value: "black", label: i18n.t("settings:app.themeBlack"), icon: MoonStar },
];

const units = (): SelectOption<UnitSystem>[] => [
  { value: "metric", label: i18n.t("settings:app.unitsMetric"), detail: i18n.t("settings:app.unitsMetricDetail") },
  { value: "imperial", label: i18n.t("settings:app.unitsImperial"), detail: i18n.t("settings:app.unitsImperialDetail") },
];

const hours = (): SelectOption<"24" | "12">[] => [
  { value: "24", label: i18n.t("settings:app.hours24"), detail: i18n.t("settings:app.hours24Detail") },
  { value: "12", label: i18n.t("settings:app.hours12"), detail: i18n.t("settings:app.hours12Detail") },
];

const bpGuidelines = (): SelectOption<BpGuideline>[] => [
  { value: "aha", label: i18n.t("settings:app.bpAha") },
  { value: "esh", label: i18n.t("settings:app.bpEsh") },
];

const languageOptions =(): SelectOption<LanguageChoice>[] => [
  { value: "auto", label: i18n.t("settings:app.languagePhone") },
  ...LANGUAGES.map((l) => ({ value: l.code, label: REVIEWED.has(l.code) ? l.name : i18n.t("settings:app.languageBeta", { name: l.name }) })),
  // Development builds only: English wrapped and padded, to find copy that is not in keys and layouts that overflow.
  ...(showPseudo ? [{ value: PSEUDO, label: "Pseudo (dev)" } as const] : []),
];

/** The language (kept on the device): the phone's, or one of Pulse's. Every screen redraws in it at once. */
function LanguageRow() {
  const { t } = useTranslation("settings");
  const [choice, setChoice] = useState<LanguageChoice>("auto");
  useEffect(() => void readChoice().then(setChoice), []);
  return (
    <SelectRow
      rule
      label={t("app.language")}
      value={choice}
      options={languageOptions()}
      onChange={(v) => {
        setChoice(v);
        void setLanguage(v);
      }}
    />
  );
}

/**
 * The theme (kept on the device), the units and the clock (kept in the profile; every screen redraws in them at once,
 * src/lib/units.ts), each a row whose choices open in a dropdown.
 */
function DisplayRows({ initialTheme }: { initialTheme: Theme }) {
  const { t } = useTranslation("settings");
  const [theme, setTheme] = useState(initialTheme);
  const display = useApp((a) => a.profile?.display) ?? displayPrefs();
  return (
    <View>
      <SelectRow
        label={t("app.theme")}
        value={theme}
        options={themes()}
        onChange={(v) => {
          setTheme(v);
          applyTheme(v);
          rememberTheme(v);
          void saveTheme(v);
        }}
      />
      <SelectRow rule label={t("app.units")} value={display.units} options={units()} onChange={(u) => void setDisplay({ ...display, units: u })} />
      <SelectRow rule label={t("app.clock")} value={String(display.hours) as "24" | "12"} options={hours()} onChange={(h) => void setDisplay({ ...display, hours: h === "12" ? 12 : 24 })} />
      <SelectRow rule label={t("app.bpGuideline")} value={display.bp ?? "aha"} options={bpGuidelines()} onChange={(bp) => void setDisplay({ ...display, bp })} />
      <LanguageRow />
      <JournalRow />
    </View>
  );
}

/** Show Journal: off hides the Journal tab, Home's card and the check-in button; entries stay. */
function JournalRow() {
  const { t } = useTranslation("settings");
  const shown = useJournalShown();
  return <SwitchRow rule label={t("app.showJournal")} hint={t("app.showJournalHint")} value={shown} onChange={(on) => void setJournalShown(on)} />;
}

/**
 * Updates: the daily check for a newer Pulse on GitHub (src/state/update.ts), and Check now. The check carries nothing
 * about the person.
 */
function Updates() {
  const { t } = useTranslation("settings");
  const { enabled, available } = useUpdate();
  const [checking, setChecking] = useState(false);
  const checkNow = async () => {
    setChecking(true);
    await checkForUpdate(true);
    setChecking(false);
    if (!getUpdate().available) toast.success(t("app.latest", { version: APP_VERSION }));
  };
  return (
    <SectionShell variant="card" title={t("app.updates")}>
      <SwitchRow rule={false} label={t("app.checkForUpdates")} hint={t("app.checkForUpdatesHint")} value={enabled} onChange={(on) => void setUpdateCheck(on)} />
      <View className={cn(ROW, ROW_RULE)}>
        {/* The version itself is in More › About; this row is the check. */}
        <Text className={ROW_LABEL}>{t("app.latestVersion")}</Text>
        {available ? <Text className={ROW_VALUE}>{t("app.isOut", { version: available.version })}</Text> : <SmallButton label={checking ? t("app.checking") : t("app.checkNow")} onPress={() => void checkNow()} />}
      </View>
    </SectionShell>
  );
}

/**
 * Privacy: error reports (src/lib/telemetry.ts, docs/telemetry.md), on by default; off stops them at once. Under them,
 * the shake to report switch, shown only while reports are on (feedback goes the same way).
 */
function Privacy() {
  const { t } = useTranslation("settings");
  const [enabled, setEnabled] = useState(true);
  const [shake, setShake] = useState(true);
  useEffect(() => void telemetryEnabled().then(setEnabled), []);
  useEffect(() => void shakeSetting().then(setShake), []);
  return (
    <SectionShell variant="card" title={t("app.privacy")}>
      <SwitchRow
        rule={false}
        label={t("app.errorReports")}
        hint={t("app.errorReportsHint")}
        value={enabled}
        onChange={(on) => {
          setEnabled(on);
          void setTelemetryEnabled(on);
        }}
      />
      {enabled && (
          <SwitchRow
            label={t("app.shakeToReport")}
            hint={t("app.shakeToReportHint")}
            value={shake}
            onChange={(on) => {
              setShake(on);
              void setShakeEnabled(on);
            }}
          />
      )}
    </SectionShell>
  );
}

export function AppSettings() {
  const { t } = useTranslation("settings");
  const theme = useApp((a) => a.theme);
  return (
    <>
      <SectionShell variant="card" title={t("app.display")}>
        <DisplayRows initialTheme={theme} />
      </SectionShell>
      <WidgetSettings />
      <Updates />
      <Privacy />
      <LinkList title={t("app.group")} rows={[{ icon: Bell, label: t("app.notificationsLink"), href: "/settings?s=notifications" }]} />
    </>
  );
}
