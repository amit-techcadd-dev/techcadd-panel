'use client'
// Leaves (HR): applications waiting for a decision, every application of the year, and each employee's paid-leave
// balance. Approving / turning down needs "Approve leaves"; nobody decides their own.
import { useState, useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { Check, Plus, X } from 'lucide-react'
import { cancelLeaveAction, decideLeaveAction } from '@/app/hr-leave-actions'
import { LeaveApplyForm, leaveDates, STATUS_LABEL, STATUS_TONE, type LeaveEmployee } from '@/components/hr-leave-form'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import { Stat } from '@/components/summary-cards'
import type { Balance, LeaveRow } from '@/modules/hr/leaves'

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export function HrLeavesPanel({ leaves, balances, employees, year, status, me, today, can }: {
  leaves: LeaveRow[]; balances: Balance[]; employees: LeaveEmployee[]; year: number; status: string; me: string; today: string
  can: { approve: boolean }
}) {
  const router = useNavRouter()
  const notify = useNotify()
  const path = usePathname()
  const go = (p: { year?: number; status?: string }) => {
    const v = { year: String(p.year ?? year), status: p.status ?? status }
    router.push(`${path}?${new URLSearchParams(Object.entries(v).filter(([, x]) => x))}`)
  }
  const [applying, setApplying] = useState(false)
  const [deciding, setDeciding] = useState<{ row: LeaveRow; approve: boolean } | null>(null)
  const [pending, start] = useTransition()
  const waiting = leaves.filter((l) => l.status === 'pending')
  const rest = status ? leaves : leaves.filter((l) => l.status !== 'pending')
  const yr = Number(today.slice(0, 4))

  const cancel = (id: string) => start(async () => {
    const r = await cancelLeaveAction(id)
    if (!r.ok) return notify(r.error)
    notify('Leave cancelled'); router.refresh()
  })

  const row = (l: LeaveRow, actions: boolean) => (
    <tr key={l.id}>
      <td><strong>{l.name}</strong>{l.empCode && <small>{l.empCode}</small>}</td>
      <td>{leaveDates(l)}</td>
      <td>{l.kind === 'paid' ? 'Paid' : 'Unpaid'}</td>
      <td style={{ textAlign: 'right' }}>{l.days}</td>
      <td className="cal-remark" style={{ maxWidth: 280 }}>{l.reason}</td>
      <td><span className={STATUS_TONE[l.status]}>{STATUS_LABEL[l.status]}</span>
        {l.decidedBy && <small>by {l.decidedBy}{l.decidedAt ? `, ${when(l.decidedAt)}` : ''}</small>}
        {l.decisionNote && <small>“{l.decisionNote}”</small>}</td>
      <td><small>{when(l.appliedAt)}{!l.appliedBySelf && l.appliedBy ? ` · by ${l.appliedBy}` : ''}</small></td>
      <td>
        <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
          {actions && can.approve && l.userId !== me && <>
            <button type="button" className="button primary" style={{ padding: '4px 10px' }} disabled={pending} onClick={() => setDeciding({ row: l, approve: true })}><Check size={14} /> Approve</button>
            <button type="button" className="filter-button" disabled={pending} onClick={() => setDeciding({ row: l, approve: false })}><X size={14} /> Turn down</button>
          </>}
          {l.status === 'pending' && l.userId === me && <button type="button" className="filter-button" disabled={pending} onClick={() => cancel(l.id)}>Cancel</button>}
        </div>
      </td>
    </tr>
  )
  const head = <thead><tr><th>Employee</th><th>Dates</th><th>Kind</th><th style={{ textAlign: 'right' }}>Days</th><th>Reason</th><th>Status</th><th>Applied</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">HR / Leaves</p>
          <h1>Leaves</h1>
          <p className="subheading">Leave applications to decide, and each employee’s paid leaves for {year}. Days are working days: weekly off and holidays are not counted.</p>
        </div>
        <div className="row-actions">
          <label className="filter-button" style={{ gap: 6 }}>Year
            <select value={year} onChange={(e) => go({ year: Number(e.target.value) })} style={{ border: 0, background: 'transparent' }}>
              {[yr + 1, yr, yr - 1, yr - 2].map((y) => <option key={y} value={y}>{y}</option>)}
            </select></label>
          {can.approve && employees.length > 0 && <button type="button" className="button primary" onClick={() => setApplying(true)}><Plus size={16} /> Apply for someone</button>}
        </div>
      </div>

      <div className="table-summary">
        <Stat value={waiting.length} tone={waiting.length ? 'text-amber' : ''} label="Waiting for a decision" />
        <Stat value={leaves.filter((l) => l.status === 'approved').reduce((n, l) => n + l.days, 0)} tone="text-green" label={`Leave days approved in ${year}`} />
        <Stat value={balances.length} label="Employees" />
      </div>

      {can.approve && (
        <div className="panel table-panel">
          <div className="panel-header"><div><h2>Waiting for a decision</h2><span>{waiting.length ? 'Approve or turn down (with a reason). Your own leave is decided by someone else.' : 'Nothing waiting.'}</span></div></div>
          {waiting.length > 0 && <div className="table-scroll"><table>{head}<tbody>{waiting.map((l) => row(l, true))}</tbody></table></div>}
        </div>
      )}

      <div className="panel table-panel">
        <div className="panel-header">
          <div><h2>Paid-leave balance {year}</h2><span>Allowance a year (the employee’s own, else the branch’s), approved, waiting, and what is left.</span></div>
        </div>
        <div className="table-scroll"><table>
          <thead><tr><th>Employee</th><th style={{ textAlign: 'right' }}>Allowance</th><th style={{ textAlign: 'right' }}>Taken</th><th style={{ textAlign: 'right' }}>Waiting</th><th style={{ textAlign: 'right' }}>Left</th></tr></thead>
          <tbody>
            {balances.map((b) => (
              <tr key={b.userId}>
                <td><strong>{b.name}</strong><small>{b.empCode}</small></td>
                <td style={{ textAlign: 'right' }}>{b.allowance}</td>
                <td style={{ textAlign: 'right' }}>{b.used}</td>
                <td style={{ textAlign: 'right' }} className={b.pending ? 'text-amber' : ''}>{b.pending}</td>
                <td style={{ textAlign: 'right' }}><strong className={b.left <= 0 ? 'text-red' : 'text-green'}>{b.left}</strong></td>
              </tr>
            ))}
            {!balances.length && <tr><td colSpan={5} style={{ textAlign: 'center', padding: 24, color: '#8b98aa' }}>No employees yet. Add them on the Employees page.</td></tr>}
          </tbody>
        </table></div>
      </div>

      <div className="panel table-panel">
        <div className="panel-header">
          <div><h2>Applications {year}</h2><span>{rest.length} application{rest.length === 1 ? '' : 's'}{status ? ` · ${STATUS_LABEL[status]}` : ''}.</span></div>
          <div className="row-actions">
            {['', 'pending', 'approved', 'rejected', 'cancelled'].map((s) => (
              <button key={s || 'all'} type="button" className={`filter-button${status === s ? ' active' : ''}`} onClick={() => go({ status: s })}>{s ? STATUS_LABEL[s] : 'All'}</button>
            ))}
          </div>
        </div>
        <div className="table-scroll"><table>{head}<tbody>
          {rest.map((l) => row(l, l.status === 'pending'))}
          {!rest.length && <tr><td colSpan={8} style={{ textAlign: 'center', padding: 24, color: '#8b98aa' }}>No applications.</td></tr>}
        </tbody></table></div>
      </div>

      {applying && <LeaveApplyForm today={today} employees={employees} onClose={() => setApplying(false)} onDone={(m) => { setApplying(false); notify(m); router.refresh() }} />}
      {deciding && <DecideForm row={deciding.row} approve={deciding.approve} onClose={() => setDeciding(null)} onDone={(m) => { setDeciding(null); notify(m); router.refresh() }} />}
    </section>
  )
}

function DecideForm({ row, approve, onClose, onDone }: { row: LeaveRow; approve: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const submit = () => start(async () => {
    setErr('')
    const r = await decideLeaveAction(row.id, approve, note)
    if (!r.ok) return setErr(r.error)
    onDone(approve ? `Leave of ${row.name} approved` : `Leave of ${row.name} turned down`)
  })
  return (
    <Modal title={approve ? 'Approve leave' : 'Turn down leave'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); submit() }}>
        <p className="section-hint" style={{ marginTop: 0 }}><strong>{row.name}</strong> · {leaveDates(row)} · {row.kind === 'paid' ? 'Paid' : 'Unpaid'} · {row.days} day{row.days === 1 ? '' : 's'}<br />“{row.reason}”</p>
        <div className="wl-form">
          <label className="wide">{approve ? 'Note (optional)' : 'Why it is turned down'}{!approve && <span className="required-mark">*</span>}
            <textarea rows={3} required={!approve} minLength={approve ? 0 : 3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : approve ? 'Approve' : 'Turn down'}</button></div>
      </form>
    </Modal>
  )
}
