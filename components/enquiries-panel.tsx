'use client'

import { useState, useTransition } from 'react'
import { Plus, Search, X } from 'lucide-react'
import { createEnquiryAction, queryEnquiriesAction, queryMyLeadsAction, transitionEnquiryAction } from '@/app/actions'
import { Pager } from '@/components/pager'
import { usePagedList } from '@/components/use-paged-list'
import type { Summaries } from '@/modules/reports/service'
import { STATUS_LABEL, TRANSITIONS, type EnquiryStatus } from '@/modules/enquiries/status'
import type { Catalogs } from '@/modules/catalog/service'

export type EnquiryRow = {
  id: string
  enquiryNo: string
  status: EnquiryStatus
  createdAt: string
  nextFollowUp: string | null
  name: string
  phone: string
  course: string | null
  department: string | null
  source: string | null
  staff: string | null
  fee: number | null // paise: agreed fee, else the proposed fee
}

const STATUS_STYLE: Record<EnquiryStatus, string> = {
  new: 'status-blue', contacted: 'status-slate', follow_up: 'status-amber', demo: 'status-violet',
  joined: 'status-green', not_joined: 'status-red', dead: 'status-slate',
}

function Badge({ status }: { status: EnquiryStatus }) {
  return <span className={`status-badge ${STATUS_STYLE[status]}`}><span className="status-dot" />{STATUS_LABEL[status]}</span>
}

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const val = (fd: FormData, k: string) => {
  const v = fd.get(k)
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
}

export function EnquiriesPanel({
  rows, total, summary, catalogs, canCreate, canUpdate, needsBranch, mode, notify,
}: {
  rows: EnquiryRow[]
  total: number
  summary: Summaries['enquiries']
  catalogs: Catalogs
  canCreate: boolean
  canUpdate: boolean
  needsBranch: boolean
  mode: 'list' | 'update' | 'mine'
  notify: (m: string) => void
}) {
  const list = usePagedList({ rows, total }, mode === 'mine' ? queryMyLeadsAction : queryEnquiriesAction)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<EnquiryRow | null>(null)

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Admissions / {mode === 'update' ? 'Enquiry update' : mode === 'mine' ? 'My leads' : 'Lead management'}</p>
          <h1>{mode === 'update' ? 'Enquiry update' : mode === 'mine' ? 'My leads' : 'Enquiries'}</h1>
          <p className="subheading">{mode === 'update' ? 'Search by phone number, then update the status.' : mode === 'mine' ? 'Leads assigned to you (any branch). Call, then record the outcome.' : 'Track, manage and convert your student enquiries.'}</p>
        </div>
        <div className="heading-actions">
          {canCreate && (
            <button className="button primary" disabled={needsBranch} title={needsBranch ? 'Choose a branch first' : ''} onClick={() => setAdding(true)}>
              <Plus size={17} /> Add enquiry
            </button>
          )}
        </div>
      </div>

      {needsBranch && <div className="panel" style={{ padding: 14, marginBottom: 14 }}>Pick a branch in the sidebar (or create one under Settings) before adding enquiries.</div>}

      <div className="table-summary">
        <div><strong>{summary.total.toLocaleString('en-IN')}</strong><span>Total enquiries</span></div>
        <div><strong className="text-blue">{summary.new}</strong><span>New</span></div>
        <div><strong className="text-amber">{summary.followUp}</strong><span>Follow-ups</span></div>
        <div><strong className="text-green">{summary.joined}</strong><span>Joined</span></div>
      </div>

      <div className="panel table-panel">
        <div className="table-toolbar">
          <div className="table-search">
            <Search size={16} />
            <input value={list.q} onChange={(e) => list.setQ(e.target.value)} placeholder={mode === 'update' ? 'Search by phone no.…' : 'Search enquiries…'} autoFocus={mode === 'update'} />
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr><th>Enquiry no.</th><th>Student</th><th>Course</th><th>Source</th><th>Assigned</th><th>Status</th><th>Next follow-up</th><th /></tr>
            </thead>
            <tbody>
              {list.rows.map((r) => (
                <tr key={r.id}>
                  <td><strong className="id-text">{r.enquiryNo}</strong><small>{fmtDate(r.createdAt)}</small></td>
                  <td><div><strong>{r.name}</strong><span style={{ display: 'block' }}>{r.phone}</span></div></td>
                  <td>{r.course ?? r.department ?? '—'}</td>
                  <td>{r.source ?? '—'}</td>
                  <td>{r.staff ?? '—'}</td>
                  <td><Badge status={r.status} /></td>
                  <td>{fmtDate(r.nextFollowUp)}</td>
                  <td>
                    {canUpdate && TRANSITIONS[r.status].length > 0 && (
                      <button className="filter-button" onClick={() => setEditing(r)}>Update</button>
                    )}
                  </td>
                </tr>
              ))}
              {!list.rows.length && !list.loading && <tr><td colSpan={8} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{list.q ? 'No matches.' : 'No enquiries yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager page={list.page} pages={list.pages} total={list.total} shown={list.rows.length} loading={list.loading} setPage={list.setPage} noun="enquiries" />
      </div>

      {adding && <EnquiryForm catalogs={catalogs} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); notify(m) }} />}
      {editing && <TransitionForm row={editing} catalogs={catalogs} onClose={() => setEditing(null)} onDone={(m) => { setEditing(null); notify(m) }} />}
    </section>
  )
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.currentTarget === e.target && onClose()}>
      <div className="modal-card step-modal">
        <div className="modal-head"><div><h2>{title}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        {children}
      </div>
    </div>
  )
}

function EnquiryForm({ catalogs, onClose, onDone }: { catalogs: Catalogs; onClose: () => void; onDone: (m: string) => void }) {
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const [deptId, setDeptId] = useState('')
  const [occId, setOccId] = useState('')
  const occName = catalogs.occupationTypes.find((o) => o.id === occId)?.value
  const courses = catalogs.courses.filter((c) => !deptId || c.departmentId === deptId)

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const fee = val(fd, 'proposedFee')
    start(async () => {
      const res = await createEnquiryAction({
        person: { firstName: val(fd, 'firstName') ?? '', lastName: val(fd, 'lastName'), phone: val(fd, 'phone') ?? '', altPhone: val(fd, 'altPhone') },
        occupation: occId
          ? { typeId: occId, schoolOrCollege: val(fd, 'school'), qualification: val(fd, 'qualification'), semester: val(fd, 'semester'), jobRole: val(fd, 'jobRole'), company: val(fd, 'company'), skills: val(fd, 'skills'), country: val(fd, 'country') }
          : undefined,
        sourceId: val(fd, 'sourceId'), departmentId: deptId || null, courseId: val(fd, 'courseId'), classModeId: val(fd, 'classModeId'),
        proposedFee: fee ? Math.round(Number(fee) * 100) : null,
        followUpDate: val(fd, 'followUpDate'), expectedJoinDate: val(fd, 'expectedJoin'), remarks: val(fd, 'remarks'),
      })
      if (!res.ok) return setError(res.error)
      onDone(`Enquiry ${res.data?.enquiryNo} saved${res.data?.existingPerson ? ' (existing student matched by phone)' : ''}`)
    })
  }

  const sel = (name: string, label: string, opts: { id: string; value: string }[], req = false) => (
    <label>{label}{req && <span className="required-mark">*</span>}
      <select name={name} required={req} defaultValue=""><option value="" disabled={req}>{req ? `Select ${label.toLowerCase()}` : '—'}</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.value}</option>)}</select>
    </label>
  )

  return (
    <Modal title="Add enquiry" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label>First name<span className="required-mark">*</span><input name="firstName" required /></label>
          <label>Last name<input name="lastName" placeholder="Optional" /></label>
          <label>Contact no.<span className="required-mark">*</span><input name="phone" type="tel" required placeholder="10-digit mobile" /></label>
          <label>Alternate no.<input name="altPhone" type="tel" placeholder="Optional" /></label>
          <label>Current status<span className="required-mark">*</span>
            <select value={occId} onChange={(e) => setOccId(e.target.value)} required><option value="" disabled>Select current status</option>{catalogs.occupationTypes.map((o) => <option key={o.id} value={o.id}>{o.value}</option>)}</select>
          </label>
          {occName === 'Student' && <><label>School/college name<input name="school" /></label><label>Qualification<input name="qualification" /></label><label>Semester<input name="semester" placeholder="Optional" /></label></>}
          {occName === 'Working' && <><label>Job role<input name="jobRole" /></label><label>Qualification<input name="qualification" /></label><label>Company name<input name="company" /></label></>}
          {occName === 'Unemployed' && <><label>Skills<input name="skills" /></label><label>Qualification<input name="qualification" /></label></>}
          {occName === 'Abroad' && <><label>Country<input name="country" /></label><label>Qualification<input name="qualification" /></label><label>School/college name<input name="school" /></label></>}
          {sel('classModeId', 'Mode of classes', catalogs.classModes, true)}
          {sel('sourceId', 'Source of enquiry', catalogs.sources, true)}
          <label>Department<span className="required-mark">*</span>
            <select value={deptId} onChange={(e) => setDeptId(e.target.value)} required><option value="" disabled>Select department</option>{catalogs.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          </label>
          <label>Course<select name="courseId" defaultValue=""><option value="">{courses.length ? '—' : 'No courses defined yet'}</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
          <label>Proposed fee (₹)<input name="proposedFee" type="number" min="0" step="1" /></label>
          <label>Follow-up date<input name="followUpDate" type="date" /></label>
          <label>Expected to join<input name="expectedJoin" type="date" /></label>
        </div>
        <label className="full-label">Remarks<textarea name="remarks" /></label>
        {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
          <button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save enquiry'}</button>
        </div>
      </form>
    </Modal>
  )
}

function TransitionForm({ row, catalogs, onClose, onDone }: { row: EnquiryRow; catalogs: Catalogs; onClose: () => void; onDone: (m: string) => void }) {
  const options = TRANSITIONS[row.status]
  const [to, setTo] = useState<EnquiryStatus>(options[0])
  const [error, setError] = useState('')
  const [pending, start] = useTransition()

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    start(async () => {
      const res = await transitionEnquiryAction({
        enquiryId: row.id, to: to as Exclude<EnquiryStatus, 'new'>,
        followUpDate: val(fd, 'followUpDate'), notJoinedReasonId: val(fd, 'reason'), note: val(fd, 'note'),
      })
      if (!res.ok) return setError(res.error)
      onDone(`${row.enquiryNo} → ${STATUS_LABEL[to]}`)
    })
  }

  return (
    <Modal title={`Update ${row.enquiryNo}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 14px' }}>{row.name} · {row.phone} · now <strong>{STATUS_LABEL[row.status]}</strong></p>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label>New status<span className="required-mark">*</span>
            <select value={to} onChange={(e) => setTo(e.target.value as EnquiryStatus)}>{options.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
          </label>
          {(to === 'follow_up' || to === 'demo') && <label>{to === 'demo' ? 'Demo date' : 'Follow-up date'}{to === 'follow_up' && <span className="required-mark">*</span>}<input name="followUpDate" type="date" required={to === 'follow_up'} /></label>}
          {to === 'not_joined' && <label>Reason<span className="required-mark">*</span><select name="reason" required defaultValue=""><option value="" disabled>Select reason</option>{catalogs.notJoinedReasons.map((r) => <option key={r.id} value={r.id}>{r.value}</option>)}</select></label>}
        </div>
        <label className="full-label">Note<textarea name="note" placeholder="What was discussed?" /></label>
        {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
          <button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Update status'}</button>
        </div>
      </form>
    </Modal>
  )
}
