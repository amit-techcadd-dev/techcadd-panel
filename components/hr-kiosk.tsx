'use client'
// The attendance kiosk (/attendance) on an approved branch tablet. Two ways to mark:
//  - Face: type the employee code, press Check in or Check out, blink and turn the head as asked, look straight: the
//    face is matched with the employee's enrolled face (server) and the picture kept. No more steps.
//  - Card: tap the card on the USB reader (it types the number and Enter). The employee then confirms from their own
//    phone (My HR → Today, "I am at the branch") within 15 minutes when the branch has its location set; unconfirmed,
//    the tap does not count.
// Only the person's own name and result are ever shown.
import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Clock, LogIn, LogOut, ScanFace, Smartphone, TriangleAlert, XCircle } from 'lucide-react'
import { kioskTapAction } from '@/app/hr-attendance-actions'
import { faceTapAction } from '@/app/hr-face-actions'
import { TabletGate } from '@/components/hr-tablet'
import { liveScan, loadFaceId, snapshot } from '@/lib/face-id'
import { ampm } from '@/modules/hr/days'

const RESULT_MS = 5000
type Shown = { ok: boolean; title: string; text: string; kind: 'in' | 'out' | 'done' | 'err'; note?: string }

export function HrKiosk({ branch }: { branch: string }) {
  return <TabletGate dark>{(secret) => <Kiosk branch={branch} secret={secret} />}</TabletGate>
}

function Kiosk({ branch, secret }: { branch: string; secret: string }) {
  const input = useRef<HTMLInputElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const where = useRef<{ lat: number; lng: number } | null>(null)
  const [who, setWho] = useState('')
  const [now, setNow] = useState<Date | null>(null)
  const [camera, setCamera] = useState<'starting' | 'on' | 'off'>('starting')
  const [model, setModel] = useState<'loading' | 'on' | 'off'>('loading')
  const [step, setStep] = useState<{ text: string; done: number; total: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState<Shown | null>(null)

  useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t) }, [])
  useEffect(() => {
    let stream: MediaStream | null = null
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } }, audio: false })
      .then((s) => { stream = s; if (video.current) { video.current.srcObject = s; void video.current.play() } setCamera('on') })
      .catch(() => setCamera('off'))
    loadFaceId().then(() => setModel('on'), () => setModel('off'))
    return () => stream?.getTracks().forEach((t) => t.stop())
  }, [])
  useEffect(() => {
    if (!('geolocation' in navigator)) return
    const id = navigator.geolocation.watchPosition((p) => { where.current = { lat: p.coords.latitude, lng: p.coords.longitude } }, () => {}, { enableHighAccuracy: true, maximumAge: 60_000, timeout: 20_000 })
    return () => navigator.geolocation.clearWatch(id)
  }, [])
  useEffect(() => { if (!shown && !busy) input.current?.focus() }, [shown, busy])

  const show = (s: Shown) => { setShown(s); setWho(''); setTimeout(() => setShown(null), RESULT_MS) }

  /** Face: the challenges, then the match on the server. */
  async function byFace(action: 'in' | 'out') {
    const code = who.trim()
    if (!code || busy || shown) return
    if (camera !== 'on' || model !== 'on') return show({ ok: false, kind: 'err', title: 'Face scan not ready', text: camera === 'off' ? 'The camera is not available on this tablet.' : 'The face scan is still loading. Try again in a moment.' })
    setBusy(true)
    try {
      const scan = await liveScan(video.current!, (text, done, total) => setStep({ text, done, total }))
      const fd = new FormData()
      fd.set('device', secret); fd.set('who', code); fd.set('action', action)
      fd.set('numbers', JSON.stringify(scan.numbers)); fd.set('blink', '1'); fd.set('turn', '1')
      if (scan.photo) fd.set('photo', scan.photo, 'face.jpg')
      const r = await faceTapAction(fd)
      show(r.ok ? { ok: true, kind: r.result === 'IN' ? 'in' : 'out', title: r.result === 'IN' ? `Welcome, ${r.name}` : `Goodbye, ${r.name}`, text: `${r.result === 'IN' ? 'Checked in' : 'Checked out'} at ${ampm(r.time)}` }
        : { ok: false, kind: r.result ? 'done' : 'err', title: r.result ? (r.name ?? 'Already marked') : 'Not marked', text: r.message })
    } catch (e) {
      show({ ok: false, kind: 'err', title: 'Not marked', text: e instanceof Error ? e.message : 'Please try again.' })
    } finally { setBusy(false); setStep(null) }
  }

  /** Card (the USB reader types the number and Enter): marked now, confirmed from the phone. */
  async function byCard(e: React.FormEvent) {
    e.preventDefault()
    const code = who.trim()
    if (!code || busy || shown) return
    setBusy(true)
    try {
      const fd = new FormData()
      fd.set('device', secret); fd.set('who', code)
      const p = camera === 'on' && video.current?.videoWidth ? await snapshot(video.current, 480) : null
      if (p) fd.set('photo', p, 'kiosk.jpg')
      if (where.current) { fd.set('lat', String(where.current.lat)); fd.set('lng', String(where.current.lng)) }
      const r = await kioskTapAction(fd)
      if (!r.ok) return show({ ok: false, kind: 'err', title: 'Not marked', text: r.message })
      const note = r.confirmBy ? 'Now confirm on your phone within 15 minutes: My HR → Today → “I am at the branch”. Not confirmed, it does not count.' : undefined
      show(r.result === 'IN' ? { ok: true, kind: 'in', title: `Welcome, ${r.name}`, text: `Checked in at ${ampm(r.time)}${r.lateBy ? ` · ${r.lateBy} late` : ''}`, note }
        : r.result === 'OUT' ? { ok: true, kind: 'out', title: `Goodbye, ${r.name}`, text: `Checked out at ${ampm(r.time)}`, note }
        : { ok: false, kind: 'done', title: r.name, text: r.result === 'DONE' ? 'You have already checked in and out today.' : 'Already marked a moment ago.' })
    } catch {
      show({ ok: false, kind: 'err', title: 'Not marked', text: 'Could not reach the server. Please try again.' })
    } finally { setBusy(false) }
  }

  const time = now ? now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : ''
  const date = now ? now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }) : ''
  const camMsg = camera === 'off' ? 'Camera not available: card only.' : model === 'loading' ? 'Starting the face scan…' : model === 'off' ? 'Face scan could not start: card only.' : step ? step.text : 'Type your code, then press Check in or Check out.'

  return (
    <main className="hrk">
      <style>{CSS}</style>
      <header className="hrk-top">
        <div><strong>{branch}</strong><span>Attendance · face or card</span></div>
        <div className="hrk-clock"><Clock size={22} /><div><strong>{time}</strong><span>{date}</span></div></div>
      </header>
      <section className="hrk-body">
        <div className={`hrk-cam ${step ? 'bad' : camera === 'on' && model === 'on' ? 'good' : ''}`}>
          {camera !== 'off' ? <video ref={video} playsInline muted /> : <div className="hrk-nocam"><ScanFace size={64} /></div>}
          {step && <div className="hrk-step"><strong>{step.text}</strong><span>Step {Math.min(step.done + 1, step.total + 1)} of {step.total + 1}</span></div>}
          <p role="status"><ScanFace size={16} /> {camMsg}</p>
        </div>
        <div className="hrk-side">
          {shown ? (
            <div className={`hrk-result ${shown.kind}`} role="alert">
              {shown.kind === 'err' ? <XCircle size={56} /> : shown.kind === 'in' ? <LogIn size={56} /> : shown.kind === 'out' ? <LogOut size={56} /> : <CheckCircle2 size={56} />}
              <h2>{shown.title}</h2><p>{shown.text}</p>
              {shown.note && <p className="hrk-note"><Smartphone size={18} /> {shown.note}</p>}
            </div>
          ) : (
            <form onSubmit={byCard} className="hrk-form">
              <label htmlFor="hrk-who">Employee code (or tap your card)</label>
              <input id="hrk-who" ref={input} value={who} autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false}
                placeholder="e.g. EMP001" onChange={(e) => setWho(e.target.value)} disabled={busy} />
              <div className="hrk-buttons">
                <button type="button" className="in" disabled={busy || !who.trim()} onClick={() => byFace('in')}><LogIn size={22} /> Check in</button>
                <button type="button" className="out" disabled={busy || !who.trim()} onClick={() => byFace('out')}><LogOut size={22} /> Check out</button>
              </div>
              <p className="hrk-loc"><TriangleAlert size={14} /> Check in / out scans your face: blink and turn your head when asked. A card tapped on the reader marks you at once and you confirm on your phone.</p>
            </form>
          )}
        </div>
      </section>
    </main>
  )
}

const CSS = `
.hrk { min-height: 100vh; background: #0f1437; color: #fff; display: grid; grid-template-rows: auto 1fr; font-family: system-ui, sans-serif; }
.hrk-top { display: flex; justify-content: space-between; align-items: center; padding: 18px 28px; border-bottom: 1px solid #ffffff1f; gap: 16px; flex-wrap: wrap; }
.hrk-top > div:first-child { display: grid; } .hrk-top strong { font-size: 22px; } .hrk-top span { opacity: .7; font-size: 14px; }
.hrk-clock { display: flex; gap: 10px; align-items: center; } .hrk-clock div { display: grid; text-align: right; } .hrk-clock strong { font-size: 30px; font-variant-numeric: tabular-nums; }
.hrk-body { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(320px, 1fr); gap: 28px; padding: 28px; align-items: center; }
@media (max-width: 860px) { .hrk-body { grid-template-columns: 1fr; padding: 16px; } }
.hrk-cam { position: relative; border-radius: 22px; overflow: hidden; background: #000; border: 4px solid #ffffff33; aspect-ratio: 4 / 3; }
.hrk-cam.good { border-color: #22c55e; } .hrk-cam.bad { border-color: #f59e0b; }
.hrk-cam video { width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); display: block; }
.hrk-cam p { position: absolute; left: 0; right: 0; bottom: 0; margin: 0; padding: 10px 14px; background: #000a; display: flex; gap: 6px; align-items: center; font-size: 15px; }
.hrk-step { position: absolute; left: 50%; top: 18px; transform: translateX(-50%); background: #f59e0bee; color: #1c1917; border-radius: 14px; padding: 12px 20px; display: grid; text-align: center; min-width: 60%; }
.hrk-step strong { font-size: 26px; } .hrk-step span { font-size: 14px; }
.hrk-nocam { height: 100%; display: grid; place-items: center; opacity: .4; }
.hrk-form { display: grid; gap: 14px; } .hrk-form label { font-size: 18px; opacity: .85; }
.hrk-form input { font-size: 30px; padding: 16px 18px; border-radius: 14px; border: 2px solid #ffffff55; background: #ffffff12; color: #fff; letter-spacing: 1px; outline: none; }
.hrk-form input:focus { border-color: #a5b4fc; }
.hrk-buttons { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.hrk-buttons button { font-size: 22px; font-weight: 700; padding: 18px; border-radius: 14px; border: 0; cursor: pointer; display: flex; gap: 8px; justify-content: center; align-items: center; }
.hrk-buttons .in { background: #22c55e; color: #052e16; } .hrk-buttons .out { background: #60a5fa; color: #0c1a3a; }
.hrk-buttons button:disabled { background: #ffffff33; color: #ffffffaa; cursor: default; }
.hrk-loc { display: flex; gap: 6px; align-items: flex-start; opacity: .7; font-size: 14px; margin: 0; }
.hrk-result { border-radius: 22px; padding: 34px 26px; text-align: center; display: grid; justify-items: center; gap: 8px; }
.hrk-result h2 { margin: 6px 0 0; font-size: 30px; } .hrk-result p { margin: 0; font-size: 20px; }
.hrk-note { display: flex; gap: 8px; align-items: center; color: #fde68a; font-size: 17px !important; }
.hrk-result.in { background: #14532d; } .hrk-result.out { background: #1e3a8a; } .hrk-result.done { background: #334155; } .hrk-result.err { background: #7f1d1d; }
`
