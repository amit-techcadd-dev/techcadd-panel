'use client'

import { useState, useTransition } from 'react'
import { BookOpen, Check, Merge, Pencil, Plus, Star, X } from 'lucide-react'

import { deleteCourseAction } from '@/app/actions'
import { ChipInput, splitChips } from '@/components/chip-input'
import { DeleteButton } from '@/components/delete-button'
import { createCourseAction, decideCourseAction, mergeCoursesAction, updateCourseDetailsAction } from '@/app/actions'
import { DURATION_UNITS, courseDurationText, isDurationUnit, weeksOf, type DurationUnit } from '@/lib/course-duration'
import { Err, Modal } from '@/components/modal'
import { SyllabusEditor } from '@/components/syllabus-editor'
import type { SyllabusChangeRow } from '@/modules/teaching/service'
import { ListToolbar, SortTh } from '@/components/list-toolbar'
import { Pager } from '@/components/pager'
import { useLocalList } from '@/components/use-local-list'
import type { Catalogs } from '@/modules/catalog/service'
import { useNavRouter } from '@/components/nav-progress'

export type CourseRow = {
  id: string; title: string; department: string; departmentId: string; baseFee: number; durationWeeks: number | null; skills?: string | null
  /** the length as head office set it ("3" "months"): what the certificate prints */
  durationValue: number | null; durationUnit: string | null
  /** pending: added by a branch admin, waiting for head office; only approved courses can be picked in forms */
  status: 'approved' | 'pending' | 'rejected'; requestedBranch: string | null; rejectionReason: string | null
  topics: number; syllabusFile: boolean
}

export function CoursesPanel({ rows, catalogs, canCreate, canEdit, isSuper, canSyllabus, syllabusChanges = [], notify, canDelete = false }: { canDelete?: boolean;
  rows: CourseRow[]; catalogs: Catalogs; canCreate: boolean; canEdit: boolean; isSuper: boolean; canSyllabus: boolean; syllabusChanges?: SyllabusChangeRow[]; notify: (m: string) => void
}) {
  const [syllabusOf, setSyllabusOf] = useState<{ id: string; title: string; fresh?: boolean } | null>(null)
  const [rejecting, setRejecting] = useState<CourseRow | null>(null)
  const [reason, setReason] = useState('')
  const decide = (c: CourseRow, approve: boolean, why?: string) => start(async () => {
    const r = await decideCourseAction(c.id, approve, why)
    if (!r.ok) return notify(r.error)
    setRejecting(null); setReason(''); notify(approve ? `${c.title} approved: it can now be picked in forms` : `${c.title} turned down`); router.refresh()
  })
  const waiting = rows.filter((c) => c.status === 'pending').length
  const [adding, setAdding] = useState(false)
  const router = useNavRouter()
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const list = useLocalList(rows, {
    text: (c) => `${c.title} ${c.department}`,
    filters: { dept: (c, v) => c.department === v, fee: (c, v) => (v === 'u25' ? c.baseFee < 2500000 : v === '25to50' ? c.baseFee >= 2500000 && c.baseFee <= 5000000 : c.baseFee > 5000000) },
    sorts: { title: (c) => c.title, dept: (c) => c.department, fee: (c) => c.baseFee, weeks: (c) => c.durationWeeks },
  })
  const [skillsFor, setSkillsFor] = useState<CourseRow | null>(null)
  const [skillsText, setSkillsText] = useState('')
  const [lenValue, setLenValue] = useState('')
  const [lenUnit, setLenUnit] = useState<DurationUnit>('months')
  const openEdit = (c: CourseRow) => {
    setSkillsFor(c); setSkillsText(c.skills ?? ''); setError('')
    // a course from before has its length in weeks only: offered as weeks
    setLenValue(c.durationValue ? String(c.durationValue) : c.durationWeeks ? String(c.durationWeeks) : '')
    setLenUnit(c.durationValue && isDurationUnit(c.durationUnit) ? c.durationUnit : c.durationWeeks ? 'weeks' : 'months')
  }
  const [merging, setMerging] = useState(false)
  const [newSkills, setNewSkills] = useState('')
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const fee = Number(fd.get('fee') ?? 0), len = Number(fd.get('len') ?? 0) || null, unit = String(fd.get('unit') ?? 'months') as DurationUnit
    start(async () => {
      const res = await createCourseAction({ departmentId: String(fd.get('dept') ?? ''), title: String(fd.get('title') ?? ''), baseFee: Math.round(fee * 100), durationValue: len, durationUnit: len ? unit : null, durationWeeks: len ? weeksOf(len, unit) : null, skills: String(fd.get('skills') ?? '') })
      if (!res.ok) return setError(res.error)
      setAdding(false); notify(res.data?.pending ? 'Course added: it waits for head office to approve it before it can be used' : 'Course added'); router.refresh()
      // next step: the course's syllabus
      if (canSyllabus && res.data?.id) setSyllabusOf({ id: res.data.id, title: String(fd.get('title') ?? ''), fresh: true })
    })
  }
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Management / Courses</p><h1>Course catalogue</h1><p className="subheading">The single list every enquiry, registration and batch picks from.{isSuper ? (waiting ? ` ${waiting} course${waiting === 1 ? '' : 's'} added by branches wait${waiting === 1 ? 's' : ''} for your approval (at the top).` : '') : canCreate ? ' A course you add waits for head office to approve it before it can be used.' : ''}</p></div>
        <div className="heading-actions">{isSuper && rows.length > 1 && <button className="button secondary" onClick={() => setMerging(true)} title="The same course under different names: keep one, merge the others into it"><Merge size={17} /> Merge courses</button>}{canCreate && <button className="button primary" onClick={() => { setNewSkills(''); setAdding(true) }}><Plus size={17} /> Add course</button>}</div>
      </div>
      {syllabusChanges.length > 0 && (
        <div className="panel fee-requests">
          <div className="panel-header"><div><h2>Syllabus changes waiting for approval · {syllabusChanges.length}</h2><span>Sent by branches. The syllabus is shared: once approved, the change reaches every branch&apos;s trainers and students.</span></div></div>
          <div className="table-scroll"><table style={{ minWidth: 0 }}>
            <thead><tr><th>Course</th><th>Sent by</th><th>What changes</th><th /></tr></thead>
            <tbody>{syllabusChanges.map((c) => (
              <tr key={c.id}>
                <td><strong>{c.course}</strong></td>
                <td>{c.by ?? '—'}<small>{c.branch ?? 'Head office'} · {new Date(c.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</small></td>
                <td>{c.topics != null ? `Topics (${c.topics})` : ''}{c.topics != null && c.file ? ' · ' : ''}{c.file === 'replace' ? 'New syllabus file' : c.file === 'remove' ? 'Remove the file' : ''}</td>
                <td><button type="button" className="filter-button" onClick={() => setSyllabusOf({ id: c.courseId, title: c.course })}>Review</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        </div>
      )}
      <div className="panel table-panel">
        <ListToolbar list={list} exportList="courses" placeholder="Search courses…"
          filters={[
            { key: 'dept', label: 'Department', options: [...new Set(rows.map((c) => c.department))].sort().map((d) => ({ value: d, label: d })) },
            { key: 'fee', label: 'Fee', options: [{ value: 'u25', label: 'Under ₹25,000' }, { value: '25to50', label: '₹25,000 – ₹50,000' }, { value: 'o50', label: 'Over ₹50,000' }] },
          ]}
          sorts={[
            { key: 'title', label: 'Course A–Z', dir: 'asc' }, { key: 'dept', label: 'Department', dir: 'asc' },
            { key: 'fee', label: 'Fee, lowest', dir: 'asc' }, { key: 'fee', label: 'Fee, highest', dir: 'desc' }, { key: 'weeks', label: 'Duration, shortest', dir: 'asc' },
          ]} />
        <div className="table-scroll">
          <table>
            <thead><tr><SortTh list={list} k="title">Course</SortTh><SortTh list={list} k="dept">Department</SortTh><SortTh list={list} k="fee">Base fee</SortTh><SortTh list={list} k="weeks">Duration</SortTh><th>Syllabus</th><th>Skills / tools</th><th /></tr></thead>
            <tbody>
              {list.rows.map((c) => <tr key={c.id}><td><strong>{c.title}</strong>
                {c.status === 'pending' && <small style={{ display: 'block', marginTop: 3 }}><span className="status-badge status-amber"><span className="status-dot" />Waiting for approval</span>{c.requestedBranch ? ` · added by ${c.requestedBranch}` : ''}</small>}
                {c.status === 'rejected' && <small className="text-red" style={{ display: 'block', marginTop: 3 }}>Turned down{c.rejectionReason ? `: ${c.rejectionReason}` : ''}</small>}</td><td>{c.department}</td><td>₹{(c.baseFee / 100).toLocaleString('en-IN')}</td><td>{courseDurationText(c) ?? '—'}</td><td><button type="button" className="filter-button" onClick={() => setSyllabusOf({ id: c.id, title: c.title })} title={canSyllabus ? 'Set the topics trainers tick as they teach' : 'See the syllabus'}><BookOpen size={14} /> {c.topics ? `${c.topics} topic${c.topics === 1 ? '' : 's'}` : canSyllabus ? 'Set syllabus' : 'None yet'}{c.syllabusFile ? ' · PDF' : ''}</button></td><td className="cal-remark">{c.skills ? <span className="chip-list">{splitChips(c.skills).map((k) => <span key={k} className="chip">{k}</span>)}</span> : <span style={{ color: '#8b98aa' }}>Not set</span>}</td><td><div className="row-actions">
                {isSuper && c.status === 'pending' && <>
                  <button className="button primary small" disabled={pending} onClick={() => decide(c, true)}><Check size={14} /> Approve</button>
                  <button className="filter-button" disabled={pending} onClick={() => { setRejecting(c); setReason('') }}><X size={14} /> Turn down</button>
                </>}
                {canEdit && <><button className="filter-button icon-only" title="Edit name, department, fee, duration and skills" aria-label={`Edit ${c.title}`} onClick={() => openEdit(c)}><Pencil size={14} /></button></>}{canDelete && <DeleteButton what={`Course ${c.title}`} run={() => deleteCourseAction(c.id)} onDone={() => router.refresh()} />}
              </div></td></tr>)}
              {!list.rows.length && <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{list.filtered ? 'No courses match these filters.' : 'No courses yet — a super admin can add them here.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager size={list.size} setSize={list.setSize} page={list.page} pages={list.pages} total={list.total} shown={list.rows.length} loading={false} setPage={list.setPage} noun="courses" />
      </div>
      {skillsFor && (
        <Modal title={`Edit course — ${skillsFor.title}`} onClose={() => setSkillsFor(null)}>
          <form onSubmit={(e) => {
            e.preventDefault()
            const fd = new FormData(e.currentTarget)
            const v = String(fd.get('skills') ?? ''); const len = Number(lenValue) || null
            const input = { title: String(fd.get('title') ?? '').trim(), departmentId: String(fd.get('dept') ?? ''), baseFee: Math.round(Number(fd.get('fee') ?? 0) * 100), durationValue: len, durationUnit: len ? lenUnit : null, skills: v }
            start(async () => { const r = await updateCourseDetailsAction(skillsFor.id, input); if (!r.ok) return setError(r.error); setSkillsFor(null); notify(`Course saved: ${input.title}`); router.refresh() })
          }}>
            <div className="form-grid">
              <label>Course name<span className="required-mark">*</span><input name="title" required minLength={2} maxLength={200} defaultValue={skillsFor.title} /></label>
              <label>Department<span className="required-mark">*</span><select name="dept" required defaultValue={skillsFor.departmentId}>{catalogs.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
              <label>Base fee (₹)<span className="required-mark">*</span><input name="fee" type="number" min="0" step="1" required defaultValue={skillsFor.baseFee / 100} /></label>
            </div>
            <p className="section-hint" style={{ margin: '8px 0 12px' }}>A new name or fee is used from now on: registrations already made keep the fee agreed with the student.</p>
            <DurationField value={lenValue} unit={lenUnit} onValue={setLenValue} onUnit={setLenUnit} />
            <p className="section-hint">The tools and skills this course teaches. Internship letters use them for {'{{skills}}'} when the intern&apos;s own are not filled in.</p>
            <div className="chip-field"><span>Skills / tools <small>— type one, press Enter</small></span><ChipInput name="skills" label="Skills / tools" value={skillsText} onChange={setSkillsText} placeholder="e.g. Android Studio, then Enter" /></div>
            <Err msg={error} />
            <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setSkillsFor(null)}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button></div>
          </form>
        </Modal>
      )}
      {merging && <MergeCourses rows={rows} onClose={() => setMerging(false)} onDone={(m) => { setMerging(false); notify(m); router.refresh() }} />}
      {syllabusOf && <SyllabusEditor courseId={syllabusOf.id} course={syllabusOf.title} fresh={syllabusOf.fresh} canEdit={canSyllabus} onClose={() => setSyllabusOf(null)} onSaved={(m) => { setSyllabusOf(null); notify(m); router.refresh() }} />}
      {rejecting && (
        <Modal title={`Turn down — ${rejecting.title}`} onClose={() => setRejecting(null)}>
          <form onSubmit={(e) => { e.preventDefault(); decide(rejecting, false, reason) }}>
            <p className="section-hint">{rejecting.requestedBranch ?? 'The branch'} sees this reason next to the course.</p>
            <label>Reason<span className="required-mark">*</span><textarea rows={3} required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. We already have this course as Full Stack Web Development" /></label>
            <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setRejecting(null)}>Cancel</button><button className="button danger" disabled={pending || !reason.trim()}>{pending ? 'Saving…' : 'Turn down'}</button></div>
          </form>
        </Modal>
      )}
      {adding && (
        <Modal title="Add course" onClose={() => setAdding(false)}>
          <form onSubmit={submit}>
            <div className="form-grid">
              <label>Department<span className="required-mark">*</span><select name="dept" required defaultValue=""><option value="" disabled>Select department</option>{catalogs.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
              <label>Course title<span className="required-mark">*</span><input name="title" required /></label>
              <label>Base fee (₹)<span className="required-mark">*</span><input name="fee" type="number" min="0" step="1" required /></label>
              <DurationField />
              <div className="chip-field" style={{ gridColumn: '1 / -1' }}><span>Skills / tools taught <small>— type one, press Enter</small></span><ChipInput name="skills" label="Skills / tools taught" value={newSkills} onChange={setNewSkills} placeholder="e.g. Android Studio, then Enter" /><small className="reg-note">Used for {'{{skills}}'} in internship letters.</small></div>
            </div>
            {!isSuper && <p className="section-hint" style={{ margin: '10px 0 0' }}>The course waits for head office to approve it; until then it cannot be picked in enquiries, registrations or batches.</p>}
            <Err msg={error} />
            <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setAdding(false)}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Add course'}</button></div>
          </form>
        </Modal>
      )}
    </section>
  )
}

/** The course's length: a number and its unit. What is set here is printed on the certificate as it is ("3 months"). */
function DurationField({ value, unit, onValue, onUnit }: { value?: string; unit?: DurationUnit; onValue?: (v: string) => void; onUnit?: (u: DurationUnit) => void }) {
  const controlled = !!onValue && !!onUnit
  return (
    <label>Course duration
      <span style={{ display: 'flex', gap: 8 }}>
        {controlled
          ? <input name="len" type="number" min="1" max="5000" step="1" placeholder="e.g. 3" style={{ flex: 1 }} value={value} onChange={(e) => onValue(e.target.value)} />
          : <input name="len" type="number" min="1" max="5000" step="1" placeholder="e.g. 3" style={{ flex: 1 }} />}
        {controlled
          ? <select name="unit" style={{ flex: 1 }} value={unit} onChange={(e) => onUnit(e.target.value as DurationUnit)}>{DURATION_UNITS.map((u) => <option key={u} value={u}>{u[0].toUpperCase() + u.slice(1)}</option>)}</select>
          : <select name="unit" style={{ flex: 1 }} defaultValue="months">{DURATION_UNITS.map((u) => <option key={u} value={u}>{u[0].toUpperCase() + u.slice(1)}</option>)}</select>}
      </span>
      <small className="reg-note">Printed on the certificate and the verify page as set (e.g. &ldquo;3 months&rdquo;, &ldquo;120 hours&rdquo;). Left empty, they show how long the student studied.</small>
    </label>
  )
}

/**
 * Duplicate courses merged into one: pick the course to keep (starred), tick the duplicates. Their students, leads,
 * batches and notes move to it; certificates and the verify page show the kept name. Courses of one category only.
 */
function MergeCourses({ rows, onClose, onDone }: { rows: CourseRow[]; onClose: () => void; onDone: (m: string) => void }) {
  const [keepId, setKeepId] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [q, setQ] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const keep = rows.find((c) => c.id === keepId)
  const keepable = rows.filter((c) => c.status === 'approved')
  const others = keep ? rows.filter((c) => c.id !== keep.id && c.departmentId === keep.departmentId && c.status !== 'rejected' && c.title.toLowerCase().includes(q.trim().toLowerCase())) : []
  const toggle = (id: string) => { setConfirm(false); setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])) }
  const go = () => start(async () => {
    const r = await mergeCoursesAction(keepId, picked)
    if (!r.ok) { setConfirm(false); return setError(r.error) }
    const regs = r.data?.moved.registrations ?? 0
    onDone(`${r.data?.merged ?? picked.length} course${picked.length === 1 ? '' : 's'} merged into ${r.data?.kept ?? keep?.title}${regs ? ` · ${regs} registration${regs === 1 ? '' : 's'} moved` : ''}`)
  })
  return (
    <Modal title="Merge courses" onClose={onClose}>
      <p className="section-hint">The same course under different names: keep one and merge the others into it. Every registration, lead, call, batch and note of the merged courses moves to the kept course, and their certificates and the verify page show the kept name. The merged courses leave the list. Only courses of the same category can be merged.</p>
      <label><span><Star size={14} style={{ verticalAlign: -2, color: '#e0a100' }} /> Course to keep<span className="required-mark">*</span></span>
        <select value={keepId} onChange={(e) => { setKeepId(e.target.value); setPicked([]); setConfirm(false) }}>
          <option value="" disabled>Select the course to keep</option>
          {keepable.map((c) => <option key={c.id} value={c.id}>{c.title} · {c.department}</option>)}
        </select>
      </label>
      {keep && <>
        <label style={{ marginTop: 12 }}>Courses to merge into it<input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${keep.department} courses…`} /></label>
        <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid #e3e8ef', borderRadius: 8, padding: '4px 10px', marginTop: 6 }}>
          {others.map((c) => (
            <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', fontWeight: 400 }}>
              <input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggle(c.id)} style={{ width: 'auto' }} />
              <span>{c.title}{c.status === 'pending' ? ' (waiting for approval)' : ''}<small style={{ display: 'block', color: '#8b98aa' }}>{courseDurationText(c) ?? 'No duration'} · ₹{(c.baseFee / 100).toLocaleString('en-IN')}</small></span>
            </label>
          ))}
          {!others.length && <p style={{ color: '#8b98aa', margin: '8px 0' }}>No other {keep.department} courses{q ? ' match' : ''}.</p>}
        </div>
      </>}
      {confirm && keep && <p className="section-hint" style={{ color: '#b42318' }}>Merge {picked.length} course{picked.length === 1 ? '' : 's'} into <strong>{keep.title}</strong>? This cannot be undone.</p>}
      <Err msg={error} />
      <div className="modal-actions">
        <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        {confirm
          ? <button type="button" className="button danger" disabled={pending} onClick={go}>{pending ? 'Merging…' : 'Yes, merge'}</button>
          : <button type="button" className="button primary" disabled={!keep || !picked.length} onClick={() => setConfirm(true)}><Merge size={15} /> Merge{picked.length ? ` ${picked.length}` : ''}</button>}
      </div>
    </Modal>
  )
}
