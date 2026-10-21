'use client'
// The student's page of a one-time registration link (/join/<token>): they fill in only their own details and send
// them; the institute adds the course and the fees. Opening the page claims the link for this browser.
import { useEffect, useState, useTransition } from 'react'
import { openRegLinkAction, submitRegLinkAction } from '@/app/join-actions'
import { CSS } from '@/components/event-signup'
import type { PublicLink } from '@/modules/registrations/links'

const MORE = `
.es-form select, .es-form textarea { padding: 10px 14px; border: 1px solid #d8dbea; border-radius: 12px; font-size: 16px; background: #fff; font-family: inherit; }
.es-form select { height: 46px; }
.es-form textarea { min-height: 80px; resize: vertical; }
.es-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.es-sec { margin: 8px 0 0; font-size: 12px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: #6b7394; }
@media (max-width: 520px) { .es-row { grid-template-columns: 1fr; } }
`
const EMPTY = { firstName: '', lastName: '', phone: '', altPhone: '', email: '', dob: '', gender: '', fatherName: '', motherName: '', guardianPhone: '', address: '', aadhaarNo: '', occupationTypeId: '', qualification: '', schoolOrCollege: '' }

export function JoinForm({ token }: { token: string }) {
  const [link, setLink] = useState<PublicLink | null>(null)
  const [f, setF] = useState(EMPTY)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [pending, start] = useTransition()
  useEffect(() => { void openRegLinkAction(token).then(setLink).catch(() => setLink({ ok: false, why: 'Could not open the link. Check your connection and try again.' })) }, [token])
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    start(async () => {
      setError('')
      const r = await submitRegLinkAction(token, { ...f, gender: f.gender || null })
      if (!r.ok) return setError(r.error.replace(/^\w+: /, ''))
      setSent(true); window.scrollTo({ top: 0 })
    })
  }
  return (
    <main className="es">
      <style>{CSS + MORE}</style>
      <div className="es-card">
        <header className="es-head">
          <img src="/tce-logo.png" alt="techcadd" className="es-logo" />
          <span className="es-kind">Registration</span>
          <h1>Your details</h1>
          {link?.ok && <p className="es-where">{link.branch}</p>}
        </header>
        {!link ? <p className="es-note" style={{ marginTop: 16 }}>Opening…</p>
          : !link.ok ? <p className="es-closed">{link.why}</p>
          : sent ? (
            <div className="es-done"><h2>Thank you!</h2><p>Your details reached {link.branch}. The institute adds your course and fees and will contact you to complete your registration.</p></div>
          ) : (
            <form className="es-form" onSubmit={send} style={{ marginTop: 16 }}>
              <p className="es-note" style={{ textAlign: 'left' }}>Fill in your details as on your ID proof. The institute adds your course and fees. This link works once: send it when everything is filled in.</p>
              <p className="es-sec">You</p>
              <div className="es-row">
                <label>First name<input value={f.firstName} onChange={set('firstName')} autoComplete="given-name" maxLength={100} required /></label>
                <label>Last name <small>(optional)</small><input value={f.lastName} onChange={set('lastName')} autoComplete="family-name" maxLength={100} /></label>
              </div>
              <div className="es-row">
                <label>Date of birth<input type="date" value={f.dob} onChange={set('dob')} required /></label>
                <label>Gender<select value={f.gender} onChange={set('gender')}><option value="">Select</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select></label>
              </div>
              <label>Aadhaar number <small>(optional)</small><input value={f.aadhaarNo} onChange={set('aadhaarNo')} inputMode="numeric" maxLength={14} placeholder="12 digits" /></label>
              <p className="es-sec">Contact</p>
              <div className="es-row">
                <label>Mobile number<input type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" maxLength={15} required /></label>
                <label>Other mobile <small>(optional)</small><input type="tel" value={f.altPhone} onChange={set('altPhone')} maxLength={15} /></label>
              </div>
              <label>E-mail <small>(optional)</small><input type="email" value={f.email} onChange={set('email')} autoComplete="email" maxLength={160} /></label>
              <label>Address <small>(optional)</small><textarea value={f.address} onChange={set('address')} autoComplete="street-address" maxLength={500} /></label>
              <p className="es-sec">Parents</p>
              <div className="es-row">
                <label>Father&apos;s name <small>(optional)</small><input value={f.fatherName} onChange={set('fatherName')} maxLength={100} /></label>
                <label>Mother&apos;s name <small>(optional)</small><input value={f.motherName} onChange={set('motherName')} maxLength={100} /></label>
              </div>
              <label>Parent / guardian mobile <small>(optional)</small><input type="tel" value={f.guardianPhone} onChange={set('guardianPhone')} maxLength={15} /></label>
              <p className="es-sec">Education / work</p>
              <div className="es-row">
                <label>You are <small>(optional)</small><select value={f.occupationTypeId} onChange={set('occupationTypeId')}><option value="">Select</option>{link.occupationTypes.map((o) => <option key={o.id} value={o.id}>{o.value}</option>)}</select></label>
                <label>Qualification <small>(optional)</small><input value={f.qualification} onChange={set('qualification')} maxLength={200} placeholder="e.g. B.Tech, 12th" /></label>
              </div>
              <label>School / college / company <small>(optional)</small><input value={f.schoolOrCollege} onChange={set('schoolOrCollege')} maxLength={200} /></label>
              {error && <p className="es-error" role="alert">{error}</p>}
              <button type="submit" disabled={pending}>{pending ? 'Sending…' : 'Send my details'}</button>
            </form>
          )}
      </div>
      <p className="es-foot">techcadd</p>
    </main>
  )
}
