'use client'

import { useState, useTransition } from 'react'
import { Plus, RefreshCw, X } from 'lucide-react'
import { createBranchAction, resendBranchLoginAction, type BranchLoginResult } from '@/app/actions'
import { codeForCity, nextFreeCode } from '@/lib/branch-code'

export type BranchOpt = {
  id: string; code: string; name: string; city: string | null; address: string | null; phone: string | null
  state: string | null; pincode: string | null; email: string | null; certCode: string | null
}

const STATES = ['Punjab', 'Chandigarh', 'Haryana', 'Himachal Pradesh', 'Delhi', 'Jammu and Kashmir', 'Rajasthan', 'Uttar Pradesh', 'Uttarakhand']
/** Browser-side suggestion; the server checks it against the password rules. Always has letters and a digit. */
function suggestPassword() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  const r = crypto.getRandomValues(new Uint32Array(12))
  return 'Tc' + Array.from(r, (n) => abc[n % abc.length]).join('') + '7'
}

export function BranchAdmin({ branches, notify }: { branches: BranchOpt[]; notify: (m: string) => void }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const [city, setCity] = useState('')
  const [certCode, setCertCode] = useState('')
  const [password, setPassword] = useState('')
  const [result, setResult] = useState<(BranchLoginResult & { title: string }) | null>(null)
  const base = codeForCity(city)
  const preview = base ? nextFreeCode(base, branches.map((b) => b.code)) : ''

  function openForm() { setOpen((o) => !o); setPassword(suggestPassword()); setError('') }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fd = new FormData(form)
    const g = (k: string) => { const v = String(fd.get(k) ?? '').trim(); return v || null }
    start(async () => {
      const res = await createBranchAction({
        name: g('name') ?? '', city: g('city') ?? '', address: g('address') ?? '', state: g('state') ?? '', pincode: g('pincode') ?? '',
        phone: g('phone') ?? '', email: g('email') ?? '', certCode: certCode.trim() || null, adminName: g('adminName'), adminPassword: password,
      })
      if (!res.ok) return setError(res.error)
      setError(''); setOpen(false); setCity(''); setCertCode(''); form.reset()
      setResult({ ...res.data!, title: `Branch ${res.data!.code} created` })
      notify(`Branch created: ${res.data!.code}`)
    })
  }

  function resend(b: BranchOpt) {
    start(async () => {
      const res = await resendBranchLoginAction(b.id)
      if (!res.ok) return notify(res.error)
      setResult({ ...res.data!, title: `New login for ${b.code}` })
    })
  }

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Administration / Settings</p><h1>Branches</h1><p className="subheading">Each branch gets its code from the city, its own admin login, and the login details by e-mail.</p></div>
        <div className="heading-actions"><button className="button primary" onClick={openForm}><Plus size={17} /> Add branch</button></div>
      </div>

      {result && (
        <div className="panel" role="status" style={{ padding: 16, marginBottom: 16, borderColor: result.emailed ? '#bbf7d0' : '#fde68a', background: result.emailed ? '#f0fdf4' : '#fffbeb' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <strong style={{ fontSize: 13 }}>{result.title}</strong>
            <button className="icon-button" onClick={() => setResult(null)} aria-label="Dismiss"><X size={16} /></button>
          </div>
          {result.emailed ? (
            <p style={{ fontSize: 12, margin: '6px 0 0' }}>Login details (sign-in link, username and one-time password) were e-mailed to <strong>{result.email}</strong>.</p>
          ) : (
            <div style={{ fontSize: 12, marginTop: 6 }}>
              <p style={{ margin: 0 }}>The e-mail could not be sent{result.emailError ? ` (${result.emailError})` : ''}. Give these details to the branch yourself. They are shown only now:</p>
              <p style={{ margin: '8px 0 0' }}>Username: <code>{result.email}</code> · One-time password: <code>{result.password}</code></p>
            </div>
          )}
        </div>
      )}

      {open && (
        <form className="panel" style={{ padding: 18, marginBottom: 16 }} onSubmit={submit}>
          <p className="section-hint" style={{ margin: '0 0 12px' }}>All fields marked * are required. The branch code is set from the city and cannot be typed.</p>
          <div className="form-grid">
            <label>Branch name<span className="required-mark">*</span><input name="name" required placeholder="e.g. Techcadd Ludhiana Model Town" /></label>
            <label>City<span className="required-mark">*</span><input name="city" required value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Ludhiana" /></label>
            <label>Branch code (automatic)<input value={preview} readOnly placeholder="Set from the city" aria-label="Branch code (automatic)" /></label>
            <label>Certificate code<input value={certCode} onChange={(e) => setCertCode(e.target.value.toUpperCase())} maxLength={10} placeholder={preview || 'Same as branch code'} aria-label="Certificate code" /></label>
            <label>State<span className="required-mark">*</span><input name="state" required list="branch-states" defaultValue="Punjab" /></label>
            <datalist id="branch-states">{STATES.map((s) => <option key={s} value={s} />)}</datalist>
            <label>PIN code<span className="required-mark">*</span><input name="pincode" required inputMode="numeric" maxLength={6} pattern="[1-9][0-9]{5}" placeholder="141001" /></label>
            <label>Phone<span className="required-mark">*</span><input name="phone" type="tel" required placeholder="10-digit mobile" /></label>
            <label>Branch e-mail<span className="required-mark">*</span><input name="email" type="email" required placeholder="ludhiana@techcadd.com" /></label>
          </div>
          <label className="full-label">Full address<span className="required-mark">*</span><textarea name="address" required placeholder="Building, street, area" /></label>
          <p className="section-hint" style={{ margin: '14px 0 8px' }}>Branch admin login: created for the branch e-mail and sent to it. They must change the password at first sign-in.</p>
          <div className="form-grid">
            <label>Admin name<input name="adminName" placeholder="Defaults to “<branch name> Admin”" /></label>
            <label>Admin password (auto, you can change it)
              <span style={{ display: 'flex', gap: 6 }}>
                <input value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} aria-label="Admin password" style={{ flex: 1 }} />
                <button type="button" className="filter-button" onClick={() => setPassword(suggestPassword())} aria-label="Generate a new password"><RefreshCw size={14} /></button>
              </span>
            </label>
          </div>
          {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
          <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setOpen(false)}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving & sending…' : 'Create branch & send login'}</button></div>
        </form>
      )}

      <div className="panel table-panel">
        <div className="table-scroll">
          <table>
            <thead><tr><th>Code</th><th>Name</th><th>Location</th><th>Contact</th><th>Cert. code</th><th /></tr></thead>
            <tbody>
              {branches.map((b) => (
                <tr key={b.id}>
                  <td><strong className="id-text">{b.code}</strong></td>
                  <td>{b.name}</td>
                  <td style={{ whiteSpace: 'normal', maxWidth: 260 }}>{[b.address, b.city, b.state, b.pincode].filter(Boolean).join(', ') || '—'}</td>
                  <td>{b.phone ?? '—'}<br /><span style={{ color: '#8b98aa' }}>{b.email ?? 'no e-mail'}</span></td>
                  <td>{b.certCode ?? b.code}</td>
                  <td>{b.email && <button className="filter-button" disabled={pending} onClick={() => resend(b)} title="New one-time password, e-mailed to the branch">Resend login</button>}</td>
                </tr>
              ))}
              {!branches.length && <tr><td colSpan={6} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>No branches yet — add your first one.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
