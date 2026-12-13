// The cycle line Recovery and the Monitor show for today (female profiles with a period in the last 60 days): cycle
// day and phase, and how resting HR usually differs in this phase. Links to the Cycle page.
import { useTranslation } from "react-i18next";
import { DAY, formatDay } from "@/lib/format";
import { getCycleNote } from "@/queries/cycle";
import { Row, valueText } from "@/screens/labs/parts";
import { useScreen } from "@/screens/useScreen";

export function CycleNote() {
  const { t } = useTranslation("cycle");
  const { data } = useScreen(getCycleNote, ["cycleNote"]);
  if (!data || data.day == null) return null;
  const shift = data.rhrShift != null && Math.abs(data.rhrShift) >= 0.5 ? data.rhrShift : null;
  return (
    <Row
      label={data.phase ? t("note.line", { phase: t(`phase.${data.phase}`), day: data.day }) : t("note.lineUnknown", { day: data.day })}
      description={shift != null ? t(shift > 0 ? "note.rhrHigher" : "note.rhrLower", { value: valueText(Math.abs(shift), 0) }) : data.next ? t("card.next", { date: formatDay(data.next.day, DAY.short) }) : null}
      href="/health/cycle"
    />
  );
}
