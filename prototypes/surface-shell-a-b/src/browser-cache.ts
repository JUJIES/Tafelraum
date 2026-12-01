// Optional teacher preferences and catalog cache. Failed writes stay visible in this window.
const volatile = new Map<string, string | null>();

export function readBrowserCache(key: string) {
  if (volatile.has(key)) return volatile.get(key) ?? null;
  try { return window.localStorage.getItem(key); }
  catch { return null; }
}

export function writeBrowserCache(key: string, value: string | null, persist = true): boolean {
  if (persist) {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
      volatile.delete(key);
      return true;
    } catch { /* Preserve any previously recoverable copy until the archive commits. */ }
  }
  volatile.set(key, value);
  return false;
}
