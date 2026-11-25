'use client'
// The attendance kiosk (/attendance) on an approved branch tablet: two screens, Attendance and Face save.
// Attendance, two ways to mark:
//  - Face: the camera shows a box round the face, green when it is fit to scan. Type the employee code, press Check in
//    or Check out: the rest is automatic (blink and turn the head as asked, look straight, the face is taken when it is
//    green) and matched with the employee's enrolled face (server). The tablet shows "Face matched", how well, the
//    picture, the name, time and location, and the employee presses Submit (saved at the scanned time).
//  - Card: tap the card on the USB reader (it types the number and Enter). The employee then confirms from their own
//    phone (My HR → Today, "I am at the branch") within 15 minutes when the branch has its location set; unconfirmed,
//    the tap does not count.
// Face save: pick your name, type your own employee ID, agree, and the three looks (front, right, left) are saved.
// Only the person's own name and result are ever shown.
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { BadgeCheck, CheckCircle2, Clock, LogIn, LogOut, MapPin, ScanFace, Smartphone, TriangleAlert, UserCheck, XCircle } from 'lucide-react'
import { kioskTapAction } from '@/app/hr-attendance-actions'
import { faceTapAction } from '@/app/hr-face-actions'
import { EnrolForm } from '@/components/hr-faces'
import { TabletGate } from '@/components/hr-tablet'
import { FaceGuide, toneOf } from '@/components/face-guide'
import { liveScan, loadFaceId, snapshot, watchFace, type Look } from '@/lib/face-id'
import { ampm } from '@/modules/hr/days'

const RESULT_MS = 5000
const CONFIRM_MS = 60_000
type Shown = { ok: boolean; title: string; text: string; kind: 'in' | 'out' | 'done' | 'err'; note?: string }
type Person = { userId: string; name: string; designation: string | null; enrolledAt: string | null }
/** A face check passed, waiting for Submit: what is sent again, and what the screen shows. */
type Pending = { name: string; at: string; action: 'in' | 'out'; token: string; who: string; numbers: number[]; photo: Blob | null; photoUrl: string | null; match: 'strong' | 'good' | 'fair' | null; where: { lat: number; lng: number } | null }
const MATCH_TEXT = { strong: 'Strong match', good: 'Good match', fair: 'Matched' } as const

export function HrKiosk({ branch, people, askCode }: { branch: string; people: Person[]; askCode: boolean }) {
  const [screen, setScreen] = useState<'attendance' | 'faces'>('attendance')
  return <TabletGate dark>{(secret) => (
    <div className="hrk-wrap">
      <style>{CSS}</style>
      <nav className="hrk-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={screen === 'attendance'} className={screen === 'attendance' ? 'on' : ''} onClick={() => setScreen('attendance')}><Clock size={18} /> Attendance</button>
        <button type="button" role="tab" aria-selected={screen === 'faces'} className={screen === 'faces' ? 'on' : ''} onClick={() => setScreen('faces')}><ScanFace size={18} /> Face save</button>
      </nav>
      {screen === 'attendance' ? <Kiosk branch={branch} secret={secret} /> : <FaceSave people={people} secret={secret} askCode={askCode} />}
    </div>
  )}</TabletGate>
}

/** Face save on the tablet: pick your name, type your own ID, agree, three looks. */
function FaceSave({ people, secret, askCode }: { people: Person[]; secret: string; askCode: boolean }) {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [saving, setSaving] = useState<Person | null>(null)
  const [done, setDone] = useState('')
  const shown = people.filter((p) => !q || `${p.name} ${p.designation ?? ''}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <main className="hrk-faces">
      <div className="hrk-faces-head">
        <div><h2>Face save</h2><p>Pick your name, type your own employee ID and look at the camera: front, a little right, a little left. Only face numbers are kept, never a picture.</p></div>
        <input placeholder="Search your name" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {done && <p className="hrk-done" role="status"><CheckCircle2 size={18} /> {done}</p>}
      <div className="hrk-people">
        {shown.map((p) => (
          <button type="button" key={p.userId} onClick={() => { setDone(''); setSaving(p) }}>
            <strong>{p.name}</strong><span>{p.designation ?? ''}</span>
            <em className={p.enrolledAt ? 'yes' : 'no'}>{p.enrolledAt ? <><UserCheck size={14} /> Face saved</> : 'Not saved yet'}</em>
          </button>
        ))}
        {!shown.length && <p style={{ opacity: 0.7 }}>No one found.</p>}
      </div>
      {saving && <EnrolForm person={saving} secret={secret} askCode={askCode} onClose={() => setSaving(null)} onDone={() => { setDone(`${saving.name}, your face is saved. You can now check in with your ID and your face.`); setSaving(null); router.refresh() }} />}
    </main>
  )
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
  const [pending, setPending] = useState<Pending | null>(null)
  const [guide, setGuide] = useState<Look | null>(null)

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
  useEffect(() => { if (!shown && !busy && !pending) input.current?.focus() }, [shown, busy, pending])
  // the guide while waiting: is the face seen, and fit to scan (green)? (during a scan the scan itself feeds it)
  useEffect(() => {
    if (camera !== 'on' || model !== 'on' || busy || pending) return
    return watchFace(() => video.current, setGuide)
  }, [camera, model, busy, pending])
  // the picture shown on the Submit card
  useEffect(() => () => { if (pending?.photoUrl) URL.revokeObjectURL(pending.photoUrl) }, [pending])
  // not submitted in a minute: dropped (nothing was saved)
  useEffect(() => { if (!pending) return; const t = setTimeout(() => { setPending(null); setWho('') }, CONFIRM_MS); return () => clearTimeout(t) }, [pending])

  const show = (s: Shown) => { setShown(s); setWho(''); setTimeout(() => setShown(null), RESULT_MS) }

  /** Face: the challenges, then the match on the server (nothing saved yet): the name, time and place to Submit. */
  async function byFace(action: 'in' | 'out') {
    const code = who.trim()
    if (!code || busy || shown || pending) return
    if (camera !== 'on' || model !== 'on') return show({ ok: false, kind: 'err', title: 'Face scan not ready', text: camera === 'off' ? 'The camera is not available on this tablet.' : 'The face scan is still loading. Try again in a moment.' })
    setBusy(true)
    try {
      const scan = await liveScan(video.current!, (s) => { setStep({ text: s.text, done: s.done, total: s.total }); setGuide(s.look) })
      const fd = new FormData()
      fd.set('device', secret); fd.set('who', code); fd.set('action', action); fd.set('step', 'check')
      fd.set('numbers', JSON.stringify(scan.numbers)); fd.set('blink', '1'); fd.set('turn', '1')
      const r = await faceTapAction(fd)
      if (r.ok && r.preview) setPending({ name: r.name ?? '', at: r.preview.at, action, token: r.preview.token, who: code, numbers: scan.numbers, photo: scan.photo ?? null,
        photoUrl: scan.photo ? URL.createObjectURL(scan.photo) : null, match: r.match ?? null, where: where.current })
      else show({ ok: false, kind: 'err', title: /did not match/.test(r.message) ? 'Face not matched' : 'Not marked', text: r.message })
    } catch (e) {
      show({ ok: false, kind: 'err', title: 'Not marked', text: e instanceof Error ? e.message : 'Please try again.' })
    } finally { setBusy(false); setStep(null) }
  }

  /** Submit: saves the check at the scanned time, with the picture and the location. */
  async function submit() {
    const p = pending
    if (!p || busy) return
    setBusy(true)
    try {
      const fd = new FormData()
      fd.set('device', secret); fd.set('who', p.who); fd.set('action', p.action); fd.set('step', 'submit'); fd.set('token', p.token)
      fd.set('numbers', JSON.stringify(p.numbers)); fd.set('blink', '1'); fd.set('turn', '1')
      if (p.photo) fd.set('photo', p.photo, 'face.jpg')
      if (p.where) { fd.set('lat', String(p.where.lat)); fd.set('lng', String(p.where.lng)) }
      const r = await faceTapAction(fd)
      setPending(null)
      show(r.ok ? { ok: true, kind: r.result === 'IN' ? 'in' : 'out', title: r.result === 'IN' ? `Welcome, ${r.name}` : `Goodbye, ${r.name}`, text: `${r.result === 'IN' ? 'Checked in' : 'Checked out'} at ${ampm(r.time)}` }
        : { ok: false, kind: r.result ? 'done' : 'err', title: r.result ? (r.name ?? 'Already marked') : 'Not marked', text: r.message })
    } catch {
      setPending(null)
      show({ ok: false, kind: 'err', title: 'Not marked', text: 'Could not reach the server. Please try again.' })
    } finally { setBusy(false) }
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
  const tone = toneOf(guide)
  const camMsg = camera === 'off' ? 'Camera not available: card only.' : model === 'loading' ? 'Starting the face scan…' : model === 'off' ? 'Face scan could not start: card only.' : step ? step.text
    : tone === 'good' ? 'Face OK. Type your code, then press Check in or Check out.' : guide?.reason ? `${guide.reason}.` : 'Look at the camera, then type your code and press Check in or Check out.'

  return (
    <main className="hrk">
      <header className="hrk-top">
        <div><strong>{branch}</strong><span>Attendance · face or card</span></div>
        <div className="hrk-clock"><Clock size={22} /><div><strong>{time}</strong><span>{date}</span></div></div>
      </header>
      <section className="hrk-body">
        <div className={`hrk-cam ${camera === 'on' && model === 'on' ? (tone === 'good' ? 'good' : tone === 'warn' ? 'bad' : '') : ''}`}>
          {camera !== 'off' ? <video ref={video} playsInline muted /> : <div className="hrk-nocam"><ScanFace size={64} /></div>}
          {camera === 'on' && model === 'on' && !pending && <FaceGuide look={guide} video={video} label={tone === 'warn' ? guide?.reason : undefined} />}
          {step && <div className="hrk-step"><strong>{step.text}</strong><span>Step {Math.min(step.done + 1, step.total + 1)} of {step.total + 1}</span></div>}
          <p role="status"><ScanFace size={16} /> {camMsg}</p>
        </div>
        <div className="hrk-side">
          {pending && !shown ? (
            <div className={`hrk-result confirm ${pending.action}`} role="alert">
              <p className="hrk-match"><BadgeCheck size={22} /> Face matched{pending.match ? ` · ${MATCH_TEXT[pending.match]}` : ''}</p>
              {pending.photoUrl ? <img src={pending.photoUrl} alt="" className="hrk-shot" /> : pending.action === 'in' ? <LogIn size={48} /> : <LogOut size={48} />}
              <h2>{pending.name}</h2>
              <p>{pending.action === 'in' ? 'Check in' : 'Check out'} at <strong>{new Date(pending.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })}</strong></p>
              <p className="hrk-small">{new Date(pending.at).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })}</p>
              <p className="hrk-small"><MapPin size={16} /> {pending.where ? `${branch} · ${pending.where.lat.toFixed(5)}, ${pending.where.lng.toFixed(5)}` : `${branch} · this tablet’s location is not available`}</p>
              <div className="hrk-buttons" style={{ width: '100%' }}>
                <button type="button" className="in" disabled={busy} onClick={submit}><CheckCircle2 size={22} /> {busy ? 'Saving…' : 'Submit'}</button>
                <button type="button" className="cancel" disabled={busy} onClick={() => { setPending(null); setWho('') }}><XCircle size={22} /> Not me</button>
              </div>
            </div>
          ) : shown ? (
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
                <button type="button" className="in" disabled={busy || !who.trim() || !!pending} onClick={() => byFace('in')}><LogIn size={22} /> Check in</button>
                <button type="button" className="out" disabled={busy || !who.trim() || !!pending} onClick={() => byFace('out')}><LogOut size={22} /> Check out</button>
              </div>
              <p className="hrk-loc"><TriangleAlert size={14} /> Check in / out scans your face: blink and turn your head when asked, then check your name and time and press Submit. Keep your face in the box until it turns green. A card tapped on the reader marks you at once and you confirm on your phone.</p>
            </form>
          )}
        </div>
      </section>
    </main>
  )
}

const CSS = `
.hrk-wrap { min-height: 100vh; background: #0f1437; }
.hrk-tabs { display: flex; gap: 8px; padding: 12px 28px 0; background: #0f1437; }
.hrk-tabs button { display: flex; gap: 6px; align-items: center; font-size: 17px; font-weight: 600; padding: 10px 18px; border-radius: 12px 12px 0 0; border: 0; background: #ffffff14; color: #ffffffcc; cursor: pointer; }
.hrk-tabs button.on { background: #ffffff2b; color: #fff; }
.hrk-faces { color: #fff; padding: 24px 28px; font-family: system-ui, sans-serif; display: grid; gap: 16px; }
.hrk-faces-head { display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; align-items: flex-end; }
.hrk-faces-head h2 { margin: 0; font-size: 26px; } .hrk-faces-head p { margin: 4px 0 0; opacity: .75; max-width: 640px; }
.hrk-faces-head input { font-size: 18px; padding: 10px 14px; border-radius: 12px; border: 2px solid #ffffff55; background: #ffffff12; color: #fff; min-width: 260px; }
.hrk-people { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px; }
.hrk-people button { text-align: left; display: grid; gap: 4px; padding: 16px; border-radius: 14px; border: 1px solid #ffffff30; background: #ffffff10; color: #fff; cursor: pointer; font-size: 16px; }
.hrk-people button:hover { background: #ffffff1f; } .hrk-people span { opacity: .7; font-size: 14px; min-height: 1em; }
.hrk-people em { font-style: normal; font-size: 14px; display: flex; gap: 4px; align-items: center; } .hrk-people em.yes { color: #86efac; } .hrk-people em.no { color: #fcd34d; }
.hrk-done { display: flex; gap: 8px; align-items: center; background: #14532d; padding: 12px 16px; border-radius: 12px; margin: 0; }
.hrk-result.confirm { background: #1e293b; border: 2px solid #a5b4fc; }
.hrk-small { font-size: 16px !important; opacity: .85; display: flex; gap: 6px; align-items: center; justify-content: center; }
.hrk-buttons .cancel { background: #ffffff26; color: #fff; }
.hrk { min-height: calc(100vh - 52px); background: #0f1437; color: #fff; display: grid; grid-template-rows: auto 1fr; font-family: system-ui, sans-serif; }
.hrk-top { display: flex; justify-content: space-between; align-items: center; padding: 18px 28px; border-bottom: 1px solid #ffffff1f; gap: 16px; flex-wrap: wrap; }
.hrk-top > div:first-child { display: grid; } .hrk-top strong { font-size: 22px; } .hrk-top span { opacity: .7; font-size: 14px; }
.hrk-clock { display: flex; gap: 10px; align-items: center; } .hrk-clock div { display: grid; text-align: right; } .hrk-clock strong { font-size: 30px; font-variant-numeric: tabular-nums; }
.hrk-body { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(320px, 1fr); gap: 28px; padding: 28px; align-items: center; }
@media (max-width: 860px) { .hrk-body { grid-template-columns: 1fr; padding: 16px; } }
.hrk-cam { position: relative; border-radius: 22px; overflow: hidden; background: #000; border: 4px solid #ffffff33; aspect-ratio: 4 / 3; }
.hrk-cam.good { border-color: #22c55e; } .hrk-cam.bad { border-color: #f59e0b; }
.hrk-cam video { width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); display: block; }
.hrk-cam p { position: absolute; left: 0; right: 0; bottom: 0; margin: 0; padding: 10px 14px; background: #000a; display: flex; gap: 6px; align-items: center; font-size: 15px; }
.hrk-step { position: absolute; left: 50%; bottom: 52px; transform: translateX(-50%); background: #f59e0bee; color: #1c1917; border-radius: 14px; padding: 10px 18px; display: grid; text-align: center; min-width: 60%; }
.hrk-step strong { font-size: 22px; } .hrk-step span { font-size: 13px; }
.hrk-cam.good .hrk-step { background: #22c55eee; color: #052e16; }
.hrk-match { display: flex; gap: 6px; align-items: center; justify-content: center; color: #86efac; font-weight: 700; font-size: 20px !important; }
.hrk-shot { width: 132px; height: 132px; object-fit: cover; border-radius: 50%; border: 4px solid #22c55e; transform: scaleX(-1); }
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
