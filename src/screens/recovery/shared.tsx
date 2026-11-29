// Small pieces the Recovery, Strain and Activity screens share (src/screens/{recovery,strain,activity}).
import { type ReactNode } from "react"
import { View } from "react-native"
import { useTranslation } from "react-i18next"
import { CircleAlert } from "lucide-react-native"
import { Card } from "@/ui/Card"
import { InsightCardSkeleton } from "@/ui/metrics/InsightCard"
import { KeyStatRowSkeleton } from "@/ui/metrics/KeyStatRow"
import { ScoreDialSkeleton } from "@/ui/metrics/ScoreDial"
import { Text } from "@/ui/Text"
import { DetailShell } from "@/ui/shells/DetailShell"
import { EmptyState } from "@/ui/shells/EmptyState"
import { LEGEND } from "@/screens/_lib/view"
import { Divided } from "@/ui/Divided"

export { Divided }

/** pulse's (app)/error.tsx: every screen's error view under the screen's own title, with a retry that runs the query again. */
export function ScreenError({ title, retry }: { title: string; retry: () => void }) {
  const { t } = useTranslation("recovery")
  return <DetailShell title={title} primary={<View accessibilityRole="alert" className="pt-16"><EmptyState icon={CircleAlert} body={t("loadError")} action={{ label: t("actions.tryAgain", { ns: "common" }), onClick: retry }} /></View>} />
}

/** Recovery and Strain's loading shape (pulse's skeletons.tsx `DialDetail`): the dial, the notched summary card, the insight card, then the page's own cards. */
export function DialDetailSkeleton({
  title,
  dial,
  labels,
  legend,
  primary,
  secondary,
  footer,
  bodySkeleton,
}: {
  title: string
  dial: "recovery" | "strain"
  labels: string[]
  legend: string
  primary?: ReactNode
  secondary?: ReactNode[]
  footer?: ReactNode
  bodySkeleton?: ReactNode
}) {
  return (
    <DetailShell
      loading
      footer={footer}
      title={title}
      dateSwitcher={{ mode: "day", placement: "header", steppers: false }}
      notch
      hero={<ScoreDialSkeleton size="lg" variant={dial} />}
      summary={
        <Card accessibilityElementsHidden className="gap-0 px-4 py-1">
          <Divided>
            {labels.map((l) => (
              <KeyStatRowSkeleton key={l} variant="row" label={l} />
            ))}
          </Divided>
          <Text className={LEGEND}>{legend}</Text>
        </Card>
      }
      insight={<InsightCardSkeleton action />}
      primary={primary}
      secondary={secondary}
      bodySkeleton={bodySkeleton}
    />
  )
}
