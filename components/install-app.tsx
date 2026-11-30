'use client'
// "Install the app": the panel added to the phone's home screen (or the computer) like an app. Android and computers
// (Chrome, Edge…) get an Install button from the browser's own prompt; an iPhone / iPad has none, so it says how
// (Share → Add to Home Screen). Nothing shows once it is installed (opened as the app) or where installing is not offered.
// "Not now" hides the banner for 14 days on this device; the Account tab always offers it.
import { useEffect, useState } from 'react'
import { Download, Share, Smartphone, X } from 'lucide-react'

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
const LATER = 'install-app-later'
const DAYS14 = 14 * 24 * 3600_000

/** The browser's install prompt, kept from the moment it fires (it fires once per page). */
let saved: PromptEvent | null = null
const listeners = new Set<() => void>()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); saved = e as PromptEvent; listeners.forEach((f) => f()) })
  window.addEventListener('appinstalled', () => { saved = null; listeners.forEach((f) => f()) })
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {})
}

export function useInstall() {
  const [, bump] = useState(0)
  const [env, setEnv] = useState<{ standalone: boolean; ios: boolean } | null>(null)
  useEffect(() => {
    const f = () => bump((n) => n + 1)
    listeners.add(f)
    const nav = navigator as Navigator & { standalone?: boolean }
    const ios = /iphone|ipad|ipod/i.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1)
    setEnv({ standalone: window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true, ios })
    return () => { listeners.delete(f) }
  }, [])
  const install = async () => {
    if (!saved) return false
    await saved.prompt()
    const { outcome } = await saved.userChoice
    saved = null
    bump((n) => n + 1)
    return outcome === 'accepted'
  }
  return { ready: !!env, standalone: !!env?.standalone, ios: !!env?.ios && !env?.standalone, canPrompt: !!saved, install }
}

const later = () => { try { return Date.now() - Number(localStorage.getItem(LATER) ?? 0) < DAYS14 } catch { return false } }

/** The banner on top of the portal. */
export function InstallBanner() {
  const { ready, standalone, ios, canPrompt, install } = useInstall()
  const [hidden, setHidden] = useState(true)
  const [howIos, setHowIos] = useState(false)
  useEffect(() => { setHidden(later()) }, [])
  if (!ready || standalone || hidden || (!canPrompt && !ios)) return null
  const close = () => { try { localStorage.setItem(LATER, String(Date.now())) } catch { /* private mode */ } setHidden(true) }
  return (
    <section className="pt-install" aria-label="Install the app">
      <span className="pt-install-ic"><Smartphone size={20} /></span>
      <div className="pt-install-text">
        <strong>Install the techcadd app</strong>
        {howIos
          ? <p>Tap <Share size={13} aria-label="Share" /> <b>Share</b> at the bottom of Safari, then <b>Add to Home Screen</b>.</p>
          : <p>Open your course, fees and attendance in one tap from your home screen.</p>}
      </div>
      <div className="pt-install-btns">
        {canPrompt
          ? <button type="button" className="pt-btn" onClick={() => void install()}><Download size={15} /> Install</button>
          : !howIos && <button type="button" className="pt-btn" onClick={() => setHowIos(true)}><Download size={15} /> How to install</button>}
        <button type="button" className="pt-btn ghost" onClick={close}>Not now</button>
      </div>
      <button type="button" className="pt-install-x" onClick={close} aria-label="Close"><X size={15} /></button>
    </section>
  )
}

/** The same in the Account tab, always there while installing is possible. */
export function InstallCard() {
  const { ready, standalone, ios, canPrompt, install } = useInstall()
  if (!ready) return null
  if (standalone) return <p className="pt-note" style={{ margin: 0 }}>You are using the installed app.</p>
  if (canPrompt) return <button type="button" className="pt-btn wide" onClick={() => void install()}><Download size={15} /> Install the app</button>
  if (ios) return <p className="pt-note" style={{ margin: 0 }}>On iPhone / iPad: tap <b>Share</b> in Safari, then <b>Add to Home Screen</b>.</p>
  return <p className="pt-note" style={{ margin: 0 }}>Open this page in Chrome or Edge on your phone and choose <b>Install app</b> (or “Add to Home screen”) from the browser menu.</p>
}
