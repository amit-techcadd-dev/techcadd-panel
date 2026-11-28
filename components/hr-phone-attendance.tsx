'use client'
// My HR → Today → Mark attendance from the employee's own phone: the front camera matches their face (saved first at
// the branch tablet) with a blink and a head turn, the phone gives its location, and both the picture and the location
// are kept (Staff Attendance shows them). The branch tablet keeps the location only.
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Camera, Fingerprint, LogIn, LogOut, X } from 'lucide-react'
import { phoneTapAction } from '@/app/hr-face-actions'
import { Err } from '@/components/modal'
import { liveScan, loadFaceId, snapshot } from '@/lib/face-id'

type Where = { lat: number; lng: number; accuracy: number }

const ampm = (t: string) => { const [h, m] = t.slice(0, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` }

/** Dashboard: "Mark today's attendance" from their own panel (phone or computer) - no tablet needed; the face is saved at the tablet once. */
export function MarkTodayCard({ checkIn, checkOut, hasFace, cardOnly }: { checkIn: string | null; checkOut: string | null; hasFace: boolean; cardOnly: boolean }) {
  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div className="panel-header">
        <div><h2><Fingerprint size={18} style={{ verticalAlign: -3 }} /> Mark today&apos;s attendance</h2>
          <span>{checkIn ? `Checked in ${ampm(checkIn)}${checkOut ? ` · checked out ${ampm(checkOut)}` : ''}` : 'Not checked in yet'} · from any device: picture and location, no tablet needed</span></div>
        <Link className="text-button" href="/my-hr">My HR</Link>
      </div>
      {cardOnly ? <p className="section-hint" style={{ margin: 0 }}>You mark attendance with your card: tap it on the reader.</p>
        : checkIn && checkOut ? <p className="section-hint" style={{ margin: 0, color: '#15803d' }}>Done for today.</p>
        : <PhoneAttendance checkedIn={!!checkIn} checkedOut={!!checkOut} hasFace={hasFace} cardOnly={false} />}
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

export function PhoneAttendance({ checkedIn, checkedOut, hasFace, cardOnly }: { checkedIn: boolean; checkedOut: boolean; hasFace: boolean; cardOnly: boolean }) {
  const router = useRouter()
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const run = useRef(0)
  const [open, setOpen] = useState<null | 'in' | 'out'>(null)
  const [hint, setHint] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  // no saved face: the camera waits for "Take picture" (this resolves it)
  const shoot = useRef<(() => void) | null>(null)
  const [ready, setReady] = useState(false)

  const stop = () => { run.current++; shoot.current = null; setReady(false); stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setOpen(null); setHint('') }
  useEffect(() => () => { run.current++; stream.current?.getTracks().forEach((t) => t.stop()) }, [])

  if (cardOnly) return null
  if (checkedIn && checkedOut && !done) return null

  async function start(action: 'in' | 'out') {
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
      let scan: { numbers: number[] | null; photo: Blob | null }
      if (hasFace) {
        // their face is saved: matched live (blink), so nobody marks for someone else
        setHint('Loading the face scan…')
        await loadFaceId()
        if (!live()) return
        const f = await liveScan(v, (st) => { if (live()) setHint(st.text) })
        scan = { numbers: f.numbers, photo: f.photo }
      } else {
        // no saved face: the picture and the place are enough
        setHint('Look at the camera, then tap Take picture')
        setReady(true)
        await new Promise<void>((res) => { shoot.current = res })
        setReady(false)
        if (!live()) return
        scan = { numbers: null, photo: await snapshot(v, 640) }
      }
      if (!live()) return
      if (!scan.photo) throw new Error('No picture came from the camera: try again')
      setHint('Finding your location…')
      const w = await where
      if (!live()) return
      setHint('Saving…')
      const fd = new FormData()
      fd.set('action', action)
      if (scan.numbers) { fd.set('numbers', JSON.stringify(scan.numbers)); fd.set('blink', '1') }
      fd.set('photo', scan.photo, 'attendance.jpg')
      fd.set('lat', String(w.lat)); fd.set('lng', String(w.lng)); fd.set('accuracy', String(w.accuracy))
      const r = await phoneTapAction(fd)
      if (!live()) return
      stop()
      if (!r.ok) return setError(r.message)
      setDone(`${r.message}${r.metres != null ? ` (${r.metres} m from the branch)` : ''}. Your picture and location are saved.`)
      router.refresh()
    } catch (e) {
      if (!live()) return
      stop()
      const name = (e as { name?: string }).name
      setError(name === 'NotAllowedError' ? 'The camera is blocked: allow the camera for this site in your browser, then try again' : e instanceof Error ? e.message : 'Please try again.')
    }
  }

  return (
    <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
      {done && <div role="status" className="section-hint" style={{ margin: 0, color: '#15803d' }}>{done}</div>}
      {!open && !(checkedIn && checkedOut) && (
        <div className="row-actions" style={{ justifyContent: 'flex-start' }}>
          {!checkedIn
            ? <button type="button" className="button primary" onClick={() => start('in')}><LogIn size={16} /> Check in</button>
            : <button type="button" className="button primary" onClick={() => start('out')}><LogOut size={16} /> Check out</button>}
        </div>
      )}
      {!open && !(checkedIn && checkedOut) && <p className="section-hint" style={{ margin: 0 }}><Camera size={13} style={{ verticalAlign: -2 }} /> From any device: your picture and location are saved{hasFace ? ' and your face is matched' : ''}. Or use the branch tablet.</p>}
      {open && (
        <div style={{ display: 'grid', gap: 8, justifyItems: 'center' }}>
          <video ref={video} playsInline muted style={{ width: '100%', maxWidth: 360, borderRadius: 12, background: '#0f172a', transform: 'scaleX(-1)' }} />
          <strong role="status" aria-live="polite">{hint}</strong>
          <div className="row-actions">
            {ready && <button type="button" className="button primary" onClick={() => shoot.current?.()}><Camera size={16} /> Take picture &amp; {open === 'in' ? 'check in' : 'check out'}</button>}
            <button type="button" className="button" onClick={stop}><X size={16} /> Cancel</button>
          </div>
        </div>
      )}
      <Err msg={error} />
    </div>
  )
}
