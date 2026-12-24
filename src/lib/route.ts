// Matching an href against route patterns ("/metric/[key]"), for the table of what each screen reads
// (src/screens/routes.ts). Pure, so it is tested in Node.

export type RouteMatch = {
  pattern: string;
  /** The dynamic segments, decoded as the router decodes them. */
  path: Record<string, string>;
  /** A search param, or undefined when the href has none of that name. */
  q: (name: string) => string | undefined;
};

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** The first of `patterns` that `href` (a path with an optional query and hash) is a route of, or null. */
export function matchRoute(patterns: readonly string[], href: string): RouteMatch | null {
  const [pathAndQuery] = href.split("#");
  const [pathname, query = ""] = pathAndQuery.split("?");
  const segments = pathname.split("/").filter(Boolean);
  for (const pattern of patterns) {
    const parts = pattern.split("/").filter(Boolean);
    if (parts.length !== segments.length) continue;
    const path: Record<string, string> = {};
    const fits = parts.every((part, i) => {
      if (!part.startsWith("[")) return part === segments[i];
      path[part.slice(1, -1)] = decode(segments[i]);
      return true;
    });
    if (!fits) continue;
    const search = new URLSearchParams(query);
    return { pattern, path, q: (name) => search.get(name) ?? undefined };
  }
  return null;
}
