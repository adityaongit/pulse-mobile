import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, View } from "react-native";
import { Share, X } from "lucide-react-native";
import { makeImageFromView } from "@shopify/react-native-skia";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { Ground } from "../Ground";
import { Icon } from "../Icon";
import { Press } from "../Press";
import { Text } from "../Text";
import { toast } from "../Toast";
import { Wordmark } from "../brand";
import { PopCard } from "../PopCard";

export type ShareCard = {
  /** What the card shows, e.g. "Recovery"; also names the button for screen readers. */
  title: string;
  /** A line over the score, for a score that does not name itself (Home's three dials); a big dial already does. */
  heading?: string;
  /** The day or period, e.g. "Fri, Dec 4". */
  date: string;
  /** The score: the page's dial(s), without links. */
  children: ReactNode;
  /** `header`: beside a detail header's (i), the same weight. `inline`: Home's wordmark row, small and muted. */
  variant?: "header" | "inline";
};

/**
 * The header's share icon. It opens a preview of the score as a card (the wordmark, the day, the dial), and Share hands
 * the card to the system share sheet as a PNG. The card is captured from the preview itself, so what is shared is what
 * was seen.
 */
export function ShareButton({ variant = "header", ...card }: ShareCard) {
  const { t } = useTranslation("ui");
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const header = variant === "header";
  return (
    <>
      {/* The reference app's share glyph (a box with an arrow), drawn small: a 44 px hit area around a 18-20 px icon. */}
      <Press activeScale={0.92} accessibilityRole="button" accessibilityLabel={t("share.open", { title: card.title })} onPress={() => setOpen(true)} className="size-11 items-center justify-center rounded-full">
        <Share size={header ? 20 : 18} color={header ? c.foreground : c["foreground-secondary"]} strokeWidth={1.75} style={header ? { opacity: 0.8 } : undefined} />
      </Press>
      {open && <SharePreview card={card} onClose={() => setOpen(false)} />}
    </>
  );
}

function SharePreview({ card, onClose }: { card: ShareCard; onClose: () => void }) {
  const { t } = useTranslation("ui");
  const ref = useRef<View>(null);
  const [busy, setBusy] = useState(false);

  const share = async () => {
    setBusy(true);
    try {
      const image = await makeImageFromView(ref);
      if (!image) throw new Error("no image");
      const [{ File, Paths }, Sharing] = await Promise.all([import("expo-file-system"), import("expo-sharing")]);
      const file = new File(Paths.cache, `pulse-${card.title.toLowerCase().replace(/\W+/g, "-")}.png`);
      file.create({ overwrite: true });
      file.write(image.encodeToBytes());
      await Sharing.shareAsync(file.uri, { mimeType: "image/png", dialogTitle: card.title });
      onClose();
    } catch {
      toast.error(t("share.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable accessibilityLabel={t("share.close")} onPress={onClose} className="flex-1 items-center justify-center gap-6 bg-dim-strong px-4">
        {/* The rounded frame is only for the preview; the captured card inside is square, so no corners turn black in chat apps. */}
        <PopCard accessible={false} onPress={() => {}} className="w-full max-w-[400px] overflow-hidden rounded-3xl">
          {/* Brand and day on top, then the score as Home draws it: as wide as Home's row, so three dials keep Home's spacing. */}
          <View ref={ref} collapsable={false} className="gap-8 px-5 pb-8 pt-6">
            <Ground />
            <View className="flex-row items-center justify-between">
              <Wordmark height={14} tone="foreground" />
              <Text className="text-[13px] font-medium leading-4 tabular-nums text-foreground-secondary">{card.date}</Text>
            </View>
            <View pointerEvents="none" className="items-center gap-6">
              {!!card.heading && <Text className="text-xs font-bold uppercase leading-4 tracking-[0.14em] text-foreground-secondary">{card.heading}</Text>}
              {card.children}
            </View>
          </View>
        </PopCard>
        <View className="flex-row items-center gap-3">
          <Press activeBg="bg-fill-hover" accessibilityRole="button" accessibilityLabel={t("share.close")} onPress={onClose} className="size-12 items-center justify-center rounded-full bg-foreground/10">
            <Icon icon={X} size={22} tone="foreground" />
          </Press>
          <Button className="h-12 min-w-40" onPress={busy ? undefined : () => void share()} disabled={busy}>
            {t("share.send")}
          </Button>
        </View>
      </Pressable>
    </Modal>
  );
}
