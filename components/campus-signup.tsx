'use client'
// The open sign-up link of Campus Connect: who you are at the college, your details, your college and a password.
import { useState, useTransition } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { Briefcase, Building2, CheckCircle2, GraduationCap, UserCog, Users } from 'lucide-react'
import { campusSignupAction } from '@/app/campus-actions'

const TYPES = [
  { key: 'tpo', label: 'TPO', about: 'Training & Placement Officer', Icon: Briefcase },
  { key: 'staff', label: 'College staff', about: 'Faculty or office staff', Icon: Users },
  { key: 'hod', label: 'Head of Department', about: 'HOD of a department', Icon: GraduationCap },
  { key: 'principal', label: 'Principal / Director', about: 'Head of the college', Icon: Building2 },
  { key: 'coordinator', label: 'Placement coordinator', about: 'Runs placements with the TPO', Icon: UserCog },
  { key: 'other', label: 'Other', about: 'Tell us your role', Icon: Users },
] as const
type Type = (typeof TYPES)[number]['key']
const EMPTY = { otherType: '', name: '', designation: '', department: '', phone: '', email: '', password: '', confirm: '', collegeName: '', website: '', city: '', state: '', university: '', company: '' }

export function CampusSignup() {
  const [type, setType] = useState<Type>('tpo')
  const [f, setF] = useState(EMPTY)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(false)
  const [pending, start] = useTransition()
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (f.password !== f.confirm) return setErr('The two passwords do not match')
    start(async () => {
      const { confirm: _c, ...data } = f
      const r = await campusSignupAction({ ...data, type })
      if (!r.ok) return setErr(r.error)
      setErr(''); setDone(true)
    })
  }

  return (
    <div className="cc-public">
      <header className="cc-public-top">
        <Image src="/tce.webp" alt="techcadd" width={940} height={270} className="pp-logo" priority />
        <div><strong>CAMPUS CONNECT</strong><span>Your gateway to industry-ready education</span></div>
      </header>
      {done ? (
        <main className="cc-public-card cc-done">
          <CheckCircle2 size={44} aria-hidden />
          <h1>Thank you</h1>
          <p>Your request is with us. Once we verify it, your login works with this e-mail and password. We will e-mail you when it is ready.</p>
          <Link className="button primary" href="/login">Go to sign in</Link>
        </main>
      ) : (
        <main className="cc-public-card">
          <h1>Sign up for Campus Connect</h1>
          <p className="section-hint">Book seminars, workshops, visits and placement drives for your college, all in one place.</p>
          <form onSubmit={submit}>
            <fieldset className="cc-types">
              <legend>I am signing up as<span className="required-mark">*</span></legend>
              {TYPES.map(({ key, label, about, Icon }) => (
                <label key={key} className={type === key ? 'on' : ''}>
                  <input type="radio" name="type" value={key} checked={type === key} onChange={() => setType(key)} />
                  <Icon size={18} aria-hidden /><span><b>{label}</b><small>{about}</small></span>
                </label>
              ))}
            </fieldset>
            {type === 'other' && <div className="wl-form"><label className="wide">Your role at the college<span className="required-mark">*</span><input required maxLength={80} value={f.otherType} onChange={set('otherType')} placeholder="e.g. Training coordinator, Dean" /></label></div>}

            <h2>About you</h2>
            <div className="wl-form">
              <label className="wide">Full name<span className="required-mark">*</span><input required autoComplete="name" maxLength={100} value={f.name} onChange={set('name')} /></label>
              <label>Designation<input maxLength={100} value={f.designation} onChange={set('designation')} placeholder="e.g. Assistant Professor" /></label>
              <label>Department<input maxLength={100} value={f.department} onChange={set('department')} placeholder="e.g. Computer Science" /></label>
              <label>Mobile number<span className="required-mark">*</span><input required inputMode="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} /></label>
              <label>Official e-mail<span className="required-mark">*</span><input required type="email" autoComplete="email" maxLength={160} value={f.email} onChange={set('email')} /><small className="section-hint">This is your login</small></label>
            </div>

            <h2>Your college</h2>
            <div className="wl-form">
              <label className="wide">College / university name<span className="required-mark">*</span><input required maxLength={200} value={f.collegeName} onChange={set('collegeName')} /></label>
              <label>College website<input maxLength={300} value={f.website} onChange={set('website')} placeholder="abccollege.edu.in" /></label>
              <label>University / affiliation<input maxLength={200} value={f.university} onChange={set('university')} /></label>
              <label>City<input maxLength={100} value={f.city} onChange={set('city')} /></label>
              <label>State<input maxLength={100} value={f.state} onChange={set('state')} /></label>
            </div>

            <h2>Choose a password</h2>
            <div className="wl-form">
              <label>Password<span className="required-mark">*</span><input required type="password" autoComplete="new-password" value={f.password} onChange={set('password')} /></label>
              <label>Password again<span className="required-mark">*</span><input required type="password" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} /></label>
            </div>
            {/* people never see this: a robot fills it in */}
            <label className="cc-trap" aria-hidden="true">Company<input tabIndex={-1} autoComplete="off" value={f.company} onChange={set('company')} /></label>

            {err && <p className="form-error" role="alert">{err}</p>}
            <button className="button primary cc-submit" disabled={pending}>{pending ? 'Sending…' : 'Sign up'}</button>
            <p className="section-hint cc-center">Already have a login? <Link href="/login">Sign in</Link></p>
          </form>
        </main>
      )}
    </div>
  )
}
