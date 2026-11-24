'use client'
// My HR → "I am at the branch": a card tap (reader or kiosk) counts only once the employee confirms it from their own
// phone within 15 minutes, standing inside the branch's radius (the phone's GPS). Face check-ins need nothing more.
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { MapPin } from 'lucide-react'
import { confirmLocationAction } from '@/app/hr-face-actions'
import { Err } from '@/components/modal'
import type { PendingConfirm } from '@/modules/hr/face'

const ampm = (t: string) => { const [h, m] = t.slice(0, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` }

export function ConfirmLocationCard({ pending }: { pending: PendingConfirm }) {
  const router = useRouter()
  const [now, setNow] = useState(() => Date.now())
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [busy, start] = useTransition()
  const [locating, setLocating] = useState(false)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  if (!pending && !done) return null
  if (done) return <div className="panel" role="status" style={{ borderColor: '#bbf7d0', background: '#f0fdf4' }}><div><strong>Confirmed</strong><span>{done}</span></div></div>
  const left = Math.max(0, Math.floor((Date.parse(pending!.by) - now) / 1000))
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
  const confirm = () => {
    setError('')
    if (!navigator.geolocation) return setError('This browser cannot give a location: open My HR on your phone')
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => start(async () => {
        setLocating(false)
        const r = await confirmLocationAction({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy })
        if (!r.ok) return setError(r.error ?? 'Could not confirm')
        setDone(`Your ${pending!.side === 'in' ? 'check-in' : 'check-out'} of ${ampm(pending!.time)} counts (${r.data?.metres ?? 0} m from the branch).`)
        router.refresh()
      }),
      (e) => { setLocating(false); setError(e.code === e.PERMISSION_DENIED ? 'Location is blocked: allow location for this site in your browser, then try again' : 'Your phone could not find its location: step near a window and try again') },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    )
  }
  return (
    <div className="panel budget-alert near" role="alert" style={{ display: 'grid', gap: 8 }}>
      <div>
        <strong>Confirm your card {pending!.side === 'in' ? 'check-in' : 'check-out'} of {ampm(pending!.time)}</strong>
        <span>{left > 0 ? <>Tap below from inside the branch within <b>{mmss}</b>. Not confirmed, it does not count and HR decides the day.</> : 'The time to confirm has passed: ask HR.'}</span>
      </div>
      {left > 0 && <div><button type="button" className="button primary" disabled={busy || locating} onClick={confirm}><MapPin size={16} /> {locating ? 'Finding your location…' : busy ? 'Confirming…' : 'I am at the branch'}</button></div>}
      <Err msg={error} />
    </div>
  )
}
