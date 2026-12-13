// The ECG strip's geometry (EcgStrip.tsx), pure for tests: the trace's range and each 5-second row's path.
export const ROW_S = 5;
/** ECG paper: 10 mm per mV against 25 mm per second, so a millivolt is 0.4 of a second's width. */
export const MV_TO_S = 10 / 25;

/** The trace's range in mV: at least −1 to 1.5, at most −3 to 3. */
export function rangeMv(samples: Int16Array, scale: number): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const s of samples) {
    if (s < min) min = s;
    if (s > max) max = s;
  }
  return [Math.max(-3, Math.min(-1, min / scale)), Math.min(3, Math.max(1.5, max / scale))];
}

/**
 * Each 5-second row's SVG path for `w` pixel columns, `hi` mV at the top and `pxPerMv` pixels per mV: per column, a
 * vertical stroke from the column's highest to its lowest sample, joined column to column.
 */
export function stripPaths(samples: Int16Array, hz: number, scale: number, w: number, hi: number, pxPerMv: number): string[] {
  const perRow = Math.round(hz * ROW_S);
  const y = (mv: number) => ((hi - mv) * pxPerMv).toFixed(1);
  const out: string[] = [];
  for (let from = 0; from < samples.length; from += perRow) {
    const to = Math.min(samples.length, from + perRow);
    let d = "";
    for (let c = 0; c < w; c++) {
      const a = from + Math.floor((c * perRow) / w);
      if (a >= to) break;
      const b = Math.max(a + 1, Math.min(to, from + Math.floor(((c + 1) * perRow) / w)));
      let min = Infinity;
      let max = -Infinity;
      for (let i = a; i < b; i++) {
        const v = samples[i]! / scale;
        if (v < min) min = v;
        if (v > max) max = v;
      }
      d += `${d ? "L" : "M"}${c},${y(max)}L${c},${y(min)}`;
    }
    out.push(d);
  }
  return out;
}
