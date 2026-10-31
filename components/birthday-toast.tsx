'use client'
// Bottom-right, on every panel page: today's birthdays of the students on a running course (active registrations),
// with a one-tap WhatsApp wish. Closed, it stays closed for the day (this browser) and leaves a small cake to open it.
import { useEffect, useState } from 'react'
import { Minus, MessageCircle, X } from 'lucide-react'
import type { TodaysBirthday } from '@/modules/notifications/birthday'

const TONES = ['#f43f5e', '#8b5cf6', '#0ea5e9', '#f59e0b', '#10b981', '#ec4899']
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
const toneOf = (s: string) => TONES[[...s].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length]
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`

export function BirthdayToast({ people, today, showBranch }: { people: TodaysBirthday[]; today: string; showBranch: boolean }) {
  const key = `tc-staff-bday-${today}`
  const [open, setOpen] = useState(false)
  const [mini, setMini] = useState(false)
  useEffect(() => {
    let closed = false
    try { closed = localStorage.getItem(key) === '1' } catch { /* show it */ }
    setOpen(!closed)
  }, [key])
  if (!people.length) return null
  const close = () => { setOpen(false); try { localStorage.setItem(key, '1') } catch { /* ignore */ } }
  const wa = (p: TodaysBirthday) => `https://wa.me/91${p.phone.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(`Happy Birthday, ${p.firstName}! 🎉🎂 Wishing you a wonderful year ahead — from all of us at techcadd.`)}`
  const date = new Date(`${today}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })

  if (!open || mini) {
    return (
      <button type="button" className="bd-mini" title="Birthdays today" aria-label={`${people.length} student birthday${people.length === 1 ? '' : 's'} today`} onClick={() => { setMini(false); setOpen(true) }}>
        <span aria-hidden>🎂</span><i>{people.length}</i>
      </button>
    )
  }
  return (
    <section className="bd-card" role="status" aria-label="Student birthdays today">
      <div className="bd-head">
        <span className="bd-confetti" aria-hidden>{Array.from({ length: 14 }, (_, i) => <b key={i} style={{ left: `${(i * 7.3) % 100}%`, animationDelay: `${(i % 7) * 0.35}s`, background: TONES[i % TONES.length] }} />)}</span>
        <div className="bd-cake" aria-hidden>🎂</div>
        <div className="bd-title">
          <strong>{people.length === 1 ? `It’s ${people[0].firstName}’s birthday!` : `${people.length} birthdays today!`}</strong>
          <span>{date} · say happy birthday 🎉</span>
        </div>
        <div className="bd-tools">
          <button type="button" title="Make smaller" aria-label="Make smaller" onClick={() => setMini(true)}><Minus size={15} /></button>
          <button type="button" title="Close for today" aria-label="Close for today" onClick={close}><X size={15} /></button>
        </div>
      </div>
      <ul className="bd-list">
        {people.map((p) => (
          <li key={p.registrationId}>
            <span className="bd-avatar" style={{ background: toneOf(p.name) }} aria-hidden>{initials(p.name)}<em>🎈</em></span>
            <div className="bd-who">
              <b>{p.name}</b>
              <small>{p.age ? <span className="bd-age">{ordinal(p.age)} birthday</span> : null}{[p.course, showBranch ? p.branch : null].filter(Boolean).join(' · ') || p.regNo}</small>
            </div>
            <a className="bd-wish" href={wa(p)} target="_blank" rel="noreferrer" title={`Wish ${p.firstName} on WhatsApp`}><MessageCircle size={14} /> Wish</a>
          </li>
        ))}
      </ul>
      <p className="bd-foot">Students on a running course · {people.length} today</p>
    </section>
  )
}
