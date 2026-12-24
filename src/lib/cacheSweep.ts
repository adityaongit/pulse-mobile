// Files Pulse hands to another app leave a copy in its cache: the update APK for the installer (about 37 MB each), and
// the exports, backups and shared cards for the share sheet. Android clears the cache only when the phone runs short,
// so they piled up. Each is named `pulse-…`; at start, when no installer or share sheet can still be reading one, they go.
import { Directory, File, Paths } from "expo-file-system";

export function sweepCache(): void {
  try {
    for (const f of new Directory(Paths.cache).list()) if (f instanceof File && f.name.startsWith("pulse-")) f.delete();
  } catch {
    // Best effort: a file that cannot go now goes next start.
  }
}
