'use client'
// Requests from Trainers: new class times waiting for the counselor, students a trainer asks to move to another trainer
// (the academic manager moves them), and students whose course the trainer says is complete.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeftRight, Award, Check, Clock, MapPin, Search, Users, X } from 'lucide-react'
import { daysText, timeText } from '@/components/batch-browser'
import { cancelTrainerChangeAction, closeCompleteAskAction, decideTimeAskAction, decideTrainerChangeAction } from '@/app/actions'
import { Err, Modal } from '@/components/modal'
import { useNotify } from '@/components/panel-shell'
import type { CompleteAsk, TimeAsk } from '@/modules/academics/trainer-asks'
import type { TrainerChange } from '@/modules/academics/trainer-change'

/** A batch a student can be moved into. */
export type MoveTarget = { id: string; name: string; course: string | null; department?: string | null; trainer: string | null; timing: string | null; days?: number[] | null; startTime?: string | null; endTime?: string | null; branch?: string | null; isOnline?: boolean; members: number; capacity: number | null }

const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export function TrainerRequestsPanel({ time, timeDone, complete, completeDone, change = [], changeDone = [], targets = [], canDecide, canClose, canComplete = false, canMove = false, me }: {
  time: TimeAsk[]; timeDone: TimeAsk[]; complete: CompleteAsk[]; completeDone: CompleteAsk[]; canDecide: boolean; canClose: boolean
  change?: TrainerChange[]; changeDone?: TrainerChange[]; targets?: MoveTarget[]
  /** may move students between batches (Batches: add / remove students) */
  canMove?: boolean; me?: string
  /** may complete a course: the button marks the registration completed too */
  canComplete?: boolean
}) {
  const [tab, setTab] = useState<'time' | 'change' | 'complete'>(change.length && !time.length ? 'change' : complete.length && !time.length ? 'complete' : 'time')
  const [moving, setMoving] = useState<TrainerChange | null>(null)
  const [refusing, setRefusing] = useState<TrainerChange | null>(null)
  const [past, setPast] = useState(false)
  const [rejecting, setRejecting] = useState<TimeAsk | null>(null)
  const [pending, start] = useTransition()
  const notify = useNotify()
  const router = useRouter()
  const go = (fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) => start(async () => { const r = await fn(); if (!r.ok) return notify(r.error ?? 'Could not save'); notify(msg); router.refresh() })
  const tl = past ? timeDone : time, cl = past ? completeDone : complete, ml = past ? changeDone : change
  return (
    <section className="page-container">
      <div className="page-heading"><div><p className="eyebrow">Teaching / Requests from Trainers</p><h1>Requests from Trainers</h1>
        <p className="subheading">A student’s new class time (the counselor approves it and the registration changes) and students whose course the trainer says is complete (attendance, syllabus and project already checked).</p></div></div>
      <div className="cd-tabs" role="tablist" style={{ marginBottom: 12 }}>
        <button type="button" role="tab" aria-selected={tab === 'time'} className={tab === 'time' ? 'on' : ''} onClick={() => setTab('time')}><Clock size={14} /> New class time {time.length ? `(${time.length})` : ''}</button>
        <button type="button" role="tab" aria-selected={tab === 'change'} className={tab === 'change' ? 'on' : ''} onClick={() => setTab('change')}><ArrowLeftRight size={14} /> Change trainer {change.length ? `(${change.length})` : ''}</button>
        <button type="button" role="tab" aria-selected={tab === 'complete'} className={tab === 'complete' ? 'on' : ''} onClick={() => setTab('complete')}><Award size={14} /> Course complete {complete.length ? `(${complete.length})` : ''}</button>
        <label className="checkbox-row" style={{ marginLeft: 'auto', fontSize: 13 }}><input type="checkbox" checked={past} onChange={(e) => setPast(e.target.checked)} /> Answered (last 60 days)</label>
      </div>
      <div className="panel table-panel"><div className="table-scroll">
        {tab === 'time' ? (
          !tl.length ? <p className="section-hint" style={{ padding: 16 }}>{past ? 'Nothing answered in the last 60 days.' : 'No new class time waiting.'}</p> : <table>
            <thead><tr><th>Student</th><th>Batch</th><th>Now</th><th>Asked</th><th>Trainer</th><th>{past ? 'Answer' : ''}</th></tr></thead>
            <tbody>{tl.map((q) => (
              <tr key={q.id}>
                <td><strong>{q.student}</strong><small style={{ display: 'block' }}>{q.regNo}</small></td>
                <td>{q.batch ?? '—'}</td>
                <td>{q.now ?? <small>not set</small>}</td>
                <td><strong>{q.asked}</strong>{q.days && <small style={{ display: 'block' }}>{q.days} days a week</small>}{q.note && <small style={{ display: 'block' }}>“{q.note}”</small>}</td>
                <td>{q.by}<small style={{ display: 'block' }}>{when(q.at)}</small></td>
                <td>{past ? <><span className={`status-badge status-${q.status === 'approved' ? 'green' : 'red'}`}><span className="status-dot" />{q.status === 'approved' ? 'Approved' : 'Turned down'}</span><small style={{ display: 'block' }}>{q.decidedBy}{q.decisionNote ? ` · ${q.decisionNote}` : ''}</small></>
                  : canDecide ? <div style={{ display: 'flex', gap: 4 }}>
                    <button type="button" className="button primary" style={{ padding: '4px 10px' }} disabled={pending} onClick={() => go(() => decideTimeAskAction(q.id, true, null), `${q.student}’s class time is now ${q.asked}`)}><Check size={13} /> Approve</button>
                    <button type="button" className="filter-button" disabled={pending} onClick={() => setRejecting(q)}><X size={13} /> Turn down</button></div>
                  : <small>Waiting for the counselor</small>}</td>
              </tr>))}</tbody>
          </table>
        ) : tab === 'change' ? (
          !ml.length ? <p className="section-hint" style={{ padding: 16 }}>{past ? 'Nothing answered in the last 60 days.' : 'No trainer change waiting.'}</p> : <table>
            <thead><tr><th>Student</th><th>Now in</th><th>Asked by</th><th>{past ? 'Answer' : ''}</th></tr></thead>
            <tbody>{ml.map((q) => (
              <tr key={q.id}>
                <td><strong>{q.student}</strong><small style={{ display: 'block' }}>{q.regNo}{q.course ? ` · ${q.course}` : ''}</small></td>
                <td>{q.batch}<small style={{ display: 'block' }}>Trainer: {q.trainer ?? '—'}{!q.stillThere && q.status === 'pending' ? ' · no longer in it' : ''}</small></td>
                <td>{q.by}<small style={{ display: 'block' }}>{when(q.at)}</small>{q.note && <small style={{ display: 'block' }}>“{q.note}”</small>}</td>
                <td>{past ? <><span className={`status-badge status-${q.status === 'moved' ? 'green' : q.status === 'cancelled' ? 'gray' : 'red'}`}><span className="status-dot" />{q.status === 'moved' ? `Moved to ${q.toBatch ?? 'another batch'}` : q.status === 'cancelled' ? 'Taken back' : 'Turned down'}</span><small style={{ display: 'block' }}>{q.decidedBy}{q.decisionNote ? ` · ${q.decisionNote}` : ''}</small></>
                  : canMove ? <div style={{ display: 'flex', gap: 4 }}>
                    <button type="button" className="button primary" style={{ padding: '4px 10px' }} disabled={pending} onClick={() => setMoving(q)}><ArrowLeftRight size={13} /> Move to a batch</button>
                    <button type="button" className="filter-button" disabled={pending} onClick={() => setRefusing(q)}><X size={13} /> Turn down</button></div>
                  : q.byId === me ? <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}><small>Waiting for the academic manager</small>
                    <button type="button" className="link-button" disabled={pending} onClick={() => go(() => cancelTrainerChangeAction(q.id), 'Request taken back')}>Take back</button></div>
                  : <small>Waiting for the academic manager</small>}</td>
              </tr>))}</tbody>
          </table>
        ) : (
          !cl.length ? <p className="section-hint" style={{ padding: 16 }}>{past ? 'Nothing closed in the last 60 days.' : 'No course-complete request open.'}</p> : <table>
            <thead><tr><th>Student</th><th>Course &amp; batch</th><th>Checked</th><th>Trainer</th><th /></tr></thead>
            <tbody>{cl.map((q) => (
              <tr key={q.id}>
                <td><strong>{q.student}</strong><small style={{ display: 'block' }}>{q.regNo} · {q.regStatus}</small></td>
                <td>{q.course ?? '—'}<small style={{ display: 'block' }}>{q.batch ?? ''}</small></td>
                <td><small style={{ display: 'block' }}>Attendance {q.checks.attendance.pct}% (min {q.checks.attendance.min}%)</small><small style={{ display: 'block' }}>Syllabus {q.checks.syllabus.covered}/{q.checks.syllabus.total}</small><small style={{ display: 'block' }}>Project approved</small></td>
                <td>{q.by}<small style={{ display: 'block' }}>{when(q.at)}</small></td>
                <td>{q.status === 'open' && canClose ? (canComplete && (q.regStatus === 'active' || q.regStatus === 'on hold' || q.regStatus === 'on_hold')
                    ? <button type="button" className="button primary" style={{ padding: '4px 10px' }} disabled={pending} title="Marks the course completed (the trainer's checks passed) and closes the request" onClick={() => go(() => closeCompleteAskAction(q.id), `${q.student}: course marked completed`)}><Check size={13} /> Mark completed</button>
                    : <button type="button" className="filter-button" disabled={pending} title="The completion and certificate are taken care of" onClick={() => go(() => closeCompleteAskAction(q.id), `${q.student}: marked done`)}><Check size={13} /> Done</button>)
                  : <span className={`status-badge status-${q.status === 'open' ? 'amber' : 'green'}`}><span className="status-dot" />{q.status === 'open' ? 'Sent' : 'Done'}</span>}</td>
              </tr>))}</tbody>
          </table>
        )}
      </div></div>
      {moving && <MoveModal q={moving} targets={targets} onClose={() => setMoving(null)} onDone={(to) => { notify(`${moving.student} moved to ${to}: attendance and syllabus kept`); setMoving(null); router.refresh() }} />}
      {refusing && <RefuseChangeModal q={refusing} onClose={() => setRefusing(null)} onDone={() => { notify('Turned down'); setRefusing(null); router.refresh() }} />}
      {rejecting && <RejectModal q={rejecting} onClose={() => setRejecting(null)} onDone={() => { notify('Turned down'); setRejecting(null); router.refresh() }} />}
    </section>
  )
}

function RejectModal({ q, onClose, onDone }: { q: TimeAsk; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title={`Turn down — ${q.student}`} onClose={onClose}>
      <label className="form-grid" style={{ gridTemplateColumns: '1fr' }}>Why (the trainer sees it)<span className="required-mark">*</span><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
      <Err msg={error} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button primary" disabled={pending || note.trim().length < 3} onClick={() => start(async () => { const r = await decideTimeAskAction(q.id, false, note); if (!r.ok) return setError(r.error); onDone() })}>Turn down</button></div>
    </Modal>
  )
}

/** Moves the student into another batch (its trainer teaches them from now on); attendance and syllabus stay. */
function MoveModal({ q, targets, onClose, onDone }: { q: TrainerChange; targets: MoveTarget[]; onClose: () => void; onDone: (to: string) => void }) {
  const [to, setTo] = useState('')
  const [find, setFind] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const t = find.trim().toLowerCase()
  const list = targets.filter((b) => b.id !== q.batchId && (!t || `${b.name} ${b.department ?? ''} ${b.trainer ?? ''} ${b.branch ?? ''} ${b.isOnline ? 'online' : 'offline'}`.toLowerCase().includes(t)))
  const picked = targets.find((b) => b.id === to)
  const full = (b: MoveTarget) => !!b.capacity && b.members >= b.capacity
  return (
    <Modal title={`Move ${q.student} to another trainer`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 12px' }}>Now in <strong>{q.batch}</strong> (trainer {q.trainer ?? '—'}). Pick the batch of the new trainer: the student joins it today and leaves {q.batch}. Their attendance and every topic ticked so far stay with them.</p>
      <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
        <label style={{ position: 'relative' }}>Find a batch
          <Search size={14} style={{ position: 'absolute', left: 10, bottom: 11, color: '#8b98aa', pointerEvents: 'none' }} />
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Batch, trainer, branch, online…" style={{ paddingLeft: 30 }} autoFocus />
        </label>
        <div>
          <span style={{ fontSize: 10, fontWeight: 600, color: '#58677c' }}>New batch<span className="required-mark">*</span> · {list.length} batch{list.length === 1 ? '' : 'es'}</span>
          <div role="radiogroup" aria-label="New batch" style={{ display: 'grid', gap: 6, maxHeight: 300, overflowY: 'auto', marginTop: 4, paddingRight: 2 }}>
            {list.map((b) => {
              const on = b.id === to, when = [daysText(b.days), timeText({ startTime: b.startTime ?? null, endTime: b.endTime ?? null, timing: b.timing })].filter(Boolean).join(' · ')
              return (
                <button key={b.id} type="button" role="radio" aria-checked={on} disabled={full(b)} onClick={() => setTo(b.id)}
                  title={full(b) ? 'This batch is full' : undefined}
                  style={{ display: 'grid', gridTemplateColumns: '18px 1fr auto', gap: 10, alignItems: 'center', textAlign: 'left', width: '100%', padding: '9px 11px', borderRadius: 10, cursor: full(b) ? 'not-allowed' : 'pointer', opacity: full(b) ? 0.55 : 1,
                    border: `1.5px solid ${on ? '#4a4af4' : 'rgba(148,163,184,0.35)'}`, background: on ? 'rgba(74,74,244,0.07)' : 'transparent', color: 'inherit', font: 'inherit' }}>
                  <span aria-hidden style={{ width: 16, height: 16, borderRadius: '50%', border: `2px solid ${on ? '#4a4af4' : '#94a3b8'}`, display: 'grid', placeItems: 'center' }}>{on && <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#4a4af4' }} />}</span>
                  <span style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.name}{b.isOnline && <span className="bb-tag" style={{ marginLeft: 6 }}>Online</span>}</strong>
                    <small style={{ display: 'block', color: b.trainer ? undefined : '#b45309' }}>Trainer: {b.trainer ?? 'no trainer yet'}{b.department ? ` · ${b.department}` : ''}</small>
                    {(when || b.branch) && <small style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 10px', color: '#8b98aa' }}>{when && <span><Clock size={11} style={{ verticalAlign: -1 }} /> {when}</span>}{b.branch && <span><MapPin size={11} style={{ verticalAlign: -1 }} /> {b.branch}</span>}</small>}
                  </span>
                  <small style={{ whiteSpace: 'nowrap', fontWeight: 600, color: full(b) ? '#dc2626' : '#58677c' }}><Users size={12} style={{ verticalAlign: -2 }} /> {b.members}{b.capacity ? `/${b.capacity}` : ''}{full(b) ? ' · Full' : ''}</small>
                </button>
              )
            })}
            {!list.length && <p className="section-hint" style={{ margin: 0, padding: '10px 0' }}>{t ? `No batch matches “${find.trim()}”.` : 'No other batch yet. Make the new trainer’s batch under Batches first.'}</p>}
          </div>
        </div>
        {picked && <p className="tp-note-line" style={{ margin: 0 }}>{q.student} moves to <strong>{picked.name}</strong> ({picked.trainer ?? 'no trainer yet'}) today.</p>}
        <label>Note (the trainer sees it)<input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <Err msg={error} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button primary" disabled={pending || !to} onClick={() => start(async () => { const r = await decideTrainerChangeAction(q.id, to, note || null); if (!r.ok) return setError(r.error); onDone(picked?.name ?? 'the new batch') })}><ArrowLeftRight size={14} /> {pending ? 'Moving…' : picked ? `Move to ${picked.name}` : 'Move'}</button></div>
    </Modal>
  )
}

function RefuseChangeModal({ q, onClose, onDone }: { q: TrainerChange; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title={`Turn down — ${q.student}`} onClose={onClose}>
      <label className="form-grid" style={{ gridTemplateColumns: '1fr' }}>Why (the trainer sees it)<span className="required-mark">*</span><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
      <Err msg={error} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button primary" disabled={pending || note.trim().length < 3} onClick={() => start(async () => { const r = await decideTrainerChangeAction(q.id, null, note); if (!r.ok) return setError(r.error); onDone() })}>Turn down</button></div>
    </Modal>
  )
}
