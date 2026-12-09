'use client'
// The attendance kiosk (/attendance) on an approved branch tablet: two screens, Attendance and Face save.
// Attendance, two ways to mark:
//  - Face, in steps: 1. type the employee ID; 2. the camera opens, a box round the face turns green when it is fit,
//    and the face is taken by itself and matched with that employee's saved face (server) - "Face matched" shows with
//    the picture and the name; 3. blink, and it is saved: a check-in, or a check-out when already in. Not matched or
//    no blink: nothing is saved.
//  - Card: tap the card on the USB reader (it types the number and Enter). The employee then confirms from their own
//    phone (My HR → Today, "I am at the branch") within 15 minutes when the branch has its location set; unconfirmed,
//    the tap does not count.
// Face save: pick your name, type your own employee ID, agree, and the three looks (front, right, left) are saved.
// Only the person's own name and result are ever shown.
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { BadgeCheck, CheckCircle2, Clock, LogIn, LogOut, MapPin, ScanFace, Smartphone, TriangleAlert, UserCheck, XCircle } from 'lucide-react'
import { kioskTapAction } from '@/app/hr-attendance-actions'
import { logoutAction } from '@/app/login/actions'
import { reloadIfStale } from '@/lib/stale-page'
import { faceTapAction } from '@/app/hr-face-actions'
import { EnrolForm } from '@/components/hr-faces'
import { TabletGate } from '@/components/hr-tablet'
import { FaceGuide, toneOf } from '@/components/face-guide'
import { BlinkWatch, loadFaceId, look, sleep, snapshot, steadyNumbers, type Look } from '@/lib/face-id'
import { ampm } from '@/modules/hr/days'
import type { FaceAction } from '@/modules/hr/face'

const RESULT_MS = 5000
type Shown = { ok: boolean; title: string; text: string; kind: 'in' | 'out' | 'done' | 'err'; note?: string; photoUrl?: string; match?: string }
type Person = { userId: string; name: string; designation: string | null; enrolledAt: string | null }
const MATCH_TEXT = { strong: 'Strong match', good: 'Good match', fair: 'Matched' } as const

export function HrKiosk({ branch, people, askCode }: { branch: string; people: Person[]; askCode: boolean }) {
  const [screen, setScreen] = useState<'attendance' | 'faces'>('attendance')
  return <TabletGate dark>{(secret) => (
    <div className="hrk-wrap">
      <style>{CSS}</style>
      <nav className="hrk-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={screen === 'attendance'} className={screen === 'attendance' ? 'on' : ''} onClick={() => setScreen('attendance')}><Clock size={18} /> Attendance</button>
        <button type="button" role="tab" aria-selected={screen === 'faces'} className={screen === 'faces' ? 'on' : ''} onClick={() => setScreen('faces')}><ScanFace size={18} /> Face save</button>
        <form action={logoutAction} style={{ marginLeft: 'auto' }} onSubmit={(e) => { if (!window.confirm('Sign out of this tablet? Its login ID and password are needed to sign in again.')) e.preventDefault() }}>
          <button type="submit" title="Sign out of this tablet"><LogOut size={18} /> Sign out</button>
        </form>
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

type Phase = 'id' | 'match' | 'blink' | 'hours' | 'saving'
type Matched = { name: string; action: FaceAction; shortLeft?: number; token: string; who: string; numbers: number[]; photo: Blob | null; photoUrl: string | null; match: 'strong' | 'good' | 'fair' | null }
/** A card reader types the whole number in well under this (a person cannot). */
const READER_MS = 250

/**
 * Attendance, in steps: 1. the employee ID (or a card tapped on the reader), 2. the camera opens and the face is
 * matched with that employee's saved face (taken by itself once the box is green), 3. blink - and it is saved.
 */
function Kiosk({ branch, secret }: { branch: string; secret: string }) {
  const input = useRef<HTMLInputElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const where = useRef<{ lat: number; lng: number } | null>(null)
  const typing = useRef<{ at: number; keys: number } | null>(null) // the keystrokes since the box was empty
  const run = useRef(0) // the face steps running now; a new number stops the old ones
  const [who, setWho] = useState('')
  const [now, setNow] = useState<Date | null>(null)
  const [camera, setCamera] = useState<'starting' | 'on' | 'off'>('starting')
  const [model, setModel] = useState<'loading' | 'on' | 'off'>('loading')
  const [phase, setPhase] = useState<Phase>('id')
  const [hint, setHint] = useState('')
  const [guide, setGuide] = useState<Look | null>(null)
  const [matched, setMatched] = useState<Matched | null>(null)
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState<Shown | null>(null)

  useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t) }, [])
  useEffect(() => {
    let stream: MediaStream | null = null
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } }, audio: false })
      .then((s) => { stream = s; if (video.current) { video.current.srcObject = s; void video.current.play() } setCamera('on') })
      .catch(() => setCamera('off'))
    loadFaceId().then(() => setModel('on'), () => setModel('off'))
    return () => { run.current++; stream?.getTracks().forEach((t) => t.stop()) }
  }, [])
  useEffect(() => {
    if (!('geolocation' in navigator)) return
    const id = navigator.geolocation.watchPosition((p) => { where.current = { lat: p.coords.latitude, lng: p.coords.longitude } }, () => {}, { enableHighAccuracy: true, maximumAge: 60_000, timeout: 20_000 })
    return () => navigator.geolocation.clearWatch(id)
  }, [])
  useEffect(() => { if (phase === 'id' && !shown && !busy) input.current?.focus() }, [phase, shown, busy])
  useEffect(() => () => { if (matched?.photoUrl) URL.revokeObjectURL(matched.photoUrl) }, [matched])

  const reset = () => { run.current++; setPhase('id'); setMatched(null); setHint(''); setGuide(null); setWho(''); setBusy(false) }
  const show = (s: Shown) => { reset(); setShown(s); setTimeout(() => { setShown(null); if (s.photoUrl) URL.revokeObjectURL(s.photoUrl) }, RESULT_MS) }

  /** Steps 2 and 3: the face (matched on the server with the ID typed), then the blink; then saved. */
  async function faceSteps(code: string, mode: 'auto' | 'short' = 'auto') {
    if (camera !== 'on' || model !== 'on') return show({ ok: false, kind: 'err', title: 'Face scan not ready', text: camera === 'off' ? 'The camera is not available on this tablet: tap your card instead.' : 'The face scan is still starting. Try again in a moment.' })
    const id = ++run.current
    const live = () => run.current === id
    const v = video.current!
    setPhase('match'); setHint('Look at the camera')
    try {
      const f = await loadFaceId()
      // step 2: a good, straight face (green), held a moment, then its face numbers
      const end = Date.now() + 30_000
      let steady = 0, numbers: number[] | null = null, photo: Blob | null = null
      while (live() && !numbers) {
        if (Date.now() > end) return show({ ok: false, kind: 'err', title: 'Face not seen', text: 'Look straight at the camera in good light, then type your ID again.' })
        const l = await look(f, v)
        if (!live()) return
        setGuide(l)
        const straight = l.ok && Math.abs(l.yaw) < 0.15
        setHint(straight ? 'Hold still…' : l.ok ? 'Look straight at the camera' : l.reason ?? 'Look at the camera')
        steady = straight ? steady + 1 : 0
        if (steady >= 2) { // held straight a moment (quicker), then the precise face numbers
          setHint('Matching your face…')
          photo = await snapshot(v)
          numbers = await steadyNumbers(f, v)
          steady = 0
        }
        await sleep(40)
      }
      if (!live() || !numbers) return
      const fd = new FormData()
      fd.set('device', secret); fd.set('who', code); fd.set('action', mode); fd.set('step', 'check')
      fd.set('numbers', JSON.stringify(numbers)); fd.set('blink', '1')
      const r = await faceTapAction(fd)
      if (!live()) return
      if (!r.ok || !r.preview) {
        return show({ ok: false, kind: r.result === 'DONE' ? 'done' : 'err', title: r.result === 'DONE' ? (r.name ?? 'Already marked') : /did not match/.test(r.message) ? 'Face not matched' : 'Not marked', text: r.message })
      }
      const m: Matched = { name: r.name ?? '', action: r.preview.action, shortLeft: r.preview.shortLeft, token: r.preview.token, who: r.preview.empCode || code, numbers, photo, photoUrl: photo ? URL.createObjectURL(photo) : null, match: r.match ?? null }
      setMatched(m)
      // step 3: blink (a printed photo or a picture on a phone cannot)
      setPhase('blink'); setHint('Now blink your eyes')
      const blink = new BlinkWatch()
      const until = Date.now() + 20_000
      while (live() && !blink.done) {
        if (Date.now() > until) return show({ ok: false, kind: 'err', title: 'Blink not seen', text: 'Nothing was saved. Type your ID and try again, looking at the camera.' })
        const l = await look(f, v)
        if (!live()) return
        setGuide(l)
        if (!l.face) setHint('Stay in front of the camera and blink')
        else setHint('Now blink your eyes')
        blink.add(l)
        await sleep(25)
      }
      if (!live()) return
      // a short leave: now the hours (1 or 2) - saved when one is pressed
      if (m.action === 'short') { setPhase('hours'); setHint('How long? 1 hour or 2 hours'); return }
      await save(m, null, live)
    } catch (e) {
      if (reloadIfStale(e)) return // the tablet page is from before an update: it reloads itself
      if (live()) show({ ok: false, kind: 'err', title: 'Not marked', text: e instanceof Error ? e.message : 'Please try again.' })
    }
  }

  /** Saves what the face check found: at the time of the match, with the picture and the place (a short leave: its hours). */
  async function save(m: Matched, hours: number | null, live: () => boolean = () => true) {
    try {
      setPhase('saving'); setHint('Saving…')
      const sd = new FormData()
      sd.set('device', secret); sd.set('who', m.who); sd.set('action', m.action === 'back' ? 'auto' : m.action); sd.set('step', 'submit'); sd.set('token', m.token)
      if (hours) sd.set('hours', String(hours))
      sd.set('numbers', JSON.stringify(m.numbers)); sd.set('blink', '1')
      // no picture is kept with a face check-in / check-out: the location is (HR sees where, not a photo)
      if (where.current) { sd.set('lat', String(where.current.lat)); sd.set('lng', String(where.current.lng)) }
      const s = await faceTapAction(sd)
      if (!live()) return
      // the picture taken stays on the result (its own copy: the match card's is let go)
      const photoUrl = m.photo ? URL.createObjectURL(m.photo) : undefined
      show(!s.ok ? { ok: false, kind: s.result ? 'done' : 'err', title: s.result ? (s.name ?? 'Already marked') : 'Not marked', text: s.message }
        : s.result === 'SHORT_OUT' ? { ok: true, kind: 'out', title: `Short leave · ${s.name}`, text: s.message, photoUrl, match: m.match ? MATCH_TEXT[m.match] : undefined }
        : s.result === 'BACK' ? { ok: true, kind: 'in', title: `Back from short leave · ${s.name}`, text: `${s.message} (${ampm(s.time)})`, photoUrl, match: m.match ? MATCH_TEXT[m.match] : undefined }
        : { ok: true, kind: s.result === 'IN' || s.result === 'BREAK_IN' ? 'in' : 'out', title: `Attendance done · ${s.name}`, text: `${s.result === 'IN' ? 'Checked in' : s.result === 'BREAK_IN' ? 'Checked in again after your free time' : s.result === 'BREAK_OUT' ? 'Checked out for your free time' : 'Checked out'} at ${ampm(s.time)}`, photoUrl, match: m.match ? MATCH_TEXT[m.match] : undefined })
    } catch (e) {
      if (reloadIfStale(e)) return // the tablet page is from before an update: it reloads itself
      if (live()) show({ ok: false, kind: 'err', title: 'Not marked', text: e instanceof Error ? e.message : 'Please try again.' })
    }
  }

  /** Card (the USB reader types the number and Enter): marked now, confirmed from the phone. */
  async function byCard(code: string) {
    setBusy(true)
    try {
      const fd = new FormData()
      fd.set('device', secret); fd.set('who', code)
      if (where.current) { fd.set('lat', String(where.current.lat)); fd.set('lng', String(where.current.lng)) }
      const r = await kioskTapAction(fd)
      if (!r.ok) return show({ ok: false, kind: 'err', title: 'Not marked', text: r.message })
      const note = r.confirmBy ? 'Now confirm on your phone within 15 minutes: My HR → Today → “I am at the branch”. Not confirmed, it does not count.' : undefined
      show(r.result === 'IN' ? { ok: true, kind: 'in', title: `Welcome, ${r.name}`, text: `Checked in at ${ampm(r.time)}${r.lateBy ? ` · ${r.lateBy} late` : ''}`, note }
        : r.result === 'OUT' ? { ok: true, kind: 'out', title: `Goodbye, ${r.name}`, text: `Checked out at ${ampm(r.time)}`, note }
        : r.result === 'BREAK_OUT' ? { ok: true, kind: 'out', title: `See you soon, ${r.name}`, text: `Checked out for your free time at ${ampm(r.time)}. Tap again when you are back.` }
        : r.result === 'BREAK_IN' ? { ok: true, kind: 'in', title: `Welcome back, ${r.name}`, text: `Checked in again at ${ampm(r.time)} after your free time` }
        : { ok: false, kind: 'done', title: r.name, text: r.result === 'DONE' ? 'You have already checked in and out today.' : 'Already marked a moment ago.' })
    } catch {
      show({ ok: false, kind: 'err', title: 'Not marked', text: 'Could not reach the server. Please try again.' })
    } finally { setBusy(false) }
  }

  /** Step 1: the ID typed (then the face), or a card number typed by the reader (marked at once). */
  function next(e: React.FormEvent) {
    e.preventDefault()
    const code = who.trim()
    if (!code || busy || shown || phase !== 'id') return
    // a card: the reader types every digit as a key, very fast, and Enter. Pasted text or a keyboard suggestion is one
    // change, not keys; and the "Next: scan my face" button always goes to the face.
    const t = typing.current
    const button = ((e.nativeEvent as SubmitEvent).submitter as HTMLElement | null)?.classList.contains('hrk-go')
    const card = !button && !!t && t.keys >= 4 && performance.now() - t.at < READER_MS
    typing.current = null
    if (card) void byCard(code)
    else void faceSteps(code)
  }

  const time = now ? now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : ''
  const date = now ? now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }) : ''
  const tone = toneOf(guide)
  const scanning = phase !== 'id'
  const stepNo = phase === 'id' ? 1 : phase === 'match' ? 2 : 3
  const STEPS = ['Employee ID', 'Face match', 'Blink']

  return (
    <main className="hrk">
      <header className="hrk-top">
        <div><strong>{branch}</strong><span>Attendance · face or card</span></div>
        <div className="hrk-clock"><Clock size={22} /><div><strong>{time}</strong><span>{date}</span></div></div>
      </header>
      <ol className="hrk-steps" aria-label="Steps">
        {STEPS.map((s, i) => <li key={s} className={i + 1 < stepNo || (phase === 'saving' && i === 2) ? 'done' : i + 1 === stepNo ? 'on' : ''}><b>{i + 1 < stepNo || (phase === 'saving' && i === 2) ? <CheckCircle2 size={16} /> : i + 1}</b>{s}</li>)}
        <li className={shown?.ok ? 'done' : ''}><b>{shown?.ok ? <CheckCircle2 size={16} /> : 4}</b>Done</li>
      </ol>
      <section className="hrk-body">
        <div className={`hrk-cam ${scanning ? (phase === 'blink' || phase === 'saving' || tone === 'good' ? 'good' : tone === 'warn' ? 'bad' : '') : ''}`}>
          {camera !== 'off' ? <video ref={video} playsInline muted /> : <div className="hrk-nocam"><ScanFace size={64} /></div>}
          {scanning && phase === 'match' && <FaceGuide look={guide} video={video} label={tone === 'warn' ? guide?.reason : undefined} />}
          {!scanning && camera !== 'off' && <div className="hrk-cover"><ScanFace size={72} /><strong>Type your employee ID</strong><span>The camera opens for your face after the ID</span></div>}
          {scanning && <div className="hrk-step"><strong>{hint}</strong><span>{phase === 'match' ? 'Step 2 of 3 · face match' : phase === 'blink' ? 'Step 3 of 3 · blink' : 'Saving'}</span></div>}
          <p role="status"><ScanFace size={16} /> {camera === 'off' ? 'Camera not available: card only.' : model === 'loading' ? 'Starting the face scan…' : model === 'off' ? 'Face scan could not start: card only.' : scanning ? 'Keep your face inside the box' : 'Face scan ready'}</p>
        </div>
        <div className="hrk-side">
          {shown ? (
            <div className={`hrk-result ${shown.kind}`} role="alert">
              {shown.photoUrl ? <img src={shown.photoUrl} alt="" className="hrk-shot" /> : shown.kind === 'err' ? <XCircle size={56} /> : shown.kind === 'in' ? <LogIn size={56} /> : shown.kind === 'out' ? <LogOut size={56} /> : <CheckCircle2 size={56} />}
              {shown.ok && <p className="hrk-match"><BadgeCheck size={22} /> Face matched{shown.match ? ` · ${shown.match}` : ''}</p>}
              <h2>{shown.title}</h2><p>{shown.text}</p>
              {shown.note && <p className="hrk-note"><Smartphone size={18} /> {shown.note}</p>}
            </div>
          ) : matched ? (
            <div className={`hrk-result confirm ${matched.action}`} role="status">
              <p className="hrk-match"><BadgeCheck size={22} /> Face matched{matched.match ? ` · ${MATCH_TEXT[matched.match]}` : ''}</p>
              {matched.photoUrl ? <img src={matched.photoUrl} alt="" className="hrk-shot" /> : <UserCheck size={48} />}
              <h2>{matched.name}</h2>
              <p>{matched.action === 'in' ? 'Check in' : matched.action === 'out' ? 'Check out' : matched.action === 'back' ? 'Back from short leave' : `Short leave · ${matched.shortLeft ?? 0} hour${matched.shortLeft === 1 ? '' : 's'} left this month`}</p>
              <p className="hrk-small"><MapPin size={16} /> {branch}</p>
              {phase === 'hours' ? (
                <div className="hrk-buttons" style={{ width: '100%' }}>
                  {[1, 2].map((h) => <button key={h} type="button" className="in" disabled={(matched.shortLeft ?? 0) < h} onClick={() => void save(matched, h)}><Clock size={22} /> {h} hour{h === 1 ? '' : 's'}</button>)}
                </div>
              ) : <p className="hrk-blink">{phase === 'saving' ? 'Saving…' : matched.action === 'short' ? 'Now blink your eyes, then pick the hours' : 'Now blink your eyes to finish'}</p>}
              {(phase === 'blink' || phase === 'hours') && <button type="button" className="hrk-back" onClick={reset}>Not me · start again</button>}
            </div>
          ) : scanning ? (
            <div className="hrk-result confirm" role="status">
              <ScanFace size={56} />
              <h2>{who.trim().toUpperCase()}</h2>
              <p>{hint}</p>
              <button type="button" className="hrk-back" onClick={reset}>Back</button>
            </div>
          ) : (
            <form onSubmit={next} className="hrk-form">
              <label htmlFor="hrk-who">Step 1 · Employee ID <span>(or tap your card)</span></label>
              <input id="hrk-who" ref={input} value={who} autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false}
                placeholder="e.g. EMP001" disabled={busy}
                onKeyDown={(e) => { if (e.key.length === 1) typing.current = typing.current && who ? { ...typing.current, keys: typing.current.keys + 1 } : { at: performance.now(), keys: 1 } }}
                onChange={(e) => { if (!e.target.value) typing.current = null; setWho(e.target.value) }} />
              <button type="submit" className="hrk-go" disabled={busy || !who.trim()}><ScanFace size={24} /> {busy ? 'Marking…' : 'Next: scan my face'}</button>
              <button type="button" className="hrk-go hrk-short" disabled={busy || !who.trim()} onClick={() => { typing.current = null; void faceSteps(who.trim(), 'short') }}><Clock size={22} /> Short leave (1 or 2 hours)</button>
              <p className="hrk-loc"><TriangleAlert size={14} /> Type your ID, look at the camera until the box turns green, then blink. It checks you in, or out if you are already in (back from a short leave first). Short leave: your ID, the yellow button, your face, then 1 or 2 hours. A card tapped on the reader marks you at once and you confirm on your phone.</p>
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
.hrk { min-height: calc(100vh - 52px); background: #0f1437; color: #fff; display: grid; grid-template-rows: auto auto 1fr; font-family: system-ui, sans-serif; }
.hrk-top { display: flex; justify-content: space-between; align-items: center; padding: 18px 28px; border-bottom: 1px solid #ffffff1f; gap: 16px; flex-wrap: wrap; }
.hrk-top > div:first-child { display: grid; } .hrk-top strong { font-size: 22px; } .hrk-top span { opacity: .7; font-size: 14px; }
.hrk-clock { display: flex; gap: 10px; align-items: center; } .hrk-clock div { display: grid; text-align: right; } .hrk-clock strong { font-size: 30px; font-variant-numeric: tabular-nums; }
.hrk-body { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(320px, 1fr); gap: 28px; padding: 28px; align-items: center; }
@media (max-width: 860px) { .hrk-body { grid-template-columns: 1fr; padding: 16px; } }
.hrk-cam { position: relative; border-radius: 22px; overflow: hidden; background: #000; border: 4px solid #ffffff33; aspect-ratio: 4 / 3; }
.hrk-cam.good { border-color: #22c55e; } .hrk-cam.bad { border-color: #f59e0b; }
.hrk-cam video { width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); display: block; }
.hrk-cam p { position: absolute; left: 0; right: 0; bottom: 0; margin: 0; padding: 10px 14px; background: #000a; display: flex; gap: 6px; align-items: center; font-size: 15px; }
.hrk-steps { display: flex; gap: 8px; align-items: center; align-self: start; list-style: none; margin: 0; padding: 14px 28px 0; flex-wrap: wrap; }
.hrk-steps li { display: flex; gap: 8px; align-items: center; padding: 8px 14px; border-radius: 999px; background: #ffffff12; color: #ffffffaa; font-size: 16px; font-weight: 600; }
.hrk-steps li b { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; background: #ffffff26; font-size: 13px; }
.hrk-steps li.on { background: #4f46e5; color: #fff; } .hrk-steps li.on b { background: #fff; color: #4f46e5; }
.hrk-steps li.done { background: #14532d; color: #bbf7d0; } .hrk-steps li.done b { background: #22c55e; color: #052e16; }
.hrk-cover { position: absolute; inset: 0; background: #0f1437f2; display: grid; place-content: center; justify-items: center; gap: 8px; text-align: center; padding: 20px; }
.hrk-cover strong { font-size: 24px; } .hrk-cover span { opacity: .7; font-size: 15px; }
.hrk-go { font-size: 22px; font-weight: 700; padding: 18px; border-radius: 14px; border: 0; cursor: pointer; display: flex; gap: 10px; justify-content: center; align-items: center; background: #22c55e; color: #052e16; }
.hrk-short { background: #fbbf24; color: #1c1917; font-size: 19px; }
.hrk-go:disabled { background: #ffffff33; color: #ffffffaa; cursor: default; }
.hrk-form label span { opacity: .6; font-size: 15px; }
.hrk-back { margin-top: 6px; background: transparent; border: 2px solid #ffffff55; color: #fff; border-radius: 12px; padding: 10px 18px; font-size: 16px; cursor: pointer; }
.hrk-blink { font-size: 22px !important; font-weight: 700; color: #fde68a; }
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
