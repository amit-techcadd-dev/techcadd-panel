'use client'

import { useState, useTransition } from 'react'
import { Plus } from 'lucide-react'
import { createBranchAction } from '@/app/actions'

export type BranchOpt = { id: string; code: string; name: string; gstin: string | null; address: string | null; phone: string | null }

export function BranchAdmin({ branches, notify }: { branches: BranchOpt[]; notify: (m: string) => void }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fd = new FormData(form)
    const g = (k: string) => { const v = String(fd.get(k) ?? '').trim(); return v || null }
    start(async () => {
      const res = await createBranchAction({ code: g('code') ?? '', name: g('name') ?? '', gstin: g('gstin'), address: g('address'), phone: g('phone') })
      if (!res.ok) return setError(res.error)
      setError(''); setOpen(false); form.reset(); notify('Branch created')
    })
  }

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Administration / Settings</p><h1>Branches</h1><p className="subheading">Every enquiry, registration and receipt number is prefixed with the branch code.</p></div>
        <div className="heading-actions"><button className="button primary" onClick={() => setOpen((o) => !o)}><Plus size={17} /> Add branch</button></div>
      </div>
      {open && (
        <form className="panel" style={{ padding: 18, marginBottom: 16 }} onSubmit={submit}>
          <div className="form-grid">
            <label>Branch code<span className="required-mark">*</span><input name="code" required maxLength={6} placeholder="e.g. LDH" /></label>
            <label>Branch name<span className="required-mark">*</span><input name="name" required /></label>
            <label>GSTIN<input name="gstin" placeholder="Optional" /></label>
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
            <thead><tr><th>Code</th><th>Name</th><th>GSTIN</th><th>Phone</th><th>Address</th></tr></thead>
            <tbody>
              {branches.map((b) => <tr key={b.id}><td><strong className="id-text">{b.code}</strong></td><td>{b.name}</td><td>{b.gstin ?? '—'}</td><td>{b.phone ?? '—'}</td><td>{b.address ?? '—'}</td></tr>)}
              {!branches.length && <tr><td colSpan={5} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>No branches yet — add your first one.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
