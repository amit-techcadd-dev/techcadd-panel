'use client'
// The thin bar at the top of the panel while something loads: a new page, a filter or search that reloads the page,
// a list fetching its rows, or fresh data after a save. Without it a slow load looks like nothing happened.
//   <NavProgress />      once, in the panel frame
//   useNavRouter()       instead of useRouter(): push / replace / refresh show the bar until the new page is in
//   useNavPending(busy)  any other loading (e.g. a list's own fetch) shows the bar while `busy`
import { useEffect, useMemo, useState, useSyncExternalStore, useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

let active = 0
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
const begin = () => { active++; emit(); let done = false; return () => { if (done) return; done = true; active = Math.max(0, active - 1); emit() } }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }

/** Shows the bar while `busy` is true. */
export function useNavPending(busy: boolean) {
  useEffect(() => (busy ? begin() : undefined), [busy])
}

/** useRouter(), but push / replace / refresh show the loading bar until the new page has arrived. */
export function useNavRouter() {
  const router = useRouter()
  const [pending, start] = useTransition()
  useNavPending(pending)
  return useMemo(() => ({
    ...router,
    push: (href: string, o?: Parameters<typeof router.push>[1]) => start(() => router.push(href, o)),
    replace: (href: string, o?: Parameters<typeof router.replace>[1]) => start(() => router.replace(href, o)),
    refresh: () => start(() => router.refresh()),
  }), [router])
}

export function NavProgress() {
  const busy = useSyncExternalStore(subscribe, () => active > 0, () => false)
  const path = usePathname(), query = useSearchParams().toString()
  // a click on a link inside the panel: the bar runs until the address changes (or 15 s at most)
  const [clicked, setClicked] = useState<string | null>(null)
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return
      const u = new URL(a.href, location.href)
      if (u.origin !== location.origin || u.pathname.startsWith('/api/') || (u.pathname === location.pathname && u.search === location.search)) return
      setClicked(u.pathname + u.search)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])
  useEffect(() => { setClicked(null) }, [path, query])
  useEffect(() => {
    if (!clicked) return
    const end = begin(), t = window.setTimeout(() => setClicked(null), 15000)
    return () => { end(); window.clearTimeout(t) }
  }, [clicked])

  // shown after a moment (a quick load does not flash), finished with a short sweep
  const [shown, setShown] = useState<'off' | 'run' | 'done'>('off')
  useEffect(() => {
    if (busy) { const t = window.setTimeout(() => setShown('run'), 120); return () => window.clearTimeout(t) }
    setShown((s) => (s === 'run' ? 'done' : s))
    const t = window.setTimeout(() => setShown('off'), 350)
    return () => window.clearTimeout(t)
  }, [busy])
  if (shown === 'off') return null
  return (
    <div className={`nav-progress ${shown}`} role="progressbar" aria-label="Loading" aria-busy={shown === 'run'}>
      <style>{`
        .nav-progress { position: fixed; top: 0; left: 0; right: 0; height: 3px; z-index: 9999; pointer-events: none; overflow: hidden; }
        .nav-progress::before { content: ''; position: absolute; inset: 0; width: 100%; transform-origin: 0 50%; background: linear-gradient(90deg, #4a4af4, #10b981); box-shadow: 0 0 8px #4a4af488; }
        .nav-progress.run::before { animation: nav-grow 8s cubic-bezier(.1,.7,.2,1) forwards; }
        .nav-progress.done::before { transform: scaleX(1); opacity: 0; transition: transform .2s ease, opacity .3s ease .15s; }
        @keyframes nav-grow { from { transform: scaleX(.05) } to { transform: scaleX(.92) } }
        @media (prefers-reduced-motion: reduce) { .nav-progress.run::before { animation: none; transform: scaleX(.6) } }
      `}</style>
    </div>
  )
}
