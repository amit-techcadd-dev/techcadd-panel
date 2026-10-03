'use client'

import { AddButton } from '@/components/branch-gate'
import { useEffect, useRef, useState, useTransition } from 'react'
import { Plus, X } from 'lucide-react'
import { createRegistrationAction, deleteDocumentAction, findEnquiriesToRegisterAction, findStudentsAction, listDocumentsAction, queryRegistrationsAction, transitionRegistrationAction } from '@/app/actions'
import { DOC_KINDS, type DocumentRow } from '@/modules/documents/kinds'
import { ListToolbar, opts, SortTh } from '@/components/list-toolbar'
import { Pager } from '@/components/pager'
import { Picker } from '@/components/picker'
import { usePagedList } from '@/components/use-paged-list'
import type { Summaries } from '@/modules/reports/service'
import { REG_STATUS_LABEL, REG_TRANSITIONS, type RegistrationStatus } from '@/modules/registrations/status'
import type { Catalogs } from '@/modules/catalog/service'
import type { EnquiryRow } from '@/components/enquiries-panel'
import { DateInput } from '@/components/date-input'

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
  rows, total, summary, catalogs, canCreate, canUpdate, canReactivate, needsBranch, mode, notify,
}: {
  rows: RegistrationRow[]
  total: number
  summary: Summaries['registrations']
  catalogs: Catalogs
  canCreate: boolean
  canUpdate: boolean
  canReactivate: boolean
  needsBranch: boolean
  mode: 'list' | 'update'
  notify: (m: string) => void
}) {
  const list = usePagedList({ rows, total }, queryRegistrationsAction)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<RegistrationRow | null>(null)
  const [docsFor, setDocsFor] = useState<RegistrationRow | null>(null)
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Admissions / {mode === 'update' ? 'Registration update' : 'Registration'}</p>
          <h1>{mode === 'update' ? 'Registration update' : 'Registrations'}</h1>
          <p className="subheading">{mode === 'update' ? 'Search by registration ID, then set Active, On Hold or Discontinue.' : 'Enrol students from enquiries or directly.'}</p>
        </div>
        <div className="heading-actions">
          {canCreate && <AddButton needsBranch={needsBranch} branches={catalogs.branches} onGo={() => setAdding(true)}><Plus size={17} /> New registration</AddButton>}
        </div>
      </div>
      <div className="table-summary">
        <div><strong>{summary.total.toLocaleString('en-IN')}</strong><span>Total registrations</span></div>
        <div><strong className="text-green">{summary.active}</strong><span>Active</span></div>
        <div><strong className="text-amber">{summary.onHold}</strong><span>On hold</span></div>
        <div><strong className="text-blue">{summary.toConvert}</strong><span>Enquiries to convert</span></div>
      </div>
      <div className="panel table-panel">
        <ListToolbar list={list} placeholder={mode === 'update' ? 'Search by registration ID…' : 'Search name, phone or registration ID…'} autoFocus={mode === 'update'} dateLabel="Enrolled"
          filters={[
            { key: 'status', label: 'Status', options: (Object.keys(REG_STATUS_LABEL) as RegistrationStatus[]).map((k) => ({ value: k, label: REG_STATUS_LABEL[k] })) },
            { key: 'dept', label: 'Department', options: opts(catalogs.departments, (d) => d.id, (d) => d.name) },
            { key: 'course', label: 'Course', options: opts(catalogs.courses.filter((c) => !list.filter('dept') || c.departmentId === list.filter('dept')), (c) => c.id, (c) => c.title) },
            { key: 'mode', label: 'Mode', options: opts(catalogs.classModes, (o) => o.id, (o) => o.value) },
            { key: 'kind', label: 'Type', options: [{ value: 'new', label: 'New' }, { value: 'upgrade', label: 'Upgrade' }] },
          ]}
          sorts={[
            { key: 'created', label: 'Newest first', dir: 'desc' }, { key: 'enrolled', label: 'Enrolled, latest', dir: 'desc' }, { key: 'enrolled', label: 'Enrolled, earliest', dir: 'asc' },
            { key: 'name', label: 'Name A–Z', dir: 'asc' }, { key: 'reg', label: 'Registration ID', dir: 'asc' },
            { key: 'fee', label: 'Fee, highest', dir: 'desc' }, { key: 'fee', label: 'Fee, lowest', dir: 'asc' }, { key: 'status', label: 'Status', dir: 'asc' },
          ]} />
        <div className="table-scroll">
          <table>
            <thead><tr><SortTh list={list} k="reg">Registration ID</SortTh><SortTh list={list} k="name">Student</SortTh><th>Course</th><th>Mode</th><SortTh list={list} k="fee" first="desc">Total fee</SortTh><SortTh list={list} k="enrolled" first="desc">Enrolled</SortTh><SortTh list={list} k="status">Status</SortTh><th /></tr></thead>
            <tbody>
              {list.rows.map((r) => (
                <tr key={r.id}>
                  <td><strong className="id-text">{r.regNo}</strong>{r.kind === 'upgrade' && <small>Upgrade</small>}</td>
                  <td><div><strong>{r.name}</strong><span style={{ display: 'block' }}>{r.phone}</span></div></td>
                  <td>{r.course ?? r.department}</td>
                  <td>{r.mode ?? '—'}</td>
                  <td>{inr(r.totalFee)}</td>
                  <td>{fmt(r.enrollmentDate)}</td>
                  <td><span className={`status-badge ${STYLE[r.status]}`}><span className="status-dot" />{REG_STATUS_LABEL[r.status]}</span></td>
                  <td><div style={{ display: 'flex', gap: 6 }}>
                    <button className="filter-button" onClick={() => setDocsFor(r)}>Documents</button>
                    {canUpdate && REG_TRANSITIONS[r.status].length > 0 && (r.status !== 'discontinued' || canReactivate) && <button className="filter-button" onClick={() => setEditing(r)}>Update</button>}
                  </div></td>
                </tr>
              ))}
              {!list.rows.length && !list.loading && <tr><td colSpan={8} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{list.filtered ? 'No registrations match these filters.' : 'No registrations yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager page={list.page} pages={list.pages} total={list.total} shown={list.rows.length} loading={list.loading} setPage={list.setPage} noun="registrations" />
      </div>
      {adding && <RegistrationForm catalogs={catalogs} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); notify(m) }} />}
      {docsFor && <DocumentsModal row={docsFor} canEdit={canUpdate} onClose={() => setDocsFor(null)} />}
      {editing && <StatusForm row={editing} onClose={() => setEditing(null)} onDone={(m) => { setEditing(null); notify(m) }} />}
    </section>
  )
}

type FoundEnquiry = { id: string; enquiryNo: string; name: string; phone: string; fee: number | null }

function RegistrationForm({ catalogs, onClose, onDone }: { catalogs: Catalogs; onClose: () => void; onDone: (m: string) => void }) {
  const [enquiryId, setEnquiryId] = useState('')
  const [previousId, setPreviousId] = useState('')
  const found = useRef(new Map<string, FoundEnquiry>())
  const [kind, setKind] = useState<'new' | 'upgrade'>('new')
  const [deptId, setDeptId] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const enq = found.current.get(enquiryId)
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
        kind, previousRegistrationId: kind === 'upgrade' ? previousId || null : null,
      })
      if (!res.ok) return setError(res.error)
      onDone(`Registered as ${res.data}`)
    })
  }

  return (
    <Modal title="New registration" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <div style={{ gridColumn: '1 / -1' }}>
            <span style={{ fontSize: 10, fontWeight: 600, color: '#58677c' }}>From enquiry (search by name, phone or enquiry no.; leave empty for a direct registration)</span>
            <Picker
              ariaLabel="From enquiry" placeholder="Search enquiries…" emptyLabel="— none (direct registration) —"
              search={async (q) => (await findEnquiriesToRegisterAction(q)).map((e) => { found.current.set(e.id, e); return { id: e.id, label: `${e.enquiryNo} · ${e.name} · ${e.phone} · ${e.fee != null ? inr(e.fee) : 'no fee yet'}` } })}
              onPick={(id) => setEnquiryId(id)}
            />
          </div>
          {enq ? (
            <div style={{ gridColumn: '1 / -1', fontSize: 11, color: '#58677c' }}>Student, contact, course and fee are taken from <strong>{enq.enquiryNo}</strong>. Fill only what is new.</div>
          ) : (
            <>
              <label>First name<span className="required-mark">*</span><input name="firstName" required /></label>
              <label>Last name<input name="lastName" /></label>
              <label>Contact no.<span className="required-mark">*</span><input name="phone" type="tel" required /></label>
            </>
          )}
          <label>Enrollment date<DateInput name="enrollmentDate" type="date" defaultValue={today} required /></label>
          <label>Father name<input name="fatherName" /></label>
          <label>Date of birth<DateInput name="dob" type="date" /></label>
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
          {kind === 'upgrade' && <div style={{ gridColumn: '1 / -1' }}><span style={{ fontSize: 10, fontWeight: 600, color: '#58677c' }}>Upgrading from *</span><Picker ariaLabel="Upgrading from" placeholder="Search student…" search={findStudentsAction} onPick={(id) => setPreviousId(id)} /></div>}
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

const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

function DocumentsModal({ row, canEdit, onClose }: { row: RegistrationRow; canEdit: boolean; onClose: () => void }) {
  const [docs, setDocs] = useState<DocumentRow[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const load = async () => { const r = await listDocumentsAction(row.id); if (r.ok) setDocs(r.data ?? []); else setError(r.error) }
  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    fd.set('registrationId', row.id)
    const file = fd.get('file')
    if (!(file instanceof File) || !file.size) return setError('Choose a file')
    if (file.size > 5 * 1024 * 1024) return setError('Files must be 5 MB or smaller')
    setBusy(true); setError('')
    const res = await fetch('/api/documents', { method: 'POST', body: fd }).then((r) => r.json()).catch(() => ({ ok: false, error: 'Upload failed' }))
    setBusy(false)
    if (!res.ok) return setError(res.error)
    formRef.current?.reset()
    await load()
  }
  async function remove(d: DocumentRow) {
    setBusy(true); setError('')
    const res = await deleteDocumentAction(d.id)
    setBusy(false)
    if (!res.ok) return setError(res.error)
    await load()
  }

  return (
    <Modal title={`Documents · ${row.regNo}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 14px' }}>{row.name} · PDF, JPG, PNG or WebP, up to 5 MB each</p>
      {docs === null ? <p style={{ fontSize: 11, color: '#8b98aa' }}>Loading…</p> : docs.length === 0 ? <p style={{ fontSize: 11, color: '#8b98aa' }}>No documents yet.</p> : (
        <table style={{ minWidth: 0 }}>
          <thead><tr><th>Type</th><th>File</th><th>Size</th><th>Uploaded</th><th /></tr></thead>
          <tbody>{docs.map((d) => (
            <tr key={d.id}>
              <td>{DOC_KINDS[d.kind] ?? d.kind}</td>
              <td style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }}><a className="id-text" href={`/documents/${d.id}`} target="_blank" rel="noreferrer">{d.fileName}</a></td>
              <td>{size(d.sizeBytes)}</td>
              <td>{fmt(d.uploadedAt)}</td>
              <td><div style={{ display: 'flex', gap: 6 }}>
                <a className="filter-button" href={`/documents/${d.id}?download`}>Download</a>
                {canEdit && <button type="button" className="filter-button" disabled={busy} onClick={() => remove(d)}>Delete</button>}
              </div></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {canEdit && (
        <form ref={formRef} onSubmit={upload} style={{ marginTop: 16 }}>
          <div className="form-grid">
            <label>Document type<select name="kind" defaultValue="id_proof">{Object.entries(DOC_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>File<input name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required /></label>
          </div>
          <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Close</button><button className="button primary" disabled={busy}>{busy ? 'Working…' : 'Upload'}</button></div>
        </form>
      )}
      {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
    </Modal>
  )
}
