'use client'
// The open sign-up link of Campus Connect, in three short steps: you, your college, a password. Every step is checked with
// the same rules as the server (modules/campus/signup-rules), and the problem is shown under the field it belongs to.
import { useEffect, useRef, useState, useTransition } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, Award, Briefcase, Building2, CalendarDays, Check, CheckCircle2, Clock, Eye, EyeOff, GraduationCap, Mail, Presentation, Sparkles, UserCog, Users } from 'lucide-react'
import { campusSignupAction } from '@/app/campus-actions'
import { AuthWaves } from '@/components/auth-shell'
import { signupProblems, type SignupField } from '@/modules/campus/signup-rules'
import { PhoneInput } from '@/components/phone-input'

const TYPES = [
  { key: 'tpo', label: 'TPO', about: 'Training & Placement Officer', Icon: Briefcase },
  { key: 'staff', label: 'College staff', about: 'Faculty or office staff', Icon: Users },
  { key: 'hod', label: 'Head of Department', about: 'HOD of a department', Icon: GraduationCap },
  { key: 'principal', label: 'Principal / Director', about: 'Head of the college', Icon: Building2 },
  { key: 'coordinator', label: 'Placement coordinator', about: 'Runs placements with the TPO', Icon: UserCog },
  { key: 'other', label: 'Other', about: 'Tell us your role', Icon: Sparkles },
] as const
type Type = (typeof TYPES)[number]['key']
const EMPTY = { otherType: '', name: '', designation: '', department: '', phone: '', email: '', password: '', confirm: '', collegeName: '', website: '', city: '', state: '', university: '', leaveEmpty: '' }
type Key = keyof typeof EMPTY
type FieldKey = SignupField | 'confirm'
type Errors = Partial<Record<FieldKey, string>>

const STEPS: { label: string; title: string; hint: string; fields: FieldKey[] }[] = [
  { label: 'You', title: 'Tell us about you', hint: 'So we know who is asking on behalf of the college.', fields: ['type', 'otherType', 'name', 'phone', 'email', 'designation', 'department'] },
  { label: 'College', title: 'Your college', hint: 'If your college is already with us, you will join it.', fields: ['collegeName', 'website', 'university', 'city', 'state'] },
  { label: 'Password', title: 'Choose a password', hint: 'You will sign in with your e-mail and this password once we verify your request.', fields: ['password', 'confirm'] },
]
const PERKS = [
  { Icon: Presentation, title: 'Book activities', about: 'Seminars, workshops, industrial visits and guest lectures.' },
  { Icon: CalendarDays, title: 'See open dates', about: 'Check the calendar and request the date that suits you.' },
  { Icon: Briefcase, title: 'Placement drives', about: 'Follow drives and registrations for your students.' },
  { Icon: Award, title: 'Everything in one place', about: 'Certificates, reports and notices for your college.' },
]

function Field({ id, label, required, error, hint, wide, children }: { id: FieldKey; label: string; required?: boolean; error?: string; hint?: string; wide?: boolean; children: (a: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => React.ReactNode }) {
  const hid = `su-${id}-note`
  return (
    <div className={`su-field${wide ? ' wide' : ''}${error ? ' bad' : ''}`}>
      <label htmlFor={`su-${id}`}>{label}{required && <span className="required-mark">*</span>}</label>
      {children({ id: `su-${id}`, ...(error ? { 'aria-invalid': true as const } : {}), ...(error || hint ? { 'aria-describedby': hid } : {}) })}
      {error ? <small id={hid} className="su-err" role="alert">{error}</small> : hint ? <small id={hid}>{hint}</small> : null}
    </div>
  )
}

function Brand() {
  return <Image src="/tce.webp" alt="techcadd" width={940} height={270} className="su-logo" priority />
}

export function CampusSignup() {
  const [type, setType] = useState<Type>('tpo')
  const [f, setF] = useState(EMPTY)
  const [errs, setErrs] = useState<Errors>({})
  const [banner, setBanner] = useState('')
  const [step, setStep] = useState(0)
  const [show, setShow] = useState(false)
  const [doneFor, setDoneFor] = useState<{ email: string } | null>(null)
  const [pending, start] = useTransition()
  const heading = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)

  // a new step: start at its top, and let a screen reader know where it is
  useEffect(() => {
    if (!moved.current) return
    window.scrollTo({ top: 0 })
    heading.current?.focus({ preventScroll: true })
  }, [step, doneFor])

  const set = (k: Key) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setF({ ...f, [k]: e.target.value })
    if (errs[k as FieldKey]) setErrs({ ...errs, [k]: undefined })
  }
  const go = (to: number) => { moved.current = true; setErrs({}); setBanner(''); setStep(to) }
  const values = () => { const { confirm: _c, leaveEmpty: _t, ...data } = f; return { ...data, type } }
  const problems = (): Errors => ({ ...signupProblems(values()), ...(f.password && f.confirm !== f.password ? { confirm: 'The two passwords do not match' } : {}) })
  const showProblems = (found: Errors, at: number) => {
    const here = STEPS[at].fields.filter((k) => found[k])
    setErrs(Object.fromEntries(here.map((k) => [k, found[k]])) as Errors)
    if (here[0]) setTimeout(() => document.getElementById(`su-${here[0]}`)?.focus(), 0)
    return here.length > 0
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (pending) return
    setBanner('')
    const found = problems()
    if (showProblems(found, step)) return
    if (step < STEPS.length - 1) return go(step + 1)
    start(async () => {
      try {
        const r = await campusSignupAction({ ...values(), leaveEmpty: f.leaveEmpty })
        if (r.ok) { moved.current = true; setDoneFor({ email: f.email.trim() }); return }
        const at = r.field ? STEPS.findIndex((s) => s.fields.includes(r.field!)) : -1
        if (at < 0) return setBanner(r.error)
        setStep(at); setErrs({ [r.field!]: r.error })
        setTimeout(() => document.getElementById(`su-${r.field}`)?.focus(), 0)
      } catch {
        setBanner('We could not reach the server. Check your connection and try again: what you typed is still here.')
      }
    })
  }

  const pw = f.password
  const rules = [
    { ok: pw.length >= 10, label: 'At least 10 characters' },
    { ok: /[A-Za-z]/.test(pw) && /\d/.test(pw), label: 'A letter and a number' },
    { ok: !!pw && f.confirm === pw, label: 'Both passwords match' },
  ]
  const typeLabel = type === 'other' ? f.otherType.trim() : TYPES.find((t) => t.key === type)!.label

  return (
    <div className="su-page">
      <aside className="su-art">
        <AuthWaves />
        <div className="su-art-in">
          <Brand />
          <div className="su-art-copy">
            <span className="su-eyebrow">Campus Connect</span>
            <h2>Bring industry to your campus.</h2>
            <p>One place for your college to work with techcadd, from the first seminar to the placement drive.</p>
            <ul className="su-perks">
              {PERKS.map(({ Icon, title, about }) => (
                <li key={title}><i><Icon size={17} aria-hidden /></i><span><b>{title}</b><small>{about}</small></span></li>
              ))}
            </ul>
          </div>
          <p className="su-art-foot">Already with us? <Link href="/login">Sign in</Link></p>
        </div>
      </aside>

      <main className="su-side">
        <div className="su-mobile-head"><Brand /><span>Campus Connect</span></div>
        <div className="su-card">
          {doneFor ? (
            <div className="su-done">
              <span className="su-done-mark"><CheckCircle2 size={34} aria-hidden /></span>
              <h1 ref={heading} tabIndex={-1}>Request received</h1>
              <p className="su-sub">There is one more step before you can sign in: our team checks that you are from the college.</p>
              <ol className="su-next">
                <li className="done"><i><Check size={15} aria-hidden /></i><span><b>Request sent</b><small>We have your details and your college.</small></span></li>
                <li className="now"><i><Clock size={15} aria-hidden /></i><span><b>techcadd verifies it</b><small>Your login stays off until this is done.</small></span></li>
                <li><i><Mail size={15} aria-hidden /></i><span><b>We e-mail you</b><small>At <strong>{doneFor.email}</strong>. Then sign in with that e-mail and your password.</small></span></li>
              </ol>
              <p className="su-note">If this e-mail already has a login, nothing has changed: we have e-mailed you about it instead. Nothing there? Check your spam folder.</p>
              <Link className="su-btn ghost" href="/login"><ArrowLeft size={16} aria-hidden />Back to sign in</Link>
            </div>
          ) : (
            <form onSubmit={submit} noValidate>
              <ol className="su-steps" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
                {STEPS.map((s, i) => (
                  <li key={s.label} className={i < step ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}>
                    {i < step
                      ? <button type="button" onClick={() => go(i)} aria-label={`Back to ${s.label}`}><i><Check size={14} aria-hidden /></i><span>{s.label}</span></button>
                      : <div><i>{i + 1}</i><span>{s.label}</span></div>}
                  </li>
                ))}
              </ol>

              <h1 ref={heading} tabIndex={-1}>{STEPS[step].title}</h1>
              <p className="su-sub">{STEPS[step].hint}</p>

              {step === 0 && <>
                <fieldset className="su-types">
                  <legend>I am signing up as</legend>
                  <div>
                    {TYPES.map(({ key, label, about, Icon }) => (
                      <label key={key} className={type === key ? 'on' : ''}>
                        <input type="radio" name="type" value={key} checked={type === key} onChange={() => { setType(key); setErrs({ ...errs, otherType: undefined }) }} />
                        <i><Icon size={17} aria-hidden /></i><span><b>{label}</b><small>{about}</small></span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="su-grid">
                  {type === 'other' && <Field id="otherType" label="Your role at the college" required wide error={errs.otherType}>{(a) => <input {...a} maxLength={80} value={f.otherType} onChange={set('otherType')} placeholder="e.g. Training coordinator, Dean" />}</Field>}
                  <Field id="name" label="Full name" required wide error={errs.name}>{(a) => <input {...a} autoComplete="name" maxLength={100} value={f.name} onChange={set('name')} placeholder="e.g. Dr. Asha Kaur" />}</Field>
                  <Field id="phone" label="Mobile number" required error={errs.phone}>{(a) => <PhoneInput {...a} autoComplete="tel" maxLength={20} value={f.phone} onChange={(v) => { setF({ ...f, phone: v }); if (errs.phone) setErrs({ ...errs, phone: undefined }) }} placeholder="10-digit number" />}</Field>
                  <Field id="email" label="Official e-mail" required error={errs.email} hint="This will be your login">{(a) => <input {...a} type="email" inputMode="email" autoComplete="email" maxLength={160} value={f.email} onChange={set('email')} placeholder="name@college.edu.in" />}</Field>
                  <Field id="designation" label="Designation" error={errs.designation}>{(a) => <input {...a} autoComplete="organization-title" maxLength={100} value={f.designation} onChange={set('designation')} placeholder="e.g. Assistant Professor" />}</Field>
                  <Field id="department" label="Department" error={errs.department}>{(a) => <input {...a} maxLength={100} value={f.department} onChange={set('department')} placeholder="e.g. Computer Science" />}</Field>
                </div>
              </>}

              {step === 1 && (
                <div className="su-grid">
                  <Field id="collegeName" label="College / university name" required wide error={errs.collegeName}>{(a) => <input {...a} autoComplete="organization" maxLength={200} value={f.collegeName} onChange={set('collegeName')} placeholder="e.g. ABC College of Engineering" />}</Field>
                  <Field id="website" label="College website" error={errs.website}>{(a) => <input {...a} inputMode="url" autoComplete="url" maxLength={300} value={f.website} onChange={set('website')} placeholder="abccollege.edu.in" />}</Field>
                  <Field id="university" label="University / affiliation" error={errs.university}>{(a) => <input {...a} maxLength={200} value={f.university} onChange={set('university')} placeholder="e.g. IKGPTU" />}</Field>
                  <Field id="city" label="City" error={errs.city}>{(a) => <input {...a} autoComplete="address-level2" maxLength={100} value={f.city} onChange={set('city')} />}</Field>
                  <Field id="state" label="State" error={errs.state}>{(a) => <input {...a} autoComplete="address-level1" maxLength={100} value={f.state} onChange={set('state')} />}</Field>
                </div>
              )}

              {step === 2 && <>
                {/* lets a password manager save this password against the e-mail typed in the first step */}
                <input className="su-trap" type="email" autoComplete="username" value={f.email} readOnly tabIndex={-1} aria-hidden="true" />
                <div className="su-grid">
                  <Field id="password" label="Password" required wide error={errs.password}>{(a) => (
                    <span className="su-pass">
                      <input {...a} type={show ? 'text' : 'password'} autoComplete="new-password" maxLength={200} value={f.password} onChange={set('password')} />
                      <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff size={17} /> : <Eye size={17} />}</button>
                    </span>
                  )}</Field>
                  <Field id="confirm" label="Password again" required wide error={errs.confirm}>{(a) => <input {...a} type={show ? 'text' : 'password'} autoComplete="new-password" maxLength={200} value={f.confirm} onChange={set('confirm')} />}</Field>
                </div>
                <ul className="su-rules">
                  {rules.map((r) => <li key={r.label} className={r.ok ? 'ok' : ''}><i>{r.ok && <Check size={12} aria-hidden />}</i>{r.label}</li>)}
                </ul>
                <dl className="su-review">
                  <div><dt>You</dt><dd>{f.name.trim()}<small>{typeLabel} · {f.email.trim()} · {f.phone.trim()}</small></dd><button type="button" onClick={() => go(0)} aria-label="Edit your details">Edit</button></div>
                  <div><dt>College</dt><dd>{f.collegeName.trim()}<small>{[f.city.trim(), f.state.trim()].filter(Boolean).join(', ') || 'No place given'}</small></dd><button type="button" onClick={() => go(1)} aria-label="Edit your college">Edit</button></div>
                </dl>
              </>}

              {/* people never see this: a robot fills it in. Its name and label are nothing a browser would autofill. */}
              <label className="su-trap" aria-hidden="true">Leave this empty<input name="leave_this_empty" tabIndex={-1} autoComplete="off" value={f.leaveEmpty} onChange={set('leaveEmpty')} /></label>

              {banner && <p className="su-banner" role="alert">{banner}</p>}
              <div className="su-actions">
                {step > 0 && <button type="button" className="su-btn ghost" onClick={() => go(step - 1)} disabled={pending}><ArrowLeft size={16} aria-hidden />Back</button>}
                <button type="submit" className="su-btn primary" disabled={pending}>
                  {pending ? 'Sending…' : step < STEPS.length - 1 ? <>Continue<ArrowRight size={16} aria-hidden /></> : 'Send my request'}
                </button>
              </div>
              <p className="su-signin">Already have a login? <Link href="/login">Sign in</Link></p>
            </form>
          )}
        </div>
      </main>
    </div>
  )
}
