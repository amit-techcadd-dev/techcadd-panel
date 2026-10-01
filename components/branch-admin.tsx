'use client'
// Head office: create a branch, complete its setup (details, counselor, accountant), then activate it.
// Nobody of a branch can sign in before activation; activation e-mails everyone their login.
import { useEffect, useState, useTransition } from 'react'
import { ArrowLeft, CheckCircle2, Circle, Plus, X } from 'lucide-react'
import { activateBranchAction, branchSetupAction, createBranchAction, createUserAction, resendLoginAction, updateBranchAction, type MailedLogin } from '@/app/actions'
import { codeForCity, nextFreeCode } from '@/lib/branch-code'
import type { RoleOpt } from '@/components/users-panel'
import type { BranchSetup } from '@/modules/branches/service'

export type BranchOpt = {
  id: string; code: string; name: string; city: string | null; address: string | null; phone: string | null
  state: string | null; pincode: string | null; email: string | null; certCode: string | null; status: string; setupPct: number
}

const STATES = ['Punjab', 'Chandigarh', 'Haryana', 'Himachal Pradesh', 'Delhi', 'Jammu and Kashmir', 'Rajasthan', 'Uttar Pradesh', 'Uttarakhand']
const g = (fd: FormData, k: string) => { const v = String(fd.get(k) ?? '').trim(); return v || null }

function Progress({ pct, status }: { pct: number; status: string }) {
  if (status === 'active') return <span className="status-badge status-green"><span className="status-dot" />Active</span>
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }} aria-label={`Setup ${pct}% complete`}>
      <span style={{ width: 90, height: 6, background: '#e6e9f2', borderRadius: 4, overflow: 'hidden' }}><span style={{ display: 'block', width: `${pct}%`, height: '100%', background: pct === 100 ? '#16a34a' : '#f59e0b' }} /></span>
      <span style={{ fontSize: 10, color: '#b45309', fontWeight: 600 }}>Setting up · {pct}%</span>
    </span>
  )
}

export function BranchAdmin({ branches, roles, notify }: { branches: BranchOpt[]; roles: RoleOpt[]; notify: (m: string) => void }) {
  const [adding, setAdding] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const opened = branches.find((b) => b.id === openId)
  if (opened) return <BranchDetail branch={opened} roles={roles} notify={notify} onBack={() => setOpenId(null)} />
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Administration / Settings</p><h1>Branches</h1>
          <p className="subheading">Create a branch, then complete its setup: details, a counselor and an accountant. Its logins work only after you activate it.</p></div>
        <div className="heading-actions"><button className="button primary" onClick={() => setAdding((o) => !o)}><Plus size={17} /> Add branch</button></div>
      </div>
      {adding && <NewBranchForm branches={branches} onDone={(id, code) => { setAdding(false); notify(`Branch created: ${code}`); setOpenId(id) }} onCancel={() => setAdding(false)} />}
      <div className="panel table-panel">
        <div className="table-scroll">
          <table>
            <thead><tr><th>Code</th><th>Name</th><th>Location</th><th>Contact</th><th>Setup</th><th /></tr></thead>
            <tbody>
              {branches.map((b) => (
                <tr key={b.id}>
                  <td><strong className="id-text">{b.code}</strong></td>
                  <td>{b.name}</td>
                  <td style={{ whiteSpace: 'normal', maxWidth: 240 }}>{[b.address, b.city, b.state, b.pincode].filter(Boolean).join(', ') || '—'}</td>
                  <td>{b.phone ?? '—'}<br /><span style={{ color: '#8b98aa' }}>{b.email ?? 'no e-mail'}</span></td>
                  <td><Progress pct={b.setupPct} status={b.status} /></td>
                  <td><button className="filter-button" onClick={() => setOpenId(b.id)}>{b.status === 'active' ? 'View / edit' : 'Continue setup'}</button></td>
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

function DetailsFields({ b, cityLocked, preview, certCode, setCertCode }: { b?: BranchOpt; cityLocked?: boolean; preview?: string; certCode: string; setCertCode: (v: string) => void }) {
  return (
    <>
      <div className="form-grid">
        <label>Branch name<span className="required-mark">*</span><input name="name" required defaultValue={b?.name} placeholder="e.g. Techcadd Ludhiana Model Town" /></label>
        {cityLocked ? <label>City<input value={b?.city ?? ''} readOnly aria-label="City (fixed)" /></label> : null}
        <label>Certificate code<input value={certCode} onChange={(e) => setCertCode(e.target.value.toUpperCase())} maxLength={10} placeholder={preview || b?.code || 'Same as branch code'} aria-label="Certificate code" /></label>
        <label>State<span className="required-mark">*</span><input name="state" required list="branch-states" defaultValue={b?.state ?? 'Punjab'} /></label>
        <datalist id="branch-states">{STATES.map((s) => <option key={s} value={s} />)}</datalist>
        <label>PIN code<span className="required-mark">*</span><input name="pincode" required inputMode="numeric" maxLength={6} pattern="[1-9][0-9]{5}" defaultValue={b?.pincode ?? ''} placeholder="141001" /></label>
        <label>Phone<span className="required-mark">*</span><input name="phone" type="tel" required defaultValue={b?.phone ?? ''} placeholder="10-digit mobile" /></label>
        <label>Branch e-mail (branch admin login)<span className="required-mark">*</span><input name="email" type="email" required defaultValue={b?.email ?? ''} placeholder="ludhiana@techcadd.com" /></label>
      </div>
      <label className="full-label">Full address<span className="required-mark">*</span><textarea name="address" required defaultValue={b?.address ?? ''} placeholder="Building, street, area" /></label>
    </>
  )
}

function NewBranchForm({ branches, onDone, onCancel }: { branches: BranchOpt[]; onDone: (id: string, code: string) => void; onCancel: () => void }) {
  const [city, setCity] = useState('')
  const [certCode, setCertCode] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const base = codeForCity(city)
  const preview = base ? nextFreeCode(base, branches.map((b) => b.code)) : ''
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    start(async () => {
      const r = await createBranchAction({ name: g(fd, 'name') ?? '', city, address: g(fd, 'address') ?? '', state: g(fd, 'state') ?? '', pincode: g(fd, 'pincode') ?? '', phone: g(fd, 'phone') ?? '', email: g(fd, 'email') ?? '', certCode: certCode.trim() || null })
      if (!r.ok) return setError(r.error)
      onDone(r.data!.id, r.data!.code)
    })
  }
  return (
    <form className="panel" style={{ padding: 18, marginBottom: 16 }} onSubmit={submit}>
      <p className="section-hint" style={{ margin: '0 0 12px' }}>Step 1 of 3 · Branch details. The branch code is set from the city. A branch admin login is prepared for the branch e-mail and sent when the branch is activated.</p>
      <div className="form-grid" style={{ marginBottom: 12 }}>
        <label>City<span className="required-mark">*</span><input required value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Ludhiana" aria-label="City" /></label>
        <label>Branch code (automatic)<input value={preview} readOnly placeholder="Set from the city" aria-label="Branch code (automatic)" /></label>
      </div>
      <DetailsFields preview={preview} certCode={certCode} setCertCode={setCertCode} />
      {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onCancel}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Create branch & continue setup'}</button></div>
    </form>
  )
}

function BranchDetail({ branch, roles, notify, onBack }: { branch: BranchOpt; roles: RoleOpt[]; notify: (m: string) => void; onBack: () => void }) {
  const [setup, setSetup] = useState<BranchSetup | null>(null)
  const [certCode, setCertCode] = useState(branch.certCode ?? '')
  const [adding, setAdding] = useState<string[] | null>(null) // preset roles of the member being added
  const [mailed, setMailed] = useState<{ title: string; list: MailedLogin[] } | null>(null)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const load = async () => { const r = await branchSetupAction(branch.id); if (r.ok) setSetup(r.data!); else setError(r.error) }
  useEffect(() => { void load() }, [branch.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const label = (k: string) => roles.find((r) => r.key === k)?.name ?? k

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    start(async () => {
      const r = await updateBranchAction({ id: branch.id, name: g(fd, 'name') ?? '', address: g(fd, 'address') ?? '', state: g(fd, 'state') ?? '', pincode: g(fd, 'pincode') ?? '', phone: g(fd, 'phone') ?? '', email: g(fd, 'email') ?? '', certCode: certCode.trim() || null })
      if (!r.ok) return setError(r.error)
      setError(''); notify('Branch details saved'); await load()
    })
  }

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div>
          <button className="text-button" onClick={onBack} style={{ marginBottom: 8 }}><ArrowLeft size={14} /> All branches</button>
          <h1>{branch.name} <span style={{ color: '#8b98aa', fontSize: 16 }}>{branch.code}</span></h1>
          <p className="subheading">{setup ? <Progress pct={setup.pct} status={setup.status} /> : 'Loading…'}</p>
        </div>
        {setup && setup.status !== 'active' && (
          <div className="heading-actions">
            <button className="button primary" disabled={pending || !setup.ready} title={setup.ready ? 'Open the branch and e-mail the logins' : 'Complete all three steps first'}
              onClick={() => start(async () => {
                const r = await activateBranchAction(branch.id)
                if (!r.ok) return setError(r.error)
                setMailed({ title: `${branch.code} is active`, list: r.data! }); notify(`Branch ${branch.code} activated`); await load()
              })}>{pending ? 'Activating…' : 'Activate branch & send logins'}</button>
          </div>
        )}
      </div>

      {mailed && (
        <div className="panel" role="status" style={{ padding: 14, marginBottom: 14, background: '#f0fdf4', borderColor: '#bbf7d0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><strong style={{ fontSize: 13 }}>{mailed.title}</strong><button className="icon-button" onClick={() => setMailed(null)} aria-label="Dismiss"><X size={16} /></button></div>
          {mailed.list.length === 0 && <p style={{ fontSize: 12, margin: '6px 0 0' }}>Everyone has already signed in before; no logins needed sending.</p>}
          {mailed.list.map((m) => (
            <p key={m.email} style={{ fontSize: 12, margin: '6px 0 0' }}>{m.emailed ? `Login e-mailed to ${m.name} (${m.email}).` : <>Could not e-mail {m.name}{m.error ? ` (${m.error})` : ''}. Give them: username <code>{m.email}</code> · one-time password <code>{m.password}</code></>}</p>
          ))}
        </div>
      )}
      {error && <p role="alert" style={{ color: '#dc2626', fontSize: 12 }}>{error}</p>}

      {setup && (
        <div className="panel" style={{ marginBottom: 14 }}>
          <h2 style={{ fontSize: 13, margin: '0 0 10px' }}>Setup checklist</h2>
          {setup.steps.map((s, i) => (
            <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: i ? '1px solid #f0f2f5' : 0, fontSize: 12 }}>
              {s.done ? <CheckCircle2 size={18} color="#16a34a" /> : <Circle size={18} color="#cbd5e1" />}
              <span style={{ flex: 1 }}><strong>{i + 1}. {s.label}</strong>{s.people.length > 0 && <span style={{ color: '#58677c' }}> — {s.people.join(', ')}</span>}</span>
              {!s.done && s.key === 'counselor' && <button className="filter-button" onClick={() => setAdding(['counselor'])}>Add counselor</button>}
              {!s.done && s.key === 'accountant' && <button className="filter-button" onClick={() => setAdding(['accountant'])}>Add accountant</button>}
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 14, alignItems: 'start' }}>
        <form className="panel" onSubmit={save}>
          <h2 style={{ fontSize: 13, margin: '0 0 12px' }}>Branch details</h2>
          <DetailsFields b={branch} cityLocked certCode={certCode} setCertCode={setCertCode} />
          <div className="modal-actions"><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save details'}</button></div>
        </form>
        <div className="panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h2 style={{ fontSize: 13, margin: 0 }}>Branch team</h2>
            <button className="filter-button" onClick={() => setAdding([])}><Plus size={13} /> Add team member</button>
          </div>
          {setup?.team.length ? setup.team.map((m) => (
            <div key={m.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 0', borderTop: '1px solid #f0f2f5', fontSize: 11 }}>
              <span style={{ flex: 1 }}><strong>{m.name}</strong> <span style={{ color: '#8b98aa' }}>{m.email}{m.phone ? ` · ${m.phone}` : ''}</span><br />{m.roles.map(label).join(', ')}{!m.isActive && ' · deactivated'}</span>
              <span style={{ color: m.signedIn ? '#16a34a' : '#8b98aa' }}>{m.signedIn ? 'Signed in' : setup.status === 'active' ? 'Login sent' : 'Waiting for activation'}</span>
              {setup.status === 'active' && !m.signedIn && <button className="filter-button" disabled={pending} onClick={() => start(async () => { const r = await resendLoginAction(m.id); if (!r.ok) return setError(r.error); setMailed({ title: `Login sent again to ${m.name}`, list: r.data! }) })}>Resend login</button>}
            </div>
          )) : <p style={{ fontSize: 11, color: '#8b98aa' }}>Nobody yet.</p>}
          {adding && <MemberForm branchId={branch.id} roles={roles} preset={adding} onDone={async (msg) => { setAdding(null); notify(msg); await load() }} onCancel={() => setAdding(null)} />}
        </div>
      </div>
    </section>
  )
}

/** Team member for this branch: name, e-mail, phone and one or more roles. */
export function MemberForm({ branchId, roles, preset, onDone, onCancel }: { branchId: string; roles: RoleOpt[]; preset: string[]; onDone: (m: string) => void; onCancel: () => void }) {
  const [picked, setPicked] = useState<string[]>(preset)
  const [error, setError] = useState('')
  const [shown, setShown] = useState<{ email: string; password: string } | null>(null)
  const [pending, start] = useTransition()
  const staff = roles.filter((r) => r.grantable && r.kind === 'staff')
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    if (!picked.length) return setError('Tick at least one role')
    start(async () => {
      const r = await createUserAction({ name: g(fd, 'name') ?? '', email: g(fd, 'email') ?? '', phone: g(fd, 'phone'), roles: picked, branchId })
      if (!r.ok) return setError(r.error)
      const d = r.data!
      if (d.status === 'show') return setShown({ email: d.email, password: d.tempPassword! })
      onDone(d.status === 'emailed' ? `Added; login e-mailed to ${d.email}` : `Added; ${d.email} gets their login when the branch is activated`)
    })
  }
  if (shown) return (
    <div className="review-card" style={{ marginTop: 12, display: 'block' }}>
      <p style={{ fontSize: 11, margin: '0 0 6px' }}>The e-mail could not be sent. Give <strong>{shown.email}</strong> this one-time password (shown only now):</p>
      <code style={{ userSelect: 'all' }}>{shown.password}</code>
      <div className="modal-actions"><button className="button primary" onClick={() => onDone(`Added ${shown.email}`)}>Done</button></div>
    </div>
  )
  return (
    <form onSubmit={submit} style={{ marginTop: 12, borderTop: '1px solid #edf0f4', paddingTop: 12 }}>
      <div className="form-grid">
        <label>Full name<span className="required-mark">*</span><input name="name" required /></label>
        <label>E-mail (login)<span className="required-mark">*</span><input name="email" type="email" required autoComplete="off" /></label>
        <label>Phone<input name="phone" type="tel" placeholder="10-digit mobile" /></label>
      </div>
      <div style={{ marginTop: 10 }}>
        <span style={{ fontSize: 10, fontWeight: 600, color: '#58677c' }}>Roles (tick one or more; e.g. Counselor + Accountant + Trainer)<span className="required-mark">*</span></span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 6, marginTop: 6 }}>
          {staff.map((r) => (
            <label key={r.key} title={r.description ?? ''} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11 }}>
              <input type="checkbox" checked={picked.includes(r.key)} onChange={(e) => setPicked(e.target.checked ? [...picked, r.key] : picked.filter((k) => k !== r.key))} />{r.name}
            </label>
          ))}
        </div>
      </div>
      {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 8 }}>{error}</p>}
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onCancel}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Adding…' : 'Add member'}</button></div>
    </form>
  )
}
