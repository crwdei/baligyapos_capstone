// ────────────────────────────────────────────────────────────────────
// Stale-While-Revalidate page cache for the partner dashboard.
//
// Purpose: navigating between dashboard pages should render instantly
// using the last-known data, while a silent background refresh keeps
// numbers up to date. First visit still shows the normal skeleton.
//
// Keys are namespaced per page + store (+ month where applicable):
//   `dash:products:<storeId>`
//   `dash:expenses:<storeId>:<month>`
//
// This is an in-memory cache — it resets on page reload, so it never
// serves data older than the current browser session.
// ────────────────────────────────────────────────────────────────────

const cache = new Map<string, unknown>();

export function getPageCache<T = unknown>(key: string): T | null {
  return (cache.get(key) as T) ?? null;
}

export function setPageCache(key: string, data: unknown): void {
  cache.set(key, data);
}

/** Clears everything, or only entries whose key starts with `prefix`. */
export function clearPageCache(prefix?: string): void {
  if (!prefix) {
    cache.clear();
    return;
  }
  for (const k of Array.from(cache.keys())) {
    if (k.startsWith(prefix)) cache.delete(k);
  }
}
