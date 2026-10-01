'use client'

import { useState, useTransition } from 'react'
import { Plus } from 'lucide-react'
import { createBranchAction } from '@/app/actions'
import { codeForCity, nextFreeCode } from '@/lib/branch-code'

export type BranchOpt = { id: string; code: string; name: string; city: string | null; address: string | null; phone: string | null }

export function BranchAdmin({ branches, notify }: { branches: BranchOpt[]; notify: (m: string) => void }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const [city, setCity] = useState('')
  const base = codeForCity(city)
  const preview = base ? nextFreeCode(base, branches.map((b) => b.code)) : ''

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fd = new FormData(form)
    const g = (k: string) => { const v = String(fd.get(k) ?? '').trim(); return v || null }
    start(async () => {
      const res = await createBranchAction({ city: g('city') ?? '', name: g('name'), address: g('address'), phone: g('phone') })
      if (!res.ok) return setError(res.error)
      setError(''); setOpen(false); setCity(''); form.reset(); notify(`Branch created: ${res.data}`)
    })
  }

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Administration / Settings</p><h1>Branches</h1><p className="subheading">Pick the city: the branch code is set from it and prefixes every enquiry, registration, receipt and certificate number.</p></div>
        <div className="heading-actions"><button className="button primary" onClick={() => setOpen((o) => !o)}><Plus size={17} /> Add branch</button></div>
      </div>
      {open && (
        <form className="panel" style={{ padding: 18, marginBottom: 16 }} onSubmit={submit}>
          <div className="form-grid">
            <label>City<span className="required-mark">*</span><input name="city" required value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Ludhiana" /></label>
            <label>Branch code (automatic)<input value={preview} readOnly placeholder="Set from the city" aria-label="Branch code (automatic)" /></label>
            <label>Branch name<input name="name" placeholder={city.trim() ? `Techcadd ${city.trim()}` : 'Optional'} /></label>
            <label>Phone<input name="phone" type="tel" placeholder="Optional" /></label>
          </div>
          <label className="full-label">Address<textarea name="address" /></label>
          {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
          <div className="modal-actions"><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Create branch'}</button></div>
        </form>
      )}
      <div className="panel table-panel">
        <div className="table-scroll">
          <table>
            <thead><tr><th>Code</th><th>Name</th><th>City</th><th>Phone</th><th>Address</th></tr></thead>
            <tbody>
              {branches.map((b) => <tr key={b.id}><td><strong className="id-text">{b.code}</strong></td><td>{b.name}</td><td>{b.city ?? '—'}</td><td>{b.phone ?? '—'}</td><td>{b.address ?? '—'}</td></tr>)}
              {!branches.length && <tr><td colSpan={5} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>No branches yet — add your first one.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
