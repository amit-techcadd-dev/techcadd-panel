'use client'
// The "Get the app" page (/app) and the panel's "Install app" button. One app for staff and students: it opens the
// panel full screen from the home screen / app drawer; signing in decides what it shows.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Download, Laptop, Share, Smartphone, SquarePlus } from 'lucide-react'
import { useInstall } from '@/components/install-app'

type Apk = { url: string; size: number | null; version: string | null }
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`

function useDevice() {
  const [d, setD] = useState<'android' | 'ios' | 'desktop' | null>(null)
  useEffect(() => {
    const ua = navigator.userAgent
    setD(/android/i.test(ua) ? 'android' : /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios' : 'desktop')
  }, [])
  return d
}

export function GetTheApp({ apk }: { apk: Apk | null }) {
  const device = useDevice()
  const { standalone, canPrompt, install } = useInstall()
  const [done, setDone] = useState('')
  const go = async () => { if (await install()) setDone('Installed: open techcadd from your home screen / app list.') }
  const card: React.CSSProperties = { background: '#fff', borderRadius: 18, padding: 20, boxShadow: '0 6px 24px rgba(16,24,106,0.08)', display: 'grid', gap: 10 }
  const step: React.CSSProperties = { display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14.5 }
  return (
    <main style={{ minHeight: '100vh', background: 'linear-gradient(160deg,#eef0fb,#f8f9ff)', padding: 'max(24px, env(safe-area-inset-top)) 16px 32px', fontFamily: 'var(--font-sans, system-ui), sans-serif', color: '#10186a' }}>
      <div style={{ maxWidth: 560, margin: '0 auto', display: 'grid', gap: 16 }}>
        <div style={{ textAlign: 'center', display: 'grid', justifyItems: 'center', gap: 8 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/app-icon-192.png" alt="" width={84} height={84} style={{ borderRadius: 22, boxShadow: '0 8px 24px rgba(16,24,106,0.18)' }} />
          <h1 style={{ margin: 0, fontSize: 26 }}>The techcadd app</h1>
          <p style={{ margin: 0, color: '#4a5170', fontSize: 15 }}>Staff panel and student portal in one app: attendance, tasks, leads, classes, fees. Sign in with your usual e-mail and password.</p>
        </div>

        {standalone ? (
          <div style={{ ...card, textAlign: 'center' }}><CheckCircle2 size={28} color="#16a34a" style={{ margin: '0 auto' }} /><strong>You are using the app.</strong><Link href="/" className="button primary" style={{ justifySelf: 'center' }}>Open techcadd</Link></div>
        ) : (
          <>
            {(device === 'android' || device === null) && (
              <section style={card}>
                <h2 style={{ margin: 0, fontSize: 18, display: 'flex', gap: 8, alignItems: 'center' }}><Smartphone size={20} /> Android phone or tablet</h2>
                {apk && (
                  <a href={apk.url} download className="button primary" style={{ justifyContent: 'center', padding: '14px 18px', fontSize: 16 }}>
                    <Download size={18} /> Download APK{apk.size ? ` (${mb(apk.size)})` : ''}{apk.version ? ` · v${apk.version}` : ''}
                  </a>
                )}
                {apk && <p style={{ margin: 0, fontSize: 13, color: '#4a5170' }}>Open the downloaded file and tap <b>Install</b>. If Android asks, allow installing from this browser (Settings → <b>Install unknown apps</b>), then tap Install again.</p>}
                {canPrompt
                  ? <button type="button" className={apk ? 'button' : 'button primary'} style={{ justifyContent: 'center', padding: '12px 18px' }} onClick={() => void go()}><SquarePlus size={18} /> {apk ? 'Or install from the browser' : 'Install the app'}</button>
                  : !apk && <div style={step}><SquarePlus size={18} style={{ flex: 'none', marginTop: 2 }} /><span>In <b>Chrome</b>, tap the <b>⋮</b> menu at the top right, then <b>Install app</b> (or <b>Add to Home screen</b> → Install). It is added to your app list like any app.</span></div>}
              </section>
            )}
            {(device === 'ios' || device === null) && (
              <section style={card}>
                <h2 style={{ margin: 0, fontSize: 18, display: 'flex', gap: 8, alignItems: 'center' }}><Smartphone size={20} /> iPhone or iPad</h2>
                <div style={step}><span style={{ fontWeight: 700 }}>1.</span><span>Open this page in <b>Safari</b>.</span></div>
                <div style={step}><span style={{ fontWeight: 700 }}>2.</span><span>Tap <Share size={15} style={{ verticalAlign: -2 }} aria-label="Share" /> <b>Share</b> at the bottom of the screen.</span></div>
                <div style={step}><span style={{ fontWeight: 700 }}>3.</span><span>Tap <b>Add to Home Screen</b>, then <b>Add</b>. The techcadd icon opens it full screen.</span></div>
              </section>
            )}
            {(device === 'desktop' || device === null) && (
              <section style={card}>
                <h2 style={{ margin: 0, fontSize: 18, display: 'flex', gap: 8, alignItems: 'center' }}><Laptop size={20} /> Computer</h2>
                {canPrompt
                  ? <button type="button" className="button primary" style={{ justifyContent: 'center', padding: '12px 18px' }} onClick={() => void go()}><Download size={18} /> Install the app</button>
                  : <div style={step}><SquarePlus size={18} style={{ flex: 'none', marginTop: 2 }} /><span>In <b>Chrome</b> or <b>Edge</b>, click the install icon at the right of the address bar (or the menu → <b>Install techcadd</b>).</span></div>}
                {apk && <a href={apk.url} download style={{ fontSize: 13 }}>Download the Android APK (to send to a phone)</a>}
              </section>
            )}
          </>
        )}
        {done && <p role="status" style={{ margin: 0, textAlign: 'center', color: '#15803d', fontWeight: 600 }}>{done}</p>}
        <p style={{ margin: 0, textAlign: 'center', fontSize: 13 }}><Link href="/login">Sign in on the website instead</Link></p>
      </div>
    </main>
  )
}

/** The panel's "Install app" (sidebar): the browser's own install where offered, else the Get the app page. */
export function InstallAppButton() {
  const { ready, standalone, canPrompt, install } = useInstall()
  if (!ready || standalone) return null
  return canPrompt
    ? <button type="button" className="nav-item" onClick={() => void install()} data-tip="Install techcadd on this device as an app" data-tip-side="right"><Download size={16} /><span>Install app</span></button>
    : <Link className="nav-item" href="/app" data-tip="Get the techcadd app: Android APK, iPhone, computer" data-tip-side="right"><Smartphone size={16} /><span>Get the app</span></Link>
}
