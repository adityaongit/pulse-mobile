// An ECG trace kept compactly: little-endian Int16 samples in base64 (a 30-second reading at 250 Hz is about 20 KB).
// Samples come from the Google Health API as integers; a sample / `scale` is millivolts.
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const INDEX = new Map([...ALPHABET].map((c, i) => [c, i]));

function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const n = (a << 16) | (b << 8) | c;
    out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]!;
    out += i + 1 < bytes.length ? ALPHABET[(n >> 6) & 63]! : "=";
    out += i + 2 < bytes.length ? ALPHABET[n & 63]! : "=";
  }
  return out;
}

function fromBase64(s: string): Uint8Array | null {
  const clean = s.replace(/=+$/, "");
  if (clean.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const v = [0, 1, 2, 3].map((k) => (i + k < clean.length ? INDEX.get(clean[i + k]!) : 0));
    if (v.some((x) => x === undefined)) return null;
    const n = (v[0]! << 18) | (v[1]! << 12) | (v[2]! << 6) | v[3]!;
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

/** Base64 of the samples as Int16; null when a sample isn't an integer that fits (the trace is then not kept). */
export function encodeWaveform(samples: readonly number[]): string | null {
  const bytes = new Uint8Array(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i]!;
    if (!Number.isInteger(v) || v < -32768 || v > 32767) return null;
    const u = v < 0 ? v + 65536 : v;
    bytes[2 * i] = u & 255;
    bytes[2 * i + 1] = u >> 8;
  }
  return toBase64(bytes);
}

/** The samples of an encoded trace; null when it doesn't decode. */
export function decodeWaveform(b64: string): Int16Array | null {
  const bytes = fromBase64(b64);
  if (!bytes || bytes.length % 2) return null;
  const out = new Int16Array(bytes.length / 2);
  for (let i = 0; i < out.length; i++) {
    const u = bytes[2 * i]! | (bytes[2 * i + 1]! << 8);
    out[i] = u >= 32768 ? u - 65536 : u;
  }
  return out;
}
