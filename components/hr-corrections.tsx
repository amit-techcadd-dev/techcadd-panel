'use client'
// Staff Attendance's other views: attendance corrections asked for by employees (approve / turn down), and the
// monthly summary (one row per employee, with the CSV). Also the employee's own "Ask to correct a day" form (My HR).
import { useState, useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { Check, ChevronLeft, ChevronRight, Download, FilePenLine, X } from 'lucide-react'
import { cancelCorrectionAction, decideCorrectionAction, monthlySummarySheetAction, requestCorrectionAction } from '@/app/hr-correction-actions'
import { DateInput } from '@/components/date-input'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import type { CorrectionRow, MonthSummary } from '@/modules/hr/corrections'
import { ampm, duration } from '@/modules/hr/days'

const fmtDay = (k: string) => new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const fmtWhen = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
const shiftMonth = (ym: string, n: number) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7) }
export const CORRECTION_STATUS: Record<CorrectionRow['status'], [string, string]> = {
  pending: ['Waiting', 'text-amber'], approved: ['Approved', 'text-green'], rejected: ['Turned down', 'text-red'], cancelled: ['Cancelled', ''],
}

/** The three views of Staff Attendance, kept in the address. */
export function AttendanceTabs({ view, waiting, branch }: { view: 'days' | 'corrections' | 'summary'; waiting: number; branch: string }) {
  const q = branch ? `&branch=${branch}` : ''
  const tab = (v: string, label: React.ReactNode) => (
    <a href={`/hr/attendance?view=${v}${q}`} className={view === v ? 'button primary' : 'filter-button'} style={{ textDecoration: 'none' }}>{label}</a>
  )
  return (
    <div className="page-container" style={{ paddingBottom: 0 }}>
      <div className="row-actions" role="tablist" aria-label="Staff Attendance views">
        {tab('days', 'Day by day')}
        {tab('corrections', <>Corrections{waiting > 0 && <span className="status-pill" style={{ marginLeft: 6 }}>{waiting}</span>}</>)}
        {tab('summary', 'Monthly summary')}
      </div>
    </div>
  )
}

export function CorrectionsPanel({ rows, canDecide, me, multiBranch }: { rows: CorrectionRow[]; canDecide: boolean; me: string; multiBranch: boolean }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [deciding, setDeciding] = useState<{ row: CorrectionRow; approve: boolean } | null>(null)
  const waiting = rows.filter((r) => r.status === 'pending')
  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">HR / Staff Attendance</p>
          <h1>Attendance corrections</h1>
          <p className="subheading">Days employees asked to fix from My HR (forgot to tap, the reader was off). Approving writes the times they gave, marked “Edited”. {waiting.length ? `${waiting.length} waiting.` : 'Nothing waiting.'}</p>
        </div>
      </div>
      <div className="panel table-panel">
        <div className="table-scroll"><table>
          <thead><tr><th>Day</th><th>Employee</th><th>Asked for</th><th>Recorded now</th><th>Why</th><th>Status</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
          <tbody>
            {rows.map((c) => {
              const [label, tone] = CORRECTION_STATUS[c.status]
              const own = c.userId === me
              return (
                <tr key={c.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtDay(c.day)}<small>asked {fmtWhen(c.requestedAt)}</small></td>
                  <td><strong>{c.name}</strong><small>{c.empCode}</small></td>
                  <td style={{ whiteSpace: 'nowrap' }}>{c.checkIn ? `In ${ampm(c.checkIn)}` : ''}{c.checkIn && c.checkOut ? ' · ' : ''}{c.checkOut ? `Out ${ampm(c.checkOut)}` : ''}</td>
                  <td style={{ whiteSpace: 'nowrap', color: '#64748b' }}>{c.nowIn ? `In ${ampm(c.nowIn)}` : 'No check-in'}{c.nowOut ? ` · Out ${ampm(c.nowOut)}` : ''}</td>
                  <td className="cal-remark" style={{ maxWidth: 260 }}>{c.reason}</td>
                  <td><span className={tone}>{label}</span>{c.decidedBy && <small>{c.decidedBy}{c.decisionNote ? `: “${c.decisionNote}”` : ''}</small>}</td>
                  <td>
                    {c.status === 'pending' && canDecide && !own && (
                      <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                        <button type="button" className="filter-button" onClick={() => setDeciding({ row: c, approve: false })}><X size={14} /> Turn down</button>
                        <button type="button" className="button primary" onClick={() => setDeciding({ row: c, approve: true })}><Check size={14} /> Approve</button>
                      </div>
                    )}
                    {c.status === 'pending' && own && <small>Your own: someone else decides</small>}
                  </td>
                </tr>
              )
            })}
            {!rows.length && <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>No corrections asked for in the last 60 days.</td></tr>}
          </tbody>
        </table></div>
      </div>
      {multiBranch && <p className="section-hint">All branches. Pick a branch on Day by day to narrow this down.</p>}
      {deciding && <Decide row={deciding.row} approve={deciding.approve} onClose={() => setDeciding(null)} onDone={(m) => { setDeciding(null); notify(m); router.refresh() }} />}
    </section>
  )
}

function Decide({ row, approve, onClose, onDone }: { row: CorrectionRow; approve: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const save = () => start(async () => {
    setErr('')
    const r = await decideCorrectionAction({ id: row.id, approve, note: note.trim() || null })
    if (!r.ok) return setErr(r.error)
    onDone(approve ? `${row.name}, ${fmtDay(row.day)}: corrected` : `${row.name}'s request turned down`)
  })
  return (
    <Modal title={`${approve ? 'Approve' : 'Turn down'} · ${row.name}`} onClose={onClose}>
      <p className="section-hint" style={{ marginTop: 0 }}>{fmtDay(row.day)}: {row.checkIn ? `in ${ampm(row.checkIn)}` : ''}{row.checkIn && row.checkOut ? ', ' : ''}{row.checkOut ? `out ${ampm(row.checkOut)}` : ''}. “{row.reason}”</p>
      <div className="wl-form">
        <label className="wide">{approve ? 'Note (optional)' : <>Why it is turned down<span className="required-mark">*</span></>}<textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="filter-button" onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={busy || (!approve && note.trim().length < 3)} onClick={save}>{busy ? 'Saving…' : approve ? 'Approve and write the times' : 'Turn down'}</button></div>
    </Modal>
  )
}

export function MonthlySummaryPanel({ s, canExport, multiBranch }: { s: MonthSummary; canExport: boolean; multiBranch: boolean }) {
  const router = useNavRouter()
  const notify = useNotify()
  const path = usePathname()
  const [busy, start] = useTransition()
  const go = (ym: string) => router.push(`${path}?view=summary&month=${ym}${s.branchId ? `&branch=${s.branchId}` : ''}`)
  const download = () => start(async () => {
    const r = await monthlySummarySheetAction({ month: s.month, branchId: s.branchId })
    if (!r.ok) return notify(r.error)
    const url = URL.createObjectURL(new Blob([r.data!.csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a'); a.href = url; a.download = r.data!.name; document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  })
  const thisMonth = new Date().toISOString().slice(0, 7)
  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">HR / Staff Attendance</p>
          <h1>Monthly summary · {monthName(s.month)}</h1>
          <p className="subheading">One row per employee{multiBranch ? ', every branch' : ''}: days of each kind up to {fmtDay(s.to)}, leave by type, late days, time deducted and hours worked.</p>
        </div>
        <div className="row-actions">
          <button type="button" className="filter-button icon-only" aria-label="Previous month" onClick={() => go(shiftMonth(s.month, -1))}><ChevronLeft size={16} /></button>
          {s.month < thisMonth && <button type="button" className="filter-button icon-only" aria-label="Next month" onClick={() => go(shiftMonth(s.month, 1))}><ChevronRight size={16} /></button>}
          {canExport && <button type="button" className="filter-button" disabled={busy} onClick={download}><Download size={15} /> Download sheet</button>}
        </div>
      </div>
      <div className="panel table-panel">
        <div className="table-scroll"><table>
          <thead><tr><th>Employee</th>{multiBranch && <th>Branch</th>}<th>Present</th><th>Full</th><th>Half</th><th>Short</th><th>Absent</th><th>No out</th>{s.leaveKinds.map((k) => <th key={k}>{k}</th>)}<th>Late days</th><th>Deducted</th><th>Worked</th><th>Corrections</th></tr></thead>
          <tbody>
            {s.rows.map((r) => (
              <tr key={r.userId}>
                <td><strong>{r.name}</strong><small>{r.empCode}{r.department ? ` · ${r.department}` : ''}</small></td>
                {multiBranch && <td>{r.branch}</td>}
                <td>{r.present}</td><td className="text-green">{r.full}</td><td>{r.half}</td><td>{r.short}</td>
                <td className={r.absent ? 'text-red' : ''}>{r.absent}</td><td className={r.noCheckOut ? 'text-amber' : ''}>{r.noCheckOut}</td>
                {s.leaveKinds.map((k) => <td key={k}>{r.leave[k] ?? 0}</td>)}
                <td className={r.late ? 'text-amber' : ''}>{r.late}</td>
                <td className={r.deductionMins ? 'text-red' : ''}>{r.deductionMins ? duration(r.deductionMins) : '—'}</td>
                <td>{duration(r.workedMins)}</td>
                <td>{r.corrections || '—'}</td>
              </tr>
            ))}
            {!s.rows.length && <tr><td colSpan={12 + s.leaveKinds.length} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>No employees.</td></tr>}
          </tbody>
        </table></div>
      </div>
    </section>
  )
}

/** My HR: the employee's own correction requests, and "Ask to correct a day". */
export function MyCorrections({ rows, today }: { rows: CorrectionRow[]; today: string }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [asking, setAsking] = useState(false)
  const [busy, start] = useTransition()
  const cancel = (id: string) => start(async () => {
    const r = await cancelCorrectionAction(id)
    if (!r.ok) return notify(r.error)
    notify('Request cancelled'); router.refresh()
  })
  return (
    <div className="panel table-panel">
      <div className="panel-header">
        <div><h2>Attendance corrections</h2><span>Forgot to tap, or the reader was off? Ask HR to fix the day.</span></div>
        <button type="button" className="filter-button" onClick={() => setAsking(true)}><FilePenLine size={14} /> Ask to correct a day</button>
      </div>
      {rows.length > 0 && <div className="table-scroll"><table>
        <thead><tr><th>Day</th><th>Asked for</th><th>Why</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {rows.map((c) => {
            const [label, tone] = CORRECTION_STATUS[c.status]
            return (
              <tr key={c.id}>
                <td>{fmtDay(c.day)}</td>
                <td>{c.checkIn ? `In ${ampm(c.checkIn)}` : ''}{c.checkIn && c.checkOut ? ' · ' : ''}{c.checkOut ? `Out ${ampm(c.checkOut)}` : ''}</td>
                <td className="cal-remark" style={{ maxWidth: 260 }}>{c.reason}</td>
                <td><span className={tone}>{label}</span>{c.decisionNote && <small>“{c.decisionNote}”</small>}</td>
                <td style={{ textAlign: 'right' }}>{c.status === 'pending' && <button type="button" className="filter-button" disabled={busy} onClick={() => cancel(c.id)}>Cancel</button>}</td>
              </tr>
            )
          })}
        </tbody>
      </table></div>}
      {asking && <AskCorrection today={today} onClose={() => setAsking(false)} onDone={(m) => { setAsking(false); notify(m); router.refresh() }} />}
    </div>
  )
}

function AskCorrection({ today, onClose, onDone }: { today: string; onClose: () => void; onDone: (m: string) => void }) {
  const [day, setDay] = useState(today)
  const [inT, setIn] = useState('')
  const [outT, setOut] = useState('')
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const save = () => start(async () => {
    setErr('')
    const r = await requestCorrectionAction({ day, checkIn: inT || null, checkOut: outT || null, reason })
    if (!r.ok) return setErr(r.error)
    onDone('Sent to HR. You will see their answer here.')
  })
  return (
    <Modal title="Ask to correct a day" onClose={onClose}>
      <p className="section-hint" style={{ marginTop: 0 }}>Give the time(s) you really came in and / or left. HR checks and approves it; you can cancel it while it waits.</p>
      <div className="wl-form">
        <label className="wide">Day<span className="required-mark">*</span><DateInput type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} /></label>
        <label>Came in at<input type="time" value={inT} onChange={(e) => setIn(e.target.value)} /></label>
        <label>Left at<input type="time" value={outT} onChange={(e) => setOut(e.target.value)} /></label>
        <label className="wide">Why<span className="required-mark">*</span><textarea rows={3} maxLength={500} value={reason} placeholder="e.g. Forgot my card; came in at 9:05 (the branch manager saw me)" onChange={(e) => setReason(e.target.value)} /></label>
      </div>
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="filter-button" onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={busy || !day || (!inT && !outT) || reason.trim().length < 3} onClick={save}>{busy ? 'Sending…' : 'Send to HR'}</button></div>
    </Modal>
  )
}
