'use client'
// My HR → Today → Mark attendance from the employee's own phone: the front camera matches their face (saved first at
// the branch tablet) with a blink and a head turn, the phone gives its location, and both the picture and the location
// are kept (Staff Attendance shows them). The branch tablet keeps the location only.
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Camera, Coffee, Fingerprint, Home, LogIn, LogOut, Undo2, X } from 'lucide-react'
import { phoneShortLeaveAction, phoneTapAction } from '@/app/hr-face-actions'
import { duration } from '@/modules/hr/days'
import type { ShortLeaveRow } from '@/modules/hr/core'
import { Err } from '@/components/modal'
import { snapshot } from '@/lib/face-id'
import { reloadIfStale } from '@/lib/stale-page'

type Where = { lat: number; lng: number; accuracy: number }
/** Short leave from their own login: out now (since), today's, and the hours left this month. */
export type ShortState = { now: { out: string; via: string } | null; today: ShortLeaveRow[]; left: number; allowed: number }
/** A shift with free time today (0180): its times (HH:MM), and whether they are out for it now / have checked out for it. */
export type FreeTimeState = { start: string; end: string; out: string | null; back: string | null }

const ampm = (t: string) => { const [h, m] = t.slice(0, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` }

/** Dashboard: "Mark today's attendance" from their own panel (phone or computer) - no tablet needed; the face is saved at the tablet once. */
export function MarkTodayCard({ checkIn, checkOut, hasFace, cardOnly, short = null, wfh = false, free = null }: { checkIn: string | null; checkOut: string | null; hasFace: boolean; cardOnly: boolean; short?: ShortState | null; wfh?: boolean; free?: FreeTimeState | null }) {
  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div className="panel-header">
        <div><h2><Fingerprint size={18} style={{ verticalAlign: -3 }} /> Mark today&apos;s attendance</h2>
          <span>{checkIn ? `Checked in ${ampm(checkIn)}${wfh ? ' · Work from Home' : ''}${free?.out ? ` · out for free time ${ampm(free.out)}` : ''}${free?.back ? ` · back ${ampm(free.back)}` : ''}${checkOut ? ` · checked out ${ampm(checkOut)}` : ''}` : 'Not checked in yet'} · from any device: picture and location, no tablet needed</span></div>
        <Link className="text-button" href="/my-hr">My HR</Link>
      </div>
      {cardOnly ? <><p className="section-hint" style={{ margin: 0 }}>You mark attendance with your card: tap it on the reader.</p>{short && <ShortLeaveBox short={short} checkedIn={!!checkIn} checkedOut={!!checkOut} />}</>
        : checkIn && checkOut ? <><p className="section-hint" style={{ margin: 0, color: '#15803d' }}>Done for today.{wfh ? ' (Work from Home)' : ''}</p>{short && short.today.length > 0 && <ShortLeaveBox short={short} checkedIn checkedOut />}</>
        : <PhoneAttendance checkedIn={!!checkIn} checkedOut={!!checkOut} hasFace={hasFace} cardOnly={false} short={short} free={free} />}
    </div>
  )
}

function locate(): Promise<Where> {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('This browser cannot give a location: open My HR on your phone'))
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => rej(new Error(e.code === e.PERMISSION_DENIED ? 'Location is blocked: allow location for this site in your browser, then try again' : 'Your phone could not find its location: step near a window and try again')),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    )
  })
}

export function PhoneAttendance({ checkedIn, checkedOut, hasFace, cardOnly, short = null, free = null }: { checkedIn: boolean; checkedOut: boolean; hasFace: boolean; cardOnly: boolean; short?: ShortState | null; free?: FreeTimeState | null }) {
  const router = useRouter()
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const run = useRef(0)
  const [open, setOpen] = useState<null | 'in' | 'out' | 'wfh'>(null)
  const [hint, setHint] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  // no saved face: the camera waits for "Take picture" (this resolves it)
  const shoot = useRef<(() => void) | null>(null)
  const [ready, setReady] = useState(false)
  // a remark with this check-in / check-out (e.g. travelling): needed when marking from outside the branch
  const [remark, setRemark] = useState('')
  const [needRemark, setNeedRemark] = useState(false)

  const stop = () => { run.current++; shoot.current = null; setReady(false); stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setOpen(null); setHint('') }
  useEffect(() => () => { run.current++; stream.current?.getTracks().forEach((t) => t.stop()) }, [])

  if (cardOnly) return short ? <ShortLeaveBox short={short} checkedIn={checkedIn} checkedOut={checkedOut} /> : null
  if (checkedIn && checkedOut && !done) return short && short.today.length > 0 ? <ShortLeaveBox short={short} checkedIn checkedOut /> : null

  async function start(action: 'in' | 'out' | 'wfh') {
    setError(''); setDone('')
    const id = ++run.current
    const live = () => run.current === id
    setOpen(action); setHint('Starting the camera…')
    try {
      const where = locate()
      where.catch(() => {})
      const s = await navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
      if (!s) throw new Error('This browser cannot open the camera: open My HR in Chrome or Safari on your phone')
      if (!live()) { s.getTracks().forEach((t) => t.stop()); return }
      stream.current = s
      const v = video.current!
      v.srcObject = s
      await v.play()
      // from their own login: a picture and the place (no face scan - quick on any device)
      setHint('Look at the camera, then tap Take picture')
      setReady(true)
      await new Promise<void>((res) => { shoot.current = res })
      setReady(false)
      if (!live()) return
      const scan = { photo: await snapshot(v, 640) }
      if (!live()) return
      if (!scan.photo) throw new Error('No picture came from the camera: try again')
      setHint('Finding your location…')
      const w = await where
      if (!live()) return
      setHint('Saving…')
      const fd = new FormData()
      fd.set('action', action === 'wfh' ? 'in' : action)
      fd.set('photo', scan.photo, 'attendance.jpg')
      fd.set('lat', String(w.lat)); fd.set('lng', String(w.lng)); fd.set('accuracy', String(w.accuracy))
      if (action === 'wfh') fd.set('wfh', '1')
      if (remark.trim()) fd.set('remark', remark.trim())
      const r = await phoneTapAction(fd)
      if (!live()) return
      stop()
      if (!r.ok) { if (r.needRemark) setNeedRemark(true); return setError(r.message) }
      setRemark(''); setNeedRemark(false)
      setDone(`${r.message}${r.metres != null ? ` (${r.metres} m from the branch)` : ''}. Your picture and location are saved.`)
      router.refresh()
    } catch (e) {
      if (!live()) return
      stop()
      // the page is from before an update (its buttons call code the server no longer has): load the new one
      if (reloadIfStale(e)) return setHint('The app was updated: reloading…')
      const name = (e as { name?: string }).name
      setError(name === 'NotAllowedError' ? 'The camera is blocked: allow the camera for this site in your browser, then try again' : e instanceof Error ? e.message : 'Please try again.')
    }
  }

  return (
    <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
      {done && <div role="status" className="section-hint" style={{ margin: 0, color: '#15803d' }}>{done}</div>}
      {!open && !(checkedIn && checkedOut) && (
        <label style={{ display: 'grid', gap: 4, fontSize: 13, maxWidth: 520 }}>
          <span>Remark{needRemark ? <span className="required-mark">*</span> : <small style={{ color: '#64748b' }}> (optional)</small>}</span>
          <input value={remark} maxLength={300} autoFocus={needRemark} style={needRemark && remark.trim().length < 3 ? { borderColor: '#dc2626' } : undefined}
            placeholder="e.g. Travelling to Ludhiana for a seminar / client visit" onChange={(e) => setRemark(e.target.value)} />
          <small style={{ color: '#64748b' }}>Saved with this check-in / check-out; HR sees it. Away from the branch, a remark lets you mark from there.</small>
        </label>
      )}
      {!open && !(checkedIn && checkedOut) && (
        <div className="row-actions" style={{ justifyContent: 'flex-start' }}>
          {!checkedIn
            ? <><button type="button" className="button primary" onClick={() => start('in')}><LogIn size={16} /> Check in</button><button type="button" className="button" onClick={() => start('wfh')}><Home size={16} /> Work from Home</button></>
            : free?.out && !free.back
            ? <button type="button" className="button primary" onClick={() => start('in')}><LogIn size={16} /> Check in (back from free time)</button>
            : free && !free.out && !free.back
            ? <><button type="button" className="button primary" onClick={() => start('out')}><LogOut size={16} /> Check out</button><button type="button" className="button" title="Use this if you did not check out when your free time began" onClick={() => start('in')}><LogIn size={16} /> Check in (back from free time)</button></>
            : <button type="button" className={short?.now ? 'button' : 'button primary'} onClick={() => start('out')}><LogOut size={16} /> {short?.now ? 'Check out (not coming back)' : 'Check out'}</button>}
        </div>
      )}
      {!open && free && !(checkedIn && checkedOut) && <p className="section-hint" style={{ margin: 0, color: '#7c3aed' }}>
        Your shift has free time {ampm(free.start)} - {ampm(free.end)}: {free.out && !free.back ? `you checked out for it at ${ampm(free.out)}. Check in when you are back.` : free.back ? 'done. Check out when you leave for the day.' : 'check out when it begins and check in again after it. Not back = your day ended when you checked out.'}</p>}
      {!open && short && <ShortLeaveBox short={short} checkedIn={checkedIn} checkedOut={checkedOut} />}
      {!open && !(checkedIn && checkedOut) && <p className="section-hint" style={{ margin: 0 }}><Camera size={13} style={{ verticalAlign: -2 }} /> From any device: your picture and location are saved. Or use the branch tablet (face scan).</p>}
      {open && (
        <div style={{ display: 'grid', gap: 8, justifyItems: 'center' }}>
          <video ref={video} playsInline muted style={{ width: '100%', maxWidth: 360, borderRadius: 12, background: '#0f172a', transform: 'scaleX(-1)' }} />
          <strong role="status" aria-live="polite">{hint}</strong>
          <div className="row-actions">
            {ready && <button type="button" className="button primary" onClick={() => shoot.current?.()}><Camera size={16} /> Take picture &amp; {open === 'wfh' ? 'work from home' : open === 'in' ? 'check in' : 'check out'}</button>}
            <button type="button" className="button" onClick={stop}><X size={16} /> Cancel</button>
          </div>
        </div>
      )}
      <Err msg={error} />
    </div>
  )
}

const nowHM = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(11, 16)
const minsBetween = (a: string, b: string) => { const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number); return Math.max(0, h2 * 60 + m2 - (h1 * 60 + m1)) }

/**
 * Short leave from their own login: "Short leave" saves the time they go out (with the location); "I am back" opens the
 * camera - a fresh picture, as at check-in - and saves the time they return with the picture and the location. The time
 * away comes off the hours worked today; past the month's short leave, deducted.
 */
export function ShortLeaveBox({ short, checkedIn, checkedOut }: { short: ShortState; checkedIn: boolean; checkedOut: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState('')
  const [ask, setAsk] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [now, setNow] = useState(nowHM)
  useEffect(() => { if (!short.now) return; const t = setInterval(() => setNow(nowHM()), 30_000); return () => clearInterval(t) }, [short.now])
  // "I am back": the camera, then "Take picture & mark back"
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const shoot = useRef<(() => void) | null>(null)
  const run = useRef(0)
  const [camera, setCamera] = useState(false)
  const [ready, setReady] = useState(false)
  const stopCam = () => { run.current++; shoot.current = null; setReady(false); stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setCamera(false) }
  useEffect(() => () => { run.current++; stream.current?.getTracks().forEach((t) => t.stop()) }, [])

  async function go(action: 'out' | 'back') {
    setError(''); setDone(''); setAsk(false)
    const id = ++run.current
    const live = () => run.current === id
    try {
      const where = locate()
      where.catch(() => {})
      let photo: Blob | null = null
      if (action === 'back') {
        setCamera(true); setBusy('Starting the camera…')
        const s = await navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
        if (!s) throw new Error('This browser cannot open the camera: open the panel in Chrome or Safari on your phone')
        if (!live()) { s.getTracks().forEach((t) => t.stop()); return }
        stream.current = s
        const v = video.current!
        v.srcObject = s
        await v.play()
        setBusy('Look at the camera, then tap Take picture'); setReady(true)
        await new Promise<void>((res) => { shoot.current = res })
        setReady(false)
        if (!live()) return
        photo = await snapshot(v, 640)
        if (!live()) return
        if (!photo) throw new Error('No picture came from the camera: try again')
      }
      setBusy('Finding your location…')
      const w = await where
      if (!live()) return
      setBusy('Saving…')
      const fd = new FormData()
      fd.set('action', action)
      fd.set('lat', String(w.lat)); fd.set('lng', String(w.lng)); fd.set('accuracy', String(w.accuracy))
      if (photo) fd.set('photo', photo, 'back.jpg')
      const r = await phoneShortLeaveAction(fd)
      if (!live()) return
      stopCam(); setBusy('')
      if (!r.ok) return setError(r.message)
      setDone(action === 'back' ? `${r.message} Your picture is saved.` : r.message)
      router.refresh()
    } catch (e) {
      if (!live()) return
      stopCam(); setBusy('')
      if (reloadIfStale(e)) return
      const name = (e as { name?: string }).name
      setError(name === 'NotAllowedError' ? 'The camera is blocked: allow the camera for this site in your browser, then try again' : e instanceof Error ? e.message : 'Please try again.')
    }
  }

  const awayNow = short.now ? minsBetween(short.now.out, now) : 0
  const total = short.today.reduce((n, x) => n + (x.back ? minsBetween(x.out, x.back) : 0), 0)
  const working = checkedIn && !checkedOut
  return (
    <div style={{ display: 'grid', gap: 6, marginTop: 10, paddingTop: 10, borderTop: '1px dashed #e2e8f0' }}>
      <strong style={{ fontSize: 13.5 }}><Coffee size={14} style={{ verticalAlign: -2 }} /> Short leave <span className="section-hint" style={{ fontWeight: 400 }}>· {short.left} h left this month (of {short.allowed} h)</span></strong>
      {short.today.length > 0 && (
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
          {short.today.map((x, i) => {
            const away = x.back ? minsBetween(x.out, x.back) : null
            const over = away === null ? 0 : Math.max(0, away - Math.round(x.hours * 60))
            return <li key={i}>Out {ampm(x.out)} → {x.back ? <>back {ampm(x.back)} · <b>{duration(away!)}</b> away{over ? <span className="text-red"> ({duration(over)} over the short leave left, deducted)</span> : ''}</> : <b className="text-amber">not back yet</b>}</li>
          })}
        </ul>
      )}
      {total > 0 && <span className="section-hint" style={{ margin: 0 }}>{duration(total)} taken off today&apos;s hours worked.</span>}
      {done && <div role="status" className="section-hint" style={{ margin: 0, color: '#15803d' }}>{done}</div>}
      {working && (short.now ? (
        <div style={{ display: 'grid', gap: 6 }}>
          <span className="text-amber" style={{ fontSize: 13 }}>Out since {ampm(short.now.out)} · {duration(awayNow)} so far</span>
          {!camera && <div className="row-actions" style={{ justifyContent: 'flex-start' }}><button type="button" className="button primary" disabled={!!busy} onClick={() => go('back')}><Undo2 size={16} /> I am back</button></div>}
          {!camera && <span className="section-hint" style={{ margin: 0 }}><Camera size={13} style={{ verticalAlign: -2 }} /> Takes your picture again, as at check-in.</span>}
          {camera && (
            <div style={{ display: 'grid', gap: 8, justifyItems: 'center' }}>
              <video ref={video} playsInline muted style={{ width: '100%', maxWidth: 360, borderRadius: 12, background: '#0f172a', transform: 'scaleX(-1)' }} />
              <div className="row-actions">
                {ready && <button type="button" className="button primary" onClick={() => shoot.current?.()}><Camera size={16} /> Take picture &amp; mark back</button>}
                <button type="button" className="button" onClick={() => { stopCam(); setBusy('') }}><X size={16} /> Cancel</button>
              </div>
            </div>
          )}
        </div>
      ) : short.left >= 0.1 ? (
        ask ? (
          <div className="row-actions" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13 }}>Going out now ({ampm(nowHM())})?</span>
            <button type="button" className="button primary" disabled={!!busy} onClick={() => go('out')}><Coffee size={16} /> Yes, going out</button>
            <button type="button" className="button" onClick={() => setAsk(false)}>Cancel</button>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 4 }}>
            <div className="row-actions" style={{ justifyContent: 'flex-start' }}><button type="button" className="filter-button" disabled={!!busy} onClick={() => setAsk(true)}><Coffee size={15} /> Short leave</button></div>
            <span className="section-hint" style={{ margin: 0 }}>Saves the time you go out; press I am back when you return. The time away comes off today&apos;s hours worked.</span>
          </div>
        )
      ) : <span className="section-hint" style={{ margin: 0 }}>No short leave left this month.</span>)}
      {busy && <strong role="status" aria-live="polite" style={{ fontSize: 13 }}>{busy}</strong>}
      <Err msg={error} />
    </div>
  )
}
