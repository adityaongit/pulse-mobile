// A lab report for reading (src/labs/extract.ts): a photo taken or chosen (expo-image-picker, with the system crop so
// the person can cut their name and hospital number out), scaled to 2048 px and re-encoded as JPEG, or a PDF picked
// with the system document picker (expo-document-picker), read as base64. Nothing is kept: every copy Pulse made in its
// cache is deleted as soon as the base64 is read. Not loaded by tests (native modules).
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import type { ReportInput } from "./extract";

export type ReportResult = { ok: true; input: ReportInput } | { ok: false; reason: "cancelled" | "failed" | "too_large" } | { ok: false; reason: "denied"; canAskAgain: boolean };

/** Small print stays legible at this long side. */
export const REPORT_SIDE = 2048;
/** Providers take PDFs up to about 30 MB; a lab report is far below. */
export const MAX_PDF_BYTES = 10 * 1024 * 1024;

function discard(uri: string | null | undefined) {
  if (!uri || !uri.startsWith(Paths.cache.uri)) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // Already gone.
  }
}

async function preparePhoto(asset: ImagePicker.ImagePickerAsset): Promise<ReportInput> {
  const ctx = ImageManipulator.manipulate(asset.uri);
  let saved: string | null = null;
  try {
    const long = Math.max(asset.width, asset.height);
    if (long > REPORT_SIDE) ctx.resize(asset.width >= asset.height ? { width: REPORT_SIDE } : { height: REPORT_SIDE });
    const image = await ctx.renderAsync();
    try {
      const out = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
      saved = out.uri;
      if (!out.base64) throw new Error("no image data");
      return { image: { base64: out.base64, mediaType: "image/jpeg" } };
    } finally {
      image.release();
    }
  } finally {
    ctx.release();
    discard(saved);
    discard(asset.uri);
  }
}

const OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1, exif: false, base64: false, allowsEditing: true };

async function photo(run: () => Promise<ImagePicker.ImagePickerResult>): Promise<ReportResult> {
  try {
    const r = await run();
    const asset = r.canceled ? null : r.assets?.[0];
    if (!asset) return { ok: false, reason: "cancelled" };
    return { ok: true, input: await preparePhoto(asset) };
  } catch (e) {
    console.warn(`[labs] photo failed: ${e instanceof Error ? e.name : "error"}`);
    return { ok: false, reason: "failed" };
  }
}

export async function takeReportPhoto(): Promise<ReportResult> {
  try {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) return { ok: false, reason: "denied", canAskAgain: p.canAskAgain };
  } catch {
    return { ok: false, reason: "failed" };
  }
  return photo(() => ImagePicker.launchCameraAsync(OPTIONS));
}

export const chooseReportPhoto = () => photo(() => ImagePicker.launchImageLibraryAsync(OPTIONS));

/** A PDF from the system picker (no storage permission needed), read and then deleted from Pulse's cache. */
export async function chooseReportPdf(): Promise<ReportResult> {
  let uri: string | null = null;
  try {
    const r = await DocumentPicker.getDocumentAsync({ type: "application/pdf", copyToCacheDirectory: true, multiple: false });
    const asset = r.canceled ? null : r.assets?.[0];
    if (!asset) return { ok: false, reason: "cancelled" };
    uri = asset.uri;
    const file = new File(asset.uri);
    if ((asset.size ?? file.size ?? 0) > MAX_PDF_BYTES) return { ok: false, reason: "too_large" };
    return { ok: true, input: { pdf: { base64: await file.base64() } } };
  } catch (e) {
    console.warn(`[labs] pdf failed: ${e instanceof Error ? e.name : "error"}`);
    return { ok: false, reason: "failed" };
  } finally {
    discard(uri);
  }
}
