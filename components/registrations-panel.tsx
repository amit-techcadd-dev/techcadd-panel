'use client'

import { useMemo, useState, useTransition } from 'react'
import { Plus, Search, X } from 'lucide-react'
import { createRegistrationAction, transitionRegistrationAction } from '@/app/actions'
import { REG_STATUS_LABEL, REG_TRANSITIONS, type RegistrationStatus } from '@/modules/registrations/status'
import type { Catalogs } from '@/modules/catalog/service'
import type { EnquiryRow } from '@/components/enquiries-panel'

export type RegistrationRow = {
  id: string
  enquiryId: string | null
  regNo: string
  status: RegistrationStatus
  kind: 'new' | 'upgrade'
  enrollmentDate: string
  totalFee: number // paise
  name: string
  phone: string
  department: string
  course: string | null
  mode: string | null
}

const STYLE: Record<RegistrationStatus, string> = { active: 'status-green', on_hold: 'status-amber', discontinued: 'status-red', completed: 'status-blue' }
const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')
const fmt = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const val = (fd: FormData, k: string) => { const v = fd.get(k); return typeof v === 'string' && v.trim() !== '' ? v.trim() : null }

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

export function RegistrationsPanel({
  rows, total, enquiries, catalogs, canCreate, canUpdate, canReactivate, needsBranch, mode, notify,
}: {
  rows: RegistrationRow[]
  total: number
  enquiries: EnquiryRow[]
  catalogs: Catalogs
  canCreate: boolean
  canUpdate: boolean
  canReactivate: boolean
  needsBranch: boolean
  mode: 'list' | 'update'
  notify: (m: string) => void
}) {
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<RegistrationRow | null>(null)
  const registered = useMemo(() => new Set(rows.map((r) => r.enquiryId).filter(Boolean)), [rows])
  const convertible = enquiries.filter((e) => e.status !== 'dead' && !registered.has(e.id))
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? rows.filter((r) => `${r.name} ${r.phone} ${r.regNo}`.toLowerCase().includes(s)) : rows
  }, [rows, q])

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Admissions / {mode === 'update' ? 'Registration update' : 'Registration'}</p>
          <h1>{mode === 'update' ? 'Registration update' : 'Registrations'}</h1>
          <p className="subheading">{mode === 'update' ? 'Search by registration ID, then set Active, On Hold or Discontinue.' : 'Enrol students from enquiries or directly.'}</p>
        </div>
        <div className="heading-actions">
          {canCreate && <button className="button primary" disabled={needsBranch} title={needsBranch ? 'Choose a branch first' : ''} onClick={() => setAdding(true)}><Plus size={17} /> New registration</button>}
        </div>
      </div>
      {needsBranch && <div className="panel" style={{ padding: 14, marginBottom: 14 }}>Pick a branch in the sidebar before registering students.</div>}
      <div className="table-summary">
        <div><strong>{total}</strong><span>Total registrations</span></div>
        <div><strong className="text-green">{rows.filter((r) => r.status === 'active').length}</strong><span>Active</span></div>
        <div><strong className="text-amber">{rows.filter((r) => r.status === 'on_hold').length}</strong><span>On hold</span></div>
        <div><strong className="text-blue">{convertible.length}</strong><span>Enquiries to convert</span></div>
      </div>
      <div className="panel table-panel">
        <div className="table-toolbar"><div className="table-search"><Search size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={mode === 'update' ? 'Search by registration ID…' : 'Search registrations…'} autoFocus={mode === 'update'} /></div></div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Registration ID</th><th>Student</th><th>Course</th><th>Mode</th><th>Total fee</th><th>Enrolled</th><th>Status</th><th /></tr></thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id}>
                  <td><strong className="id-text">{r.regNo}</strong>{r.kind === 'upgrade' && <small>Upgrade</small>}</td>
                  <td><div><strong>{r.name}</strong><span style={{ display: 'block' }}>{r.phone}</span></div></td>
                  <td>{r.course ?? r.department}</td>
                  <td>{r.mode ?? '—'}</td>
                  <td>{inr(r.totalFee)}</td>
                  <td>{fmt(r.enrollmentDate)}</td>
                  <td><span className={`status-badge ${STYLE[r.status]}`}><span className="status-dot" />{REG_STATUS_LABEL[r.status]}</span></td>
                  <td>{canUpdate && REG_TRANSITIONS[r.status].length > 0 && (r.status !== 'discontinued' || canReactivate) && <button className="filter-button" onClick={() => setEditing(r)}>Update</button>}</td>
                </tr>
              ))}
              {!filtered.length && <tr><td colSpan={8} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{rows.length ? 'No matches.' : 'No registrations yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="pagination"><span>Showing <strong>{filtered.length}</strong> of <strong>{total}</strong> registrations</span></div>
      </div>
      {adding && <RegistrationForm convertible={convertible} rows={rows} catalogs={catalogs} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); notify(m) }} />}
      {editing && <StatusForm row={editing} onClose={() => setEditing(null)} onDone={(m) => { setEditing(null); notify(m) }} />}
    </section>
  )
}

function RegistrationForm({ convertible, rows, catalogs, onClose, onDone }: { convertible: EnquiryRow[]; rows: RegistrationRow[]; catalogs: Catalogs; onClose: () => void; onDone: (m: string) => void }) {
  const [enquiryId, setEnquiryId] = useState('')
  const [kind, setKind] = useState<'new' | 'upgrade'>('new')
  const [deptId, setDeptId] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const enq = convertible.find((e) => e.id === enquiryId)
  const courses = catalogs.courses.filter((c) => !deptId || c.departmentId === deptId)
  const today = new Date().toISOString().slice(0, 10)

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const fee = val(fd, 'totalFee')
    start(async () => {
      const res = await createRegistrationAction({
        enquiryId: enquiryId || null,
        person: enquiryId ? undefined : { firstName: val(fd, 'firstName') ?? '', lastName: val(fd, 'lastName'), phone: val(fd, 'phone') ?? '' },
        profile: { fatherName: val(fd, 'fatherName'), dob: val(fd, 'dob'), altPhone: val(fd, 'altPhone'), guardianPhone: val(fd, 'guardianPhone'), email: val(fd, 'email'), address: val(fd, 'address') },
        departmentId: deptId || null, courseId: val(fd, 'courseId'), classModeId: val(fd, 'classModeId'),
        enrollmentDate: val(fd, 'enrollmentDate') ?? today,
        totalFee: fee ? Math.round(Number(fee) * 100) : null,
        kind, previousRegistrationId: kind === 'upgrade' ? val(fd, 'previous') : null,
      })
      if (!res.ok) return setError(res.error)
      onDone(`Registered as ${res.data}`)
    })
  }

  return (
    <Modal title="New registration" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label style={{ gridColumn: '1 / -1' }}>From enquiry
            <select value={enquiryId} onChange={(e) => setEnquiryId(e.target.value)}>
              <option value="">— none (direct registration) —</option>
              {convertible.map((e) => <option key={e.id} value={e.id}>{e.enquiryNo} · {e.name} · {e.phone} · {e.fee != null ? inr(e.fee) : 'no fee yet'}</option>)}
            </select>
          </label>
          {enq ? (
            <div style={{ gridColumn: '1 / -1', fontSize: 11, color: '#58677c' }}>Student, contact, course and fee are taken from <strong>{enq.enquiryNo}</strong>. Fill only what is new.</div>
          ) : (
            <>
              <label>First name<span className="required-mark">*</span><input name="firstName" required /></label>
              <label>Last name<input name="lastName" /></label>
              <label>Contact no.<span className="required-mark">*</span><input name="phone" type="tel" required /></label>
            </>
          )}
          <label>Enrollment date<input name="enrollmentDate" type="date" defaultValue={today} required /></label>
          <label>Father name<input name="fatherName" /></label>
          <label>Date of birth<input name="dob" type="date" /></label>
          <label>Alternate no.<input name="altPhone" type="tel" /></label>
          <label>Parent/guardian no.<input name="guardianPhone" type="tel" /></label>
          <label>Email ID<input name="email" type="email" /></label>
          <label>Department{!enq && <span className="required-mark">*</span>}
            <select value={deptId} onChange={(e) => setDeptId(e.target.value)} required={!enq}><option value="">{enq ? 'Same as enquiry' : 'Select department'}</option>{catalogs.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          </label>
          <label>Course<select name="courseId" defaultValue=""><option value="">{enq ? 'Same as enquiry' : courses.length ? '—' : 'No courses defined yet'}</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
          <label>Mode of classes<select name="classModeId" defaultValue=""><option value="">{enq ? 'Same as enquiry' : '—'}</option>{catalogs.classModes.map((m) => <option key={m.id} value={m.id}>{m.value}</option>)}</select></label>
          <label>Total fees (₹){(!enq || enq.fee == null) && <span className="required-mark">*</span>}<input name="totalFee" type="number" min="1" step="1" required={!enq || enq.fee == null} placeholder={enq ? (enq.fee != null ? `Same as enquiry (${inr(enq.fee)})` : 'This enquiry has no fee yet — enter it') : ''} /></label>
          <label>Registration type
            <select value={kind} onChange={(e) => setKind(e.target.value as 'new' | 'upgrade')}><option value="new">New registration</option><option value="upgrade">Upgrade</option></select>
          </label>
          {kind === 'upgrade' && <label>Upgrading from<span className="required-mark">*</span><select name="previous" required defaultValue=""><option value="" disabled>Select previous registration</option>{rows.map((r) => <option key={r.id} value={r.id}>{r.regNo} · {r.name}</option>)}</select></label>}
        </div>
        <label className="full-label">Contact address<textarea name="address" /></label>
        {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Register student'}</button></div>
      </form>
    </Modal>
  )
}

function StatusForm({ row, onClose, onDone }: { row: RegistrationRow; onClose: () => void; onDone: (m: string) => void }) {
  const options = REG_TRANSITIONS[row.status].filter((s): s is 'active' | 'on_hold' | 'discontinued' => s !== 'completed')
  const [to, setTo] = useState(options[0])
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const note = val(new FormData(e.currentTarget), 'note')
    start(async () => {
      const res = await transitionRegistrationAction({ registrationId: row.id, to, note })
      if (!res.ok) return setError(res.error)
      onDone(`${row.regNo} → ${REG_STATUS_LABEL[to]}`)
    })
  }
  return (
    <Modal title={`Update ${row.regNo}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 14px' }}>{row.name} · now <strong>{REG_STATUS_LABEL[row.status]}</strong></p>
      <form onSubmit={submit}>
        <div className="form-grid"><label>Status update<select value={to} onChange={(e) => setTo(e.target.value as typeof to)}>{options.map((s) => <option key={s} value={s}>{REG_STATUS_LABEL[s]}</option>)}</select></label></div>
        <label className="full-label">Reason / note{to !== 'active' && <span className="required-mark">*</span>}<textarea name="note" required={to !== 'active'} /></label>
        {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Update status'}</button></div>
      </form>
    </Modal>
  )
}
