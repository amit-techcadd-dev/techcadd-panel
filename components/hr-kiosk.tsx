'use client'
// The attendance kiosk (/attendance): a shared screen at the branch entrance. The employee types their code, card
// number or e-mail (a USB card reader types the card number and Enter by itself), looks at the camera, and is marked
// in or out. The picture is checked on this device (one face, to the front) and kept with the record; the location is
// recorded when the browser allows it. Only the person's own name and result are ever shown.
import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Clock, LogIn, LogOut, MapPin, ScanFace, TriangleAlert, XCircle } from 'lucide-react'
import { kioskTapAction } from '@/app/hr-attendance-actions'
import { checkFace, loadFaceDetector, type FaceCheck } from '@/lib/face-check'
import type { KioskResult } from '@/modules/hr/attendance'
import { ampm } from '@/modules/hr/days'

const RESULT_MS = 4000

export function HrKiosk({ branch }: { branch: string }) {
  const input = useRef<HTMLInputElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const good = useRef(0)
  const where = useRef<{ lat: number; lng: number } | null>(null)
  const [who, setWho] = useState('')
  const [now, setNow] = useState<Date | null>(null)
  const [camera, setCamera] = useState<'starting' | 'on' | 'off'>('starting')
  const [checker, setChecker] = useState<'loading' | 'on' | 'off'>('loading')
  const [face, setFace] = useState<FaceCheck | null>(null)
  const [steady, setSteady] = useState(false)
  const [located, setLocated] = useState<'asking' | 'yes' | 'no'>('asking')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<KioskResult | null>(null)

  // live clock (India time)
  useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t) }, [])
  // the camera stays on all day
  useEffect(() => {
    let stream: MediaStream | null = null
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } }, audio: false })
      .then((s) => { stream = s; if (video.current) { video.current.srcObject = s; void video.current.play() } setCamera('on') })
      .catch(() => setCamera('off'))
    loadFaceDetector().then(() => setChecker('on'), () => setChecker('off'))
    return () => stream?.getTracks().forEach((t) => t.stop())
  }, [])
  // the location is asked once and followed while the kiosk is open
  useEffect(() => {
    if (!('geolocation' in navigator)) { setLocated('no'); return }
    const id = navigator.geolocation.watchPosition((p) => { where.current = { lat: p.coords.latitude, lng: p.coords.longitude }; setLocated('yes') }, () => setLocated('no'), { enableHighAccuracy: true, maximumAge: 60_000, timeout: 20_000 })
    return () => navigator.geolocation.clearWatch(id)
  }, [])
  // face check a few times a second
  useEffect(() => {
    if (camera !== 'on' || checker !== 'on') return
    let on = true
    const t = setInterval(async () => {
      const v = video.current
      if (!on || !v || !v.videoWidth) return
      const r = checkFace(await loadFaceDetector(), v, v.videoWidth, v.videoHeight, true)
      if (!on) return
      good.current = r.ok ? good.current + 1 : 0
      setFace(r); setSteady(good.current >= 2)
    }, 250)
    return () => { on = false; clearInterval(t) }
  }, [camera, checker])
  // the input keeps the focus, so a card reader's typing always lands in it
  useEffect(() => { if (!result && !busy) input.current?.focus() }, [result, busy])

  const needFace = camera === 'on' && checker === 'on'
  const ready = !needFace || steady

  async function picture(): Promise<Blob | null> {
    const v = video.current
    if (camera !== 'on' || !v || !v.videoWidth) return null
    const w = 480, h = Math.round((v.videoHeight / v.videoWidth) * w)
    const c = document.createElement('canvas'); c.width = w; c.height = h
    c.getContext('2d')!.drawImage(v, 0, 0, w, h)
    return new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.8))
  }

  async function submit(e?: React.FormEvent) {
    e?.preventDefault()
    const code = who.trim()
    if (!code || busy || result) return
    if (needFace) {
      // the very frame sent is checked again
      const v = video.current!
      const r = checkFace(await loadFaceDetector(), v, v.videoWidth, v.videoHeight, true)
      if (!r.ok) { setFace(r); good.current = 0; setSteady(false); return }
    }
    setBusy(true)
    try {
      const fd = new FormData()
      fd.set('who', code)
      const p = await picture()
      if (p) fd.set('photo', p, 'kiosk.jpg')
      if (where.current) { fd.set('lat', String(where.current.lat)); fd.set('lng', String(where.current.lng)) }
      const r = await kioskTapAction(fd)
      setResult(r)
    } catch {
      setResult({ ok: false, message: 'Could not reach the server. Please try again.' })
    } finally {
      setBusy(false); setWho('')
      setTimeout(() => setResult(null), RESULT_MS)
    }
  }

  const time = now ? now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : ''
  const date = now ? now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }) : ''
  const faceMsg = camera === 'off' ? 'Camera not available: you can still mark your attendance.' : checker === 'loading' ? 'Starting the face check…' : checker === 'off' ? 'Look at the camera.' : !face ? 'Looking for your face…' : face.ok ? (steady ? 'Face found. Type your code and press Enter.' : 'Hold still…') : face.message

  return (
    <main className="hrk">
      <style>{CSS}</style>
      <header className="hrk-top">
        <div><strong>{branch}</strong><span>Attendance</span></div>
        <div className="hrk-clock"><Clock size={22} /><div><strong>{time}</strong><span>{date}</span></div></div>
      </header>

      <section className="hrk-body">
        <div className={`hrk-cam ${camera === 'on' ? (ready ? 'good' : 'bad') : ''}`}>
          {camera !== 'off' ? <video ref={video} playsInline muted /> : <div className="hrk-nocam"><ScanFace size={64} /></div>}
          <p role="status"><ScanFace size={16} /> {faceMsg}</p>
        </div>

        <div className="hrk-side">
          {result ? (
            <div className={`hrk-result ${result.ok ? (result.result === 'IN' ? 'in' : result.result === 'OUT' ? 'out' : 'done') : 'err'}`} role="alert">
              {!result.ok ? <><XCircle size={56} /><h2>Not marked</h2><p>{result.message}</p></>
                : result.result === 'IN' ? <><LogIn size={56} /><h2>Welcome, {result.name}</h2><p>Checked in at <b>{ampm(result.time)}</b></p>{result.lateBy && <p className="hrk-late"><TriangleAlert size={18} /> {result.lateBy} late</p>}</>
                : result.result === 'OUT' ? <><LogOut size={56} /><h2>Goodbye, {result.name}</h2><p>Checked out at <b>{ampm(result.time)}</b></p></>
                : result.result === 'DONE' ? <><CheckCircle2 size={56} /><h2>{result.name}</h2><p>You have already checked in and out today.</p></>
                : <><CheckCircle2 size={56} /><h2>{result.name}</h2><p>Already marked a moment ago.</p></>}
            </div>
          ) : (
            <form onSubmit={submit} className="hrk-form">
              <label htmlFor="hrk-who">Employee code, card number or e-mail</label>
              <input id="hrk-who" ref={input} value={who} autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} inputMode="text"
                placeholder="e.g. EMP001, or tap your card" onChange={(e) => setWho(e.target.value)} onBlur={() => setTimeout(() => { if (!document.querySelector('.hrk-result')) input.current?.focus() }, 200)} disabled={busy} />
              <button type="submit" disabled={busy || !who.trim() || !ready}>{busy ? 'Marking…' : !ready ? 'Look at the camera' : 'Mark attendance'}</button>
              <p className="hrk-loc"><MapPin size={14} /> {located === 'yes' ? 'Location on' : located === 'asking' ? 'Asking for the location…' : 'Location off (allow it in the browser to record it)'}</p>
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
.hrk-nocam { height: 100%; display: grid; place-items: center; opacity: .4; }
.hrk-form { display: grid; gap: 14px; } .hrk-form label { font-size: 18px; opacity: .85; }
.hrk-form input { font-size: 30px; padding: 16px 18px; border-radius: 14px; border: 2px solid #ffffff55; background: #ffffff12; color: #fff; letter-spacing: 1px; outline: none; }
.hrk-form input:focus { border-color: #a5b4fc; }
.hrk-form button { font-size: 22px; font-weight: 700; padding: 16px; border-radius: 14px; border: 0; background: #22c55e; color: #052e16; cursor: pointer; }
.hrk-form button:disabled { background: #ffffff33; color: #ffffffaa; cursor: default; }
.hrk-loc { display: flex; gap: 6px; align-items: center; opacity: .7; font-size: 14px; margin: 0; }
.hrk-result { border-radius: 22px; padding: 34px 26px; text-align: center; display: grid; justify-items: center; gap: 8px; }
.hrk-result h2 { margin: 6px 0 0; font-size: 30px; } .hrk-result p { margin: 0; font-size: 20px; }
.hrk-result.in { background: #14532d; } .hrk-result.out { background: #1e3a8a; } .hrk-result.done { background: #334155; } .hrk-result.err { background: #7f1d1d; }
.hrk-late { display: flex; gap: 6px; align-items: center; color: #fde68a; font-weight: 700; }
`
