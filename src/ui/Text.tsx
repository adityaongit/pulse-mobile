import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import { Dimensions, Platform, Text as RNText, StyleSheet, useWindowDimensions, type TextStyle } from "react-native";
import { cssInterop } from "nativewind";
import { FACES, hasColorClass, readFont, type Face, type Family, type Weight } from "./fontClasses";

// The web app sets type with classes (font-numeric font-bold) and the browser picks the right font file. React Native
// cannot: a custom font is chosen by its exact family name ("Barlow_700Bold"), and fontWeight is ignored or, on
// Android, can even fall back to the system font. So this <Text> reads the font classes off `className`, drops them
// and sets `fontFamily` itself. Nested <Text> inherits the family and weight of its parent unless it names its own,
// as CSS does. Everything else in `className` (size, colour, tracking ...) goes to NativeWind untouched.

/** Ascent plus descent, in em, of both families (Barlow 1.0 + 0.2, Figtree 0.95 + 0.25): the font's own line height. */
const NATURAL = 1.2;

/** Type scales down on phones narrower than the iPhone 17 (402 pt), linearly to 92 % at 360 pt and below; 402 and up are unchanged. */
export function typeScale(width: number) {
  return Math.min(1, Math.max(0.92, 0.92 + ((width - 360) / 42) * 0.08));
}

/**
 * Applies the type scale to the style NativeWind resolved from the classes (cssInterop below, so it sees the real font
 * size, line height and tracking). On iOS it also places a line shorter than the font's own height (`leading-none`, a
 * 64 px numeral on a 64 px line) where CSS does: iOS keeps the descent and cuts the top, so the glyphs ride up by half
 * the difference (React Native's RCTApplyBaselineOffset returns early in that case), while CSS and Android split it
 * evenly. `drop` is false for nested text, a span of its parent's layout.
 */
function ScaledText({ style, drop, ...props }: ComponentProps<typeof RNText> & { drop: boolean }) {
  const k = useContext(TypeScale);
  // Nothing to scale and no line to place (only iOS needs that): the resolved style goes through as it is. This is
  // every text on most phones, so it must not pay for flattening its style.
  if (k >= 1 && !(drop && Platform.OS === "ios")) return <RNText {...props} style={style} />;
  const s = StyleSheet.flatten(style) as TextStyle | undefined;
  const scaled: TextStyle | null =
    k < 1 && s
      ? {
          ...(s.fontSize ? { fontSize: s.fontSize * k } : null),
          ...(s.lineHeight ? { lineHeight: s.lineHeight * k } : null),
          ...(typeof s.letterSpacing === "number" ? { letterSpacing: s.letterSpacing * k } : null),
        }
      : null;
  const size = (scaled?.fontSize ?? s?.fontSize) as number | undefined;
  const line = (scaled?.lineHeight ?? s?.lineHeight) as number | undefined;
  const shift = drop && Platform.OS === "ios" && size && line && line < NATURAL * size ? (NATURAL * size - line) / 2 : 0;
  if (!scaled && !shift) return <RNText {...props} style={style} />;
  const transform = shift ? [...(Array.isArray(s?.transform) ? s.transform : []), { translateY: shift }] : undefined;
  return <RNText {...props} style={[style, scaled, transform ? { transform } : null]} />;
}
cssInterop(ScaledText, { className: "style" });

/**
 * The type scale for the window's width. One reading at the root (<TypeScaleProvider> in src/ui/providers.tsx) instead
 * of a window-size subscription in each of a screen's hundreds of texts. Without the provider (a test, a screen drawn
 * on its own) it is the width the app started at.
 */
const TypeScale = createContext(typeScale(Dimensions.get("window").width));
export function TypeScaleProvider({ children }: { children: ReactNode }) {
  return <TypeScale.Provider value={typeScale(useWindowDimensions().width)}>{children}</TypeScale.Provider>;
}

/** One object per face, so the context below hands every text of a face the same value. */
const FACE = Object.fromEntries(
  (Object.keys(FACES) as Family[]).map((family) => [family, Object.fromEntries((Object.keys(FACES[family]) as Weight[]).map((weight) => [weight, { family, weight }]))]),
) as Record<Family, Record<Weight, Face>>;
const BODY = FACE.sans.regular;
/** The face of the <Text> this one is nested in; null outside any (nested text also inherits its parent's colour natively, so only the outermost one needs a default). */
const Parent = createContext<Face | null>(null);

type Read = { face: Face; className: string; lines?: number; base: TextStyle };
// What a class string asks for, read once per (string, inherited face, nested or not): a screen renders hundreds of
// texts from a few dozen class strings, and reading one splits it and runs a regular expression over every class.
// ponytail: never emptied. The strings are the source's own class names (a few hundred); cap it if classes are ever
// built from data.
const reads = new Map<string, Read>();
function read(className: string | undefined, parent: Face | null): Read {
  const inherited = parent ?? BODY;
  const k = `${parent ? 1 : 0}${inherited.family}${inherited.weight} ${className ?? ""}`;
  let r = reads.get(k);
  if (!r) {
    const { face, rest, lines, shrink } = readFont(className, inherited);
    r = {
      face: FACE[face.family][face.weight],
      className: parent || hasColorClass(rest) ? rest : `${rest} text-foreground`,
      lines,
      base: { fontFamily: FACES[face.family][face.weight], flexShrink: parent ? undefined : shrink },
    };
    reads.set(k, r);
  }
  return r;
}

export function Text({ className, style, numberOfLines, children, ...props }: ComponentProps<typeof RNText>) {
  const parent = useContext(Parent);
  const r = read(className, parent);
  const text = (
    <ScaledText {...props} drop={!parent} className={r.className} numberOfLines={numberOfLines ?? r.lines} style={style ? [r.base, style] : r.base}>
      {children}
    </ScaledText>
  );
  // Only text that holds other elements can hold a nested <Text>: plain words need no provider around them.
  return typeof children === "string" || typeof children === "number" ? text : <Parent.Provider value={r.face}>{text}</Parent.Provider>;
}
