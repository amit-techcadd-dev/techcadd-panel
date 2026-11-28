'use client'
// After an update, a page opened before it still holds the old build: its buttons call server actions the new server
// no longer has ("Server Action ... was not found on the server"). Such a page reloads itself (once a minute at most)
// instead of showing that message.
const STALE = /Server Action .* was not found on the server|failed-to-find-server-action|Failed to find Server Action/i
const KEY = 'techcadd.stale-reload'

/** True (and the page reloads) when this error means the page is from an older build. */
export function reloadIfStale(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e ?? '')
  if (!STALE.test(msg)) return false
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0)
    if (Date.now() - last < 60_000) return false // reloaded a moment ago: do not loop
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch { /* no storage: reload anyway */ }
  window.location.reload()
  return true
}
