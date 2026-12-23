'use client'
// A B2B partner's lead form (/refer/<code>): name, mobile, course and a few optional details on one short page. The
// lead reaches the B2B inbox under the partner. Looks like the registration link pages (join-form.tsx).
import { useEffect, useRef, useState, useTransition } from 'react'
import { Check, ClipboardList, Lock } from 'lucide-react'
import { openReferAction, sendReferLeadAction } from '@/app/refer-actions'
import type { ReferForm } from '@/modules/b2b/service'
import { isMobile } from '@/modules/people/phone'
import { PhoneInput } from '@/components/phone-input'
import { CSS } from '@/components/join-form'

const EMPTY = { name: '', phone: '', email: '', course: '', qualification: '', location: '', remarks: '' }
type F = typeof EMPTY

export function ReferLeadForm({ code }: { code: string }) {
  const [link, setLink] = useState<ReferForm | null>(null)
  const [f, setF] = useState<F>(EMPTY)
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [pending, start] = useTransition()
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    void openReferAction(code).then(setLink).catch(() => setLink({ ok: false, why: 'Could not open the link. Check your internet connection and try again.' }))
  }, [code])

  const put = (k: keyof F) => (v: string) => { setF((x) => ({ ...x, [k]: v })); if (errs[k]) setErrs(({ [k]: _gone, ...rest }) => rest) }
  const set = (k: keyof F) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => put(k)(e.target.value)
  const field = (k: keyof F, label: string, input: React.ReactNode, opts: { required?: boolean; wide?: boolean } = {}) => (
    <label className={`rl-field${opts.wide ? ' wide' : ''}${errs[k] ? ' bad' : ''}`}>
      <span>{label}{opts.required ? <b className="rl-req">*</b> : <em> (optional)</em>}</span>
      {input}
      {errs[k] && <small className="rl-err">{errs[k]}</small>}
    </label>
  )
  const send = () => start(async () => {
    const p: Record<string, string> = {}
    if (f.name.trim().length < 2) p.name = 'Enter your name'
    if (!isMobile(f.phone)) p.phone = 'Enter your 10-digit mobile number (or pick your country)'
    if (!f.course) p.course = 'Choose the course you are interested in'
    if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) p.email = 'Enter a valid e-mail address, or leave it empty'
    setErrs(p)
    if (Object.keys(p).length) return setError(Object.keys(p).length === 1 ? 'One field needs your attention.' : `${Object.keys(p).length} fields need your attention.`)
    setError('')
    const r = await sendReferLeadAction(code, f)
    if (!r.ok) { if (r.fields) setErrs(r.fields); return setError(r.error) }
    setSent(true)
  })

  return (
    <main className="rl">
      <style>{CSS}</style>
      <div className="rl-card">
        <header className="rl-head">
          <img src="/tce-logo.png" alt="techcadd" className="rl-logo" />
          <div>
            <span className="rl-tag">Course enquiry</span>
            <h1>{sent ? 'Thank you!' : 'Tell us about you'}</h1>
            {link?.ok && <p>Referred by {link.partner}</p>}
          </div>
        </header>
        {!link ? <div className="rl-wait"><span className="rl-spin" /> Opening…</div>
          : !link.ok ? <div className="rl-stop"><Lock size={22} /><p>{link.why}</p></div>
          : sent ? (
            <div className="rl-done">
              <span className="rl-tick"><Check size={30} /></span>
              <h2>Thank you, {f.name.trim().split(/\s+/)[0]}!</h2>
              <p>The institute will call you on <b>{f.phone}</b> about <b>{f.course}</b>.</p>
              <p className="rl-small">You can close this page.</p>
            </div>
          ) : (
            <form className="rl-form" noValidate onSubmit={(e) => { e.preventDefault(); send() }} style={{ marginTop: 18 }}>
              <p className="rl-intro"><ClipboardList size={14} style={{ verticalAlign: -2 }} /> Takes a minute. Fields marked <b className="rl-req">*</b> are required.</p>
              <div className="rl-grid">
                {field('name', 'Your name', <input value={f.name} onChange={set('name')} autoComplete="name" maxLength={120} />, { required: true, wide: true })}
                {field('phone', 'Mobile number', <PhoneInput value={f.phone} onChange={put('phone')} autoComplete="tel" maxLength={20} placeholder="10 digits" />, { required: true })}
                {field('email', 'E-mail', <input type="email" value={f.email} onChange={set('email')} autoComplete="email" maxLength={160} />)}
                {field('course', 'Course you are interested in', <select value={f.course} onChange={set('course')}><option value="">Choose…</option>{link.courses.map((c) => <option key={c} value={c}>{c}</option>)}</select>, { required: true, wide: true })}
                {field('qualification', 'Qualification', <input value={f.qualification} onChange={set('qualification')} maxLength={150} placeholder="e.g. 12th, B.Tech" />)}
                {field('location', 'Your city', <input value={f.location} onChange={set('location')} maxLength={150} />)}
                {field('remarks', 'Anything else', <textarea rows={2} value={f.remarks} onChange={set('remarks')} maxLength={1000} />, { wide: true })}
              </div>
              {error && <p className="rl-alert" role="alert">{error}</p>}
              <div className="rl-actions"><button type="submit" className="rl-next" disabled={pending}>{pending ? 'Sending…' : <>Send <Check size={18} /></>}</button></div>
            </form>
          )}
      </div>
      <p className="rl-foot"><Lock size={12} /> A link from a techcadd partner</p>
    </main>
  )
}
