// Global search (spec §7 Search): ranks the catalogue's destinations against what was typed, with match-sorter. Pure:
// the catalogue (src/screens/search/catalogue.ts) supplies the entries and their words in the language in use.
import { matchSorter, rankings } from "match-sorter";

export type SearchEntry = {
  id: string;
  /** The name in the language in use (a getter in the catalogue, so it follows a language change). */
  label: string;
  /** The English name, so English words find a row in any language. */
  en: string;
  /** Abbreviations and other names ("rhr", "sleep score"), current language and English. */
  aliases: string[];
  group: string;
  href: string;
  /** The screen reads `?d=`: the link carries the selected day. */
  day: boolean;
};

/** Lower case without accents, so "zmiennosc" finds "zmienność", "е" finds "ё" and "strasse" finds "straße". */
export const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/ł/g, "l").replace(/ß/g, "ss");

/**
 * The entries that match `query`, best first: exact name or alias, then prefix, word prefix, contains, acronym and
 * letters in order (match-sorter's tiers). Ties keep catalogue order (metrics, pages, settings, help). Under two
 * characters only exact and prefix matches count, so one letter does not list half the app.
 */
export function searchEntries<T extends SearchEntry>(entries: readonly T[], query: string): T[] {
  const q = fold(query.trim());
  if (!q) return [];
  return matchSorter(entries, q, {
    keys: [(e) => fold(e.label), (e) => fold(e.en), (e) => e.aliases.map(fold)],
    threshold: q.length < 2 ? rankings.STARTS_WITH : rankings.MATCHES,
    // Folded above; match-sorter's own accent table misses ł, ß and Cyrillic.
    keepDiacritics: true,
    sorter: (items) => items.sort((a, b) => b.rank - a.rank || a.index - b.index),
  });
}
