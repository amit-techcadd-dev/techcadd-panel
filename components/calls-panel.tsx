'use client'

import { useState, useTransition } from 'react'
import { Plus } from 'lucide-react'
import { logCallAction, promoteCallAction, queryCallsAction } from '@/app/actions'
import { Pager } from '@/components/pager'
import { usePagedList } from '@/components/use-paged-list'
import type { Summaries } from '@/modules/reports/service'
import { Err, Modal } from '@/components/modal'
import type { Catalogs } from '@/modules/catalog/service'

export type CallRow = {
  id: string; calledAt: string; status: string | null; remarks: string | null; followUpDate: string | null; proposedFee: number | null
  enquiryId: string | null; departmentId: string | null; name: string | null; phone: string | null
  department: string | null; course: string | null; receivedBy: string | null
}

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const g = (fd: FormData, k: string) => { const v = fd.get(k); return typeof v === 'string' && v.trim() ? v.trim() : null }

export function CallsPanel({ rows, total, summary, catalogs, canCreate, canPromote, needsBranch, notify }: {
  rows: CallRow[]; total: number; summary: Summaries['calls']; catalogs: Catalogs; canCreate: boolean; canPromote: boolean; needsBranch: boolean; notify: (m: string) => void
}) {
  const list = usePagedList({ rows, total }, queryCallsAction)
  const [adding, setAdding] = useState(false)
  const [promoting, setPromoting] = useState<CallRow | null>(null)
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Overview / Random call</p><h1>Random calls</h1><p className="subheading">Log every call; turn the interested ones into enquiries in one click.</p></div>
        <div className="heading-actions">{canCreate && <button className="button primary" disabled={needsBranch} onClick={() => setAdding(true)}><Plus size={17} /> Log call</button>}</div>
      </div>
      {needsBranch && <div className="panel" style={{ padding: 14, marginBottom: 14 }}>Pick a branch in the sidebar before logging calls.</div>}
      <div className="table-summary">
        <div><strong>{summary.total.toLocaleString('en-IN')}</strong><span>Calls logged</span></div>
        <div><strong className="text-green">{summary.converted}</strong><span>Became enquiries</span></div>
        <div><strong className="text-amber">{summary.total - summary.converted}</strong><span>Not yet converted</span></div>
      </div>
      <div className="panel table-panel">
        <div className="table-toolbar"><div className="table-search"><input value={list.q} onChange={(e) => list.setQ(e.target.value)} placeholder="Search calls by name or phone…" /></div></div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Date</th><th>Caller</th><th>Interested in</th><th>Status</th><th>Follow-up</th><th>Taken by</th><th /></tr></thead>
            <tbody>
              {list.rows.map((r) => (
                <tr key={r.id}>
                  <td>{fmt(r.calledAt)}</td>
                  <td><div><strong>{r.name}</strong><span style={{ display: 'block' }}>{r.phone}</span></div></td>
                  <td>{r.course ?? r.department ?? '—'}{r.proposedFee ? <small>₹{(r.proposedFee / 100).toLocaleString('en-IN')} proposed</small> : null}</td>
                  <td>{r.status ?? '—'}{r.remarks ? <small>{r.remarks}</small> : null}</td>
                  <td>{fmt(r.followUpDate)}</td>
                  <td>{r.receivedBy ?? '—'}</td>
                  <td>{r.enquiryId ? <span className="status-badge status-green"><span className="status-dot" />Enquiry</span> : canPromote && <button className="filter-button" onClick={() => setPromoting(r)}>Make enquiry</button>}</td>
                </tr>
              ))}
              {!list.rows.length && !list.loading && <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>No calls logged yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager page={list.page} pages={list.pages} total={list.total} shown={list.rows.length} loading={list.loading} setPage={list.setPage} noun="calls" />
      </div>
      {adding && <CallForm catalogs={catalogs} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); notify(m) }} />}
      {promoting && <PromoteForm row={promoting} catalogs={catalogs} onClose={() => setPromoting(null)} onDone={(m) => { setPromoting(null); notify(m) }} />}
    </section>
  )
}

function CallForm({ catalogs, onClose, onDone }: { catalogs: Catalogs; onClose: () => void; onDone: (m: string) => void }) {
  const [deptId, setDeptId] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const fee = g(fd, 'fee')
    start(async () => {
      const res = await logCallAction({
        person: { firstName: g(fd, 'firstName') ?? '', lastName: g(fd, 'lastName'), phone: g(fd, 'phone') ?? '', altPhone: g(fd, 'altPhone') },
        qualification: g(fd, 'qualification'), collegeName: g(fd, 'college'),
        departmentId: deptId || null, courseId: g(fd, 'courseId'), proposedFee: fee ? Math.round(Number(fee) * 100) : null,
        status: g(fd, 'status'), remarks: g(fd, 'remarks'), followUpDate: g(fd, 'followUp'),
      })
      if (!res.ok) return setError(res.error)
      onDone('Call logged')
    })
  }
  return (
    <Modal title="Log random call" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label>First name<span className="required-mark">*</span><input name="firstName" required /></label>
          <label>Last name<input name="lastName" placeholder="Optional" /></label>
          <label>Contact no.<span className="required-mark">*</span><input name="phone" type="tel" required /></label>
          <label>Alternate no.<input name="altPhone" type="tel" placeholder="Optional" /></label>
          <label>Qualification<input name="qualification" /></label>
          <label>College / school name<input name="college" placeholder="Optional" /></label>
          <label>Department<select value={deptId} onChange={(e) => setDeptId(e.target.value)}><option value="">—</option>{catalogs.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
          <label>Course<select name="courseId" defaultValue=""><option value="">—</option>{catalogs.courses.filter((c) => !deptId || c.departmentId === deptId).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
          <label>Proposed fee (₹)<input name="fee" type="number" min="0" /></label>
          <label>Status<input name="status" placeholder="e.g. Interested, call back" /></label>
          <label>Follow-up date<input name="followUp" type="date" /></label>
        </div>
        <label className="full-label">Remarks<textarea name="remarks" /></label>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save call'}</button></div>
      </form>
    </Modal>
  )
}

function PromoteForm({ row, catalogs, onClose, onDone }: { row: CallRow; catalogs: Catalogs; onClose: () => void; onDone: (m: string) => void }) {
  const [deptId, setDeptId] = useState(row.departmentId ?? '')
  const [modeId, setModeId] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  function submit(e: React.FormEvent) {
    e.preventDefault()
    start(async () => {
      const res = await promoteCallAction(row.id, deptId || null, modeId || null)
      if (!res.ok) return setError(res.error)
      onDone(`Enquiry ${res.data} created`)
    })
  }
  return (
    <Modal title={`Make enquiry — ${row.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label>Department<span className="required-mark">*</span><select value={deptId} onChange={(e) => setDeptId(e.target.value)} required><option value="" disabled>Select department</option>{catalogs.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
          <label>Mode of classes<select value={modeId} onChange={(e) => setModeId(e.target.value)}><option value="">—</option>{catalogs.classModes.map((m) => <option key={m.id} value={m.id}>{m.value}</option>)}</select></label>
        </div>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Creating…' : 'Create enquiry'}</button></div>
      </form>
    </Modal>
  )
}
