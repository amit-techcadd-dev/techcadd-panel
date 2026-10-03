'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { ArrowLeft, Eye, Plus } from 'lucide-react'
import { addLeadCategoryAction, updateLeadCategoryAction } from '@/app/actions'
import { Interest } from '@/components/enquiries-panel'
import { Err, Modal } from '@/components/modal'
import type { LeadCategoryCount, LeadCategoryMember } from '@/modules/catalog/service'
import { STATUS_LABEL, type EnquiryStatus } from '@/modules/enquiries/status'

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const KIND: Record<LeadCategoryMember['kind'], [string, string]> = { call: ['Random call', 'status-blue'], lead: ['Lead', 'status-amber'], visited: ['Visited enquiry', 'status-green'] }

/** The lead categories with how many calls, leads and visited enquiries sit in each. Head office adds and switches them off. */
export function LeadCategoriesPanel({ categories, canEdit, notify }: { categories: LeadCategoryCount[]; canEdit: boolean; notify: (m: string) => void }) {
  const [adding, setAdding] = useState(false)
  const [pending, start] = useTransition()
  const total = categories.reduce((n, c) => n + c.total, 0)
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Overview / Lead categories</p><h1>Lead categories</h1><p className="subheading">Each random call, lead or visited enquiry sits in one category at a time. Open View to see everyone in a category.</p></div>
        <div className="heading-actions">{canEdit && <button className="button primary" onClick={() => setAdding(true)}><Plus size={17} /> Add category</button>}</div>
      </div>
      <div className="table-summary">
        <div><strong>{categories.filter((c) => c.isActive).length}</strong><span>Categories in use</span></div>
        <div><strong className="text-blue">{total.toLocaleString('en-IN')}</strong><span>Leads with a category</span></div>
      </div>
      <div className="panel table-panel">
        <div className="table-scroll">
          <table>
            <thead><tr><th>S.No.</th><th>Category</th><th>Random calls</th><th>Leads</th><th>Visited enquiries</th><th>Total</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {categories.map((c, i) => (
                <tr key={c.id}>
                  <td>{i + 1}</td>
                  <td><strong>{c.name}</strong></td>
                  <td>{c.calls}</td>
                  <td>{c.leads}</td>
                  <td>{c.visited}</td>
                  <td><strong className="id-text">{c.total}</strong></td>
                  <td><span className={`status-badge ${c.isActive ? 'status-green' : 'status-slate'}`}><span className="status-dot" />{c.isActive ? 'In use' : 'Switched off'}</span></td>
                  <td>
                    <div className="row-actions">
                      <Link className="filter-button" href={`/lead-categories/${c.id}`} prefetch={false} aria-label={`View leads in ${c.name}`}><Eye size={13} /> View</Link>
                      {canEdit && <button className="filter-button" disabled={pending} onClick={() => start(async () => { const res = await updateLeadCategoryAction({ id: c.id, isActive: !c.isActive }); notify(res.ok ? (c.isActive ? 'Category switched off' : 'Category switched on') : res.error) })}>{c.isActive ? 'Switch off' : 'Switch on'}</button>}
                    </div>
                  </td>
                </tr>
              ))}
              {!categories.length && <tr><td colSpan={8} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{canEdit ? 'No lead categories yet. Click Add category to make the first one.' : 'No lead categories yet. Head office adds them.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {adding && <AddCategory onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); notify(m) }} />}
    </section>
  )
}

function AddCategory({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  function submit(e: React.FormEvent) {
    e.preventDefault()
    start(async () => {
      const res = await addLeadCategoryAction(name)
      if (!res.ok) return setError(res.error)
      onDone(`Lead category "${name.trim()}" added`)
    })
  }
  return (
    <Modal title="Add lead category" onClose={onClose}>
      <form onSubmit={submit}>
        <p className="section-hint" style={{ margin: '-8px 0 14px' }}>Staff can then pick this category on random calls, leads and visited enquiries.</p>
        <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
          <label>Category name<span className="required-mark">*</span><input value={name} autoFocus required minLength={2} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hot lead" /></label>
        </div>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save category'}</button></div>
      </form>
    </Modal>
  )
}

/** Everyone in one category: random calls, leads and visited enquiries together. */
export function LeadCategoryView({ category, members }: { category: { id: string; name: string; isActive: boolean }; members: LeadCategoryMember[] }) {
  const [kind, setKind] = useState<'all' | LeadCategoryMember['kind']>('all')
  const count = (k: LeadCategoryMember['kind']) => members.filter((m) => m.kind === k).length
  const rows = kind === 'all' ? members : members.filter((m) => m.kind === kind)
  const tab = (k: typeof kind, label: string, n: number) => <button type="button" className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>{label} ({n})</button>
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Overview / Lead categories</p><h1>{category.name}</h1><p className="subheading">Every random call, lead and visited enquiry in this category{category.isActive ? '' : ' (the category is switched off)'}.</p></div>
        <div className="heading-actions"><Link className="button secondary" href="/lead-categories" prefetch={false}><ArrowLeft size={16} /> All categories</Link></div>
      </div>
      <div className="panel table-panel">
        <div style={{ padding: '16px 18px 4px' }}><div className="seg">{tab('all', 'All', members.length)}{tab('call', 'Random calls', count('call'))}{tab('lead', 'Leads', count('lead'))}{tab('visited', 'Visited enquiries', count('visited'))}</div></div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>S.No.</th><th>Type</th><th>Name</th><th>Interested in</th><th>Status</th><th>Interest</th><th>Next follow-up</th><th>Added on</th><th>Branch</th></tr></thead>
            <tbody>
              {rows.map((m, i) => (
                <tr key={`${m.kind}-${m.id}`}>
                  <td>{i + 1}</td>
                  <td><span className={`status-badge ${KIND[m.kind][1]}`}><span className="status-dot" />{KIND[m.kind][0]}</span>{m.ref && <small>{m.ref}</small>}</td>
                  <td><div><strong>{m.name ?? '—'}</strong><span style={{ display: 'block' }}>{m.phone ?? ''}</span></div></td>
                  <td>{m.course ?? '—'}</td>
                  <td>{m.kind === 'call' ? m.status ?? '—' : STATUS_LABEL[m.status as EnquiryStatus] ?? m.status ?? '—'}</td>
                  <td><Interest r={m} /></td>
                  <td>{fmt(m.nextFollowUp)}</td>
                  <td>{fmt(m.at)}</td>
                  <td>{m.branch ?? '—'}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={9} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>Nothing in this category yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
