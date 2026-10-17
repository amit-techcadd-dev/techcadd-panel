// A short-lived in-memory cache for what many pages read and few actions change: the course, department and source
// lists, the branch list, role names, branch setup %, today's birthdays. Saves a database trip on nearly every click.
// Every transaction that wrote anything (withTenant / withSystem, lib/db/withTenant.ts) empties it once it commits, so
// this process never shows its own stale copy; another process (a second server, an import script) is at most TTL behind.
// Only for values that do not depend on who asks, or whose key carries everything that decides what the database shows.

const DEFAULT_TTL = 60_000
const MAX_ENTRIES = 2000

type Entry = { at: number; ttl: number; value: Promise<unknown> }
const g = globalThis as unknown as { appCache?: { map: Map<string, Entry>; gen: number } }
const store = (g.appCache ??= { map: new Map(), gen: 0 })

/** The cached value of `key`, or `load()` (shared by concurrent callers). A failed load is never kept. */
export function cached<T>(key: string, load: () => Promise<T>, ttlMs = DEFAULT_TTL): Promise<T> {
  const now = Date.now()
  const hit = store.map.get(key)
  if (hit && now - hit.at < hit.ttl) return hit.value as Promise<T>
  if (store.map.size >= MAX_ENTRIES) for (const [k, e] of store.map) if (now - e.at >= e.ttl) store.map.delete(k)
  const gen = store.gen
  const value = load()
  const entry: Entry = { at: now, ttl: ttlMs, value }
  store.map.set(key, entry)
  // A write that commits while this load runs may not be in what it read: keep the result for this caller only.
  value.then(() => { if (store.gen !== gen && store.map.get(key) === entry) store.map.delete(key) },
    () => { if (store.map.get(key) === entry) store.map.delete(key) })
  return value
}

/** Forget everything (after a write, see withTenant). */
export function dropCache() {
  store.gen++
  store.map.clear()
}
