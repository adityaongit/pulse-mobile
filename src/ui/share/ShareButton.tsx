import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, View } from "react-native";
import { Share2, X } from "lucide-react-native";
import { makeImageFromView } from "@shopify/react-native-skia";
import { Button } from "../Button";
import { Ground } from "../Ground";
import { Icon } from "../Icon";
import { Press } from "../Press";
import { Text } from "../Text";
import { toast } from "../Toast";
import { Wordmark } from "../brand";

export type ShareCard = {
  /** What the card shows, e.g. "Recovery"; also names the button for screen readers. */
  title: string;
  /** The day or period, e.g. "Fri, Dec 4". */
  date: string;
  /** The score: the page's dial(s), without links. */
  children: ReactNode;
};

/**
 * The header's share icon. It opens a preview of the score as a card (the wordmark, the day, the dial), and Share hands
 * the card to the system share sheet as a PNG. The card is captured from the preview itself, so what is shared is what
 * was seen.
 */
export function ShareButton(card: ShareCard) {
  const { t } = useTranslation("ui");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="icon-touch" haptic={false} onPress={() => setOpen(true)} accessibilityLabel={t("share.open", { title: card.title })}>
        <Icon icon={Share2} size={22} tone="foreground" strokeWidth={1.75} />
      </Button>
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
      <Pressable accessibilityLabel={t("share.close")} onPress={onClose} className="flex-1 items-center justify-center gap-6 bg-dim-strong px-6">
        {/* The rounded frame is only for the preview; the captured card inside is square, so no corners turn black in chat apps. */}
        <Pressable accessible={false} onPress={() => {}} className="w-full max-w-[340px] overflow-hidden rounded-3xl">
          <View ref={ref} collapsable={false} className="items-center gap-5 px-6 pb-7 pt-6">
            <Ground />
            <Wordmark height={16} tone="foreground-secondary" />
            <View className="items-center gap-1">
              <Text className="text-[13px] font-bold uppercase leading-4 tracking-[0.1em]">{card.title}</Text>
              <Text className="text-[13px] leading-4 tabular-nums text-foreground-secondary">{card.date}</Text>
            </View>
            <View pointerEvents="none" className="w-full items-center">{card.children}</View>
          </View>
        </Pressable>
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
