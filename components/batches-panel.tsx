'use client'

import { UploadButton } from '@/components/upload-button'
import { AddButton } from '@/components/branch-gate'
import { useEffect, useRef, useState, useTransition } from 'react'

import { ArrowLeftRight, ListChecks, Pencil, Plus, UserMinus, UserPlus, X } from 'lucide-react'
import { DayPicks } from '@/components/timetable'
import { DeleteButton } from '@/components/delete-button'
import { batchForEditAction, deleteBatchAction, updateBatchAction } from '@/app/actions'
import type { BatchEdit } from '@/modules/academics/service'
import type { BranchOnlineBatch } from '@/modules/academics/online-cover'
import { addBatchMemberAction, addBatchMembersAction, batchCandidatesAction, removeBatchMemberAction, setBatchTrainerAction, findStudentsAction, cancelTrainerRequestAction, createBatchAction, decideTrainerRequestAction, loadRosterAction, otherBranchTrainersAction, requestTrainerAction } from '@/app/actions'
import { BatchBrowser, ClassTimeCell, daysText, timeText, TodayBadge, type BrowsableBatch } from '@/components/batch-browser'
import { Err, Modal } from '@/components/modal'
import { Picker } from '@/components/picker'
import type { BatchCandidate, RosterRow } from '@/modules/academics/service'
import { AttendanceCell } from '@/components/trainer-panel'
import { namedProject } from '@/lib/project-title'
import type { Catalogs } from '@/modules/catalog/service'
import type { IncomingTrainerRequest, OutgoingTrainerRequest, TrainerOption } from '@/modules/academics/trainer-requests'
import { DateInput } from '@/components/date-input'
import { todayIST } from '@/lib/ist'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import { dateFormat } from '@/lib/date-format'

const fmtDMY = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' })

export type BatchRow = BrowsableBatch & { id: string; name: string; department: string; course: string | null; remark?: string | null; trainer: string | null; trainerId?: string | null; timing: string | null; capacity: number | null; members: number
  startDate?: string | null
  /** A batch of another branch that this trainer teaches (that branch's name). */
  otherBranch?: string | null
  /** another branch's batch this user can't change (otherBranch alone is only the label) */
  foreign?: boolean
  /** An online batch (virtual classroom, cross-branch). */
  isOnline?: boolean }
export type StudentOpt = { id: string; label: string }
export type TrainerOpt = { id: string; name: string }

const today = () => todayIST()
const fmtDay = (d: string) => fmtDMY(new Date(`${d}T00:00:00`))

export function BatchesPanel({
  batches, catalogs, trainers, canCreateBatch, canDeleteBatch = false, canEditBatch = false, canAddMember = canCreateBatch, canTakeOut = canCreateBatch, canSetTrainer = canCreateBatch, needsBranch, canOnline = false, notify: notifyProp, canAskTrainer = false, requestsOut = [], requestsIn = [], studentsInBatches, onlineViewOnly = false, onlineElsewhere = [],
}: {
  /** an Online Academic Manager covers this branch: its online batches are shown, not changed */
  onlineViewOnly?: boolean
  /** online batches of other branches that hold this branch's students (read only) */
  onlineElsewhere?: BranchOnlineBatch[]
  /** students in at least one batch, each once (a student in two batches for a longer class counts once) */
  studentsInBatches?: number
  batches: BatchRow[]; catalogs: Catalogs; trainers: TrainerOpt[]
  canCreateBatch: boolean; canDeleteBatch?: boolean; /** Batches → Edit batches */ canEditBatch?: boolean; /** put a student in the batch: the academic manager, or the counselor who admitted them */ canAddMember?: boolean; /** take students out (Batches → Add / remove students) */ canTakeOut?: boolean; /** Batches → Set the trainer */ canSetTrainer?: boolean; needsBranch: boolean; /** can create / edit online batches (batch:online) */ canOnline?: boolean; notify?: (m: string) => void
  /** Asking a trainer of another branch to take a batch (academic manager), the requests waiting, and those to answer (trainer). */
  canAskTrainer?: boolean; requestsOut?: OutgoingTrainerRequest[]; requestsIn?: IncomingTrainerRequest[]
}) {
  const shellNotify = useNotify()
  const notify = notifyProp ?? shellNotify
  const [picked, setPicked] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [pending, start] = useTransition()
  const router = useNavRouter()
  const detailRef = useRef<HTMLDivElement>(null)
  const batch = batches.find((b) => b.id === picked) ?? null
  const pick = (id: string) => { setPicked(id === picked ? null : id); setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }
  const decide = (id: string, accept: boolean) => start(async () => {
    const r = await decideTrainerRequestAction(id, accept, null)
    notify(r.ok ? (accept ? 'Accepted: the batch is now in your list' : 'Request declined') : r.error)
    if (r.ok) router.refresh()
  })
  const students = studentsInBatches ?? batches.reduce((n, b) => n + b.members, 0)
  const noTrainer = batches.filter((b) => !b.trainerId && !(b.foreign ?? b.otherBranch)).length
  const full = batches.filter((b) => b.capacity && b.members >= b.capacity).length

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Management / Batches</p><h1>Batches</h1>
          <ul className="bb-steps"><li>1 · Make a batch (name, days, time)</li><li>2 · Choose its trainer</li><li>3 · Add students, with the day they join</li><li>The trainer marks attendance and the syllabus in My Classes</li></ul></div>
        <div className="heading-actions"><UploadButton kinds={['batches', 'batch_members']} />{canCreateBatch && <AddButton needsBranch={needsBranch} branches={catalogs.branches} onGo={() => setAdding(true)}><Plus size={17} /> New batch</AddButton>}</div>
      </div>
      {requestsIn.length > 0 && (
        <div className="panel trainer-asks">
          <h3><ArrowLeftRight size={16} /> Asked to teach a batch of another branch</h3>
          {requestsIn.map((r) => (
            <div key={r.id} className="trainer-ask">
              <div><strong>{r.from}</strong> asks you to teach <strong>{r.batch}</strong>{r.note && <small>“{r.note}”</small>}<small>Accept and the batch appears in your list: you mark its attendance and grades.</small></div>
              <div className="row-actions"><button type="button" className="filter-button" disabled={pending} onClick={() => decide(r.id, false)}>Decline</button><button type="button" className="button primary small" disabled={pending} onClick={() => decide(r.id, true)}>Accept</button></div>
            </div>
          ))}
        </div>
      )}
      <div className="table-summary">
        <div><strong>{batches.length}</strong><span>Running batches</span></div>
        <div><strong className="text-blue">{students}</strong><span>Students in batches (each once)</span></div>
        <div><strong className={noTrainer ? 'text-amber' : 'text-green'}>{noTrainer}</strong><span>Without a trainer</span></div>
        <div><strong className={full ? 'text-red' : undefined}>{full}</strong><span>Full</span></div>
      </div>
      {!batches.length
        ? <div className="panel" style={{ padding: 28, textAlign: 'center', color: '#8b98aa' }}>No batches yet.{canCreateBatch && ' Start with “New batch”.'}</div>
        : <BatchBrowser batches={batches} picked={picked} onPick={pick} storageKey="batches-view" />}
      <div ref={detailRef} className="bb-detail">
        {batch ? <BatchDetail key={batch.id} viewOnly={!!batch.isOnline && onlineViewOnly} batch={batch} trainers={trainers} catalogs={catalogs} canOnline={canOnline} canEditBatch={canEditBatch} canDeleteBatch={canDeleteBatch} canAddMember={canAddMember} canTakeOut={canTakeOut}
          canSetTrainer={canSetTrainer} canAskTrainer={canAskTrainer} waiting={requestsOut.find((r) => r.batchId === batch.id)} notify={notify} onClose={() => setPicked(null)} />
          : batches.length > 0 && <p className="section-hint" style={{ textAlign: 'center' }}>Click a batch to see its students and details here.</p>}
      </div>
      {onlineElsewhere.length > 0 && (
        <div className="panel table-panel" style={{ marginTop: 16 }}>
          <div className="table-toolbar list-toolbar"><strong>Online batches with this branch’s students</strong><small style={{ marginLeft: 8, color: '#8b98aa' }}>Run by the Online Academic Manager: seen here, changed by them</small></div>
          <div className="table-scroll"><table>
            <thead><tr><th>Batch</th><th>Course</th><th>Trainer</th><th>Days &amp; time</th><th>This branch’s students</th></tr></thead>
            <tbody>{onlineElsewhere.map((x) => (
              <tr key={x.id}><td><strong>{x.name}</strong> <span className="bb-tag">Online</span><small style={{ display: 'block' }}>{x.branch}</small></td><td>{x.course ?? '—'}</td>
                <td className={x.trainer ? undefined : 'text-amber'}>{x.trainer ?? 'No trainer yet'}</td>
                <td>{daysText(x.days) ?? '—'}<small style={{ display: 'block' }}>{timeText({ startTime: x.start, endTime: x.end, timing: null }) ?? ''}</small></td>
                <td>{x.here} of {x.total}</td></tr>))}</tbody>
          </table></div>
        </div>
      )}
      {adding && <BatchForm catalogs={catalogs} trainers={trainers} canOnline={canOnline} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); notify(m); router.refresh() }} />}
    </section>
  )
}

/** One batch: its details and actions, adding a student (with the day they join the batch) and its students. */
function BatchDetail({ viewOnly = false, batch, trainers, catalogs, canOnline, canEditBatch, canDeleteBatch, canAddMember, canTakeOut, canSetTrainer, canAskTrainer, waiting, notify, onClose }: {
  /** an online batch this person only sees (the Online Academic Manager runs it) */ viewOnly?: boolean
  batch: BatchRow; trainers: TrainerOpt[]; catalogs: Catalogs; canOnline: boolean; canEditBatch: boolean; canDeleteBatch: boolean; canAddMember: boolean; canTakeOut: boolean; canSetTrainer: boolean; canAskTrainer: boolean
  waiting?: OutgoingTrainerRequest; notify: (m: string) => void; onClose: () => void
}) {
  const [roster, setRoster] = useState<RosterRow[] | null>(null)
  const [memberPick, setMemberPick] = useState<{ id: string; label: string } | null>(null)
  const [addingMany, setAddingMany] = useState(false)
  const [joinOn, setJoinOn] = useState(today())
  const [editing, setEditing] = useState<BatchEdit | null>(null)
  const [asking, setAsking] = useState(false)
  const [q, setQ] = useState('')
  const [pending, start] = useTransition()
  const router = useNavRouter()
  const own = !(batch.foreign ?? batch.otherBranch) && !viewOnly
  const load = async () => {
    const res = await loadRosterAction(batch.id, today())
    if (!res.ok || !res.data) { notify(res.ok ? 'Could not load the students' : res.error); setRoster([]); return }
    setRoster(res.data.rows)
  }
  useEffect(() => { void load() }, [batch.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const add = () => memberPick && start(async () => {
    const r = await addBatchMemberAction(batch.id, memberPick.id, joinOn)
    notify(r.ok ? `${memberPick.label.split(' · ')[0]} added: joins the batch on ${fmtDay(joinOn)}` : r.error)
    if (r.ok) { setMemberPick(null); await load(); router.refresh() }
  })
  const shown = (roster ?? []).filter((r) => !q.trim() || `${r.name} ${r.regNo}`.toLowerCase().includes(q.trim().toLowerCase()))
  const seats = batch.capacity ? `${batch.members} / ${batch.capacity}` : String(batch.members)
  return (
    <div className="panel tp-main">
      <div className="tp-head">
        <div><h2>{batch.name} {batch.isOnline && <span className="bb-tag">Online</span>}</h2><small>{batch.department}{batch.otherBranch ? ` · ${batch.otherBranch} batch` : ''}</small></div>
        <div className="row-actions" style={{ flexWrap: 'wrap' }}>
          {canEditBatch && own && <button type="button" className="filter-button" disabled={pending} onClick={() => start(async () => { const r = await batchForEditAction(batch.id); if (r.ok) setEditing(r.data!); else notify(r.error) })}><Pencil size={14} /> Edit batch</button>}
          {canAskTrainer && own && (waiting
            ? <span className="trainer-waiting">Waiting for {waiting.trainer} to accept <button type="button" className="filter-button" disabled={pending} onClick={() => start(async () => { const r = await cancelTrainerRequestAction(waiting.id); notify(r.ok ? 'Request cancelled' : r.error); if (r.ok) router.refresh() })}>Cancel</button></span>
            : <button type="button" className="filter-button" onClick={() => setAsking(true)} title="Ask a trainer of another branch to take this batch"><ArrowLeftRight size={14} /> Trainer from another branch</button>)}
          {canDeleteBatch && own && <DeleteButton what={`Batch ${batch.name}`} run={() => deleteBatchAction(batch.id)} onDone={() => { onClose(); router.refresh() }} />}
          <button type="button" className="filter-button icon-only" aria-label="Close" onClick={onClose}><X size={15} /></button>
        </div>
      </div>
      {viewOnly && <p className="tp-note-line" style={{ margin: '0 18px 12px' }}>This online batch is run by the Online Academic Manager: you see its trainer, time and students, but changes are theirs.</p>}
      <div className="bb-facts">
        <div><span>Trainer</span>{canSetTrainer && own
          ? <select value={batch.trainerId ?? ''} disabled={pending} aria-label="Trainer of this batch" onChange={(e) => { const id = e.target.value || null; start(async () => { const r = await setBatchTrainerAction(batch.id, id); notify(r.ok ? (id ? 'Trainer set: the batch is now in their My Classes' : 'Trainer removed') : r.error); if (r.ok) router.refresh() }) }}>
              <option value="">No trainer</option>{trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          : <strong className={batch.trainer ? undefined : 'text-amber'}>{batch.trainer ?? 'No trainer yet'}</strong>}</div>
        <div><span>Days</span><strong>{daysText(batch.days) ?? 'Not set'}</strong></div>
        <div><span>Time</span><strong>{timeText(batch) ?? 'Not set'}</strong></div>
        <div><span>Room</span><strong>{batch.room || (batch.isOnline ? 'Online' : '—')}</strong></div>
        <div><span>Started</span><strong>{batch.startDate ? fmtDay(batch.startDate) : '—'}</strong></div>
        <div><span>Students</span><strong>{seats}{batch.capacity && batch.members >= batch.capacity ? ' · Full' : ''}</strong></div>
        <div><span>Today</span><TodayBadge b={batch} /></div>
        {batch.remark && <div style={{ gridColumn: '1 / -1' }}><span>Remark</span><strong>{batch.remark}</strong></div>}
      </div>
      {canAddMember && own && (
        <div className="bb-add">
          <label style={{ flex: '1 1 260px' }}>Add a student<Picker ariaLabel="Add student" placeholder="Search name, phone or registration ID…" search={findStudentsAction} onPick={(id, label) => setMemberPick({ id, label })} /></label>
          <label>Joins the batch on<DateInput type="date" value={joinOn} onChange={(e) => setJoinOn(e.target.value || today())} aria-label="Joins the batch on" /></label>
          <button type="button" className="button primary" disabled={!memberPick || pending} onClick={add}><UserPlus size={15} /> Add to batch</button>
          <button type="button" className="button secondary" onClick={() => setAddingMany(true)}><ListChecks size={15} /> Add many</button>
          <small className="section-hint" style={{ flexBasis: '100%', margin: 0 }}>The join date is shown on the list below; attendance counts from the student’s course joining date.</small>
        </div>
      )}
      <div className="table-toolbar list-toolbar" style={{ gap: 10 }}>
        <strong>Students in this batch</strong>
        {(roster?.length ?? 0) > 6 && <input className="toolbar-select" style={{ maxWidth: 240 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a student…" aria-label="Find a student in this batch" />}
      </div>
      <div className="table-scroll">
        <table>
          <thead><tr><th>Student</th><th>Course</th><th>Class time</th><th>Joined the batch</th><th>Course joining date</th><th>Attendance</th><th>Avg. score</th><th>Capstone</th>{canTakeOut && own && <th />}</tr></thead>
          <tbody>
            {roster === null && <tr><td colSpan={9} style={{ textAlign: 'center', padding: 24, color: '#8b98aa' }}>Loading…</td></tr>}
            {shown.map((r) => (
              <tr key={r.registrationId}>
                <td><strong>{r.name}</strong><span style={{ display: 'block' }}>{r.regNo}</span></td>
                <td>{r.course ?? batch.course ?? '—'}</td>
                <td><ClassTimeCell r={r} /></td>
                <td><strong>{fmtDay(r.batchJoinedOn)}</strong></td>
                <td>{fmtDay(r.joinedOn)}{r.notJoined && <small style={{ display: 'block' }} className="text-amber">Not started yet</small>}</td>
                <td><AttendanceCell r={r} /></td>
                <td>{r.avgScore != null ? `${r.avgScore}%` : '—'}{r.graded > 0 && <small style={{ display: 'block' }}>{r.graded} graded</small>}</td>
                <td>{r.capstoneApproved ? <span className="status-badge status-green"><span className="status-dot" />Approved</span> : r.capstoneId ? <span className="status-badge status-amber"><span className="status-dot" />Submitted</span> : '—'}
                  {r.capstoneId && namedProject(r.capstoneTitle) && <small style={{ display: 'block', maxWidth: 200 }}>{r.capstoneTitle}</small>}</td>
                {canTakeOut && own && <td><DeleteButton word="Take out" icon={<UserMinus size={14} />} what={`${r.name} from the batch`} text={`${r.name} leaves this batch. Their attendance and marks stay on their record.`} done={`${r.name} taken out of the batch`} run={() => removeBatchMemberAction(batch.id, r.registrationId)} onDone={() => { void load(); router.refresh() }} /></td>}
              </tr>
            ))}
            {roster !== null && !shown.length && <tr><td colSpan={9} style={{ textAlign: 'center', padding: 24, color: '#8b98aa' }}>{q ? 'No student matches.' : 'No students in this batch yet.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {addingMany && <AddMany batch={batch} onClose={() => setAddingMany(false)} onDone={async (m) => { setAddingMany(false); notify(m); await load(); router.refresh() }} />}
      {asking && <AskTrainer batch={batch} onClose={() => setAsking(false)} onDone={(m) => { setAsking(false); notify(m); router.refresh() }} />}
      {editing && <BatchForm edit={editing} catalogs={catalogs} trainers={trainers} canOnline={canOnline} onClose={() => setEditing(null)} onDone={(m) => { setEditing(null); notify(m); router.refresh() }} />}
    </div>
  )
}

/** "Add many": tick several students and add them to the batch in one go, with one join date. The batch's course comes
 * first; a student whose class time does not fit the batch cannot be ticked (the reason shows). */
function AddMany({ batch, onClose, onDone }: { batch: BatchRow; onClose: () => void; onDone: (m: string) => void }) {
  const [rows, setRows] = useState<BatchCandidate[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [sameCourse, setSameCourse] = useState(true)
  const [noBatch, setNoBatch] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [joinOn, setJoinOn] = useState(today())
  const [failed, setFailed] = useState<{ name: string; error: string }[]>([])
  const [pending, start] = useTransition()
  useEffect(() => { batchCandidatesAction(batch.id).then((r) => (r.ok ? setRows(r.data ?? []) : setError(r.error))) }, [batch.id])
  const t = q.trim().toLowerCase()
  const hasCourse = (rows ?? []).some((r) => r.sameCourse) // students of the batch's course are waiting
  const shown = (rows ?? []).filter((r) => (!sameCourse || !hasCourse || r.sameCourse) && (!noBatch || !r.batches.length) && (!t || `${r.name} ${r.regNo} ${r.course ?? ''}`.toLowerCase().includes(t)))
  const can = shown.filter((r) => !r.noFit)
  const allOn = can.length > 0 && can.every((r) => picked.has(r.registrationId))
  const flip = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const seatsLeft = batch.capacity ? Math.max(0, batch.capacity - batch.members) : null
  const add = () => start(async () => {
    setError(''); setFailed([])
    const ids = [...picked]
    const r = await addBatchMembersAction(batch.id, ids, joinOn)
    if (!r.ok || !r.data) return setError(r.ok ? 'Could not add' : r.error)
    const { added, failed: bad } = r.data
    if (!bad.length) return onDone(`${added} student${added === 1 ? '' : 's'} added: they join the batch on ${fmtDay(joinOn)}`)
    const name = new Map((rows ?? []).map((x) => [x.registrationId, `${x.name} (${x.regNo})`]))
    setFailed(bad.map((f) => ({ name: name.get(f.registrationId) ?? f.registrationId, error: f.error })))
    setRows((rs) => (rs ?? []).filter((x) => !ids.includes(x.registrationId) || bad.some((f) => f.registrationId === x.registrationId)))
    setPicked(new Set(bad.map((f) => f.registrationId)))
    if (added) setError(`${added} added. ${bad.length} could not be added (below).`)
  })
  return (
    <Modal title={`Add students to ${batch.name}`} onClose={onClose} wide>
      <div className="bb-many-bar">
        <input className="toolbar-select" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, registration ID or course…" aria-label="Search students" />
        {hasCourse && <label className="checkbox-row"><input type="checkbox" checked={sameCourse} onChange={(e) => setSameCourse(e.target.checked)} /> Only {batch.course ?? 'this course'}</label>}
        <label className="checkbox-row"><input type="checkbox" checked={noBatch} onChange={(e) => setNoBatch(e.target.checked)} /> Only students in no batch</label>
      </div>
      <div className="table-scroll bb-many">
        <table>
          <thead><tr>
            <th style={{ width: 34 }}><input type="checkbox" aria-label="Tick all shown" checked={allOn} disabled={!can.length} onChange={() => setPicked((p) => { const n = new Set(p); for (const r of can) { if (allOn) n.delete(r.registrationId); else n.add(r.registrationId) } return n })} /></th>
            <th>Student</th><th>Course</th><th>Class time</th><th>Batch now</th>
          </tr></thead>
          <tbody>
            {rows === null && !error && <tr><td colSpan={5} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>Loading…</td></tr>}
            {shown.map((r) => (
              <tr key={r.registrationId} className={r.noFit ? 'bb-many-off' : picked.has(r.registrationId) ? 'bb-many-on' : undefined} onClick={() => !r.noFit && flip(r.registrationId)}>
                <td><input type="checkbox" aria-label={`Tick ${r.name}`} checked={picked.has(r.registrationId)} disabled={!!r.noFit} onChange={() => flip(r.registrationId)} onClick={(e) => e.stopPropagation()} /></td>
                <td><strong>{r.name}</strong><span style={{ display: 'block' }}>{r.regNo}</span></td>
                <td>{r.course ?? '—'}</td>
                <td>{r.classTime ?? <small>not set</small>}{r.noFit && <small className="text-amber" style={{ display: 'block' }}>{r.noFit}</small>}</td>
                <td>{r.batches.length ? r.batches.join(', ') : <span className="status-badge status-amber"><span className="status-dot" />No batch</span>}</td>
              </tr>
            ))}
            {rows !== null && !shown.length && <tr><td colSpan={5} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>No student matches.{sameCourse && hasCourse ? ' Untick “Only this course” to see every course.' : ''}</td></tr>}
          </tbody>
        </table>
      </div>
      {failed.length > 0 && <ul className="bb-many-failed">{failed.map((f, i) => <li key={i}><b>{f.name}</b>: {f.error}</li>)}</ul>}
      <Err msg={error} />
      <div className="modal-actions" style={{ alignItems: 'flex-end' }}>
        <label style={{ marginRight: 'auto' }}>Joins the batch on<DateInput type="date" value={joinOn} onChange={(e) => setJoinOn(e.target.value || today())} aria-label="Joins the batch on" /></label>
        {seatsLeft != null && <small className={picked.size > seatsLeft ? 'text-amber' : undefined}>{seatsLeft} seat{seatsLeft === 1 ? '' : 's'} left</small>}
        <button type="button" className="button secondary" onClick={onClose}>Close</button>
        <button type="button" className="button primary" disabled={!picked.size || pending} onClick={add}><UserPlus size={15} /> {pending ? 'Adding…' : `Add ${picked.size || ''} student${picked.size === 1 ? '' : 's'}`}</button>
      </div>
    </Modal>
  )
}

function BatchForm({ catalogs, trainers, edit, canOnline = false, onClose, onDone }: { catalogs: Catalogs; trainers: TrainerOpt[]; edit?: BatchEdit; canOnline?: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [deptId, setDeptId] = useState(edit?.departmentId ?? '')
  const [active, setActive] = useState(edit?.isActive ?? true)
  const [online, setOnline] = useState(edit?.isOnline ?? false)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const g = (fd: FormData, k: string) => { const v = String(fd.get(k) ?? '').trim(); return v || null }
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    start(async () => {
      const days = fd.getAll('days').map(Number)
      const input = {
        name: g(fd, 'name') ?? '', departmentId: deptId, courseId: null, remark: g(fd, 'remark'), trainerId: g(fd, 'trainerId'), timing: g(fd, 'timing'), startDate: g(fd, 'startDate'),
        capacity: g(fd, 'capacity') ? Number(g(fd, 'capacity')) : null, days: days.length ? days : null, startTime: g(fd, 'startTime'), endTime: g(fd, 'endTime'), room: g(fd, 'room'),
      }
      const res = edit ? await updateBatchAction(edit.id, { ...input, isActive: active, isOnline: online }) : await createBatchAction({ ...input, isOnline: online })
      if (!res.ok) return setError(res.error)
      onDone(edit ? 'Batch saved' : 'Batch created')
    })
  }
  return (
    <Modal title={edit ? `Edit batch — ${edit.name}` : 'New batch'} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label>Batch name<span className="required-mark">*</span><input name="name" required placeholder="e.g. CSE Morning" defaultValue={edit?.name} /></label>
          <label>Department<span className="required-mark">*</span><select value={deptId} onChange={(e) => setDeptId(e.target.value)} required><option value="" disabled>Select department</option>{catalogs.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
          {!edit && <label>Trainer<select name="trainerId" defaultValue=""><option value="">{trainers.length ? '—' : 'No trainers yet'}</option>{trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
          <div style={{ gridColumn: '1 / -1' }}><span style={{ fontSize: 10, fontWeight: 600, color: '#58677c' }}>Class days (for the timetable)</span><DayPicks value={edit?.days} /></div>
          <label>Starts at<input name="startTime" type="time" defaultValue={edit?.startTime ?? ''} /></label>
          <label>Ends at<input name="endTime" type="time" defaultValue={edit?.endTime ?? ''} /></label>
          <label>Room<input name="room" placeholder="e.g. Lab 2" defaultValue={edit?.room ?? ''} /></label>
          <label>Timing note<input name="timing" placeholder="optional, e.g. alternate Saturdays" defaultValue={edit?.timing ?? ''} /></label>
          <label>Start date<DateInput name="startDate" type="date" defaultValue={edit?.startDate ?? ''} /></label>
          <label>Capacity<input name="capacity" type="number" min="1" defaultValue={edit?.capacity ?? ''} /></label>
          {canOnline && <label>Mode<select value={online ? 'online' : 'offline'} onChange={(e) => setOnline(e.target.value === 'online')}><option value="offline">Offline (classroom)</option><option value="online">Online (virtual, cross-branch)</option></select></label>}
          <label style={{ gridColumn: '1 / -1' }}>Remark<input name="remark" maxLength={300} placeholder="optional, anything to note about this batch" defaultValue={edit?.remark ?? ''} /></label>
          <p className="section-hint" style={{ gridColumn: '1 / -1', margin: 0 }}>A batch has no course or syllabus of its own: each student follows the syllabus of their own course, and their ticks go with them to any batch or trainer.</p>
          {edit && <label>Status<select value={active ? 'on' : 'off'} onChange={(e) => setActive(e.target.value === 'on')}><option value="on">Running</option><option value="off">Closed (course over)</option></select></label>}
        </div>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : edit ? 'Save batch' : 'Create batch'}</button></div>
      </form>
    </Modal>
  )
}

/** Ask a trainer of another branch to take this batch; they accept or decline in their own login. */
function AskTrainer({ batch, onClose, onDone }: { batch: BatchRow; onClose: () => void; onDone: (m: string) => void }) {
  const [list, setList] = useState<TrainerOption[] | null>(null)
  const [trainerId, setTrainerId] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => { otherBranchTrainersAction().then((r) => (r.ok ? setList(r.data ?? []) : setError(r.error))) }, [])
  const branches = [...new Set((list ?? []).map((t) => t.branch))]
  return (
    <Modal title={`Trainer from another branch — ${batch.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await requestTrainerAction(batch.id, trainerId, note || null); if (!r.ok) return setError(r.error); onDone('Request sent: the trainer accepts it in their login') }) }}>
        <p className="section-hint" style={{ margin: '-8px 0 12px' }}>The trainer sees this request in their login. Once they accept, they become this batch’s trainer and mark its attendance and grades. Only this batch’s students are shown to them.</p>
        <div className="wl-form">
          <label className="wide">Trainer<span className="required-mark">*</span>
            <select required value={trainerId} onChange={(e) => setTrainerId(e.target.value)} disabled={!list}>
              <option value="">{list ? (list.length ? 'Choose a trainer…' : 'No trainers in other branches') : 'Loading…'}</option>
              {branches.map((b) => <optgroup key={b} label={b}>{list!.filter((t) => t.branch === b).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>)}
            </select>
          </label>
          <label className="wide">Note for the trainer<textarea rows={2} maxLength={300} placeholder="e.g. Weekend batch, 6 students, from 15 October" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </div>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending || !trainerId}>{pending ? 'Sending…' : 'Send request'}</button></div>
      </form>
    </Modal>
  )
}
