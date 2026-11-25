'use client'
// Leaves (HR): applications waiting for a decision, who is off this month, every application of the year, each
// employee's balance per leave type, and the leave types (Casual, Sick, Earned…). Approving / turning down needs
// "Approve leaves"; nobody decides their own. Leave types are kept with "Leave allowance".
import { useState, useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { Building2, Check, ChevronLeft, ChevronRight, ListOrdered, Plus, Settings2, X } from 'lucide-react'
import { saveHrRulesAction } from '@/app/hr-attendance-actions'
import { cancelLeaveAction, decideLeaveAction, saveLeaveTypeAction } from '@/app/hr-leave-actions'
import { LeaveApplyForm, leaveDates, STATUS_LABEL, STATUS_TONE, type LeaveEmployee } from '@/components/hr-leave-form'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import { Stat } from '@/components/summary-cards'
import { GroupFilter } from '@/components/hr-groups'
import type { Balance, LeaveRow, LeaveType, OffDay } from '@/modules/hr/leaves'
import { leaveYearLabel, leaveYearOf } from '@/modules/hr/days'

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
const shiftMonth = (ym: string, n: number) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7) }
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export type LeaveChain = { branchId: string; roles: string[]; options: { key: string; name: string }[] } | null

export function HrLeavesPanel({ leaves, balances, employees, types, off, month, year, status, me, today, isSuper, can, chain = null, groups = [], group = '' }: {
  chain?: LeaveChain; groups?: { id: string; name: string }[]; group?: string
  leaves: LeaveRow[]; balances: Balance[]; employees: LeaveEmployee[]; types: LeaveType[]; off: OffDay[]; month: string
  year: number; status: string; me: string; today: string; isSuper: boolean
  can: { approve: boolean; types: boolean }
}) {
  const router = useNavRouter()
  const notify = useNotify()
  const path = usePathname()
  const go = (p: { year?: number; status?: string; month?: string; group?: string }) => {
    const v = { year: String(p.year ?? year), status: p.status ?? status, month: p.month ?? month, group: p.group ?? group }
    router.push(`${path}?${new URLSearchParams(Object.entries(v).filter(([, x]) => x))}`)
  }
  const [applying, setApplying] = useState(false)
  const [editingTypes, setEditingTypes] = useState(false)
  const [editingChain, setEditingChain] = useState(false)
  const [deciding, setDeciding] = useState<{ row: LeaveRow; approve: boolean } | null>(null)
  const [pending, start] = useTransition()
  const waiting = leaves.filter((l) => l.status === 'pending')
  const rest = status ? leaves : leaves.filter((l) => l.status !== 'pending')
  const yr = leaveYearOf(today)
  const active = types.filter((t) => t.isActive)
  const limited = active.filter((t) => t.paid)

  const cancel = (id: string) => start(async () => {
    const r = await cancelLeaveAction(id)
    if (!r.ok) return notify(r.error)
    notify('Leave cancelled'); router.refresh()
  })

  const row = (l: LeaveRow, actions: boolean) => (
    <tr key={l.id}>
      <td><strong>{l.name}</strong>{l.empCode && <small>{l.empCode}</small>}</td>
      <td>{leaveDates(l)}</td>
      <td>{l.typeName}{l.kind === 'unpaid' && <small>unpaid</small>}</td>
      <td style={{ textAlign: 'right' }}>{l.days}</td>
      <td className="cal-remark" style={{ maxWidth: 280 }}>{l.reason}</td>
      <td>{l.headOffice && <small className="text-blue"><Building2 size={12} /> Core employee</small>}<span className={STATUS_TONE[l.status]}>{STATUS_LABEL[l.status]}</span>
        {l.status === 'pending' && l.chain.length > 0 && <ChainChips chain={l.chain} />}
        {l.decidedBy && <small>by {l.decidedBy}{l.decidedAt ? `, ${when(l.decidedAt)}` : ''}</small>}
        {l.decisionNote && <small>“{l.decisionNote}”</small>}</td>
      <td><small>{when(l.appliedAt)}{!l.appliedBySelf && l.appliedBy ? ` · by ${l.appliedBy}` : ''}</small></td>
      <td>
        <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
          {actions && can.approve && l.userId !== me && (!l.headOffice || isSuper) && <>
            <button type="button" className="button primary" style={{ padding: '4px 10px' }} disabled={pending || (!isSuper && !l.chain.every((c) => c.decision === 'allow'))}
              title={!isSuper && !l.chain.every((c) => c.decision === 'allow') ? 'Everyone in the leave chain must allow it first' : undefined} onClick={() => setDeciding({ row: l, approve: true })}><Check size={14} /> Approve</button>
            <button type="button" className="filter-button" disabled={pending} onClick={() => setDeciding({ row: l, approve: false })}><X size={14} /> Turn down</button>
          </>}
          {l.status === 'pending' && l.userId === me && <button type="button" className="filter-button" disabled={pending} onClick={() => cancel(l.id)}>Cancel</button>}
        </div>
      </td>
    </tr>
  )
  const head = <thead><tr><th>Employee</th><th>Dates</th><th>Kind</th><th style={{ textAlign: 'right' }}>Days</th><th>Reason</th><th>Status</th><th>Applied</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
  const first = new Date(`${month}-01T00:00:00Z`).getUTCDay()
  const offDays = off.filter((d) => d.people.length).length

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">HR / Leaves</p>
          <h1>Leaves</h1>
          <p className="subheading">Leave applications to decide, who is off, and each employee’s leave balance for {leaveYearLabel(year)} (April to March) by kind of leave. Days are working days: weekly off and holidays are not counted.</p>
        </div>
        <div className="row-actions">
          <GroupFilter groups={groups} value={group} onChange={(g) => go({ group: g })} />
          <label className="filter-button" style={{ gap: 6 }}>Year
            <select value={year} onChange={(e) => go({ year: Number(e.target.value) })} style={{ border: 0, background: 'transparent' }}>
              {[yr + 1, yr, yr - 1, yr - 2].map((y) => <option key={y} value={y}>{leaveYearLabel(y)}</option>)}
            </select></label>
          {can.types && <button type="button" className="filter-button" onClick={() => setEditingTypes(true)}><Settings2 size={15} /> Leave types</button>}
          {can.types && chain && <button type="button" className="filter-button" onClick={() => setEditingChain(true)}><ListOrdered size={15} /> Approval steps</button>}
          {can.approve && employees.length > 0 && <button type="button" className="button primary" onClick={() => setApplying(true)}><Plus size={16} /> Apply for someone</button>}
        </div>
      </div>

      <div className="table-summary">
        <Stat value={waiting.length} tone={waiting.length ? 'text-amber' : ''} label="Waiting for a decision" />
        <Stat value={leaves.filter((l) => l.status === 'approved').reduce((n, l) => n + l.days, 0)} tone="text-green" label={`Leave days approved in ${leaveYearLabel(year)}`} />
        <Stat value={off.find((d) => d.day === today)?.people.length ?? 0} label="Off today" />
        <Stat value={balances.length} label="Employees" />
      </div>

      {can.approve && (
        <div className="panel table-panel">
          <div className="panel-header"><div><h2>Waiting for a decision</h2><span>{waiting.length ? `Each leave first needs “allow” from ${chain?.roles.length ? chain.roles.map((r) => chain.options.find((o) => o.key === r)?.name ?? r).join(' and ') : 'nobody (no approval steps)'} of the employee’s branch; then HR approves or turns it down (with a reason). Core employees (under head office) are decided by head office. The employee sees only HR’s decision.` : 'Nothing waiting.'}</span></div></div>
          {waiting.length > 0 && <div className="table-scroll"><table>{head}<tbody>{waiting.map((l) => row(l, true))}</tbody></table></div>}
        </div>
      )}

      <div className="panel">
        <div className="panel-header">
          <div><h2>Who is off · {monthName(month)}</h2><span>{offDays ? `Approved leaves on ${offDays} working day${offDays === 1 ? '' : 's'}.` : 'Nobody is on leave this month.'}</span></div>
          <div className="row-actions">
            <button type="button" className="filter-button icon-only" aria-label="Previous month" onClick={() => go({ month: shiftMonth(month, -1) })}><ChevronLeft size={16} /></button>
            <button type="button" className="filter-button icon-only" aria-label="Next month" onClick={() => go({ month: shiftMonth(month, 1) })}><ChevronRight size={16} /></button>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
          {WEEK.map((w) => <div key={w} style={{ textAlign: 'center', fontSize: 12, fontWeight: 700, color: '#64748b' }}>{w}</div>)}
          {Array.from({ length: first }, (_, i) => <div key={`e${i}`} />)}
          {off.map((d) => (
            <div key={d.day} title={d.people.map((p) => `${p.name}: ${p.typeName}${p.halfDay ? ' (half day)' : ''}`).join('\n') || undefined}
              style={{ minHeight: 64, borderRadius: 10, padding: 6, background: d.people.length ? '#ede9fe' : 'transparent', border: d.day === today ? '2px solid #4a4af4' : '1px solid #e2e8f0', fontSize: 11.5, display: 'grid', alignContent: 'start', gap: 2 }}>
              <strong style={{ fontSize: 13 }}>{Number(d.day.slice(8))}</strong>
              {d.people.slice(0, 3).map((p) => <span key={p.userId} style={{ color: '#5b21b6', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name.split(' ')[0]}{p.halfDay ? ' ½' : ''}</span>)}
              {d.people.length > 3 && <span style={{ color: '#64748b' }}>+{d.people.length - 3} more</span>}
            </div>
          ))}
        </div>
      </div>

      <div className="panel table-panel">
        <div className="panel-header">
          <div><h2>Leave balance {leaveYearLabel(year)}</h2><span>Days left of each kind (taken and waiting already counted). Point at a number for the details. Earned Leave carries forward from last year; monthly paid leaves carry month to month and go back to zero after 31 March.</span></div>
        </div>
        <div className="table-scroll"><table>
          <thead><tr><th>Employee</th>{limited.map((t) => <th key={t.id} style={{ textAlign: 'right' }}>{t.name}</th>)}<th style={{ textAlign: 'right' }}>Unpaid taken</th></tr></thead>
          <tbody>
            {balances.map((b) => (
              <tr key={b.userId}>
                <td><strong>{b.name}</strong><small>{b.empCode}</small></td>
                {limited.map((t) => {
                  const x = b.types.find((y) => y.typeId === t.id)
                  if (!x) return <td key={t.id} style={{ textAlign: 'right' }}>—</td>
                  const tip = `${x.name}: ${x.monthly != null ? `${x.monthly} a month, ${x.allowance} earned so far` : `${x.allowance ?? 'no limit'} a year`}${x.carried ? ` (${x.carried} carried from last year)` : ''} · ${x.used} taken${x.usedBefore ? ` (${x.usedBefore} before being added)` : ''} · ${x.pending} waiting`
                  return <td key={t.id} style={{ textAlign: 'right' }} title={tip}><strong className={x.left !== null && x.left <= 0 ? 'text-red' : 'text-green'}>{x.left ?? '—'}</strong><small>of {x.allowance ?? '∞'}{x.pending ? ` · ${x.pending} waiting` : ''}</small></td>
                })}
                <td style={{ textAlign: 'right' }}>{b.types.filter((x) => !x.paid).reduce((n, x) => n + x.used, 0) || '—'}</td>
              </tr>
            ))}
            {!balances.length && <tr><td colSpan={limited.length + 2} style={{ textAlign: 'center', padding: 24, color: '#8b98aa' }}>No employees yet. People are added in Users &amp; Staff.</td></tr>}
          </tbody>
        </table></div>
      </div>

      <div className="panel table-panel">
        <div className="panel-header">
          <div><h2>Applications {leaveYearLabel(year)}</h2><span>{rest.length} application{rest.length === 1 ? '' : 's'}{status ? ` · ${STATUS_LABEL[status]}` : ''}.</span></div>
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

      {applying && <LeaveApplyForm today={today} employees={employees} types={active.filter((t) => t.key !== 'special' && t.key !== 'short').map((t) => ({ id: t.id, name: t.name, paid: t.paid }))} onClose={() => setApplying(false)} onDone={(m) => { setApplying(false); notify(m); router.refresh() }} />}
      {deciding && <DecideForm row={deciding.row} approve={deciding.approve} onClose={() => setDeciding(null)} onDone={(m) => { setDeciding(null); notify(m); router.refresh() }} />}
      {editingChain && chain && <ChainForm chain={chain} onClose={() => setEditingChain(false)} onSaved={() => { setEditingChain(false); notify('Approval steps saved: they apply to leaves applied from now on'); router.refresh() }} />}
      {editingTypes && <TypesForm types={types} isSuper={isSuper} onClose={() => setEditingTypes(false)} onChanged={() => router.refresh()} />}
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
        <p className="section-hint" style={{ marginTop: 0 }}><strong>{row.name}</strong> · {leaveDates(row)} · {row.typeName} · {row.days} day{row.days === 1 ? '' : 's'}<br />“{row.reason}”</p>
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

type Draft = { id: string | null; name: string; paid: boolean; daysAYear: string; carryForward: boolean; carryMax: string; isActive: boolean; everyBranch: boolean }
const draftOf = (t?: LeaveType): Draft => ({ id: t?.id ?? null, name: t?.name ?? '', paid: t?.paid ?? true, daysAYear: t?.daysAYear == null ? '' : String(t.daysAYear), carryForward: t?.carryForward ?? false, carryMax: t?.carryMax == null ? '' : String(t.carryMax), isActive: t?.isActive ?? true, everyBranch: false })

/** Leave types: every branch's (head office changes them) and the branch's own. */
function TypesForm({ types, isSuper, onClose, onChanged }: { types: LeaveType[]; isSuper: boolean; onClose: () => void; onChanged: () => void }) {
  const notify = useNotify()
  const [d, setD] = useState<Draft | null>(null)
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const save = () => start(async () => {
    if (!d) return
    setErr('')
    const r = await saveLeaveTypeAction({ id: d.id, name: d.name, paid: d.paid, daysAYear: d.daysAYear, carryForward: d.carryForward, carryMax: d.carryMax, isActive: d.isActive, everyBranch: d.everyBranch })
    if (!r.ok) return setErr(r.error)
    notify(`${d.name} saved`); setD(null); onChanged()
  })
  const mayEdit = (t: LeaveType) => isSuper || t.branchId !== null
  return (
    <Modal title="Leave types" onClose={onClose} wide>
      {!d ? <>
        <p className="section-hint" style={{ marginTop: 0 }}>The kinds of leave people apply for, with their days a year. Casual Leave’s days are the employee’s own number, else the branch’s “paid leaves a year” (HR rules). Every branch’s types are changed by head office; a branch may add its own.</p>
        <div className="table-scroll"><table>
          <thead><tr><th>Kind</th><th>Paid</th><th style={{ textAlign: 'right' }}>Days a year</th><th>Carry forward</th><th>Status</th><th></th></tr></thead>
          <tbody>{types.map((t) => (
            <tr key={t.id}>
              <td><strong>{t.name}</strong><small>{t.branchId ? 'This branch' : 'Every branch'}</small></td>
              <td>{t.paid ? 'Paid' : 'Unpaid'}</td>
              <td style={{ textAlign: 'right' }}>{t.key === 'casual' ? 'Employee / branch' : t.daysAYear ?? 'No limit'}</td>
              <td>{t.carryForward ? `Yes, up to ${t.carryMax ?? 'all'}` : '—'}</td>
              <td>{t.isActive ? 'In use' : 'Off'}</td>
              <td style={{ textAlign: 'right' }}>{mayEdit(t) && <button type="button" className="filter-button" onClick={() => setD(draftOf(t))}>Edit</button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Close</button><button type="button" className="button primary" onClick={() => setD(draftOf())}><Plus size={15} /> Add a kind of leave</button></div>
      </> : <form onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="wl-form">
          <label className="wide">Name<span className="required-mark">*</span><input required minLength={2} maxLength={60} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="e.g. Maternity Leave" /></label>
          <label className="checkbox-row"><input type="checkbox" checked={d.paid} onChange={(e) => setD({ ...d, paid: e.target.checked, carryForward: e.target.checked && d.carryForward })} /> Paid</label>
          {d.paid && <label>Days a year<input type="number" min={0} max={365} step={0.5} value={d.daysAYear} placeholder="Empty: no limit" onChange={(e) => setD({ ...d, daysAYear: e.target.value })} /></label>}
          {d.paid && <label className="checkbox-row"><input type="checkbox" checked={d.carryForward} onChange={(e) => setD({ ...d, carryForward: e.target.checked })} /> Unused days carry forward to next year</label>}
          {d.carryForward && <label>Carry forward at most<input type="number" min={0} max={365} step={0.5} value={d.carryMax} onChange={(e) => setD({ ...d, carryMax: e.target.value })} /></label>}
          <label className="checkbox-row"><input type="checkbox" checked={d.isActive} onChange={(e) => setD({ ...d, isActive: e.target.checked })} /> In use (people can apply for it)</label>
          {isSuper && !d.id && <label className="checkbox-row"><input type="checkbox" checked={d.everyBranch} onChange={(e) => setD({ ...d, everyBranch: e.target.checked })} /> For every branch</label>}
        </div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setD(null)}>Back</button><button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
      </form>}
    </Modal>
  )
}

/** The leave chain's words on one waiting leave (HR's view; never shown to the one on leave). */
function ChainChips({ chain }: { chain: LeaveRow['chain'] }) {
  return (
    <span style={{ display: 'grid', gap: 2, marginTop: 4 }}>
      {chain.map((c) => (
        <small key={c.role} className={c.decision === 'allow' ? 'text-green' : c.decision === 'deny' ? 'text-red' : 'text-amber'} title={c.note ?? undefined}>
          {c.roleName}: {c.decision === 'allow' ? `allowed (${c.by})` : c.decision === 'deny' ? `not allowed (${c.by})${c.note ? ` - “${c.note}”` : ''}` : 'waiting'}
        </small>
      ))}
    </span>
  )
}

/** Which roles of the branch say allow / not allow before HR decides a leave (Leave allowance tick). */
function ChainForm({ chain, onClose, onSaved }: { chain: NonNullable<LeaveChain>; onClose: () => void; onSaved: () => void }) {
  const [roles, setRoles] = useState<string[]>(chain.roles)
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const save = () => start(async () => {
    setErr('')
    const r = await saveHrRulesAction({ branchId: chain.branchId, leaveRecommenders: roles })
    if (!r.ok) return setErr(r.error)
    onSaved()
  })
  return (
    <Modal title="Leave approval steps" onClose={onClose}>
      <p className="section-hint" style={{ marginTop: 0, whiteSpace: 'normal' }}>Before HR decides a leave, someone of each role ticked here (of the employee’s branch) says “allow” or “not allow” from their My HR. HR approves only when every one of them has allowed; anyone of them can stop it with a reason. A role with nobody else in the branch is skipped. The employee sees only HR’s decision. Leaves already applied keep their steps.</p>
      <div style={{ display: 'grid', gap: 6, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
        {chain.options.map((o) => (
          <label key={o.key} className="checkbox-row"><input type="checkbox" checked={roles.includes(o.key)} onChange={(e) => setRoles((r) => (e.target.checked ? [...r, o.key] : r.filter((x) => x !== o.key)))} /> {o.name}</label>
        ))}
      </div>
      <p className="section-hint">{roles.length ? `Order: ${roles.map((r) => chain.options.find((o) => o.key === r)?.name ?? r).join(' → ')} → HR` : 'No steps: HR decides straight away.'}</p>
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={busy} onClick={save}>Save</button></div>
    </Modal>
  )
}
