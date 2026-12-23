'use client'
// The student's page of a one-time registration link (/join/<token>): four short steps (about you, contact & parents,
// education, check & send) with every required field marked; the institute adds the course and the fees afterwards.
// The link opens on any phone or computer, as often as needed, and closes once the details are sent.
// With `partner` (a B2B partner's code) it is that partner's registration form (/refer/<code>/register): open to anyone,
// it also asks for the course, and the details reach the B2B inbox under the partner.
import { useEffect, useRef, useState, useTransition } from 'react'
import { BookOpen, CalendarDays, Check, ChevronLeft, ChevronRight, ClipboardCheck, Lock, Phone, ShieldCheck, User } from 'lucide-react'
import { openRegLinkAction, submitRegLinkAction } from '@/app/join-actions'
import { openReferAction, sendReferRegistrationAction } from '@/app/refer-actions'
import type { PublicLink } from '@/modules/registrations/links'
import { isMobile } from '@/modules/people/phone'
import { PhoneInput } from '@/components/phone-input'

type F = typeof EMPTY
const EMPTY = { firstName: '', lastName: '', phone: '', altPhone: '', email: '', dob: '', gender: '', fatherName: '', motherName: '', guardianPhone: '', address: '', aadhaarNo: '', occupationTypeId: '', qualification: '', schoolOrCollege: '', course: '', location: '' }
const STEPS = [
  { title: 'About you', icon: User, fields: ['firstName', 'lastName', 'dob', 'gender', 'aadhaarNo'] },
  { title: 'Contact & parents', icon: Phone, fields: ['phone', 'altPhone', 'email', 'address', 'fatherName', 'motherName', 'guardianPhone'] },
  { title: 'Education', icon: BookOpen, fields: ['occupationTypeId', 'qualification', 'schoolOrCollege', 'course'] },
  { title: 'Check & send', icon: ClipboardCheck, fields: [] },
] as const
const GENDER: Record<string, string> = { male: 'Male', female: 'Female', other: 'Other' }

/** The same checks as the server, so a step cannot be left with a field missing. */
function problems(f: F, keys: readonly string[], partner = false): Record<string, string> {
  const out: Record<string, string> = {}
  if (partner && keys.includes('course') && !f.course.trim()) out.course = 'Choose the course you want to join'
  const need = (k: keyof F, msg: string) => { if (keys.includes(k) && !f[k].trim()) out[k] = msg }
  need('firstName', 'Enter your first name'); need('lastName', 'Enter your last name'); need('dob', 'Enter your date of birth'); need('gender', 'Choose your gender')
  need('email', 'Enter your e-mail address'); need('address', 'Enter your address'); need('fatherName', 'Enter your father’s name'); need('motherName', 'Enter your mother’s name')
  need('occupationTypeId', 'Choose what you are'); need('qualification', 'Enter your qualification'); need('schoolOrCollege', 'Enter your school, college or company')
  if (keys.includes('phone') && !isMobile(f.phone)) out.phone = 'Enter your 10-digit mobile number (or pick your country)'
  if (keys.includes('guardianPhone') && !isMobile(f.guardianPhone)) out.guardianPhone = 'Enter your parent’s 10-digit mobile number (or pick the country)'
  if (keys.includes('altPhone') && f.altPhone.trim() && !isMobile(f.altPhone)) out.altPhone = 'Enter a 10-digit mobile number (or pick the country), or leave it empty'
  if (keys.includes('email') && f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) out.email = 'Enter a valid e-mail address, like name@example.com'
  if (keys.includes('aadhaarNo') && f.aadhaarNo.trim() && f.aadhaarNo.replace(/\D/g, '').length !== 12) out.aadhaarNo = 'An Aadhaar number has 12 digits (or leave it empty)'
  if (keys.includes('dob') && f.dob && (f.dob > new Date().toISOString().slice(0, 10) || f.dob < '1940-01-01')) out.dob = 'Check your date of birth'
  return out
}

type Opened = PublicLink | { ok: true; branch: string; occupationTypes: { id: string; value: string }[]; courses: string[] }

export function JoinForm({ token, partner }: { token: string; partner?: boolean }) {
  const [link, setLink] = useState<Opened | null>(null)
  const [f, setF] = useState<F>(EMPTY)
  const [step, setStep] = useState(0)
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [pending, start] = useTransition()
  const opened = useRef(false)

  useEffect(() => {
    if (opened.current) return // once, also when React runs effects twice
    opened.current = true
    const open: Promise<Opened> = partner
      ? openReferAction(token).then((r) => (r.ok ? { ok: true, branch: r.partner, occupationTypes: r.occupationTypes, courses: r.courses } : r))
      : openRegLinkAction(token)
    void open.then(setLink).catch(() => setLink({ ok: false, why: 'Could not open the link. Check your internet connection and try again.' }))
  }, [token, partner])

  const set = (k: keyof F) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setF({ ...f, [k]: e.target.value })
    if (errs[k]) setErrs(({ [k]: _gone, ...rest }) => rest)
  }
  const put = (k: keyof F) => (v: string) => {
    setF((x) => ({ ...x, [k]: v }))
    if (errs[k]) setErrs(({ [k]: _gone, ...rest }) => rest)
  }
  const next = () => {
    const p = problems(f, STEPS[step].fields, partner)
    setErrs(p)
    if (Object.keys(p).length) { setError(Object.keys(p).length === 1 ? 'One field needs your attention.' : `${Object.keys(p).length} fields need your attention.`); return }
    setError(''); setStep(step + 1); window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const send = () => start(async () => {
    setError('')
    const all = problems(f, STEPS.flatMap((s) => s.fields), partner)
    if (Object.keys(all).length) { setErrs(all); setStep(STEPS.findIndex((s) => s.fields.some((k) => all[k]))); return setError('Some fields need your attention.') }
    const r = partner ? await sendReferRegistrationAction(token, f) : await submitRegLinkAction(token, f) // a registration link ignores course and location
    if (!r.ok) {
      if (r.fields) { setErrs(r.fields); const at = STEPS.findIndex((s) => s.fields.some((k) => r.fields![k])); if (at >= 0) setStep(at) }
      return setError(r.error)
    }
    setSent(true); window.scrollTo({ top: 0, behavior: 'smooth' })
  })

  const field = (k: keyof F, label: string, input: React.ReactNode, opts: { required?: boolean; hint?: string; wide?: boolean } = {}) => (
    <label className={`rl-field${opts.wide ? ' wide' : ''}${errs[k] ? ' bad' : ''}`}>
      <span>{label}{opts.required !== false ? <b className="rl-req">*</b> : <em> (optional)</em>}</span>
      {input}
      {errs[k] ? <small className="rl-err">{errs[k]}</small> : opts.hint ? <small>{opts.hint}</small> : null}
    </label>
  )
  const occ = link?.ok ? link.occupationTypes.find((o) => o.id === f.occupationTypeId)?.value : ''
  const review: [string, [string, string][]][] = [
    ['About you', [['Name', `${f.firstName} ${f.lastName}`.trim()], ['Date of birth', f.dob ? new Date(f.dob).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : ''], ['Gender', GENDER[f.gender] ?? ''], ['Aadhaar', f.aadhaarNo ? `XXXX XXXX ${f.aadhaarNo.replace(/\D/g, '').slice(-4)}` : 'Not given']]],
    ['Contact & parents', [['Mobile', f.phone], ['Other mobile', f.altPhone || '—'], ['E-mail', f.email], ['Address', f.address], ['Father', f.fatherName], ['Mother', f.motherName], ['Parent’s mobile', f.guardianPhone]]],
    ['Education', [['You are', occ ?? ''], ['Qualification', f.qualification], ['School / college / company', f.schoolOrCollege], ...(partner ? [['Course', f.course], ['Centre / city', f.location || '—']] as [string, string][] : [])]],
  ]

  return (
    <main className="rl">
      <style>{CSS}</style>
      <div className="rl-card">
        <header className="rl-head">
          <img src="/tce-logo.png" alt="techcadd" className="rl-logo" />
          <div>
            <span className="rl-tag">Student registration</span>
            <h1>{sent ? 'Details sent' : 'Fill in your details'}</h1>
            {link?.ok && <p>{partner ? `Referred by ${link.branch}` : link.branch}</p>}
          </div>
        </header>

        {!link ? <div className="rl-wait"><span className="rl-spin" /> Opening your link…</div>
          : !link.ok ? <div className="rl-stop"><Lock size={22} /><p>{link.why}</p></div>
          : sent ? (
            <div className="rl-done">
              <span className="rl-tick"><Check size={30} /></span>
              <h2>Thank you, {f.firstName}!</h2>
              {partner
                ? <p>Your details reached <b>techcadd</b>. The institute will confirm your course and fees and contact you on <b>{f.phone}</b> to complete your registration.</p>
                : <p>Your details reached <b>{link.branch}</b>. The institute will add your course and fees and contact you on <b>{f.phone}</b> to complete your registration.</p>}
              <p className="rl-small">{partner ? 'You can close this page.' : 'This link is now closed. You can close this page.'}</p>
            </div>
          ) : (
            <>
              <ol className="rl-steps" aria-label="Steps">
                {STEPS.map((s, i) => { const I = s.icon; return (
                  <li key={s.title} className={i === step ? 'on' : i < step ? 'done' : ''}>
                    <span>{i < step ? <Check size={14} /> : <I size={14} />}</span><b>{s.title}</b>
                  </li>
                ) })}
              </ol>
              <div className="rl-bar"><i style={{ width: `${(step / (STEPS.length - 1)) * 100}%` }} /></div>

              <form className="rl-form" noValidate onSubmit={(e) => { e.preventDefault(); if (step < STEPS.length - 1) next(); else send() }}>
                {step === 0 && <>
                  <p className="rl-intro">Takes about 2 minutes. Fill in your details exactly as on your ID proof. Fields marked <b className="rl-req">*</b> are required.</p>
                  <div className="rl-grid">
                    {field('firstName', 'First name', <input value={f.firstName} onChange={set('firstName')} autoComplete="given-name" maxLength={100} />)}
                    {field('lastName', 'Last name', <input value={f.lastName} onChange={set('lastName')} autoComplete="family-name" maxLength={100} />)}
                    {field('dob', 'Date of birth', <DateOfBirth value={f.dob} onChange={set('dob')} />, { hint: f.dob ? new Date(`${f.dob}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Tap to pick the date from the calendar' })}
                    {field('gender', 'Gender', <div className="rl-seg" role="radiogroup">{Object.entries(GENDER).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={f.gender === v} className={f.gender === v ? 'on' : ''} onClick={() => { setF({ ...f, gender: v }); setErrs(({ gender: _g, ...rest }) => rest) }}>{l}</button>)}</div>)}
                    {field('aadhaarNo', 'Aadhaar number', <input value={f.aadhaarNo} onChange={set('aadhaarNo')} inputMode="numeric" maxLength={14} placeholder="12 digits" />, { required: false, wide: true, hint: 'Kept safe by the institute; only the last 4 digits are shown to staff.' })}
                  </div>
                </>}
                {step === 1 && <div className="rl-grid">
                  {field('phone', 'Your mobile number', <PhoneInput value={f.phone} onChange={put('phone')} autoComplete="tel" maxLength={20} placeholder="10 digits" />)}
                  {field('altPhone', 'Other mobile', <PhoneInput value={f.altPhone} onChange={put('altPhone')} maxLength={20} placeholder="Optional" />, { required: false })}
                  {field('email', 'E-mail', <input type="email" value={f.email} onChange={set('email')} autoComplete="email" maxLength={160} placeholder="name@example.com" />, { wide: true, hint: 'Your receipts and certificate are sent here.' })}
                  {field('address', 'Full address', <textarea value={f.address} onChange={set('address')} autoComplete="street-address" maxLength={500} rows={3} placeholder="House no., street, city, pin code" />, { wide: true })}
                  {field('fatherName', 'Father’s name', <input value={f.fatherName} onChange={set('fatherName')} maxLength={100} />)}
                  {field('motherName', 'Mother’s name', <input value={f.motherName} onChange={set('motherName')} maxLength={100} />)}
                  {field('guardianPhone', 'Parent / guardian mobile', <PhoneInput value={f.guardianPhone} onChange={put('guardianPhone')} maxLength={20} placeholder="10 digits" />, { wide: true })}
                </div>}
                {step === 2 && <div className="rl-grid">
                  {field('occupationTypeId', 'You are', <select value={f.occupationTypeId} onChange={set('occupationTypeId')}><option value="">Choose…</option>{link.occupationTypes.map((o) => <option key={o.id} value={o.id}>{o.value}</option>)}</select>, { wide: true })}
                  {field('qualification', 'Qualification', <input value={f.qualification} onChange={set('qualification')} maxLength={200} placeholder="e.g. B.Tech, 12th, Diploma" />)}
                  {field('schoolOrCollege', 'School / college / company', <input value={f.schoolOrCollege} onChange={set('schoolOrCollege')} maxLength={200} />)}
                  {partner && 'courses' in link && <>
                    {field('course', 'Course you want to join', <select value={f.course} onChange={set('course')}><option value="">Choose…</option>{link.courses.map((c) => <option key={c} value={c}>{c}</option>)}</select>, { wide: true })}
                    {field('location', 'Centre / city you prefer', <input value={f.location} onChange={set('location')} maxLength={150} placeholder="e.g. Jalandhar" />, { required: false, wide: true })}
                  </>}
                </div>}
                {step === 3 && <>
                  <p className="rl-intro">Check your details. Use <b>Back</b> to change anything.{partner ? '' : ' Once sent, this link closes.'}</p>
                  {review.map(([title, rows], i) => (
                    <section key={title} className="rl-review">
                      <div><h3>{title}</h3><button type="button" onClick={() => { setStep(i); setError('') }}>Edit</button></div>
                      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}</dl>
                    </section>
                  ))}
                  <p className="rl-note"><ShieldCheck size={15} /> {partner ? 'The institute confirms your course and fees with you.' : 'Your course and fees are added by the institute, not here.'}</p>
                </>}

                {error && <p className="rl-alert" role="alert">{error}</p>}
                <div className="rl-actions">
                  {step > 0 && <button type="button" className="rl-back" onClick={() => { setStep(step - 1); setError('') }}><ChevronLeft size={18} /> Back</button>}
                  <button type="submit" className="rl-next" disabled={pending}>{step < STEPS.length - 1 ? <>Next <ChevronRight size={18} /></> : pending ? 'Sending…' : <>Send my details <Check size={18} /></>}</button>
                </div>
              </form>
            </>
          )}
      </div>
      <p className="rl-foot"><Lock size={12} /> {partner ? 'A registration link from a techcadd partner' : 'A private link from techcadd · it works once'}</p>
    </main>
  )
}

/** The date of birth: a calendar opens on a tap (the field itself or its calendar button). */
function DateOfBirth({ value, onChange }: { value: string; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const open = () => { try { ref.current?.showPicker() } catch { ref.current?.focus() } }
  return (
    <div className="rl-date">
      <input ref={ref} type="date" value={value} onChange={onChange} onClick={open} max={new Date().toISOString().slice(0, 10)} min="1940-01-01" aria-label="Date of birth" />
      <button type="button" onClick={open} aria-label="Open the calendar" tabIndex={-1}><CalendarDays size={19} /></button>
    </div>
  )
}

export const CSS = `
.rl { min-height: 100vh; padding: 24px 14px 32px; display: grid; justify-items: center; align-content: start; gap: 14px; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; color: #10142e;
  background: radial-gradient(1200px 500px at 10% -10%, #21c1bd55, transparent 60%), radial-gradient(900px 500px at 110% 10%, #4a4af455, transparent 60%), linear-gradient(160deg, #0b2a5a, #10186a 60%, #1b1f7a); }
.rl-card { width: 100%; max-width: 680px; background: #fff; border-radius: 22px; padding: 22px; box-shadow: 0 30px 70px -25px #000a; }
.rl-head { display: flex; align-items: center; gap: 14px; padding-bottom: 16px; border-bottom: 1px solid #eef0f6; }
.rl-logo { width: 64px; height: 64px; object-fit: contain; border-radius: 16px; background: #f4f6ff; padding: 8px; flex: none; }
.rl-tag { display: inline-block; padding: 3px 10px; border-radius: 999px; background: #e0f7f6; color: #0e7c78; font-size: 10.5px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
.rl-head h1 { margin: 6px 0 2px; font-size: 22px; line-height: 1.2; }
.rl-head p { margin: 0; color: #6b7394; font-size: 13.5px; font-weight: 600; }
.rl-steps { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; list-style: none; margin: 18px 0 10px; padding: 0; }
.rl-steps li { display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; color: #9aa1bd; font-size: 11.5px; }
.rl-steps li span { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; background: #f1f3fb; color: #9aa1bd; }
.rl-steps li.on span { background: #10186a; color: #fff; box-shadow: 0 0 0 4px #10186a22; }
.rl-steps li.done span { background: #16a34a; color: #fff; }
.rl-steps li.on, .rl-steps li.done { color: #10142e; }
.rl-steps b { font-weight: 700; }
.rl-bar { height: 4px; border-radius: 4px; background: #eef0f6; overflow: hidden; margin-bottom: 18px; }
.rl-bar i { display: block; height: 100%; background: linear-gradient(90deg, #21c1bd, #4a4af4); transition: width .3s; }
.rl-intro { margin: 0 0 14px; padding: 12px 14px; border-radius: 12px; background: #f6f7ff; color: #3a4062; font-size: 13.5px; line-height: 1.5; }
.rl-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.rl-field { display: grid; gap: 6px; align-content: start; }
.rl-field.wide { grid-column: 1 / -1; }
.rl-field > span { font-size: 13px; font-weight: 700; color: #232a4d; }
.rl-field em { color: #8b92ad; font-style: normal; font-weight: 500; }
.rl-req { color: #dc2626; margin-left: 2px; }
.rl-field input, .rl-field select, .rl-field textarea { width: 100%; height: 48px; padding: 0 14px; border: 1.5px solid #dfe2ef; border-radius: 12px; font: inherit; font-size: 16px; background: #fff; color: #10142e; box-sizing: border-box; transition: border-color .15s, box-shadow .15s; }
.rl-field textarea { height: auto; padding: 12px 14px; resize: vertical; }
.rl-field input:focus, .rl-field select:focus, .rl-field textarea:focus { outline: none; border-color: #4a4af4; box-shadow: 0 0 0 4px #4a4af41f; }
.rl-field.bad input, .rl-field.bad select, .rl-field.bad textarea, .rl-field.bad .rl-seg { border-color: #dc2626; box-shadow: 0 0 0 3px #dc26261a; }
.rl-field small { color: #6b7394; font-size: 12px; }
.rl-date { position: relative; }
.rl-date input { padding-right: 48px !important; cursor: pointer; color-scheme: light; }
.rl-date input::-webkit-calendar-picker-indicator { opacity: 0; position: absolute; inset: 0; width: 100%; height: 100%; cursor: pointer; }
.rl-date button { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); display: grid; place-items: center; width: 36px; height: 36px; border: 0; border-radius: 10px; background: #eef0ff; color: #3b3fd8; cursor: pointer; }
.rl-field.bad .rl-date button { background: #fef2f2; color: #dc2626; }
.rl-field small.rl-err { color: #dc2626; font-weight: 600; }
.rl-seg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; padding: 4px; border: 1.5px solid #dfe2ef; border-radius: 12px; }
.rl-seg button { height: 38px; border: 0; border-radius: 9px; background: transparent; font: inherit; font-size: 14px; font-weight: 600; color: #3a4062; cursor: pointer; }
.rl-seg button.on { background: #10186a; color: #fff; }
.rl-review { border: 1px solid #eef0f6; border-radius: 14px; padding: 12px 14px; margin-bottom: 10px; }
.rl-review > div { display: flex; justify-content: space-between; align-items: center; }
.rl-review h3 { margin: 0; font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: #6b7394; }
.rl-review button { border: 0; background: none; color: #4a4af4; font: inherit; font-weight: 700; font-size: 13px; cursor: pointer; }
.rl-review dl { margin: 8px 0 0; display: grid; gap: 6px; }
.rl-review dl div { display: grid; grid-template-columns: 150px 1fr; gap: 10px; font-size: 14px; }
.rl-review dt { color: #6b7394; }
.rl-review dd { margin: 0; font-weight: 600; word-break: break-word; }
.rl-note { display: flex; align-items: center; gap: 6px; margin: 4px 0 0; color: #0e7c78; font-size: 13px; font-weight: 600; }
.rl-alert { margin: 14px 0 0; padding: 11px 14px; border-radius: 12px; background: #fef2f2; color: #b91c1c; font-size: 13.5px; font-weight: 600; }
.rl-actions { display: flex; gap: 10px; margin-top: 18px; }
.rl-actions button { height: 52px; border-radius: 14px; font: inherit; font-size: 16px; font-weight: 800; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
.rl-next { flex: 1; border: 0; background: linear-gradient(90deg, #10186a, #3b3fd8); color: #fff; box-shadow: 0 12px 24px -12px #10186a; }
.rl-next:disabled { opacity: .6; cursor: default; }
.rl-back { padding: 0 18px; border: 1.5px solid #dfe2ef; background: #fff; color: #232a4d; }
.rl-wait { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 40px 0; color: #6b7394; font-weight: 600; }
.rl-spin { width: 18px; height: 18px; border-radius: 50%; border: 3px solid #e3e6f3; border-top-color: #4a4af4; animation: rl-spin .8s linear infinite; }
@keyframes rl-spin { to { transform: rotate(360deg); } }
.rl-stop { display: grid; justify-items: center; gap: 8px; margin-top: 20px; padding: 22px; border-radius: 16px; background: #fef2f2; color: #b91c1c; text-align: center; }
.rl-stop p { margin: 0; font-weight: 700; line-height: 1.5; }
.rl-done { display: grid; justify-items: center; gap: 10px; padding: 18px 4px 6px; text-align: center; }
.rl-tick { display: grid; place-items: center; width: 64px; height: 64px; border-radius: 50%; background: #dcfbe8; color: #16a34a; }
.rl-done h2 { margin: 4px 0 0; font-size: 22px; }
.rl-done p { margin: 0; color: #3a4062; line-height: 1.55; }
.rl-small { font-size: 13px; color: #6b7394 !important; }
.rl-foot { display: flex; align-items: center; gap: 6px; margin: 0; color: #ffffffb3; font-size: 12px; }
@media (max-width: 560px) {
  .rl-card { padding: 18px 16px; border-radius: 18px; }
  .rl-grid { grid-template-columns: 1fr; }
  .rl-steps b { font-size: 10.5px; }
  .rl-review dl div { grid-template-columns: 1fr; gap: 0; }
}
`
