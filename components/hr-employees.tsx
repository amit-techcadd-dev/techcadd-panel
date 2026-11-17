'use client'
// HR → Employees: employees (login + HR profile), cards tapped that belong to nobody yet, and the card readers.
import { useEffect, useMemo, useState, useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { CalendarClock, Check, CreditCard, Pencil, Plus, Power, RefreshCw, Router, UserPlus, X } from 'lucide-react'
import {
  approveReaderAction, assignCardAction, createEmployeeAction, dismissUnknownCardAction, listShiftDaysAction, removeReaderAction, renameReaderAction,
  revokeReaderAction, setEmployeeActiveAction, setShiftDaysAction, updateEmployeeAction, type NewEmployeeResult,
} from '@/app/hr-employee-actions'
import { DateInput } from '@/components/date-input'
import { DeleteButton } from '@/components/delete-button'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import type { EmployeeRow, ReaderRow } from '@/modules/hr/employees'
import { formatShift } from '@/modules/hr/days'

type Can = { create: boolean; update: boolean; leave: boolean; active: boolean; readers: boolean }
type Opt = { id: string; name: string }
type Card = { cardUid: string; readerName: string | null; lastSeenAt: string; branchId: string | null }
type Cand = { id: string; name: string; email: string }

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—')
const fmtDay = (k: string | null) => (k ? new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const muted = { textAlign: 'center' as const, padding: 24, color: '#8b98aa' }

export function HrEmployeesPanel({ tab, employees, candidates, cards, readers, today, isSuper, branchId, branchFilter, branches, can }: {
  tab: string; employees: EmployeeRow[]; candidates: Cand[]; cards: Card[]; readers: ReaderRow[]; today: string
  isSuper: boolean; branchId: string; branchFilter: string; branches: Opt[]; can: Can
}) {
  const router = useNavRouter()
  const path = usePathname()
  const go = (patch: Partial<{ tab: string; branch: string }>) => {
    const v = { tab, branch: branchFilter, ...patch }
    router.push(`${path}?${new URLSearchParams(Object.entries(v).filter(([, x]) => x && !(x === 'employees')))}`)
  }
  const [form, setForm] = useState<{ row: EmployeeRow | null; card?: string } | null>(null)
  const waiting = cards.filter((c) => !employees.some((e) => e.cardUid === c.cardUid))
  const pending = readers.filter((r) => r.status === 'pending').length

  // cards tapped show up live: while the page is open, look again every 15 seconds
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') router.refresh() }, 15_000)
    return () => clearInterval(t)
  }, [router])

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">HR / Employees</p>
          <h1>Employees</h1>
          <p className="subheading">Every employee is a panel login with an HR profile: code (typed at the kiosk), RFID card, shift and joining date. Cards tapped on a reader that belong to nobody wait under “Unassigned cards”.</p>
        </div>
        <div className="row-actions">
          {isSuper && <label className="filter-button" style={{ gap: 6 }}>Branch<select value={branchFilter} onChange={(e) => go({ branch: e.target.value })} style={{ border: 0, background: 'transparent' }}><option value="">All branches</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          <button type="button" className="filter-button" onClick={() => router.refresh()}><RefreshCw size={15} /> Refresh</button>
          {can.create && <button type="button" className="button primary" onClick={() => setForm({ row: null })}><Plus size={16} /> Add employee</button>}
        </div>
      </div>

      <div className="table-summary">
        <div><strong>{employees.filter((e) => e.isActive).length}</strong><span>Active employees</span></div>
        <div><strong>{employees.filter((e) => e.isActive && !e.cardUid).length}</strong><span>Without a card</span></div>
        <div><strong className={waiting.length ? 'text-amber' : ''}>{waiting.length}</strong><span>Cards waiting to be assigned</span></div>
        {can.readers && <div><strong className={pending ? 'text-amber' : ''}>{readers.filter((r) => r.status === 'approved').length}</strong><span>Readers approved{pending ? ` · ${pending} waiting` : ''}</span></div>}
      </div>

      <div className="cd-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'employees'} className={tab === 'employees' ? 'on' : ''} onClick={() => go({ tab: 'employees' })}>Employees<b>{employees.length}</b></button>
        <button type="button" role="tab" aria-selected={tab === 'cards'} className={tab === 'cards' ? 'on' : ''} onClick={() => go({ tab: 'cards' })}>Unassigned cards<b>{waiting.length}</b></button>
        {can.readers && <button type="button" role="tab" aria-selected={tab === 'readers'} className={tab === 'readers' ? 'on' : ''} onClick={() => go({ tab: 'readers' })}>Card readers<b>{readers.length}</b></button>}
      </div>

      {tab === 'employees' && <EmployeesTable employees={employees} isSuper={isSuper && !branchFilter} can={can} today={today} onEdit={(row) => setForm({ row })} />}
      {tab === 'cards' && <CardsTab cards={waiting} employees={employees} can={can} onNew={(card) => setForm({ row: null, card })} />}
      {tab === 'readers' && can.readers && <ReadersTab readers={readers} isSuper={isSuper} branchId={branchId} branches={branches} />}

      {form && <EmployeeForm row={form.row} card={form.card} candidates={candidates} isSuper={isSuper} branchId={branchId} branches={branches} can={can}
        onClose={() => setForm(null)} onDone={() => { setForm(null); router.refresh() }} />}
    </section>
  )
}

function EmployeesTable({ employees, isSuper, can, today, onEdit }: { employees: EmployeeRow[]; isSuper: boolean; can: Can; today: string; onEdit: (r: EmployeeRow) => void }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [q, setQ] = useState('')
  const [showOff, setShowOff] = useState(false)
  const [shifts, setShifts] = useState<EmployeeRow | null>(null)
  const [busy, start] = useTransition()
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return employees.filter((e) => (showOff || e.isActive) && (!s || [e.name, e.email, e.empCode, e.cardUid, e.designation, e.department].some((x) => String(x ?? '').toLowerCase().includes(s))))
  }, [employees, q, showOff])
  const toggle = (e: EmployeeRow) => start(async () => {
    const r = await setEmployeeActiveAction(e.userId, !e.isActive)
    if (!r.ok) return notify(r.error)
    notify(e.isActive ? `${e.name} switched off: the card stops working` : `${e.name} switched on again`)
    router.refresh()
  })
  return (
    <div className="panel table-panel">
      <div className="panel-header">
        <div><h2>Employees</h2><span>{rows.length} shown. The login itself (password, roles) is managed in Users & Staff.</span></div>
        <div className="row-actions">
          <input className="filter-button" style={{ minWidth: 220 }} value={q} placeholder="Search name, code, card…" onChange={(e) => setQ(e.target.value)} />
          <label className="filter-button" style={{ gap: 6 }}><input type="checkbox" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} /> Switched off too</label>
        </div>
      </div>
      <div className="table-scroll"><table>
        <thead><tr><th>Employee</th><th>Code</th><th>Card</th><th>Designation</th>{isSuper && <th>Branch</th>}<th>Shift</th><th>Joined</th><th style={{ textAlign: 'right' }}>Paid leaves / year</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.userId} style={e.isActive ? undefined : { opacity: 0.55 }}>
              <td><strong>{e.name}</strong><small>{e.email}{!e.loginActive && ' · login off'}{!e.isActive && ' · switched off'}</small></td>
              <td className="mono">{e.empCode}</td>
              <td className="mono">{e.cardUid ?? <span className="text-amber">No card</span>}</td>
              <td>{e.designation ?? '—'}{e.department && <small>{e.department}</small>}</td>
              {isSuper && <td>{e.branchName}</td>}
              <td>{formatShift({ start: e.shiftStart, end: e.shiftEnd })}</td>
              <td>{fmtDay(e.joiningDate)}</td>
              <td style={{ textAlign: 'right' }}>{e.paidLeavesYear ?? <small>branch’s</small>}</td>
              <td>
                <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                  {(can.update || can.leave) && <button type="button" className="filter-button icon-only" title="Edit profile and card" aria-label={`Edit ${e.name}`} onClick={() => onEdit(e)}><Pencil size={14} /></button>}
                  {can.update && <button type="button" className="filter-button icon-only" title="Special-day shifts" aria-label={`Special shifts of ${e.name}`} onClick={() => setShifts(e)}><CalendarClock size={14} /></button>}
                  {can.active && <button type="button" className="filter-button icon-only" disabled={busy} title={e.isActive ? 'Switch off (left the job)' : 'Switch on again'} aria-label={e.isActive ? `Switch off ${e.name}` : `Switch on ${e.name}`} onClick={() => toggle(e)}><Power size={14} /></button>}
                </div>
              </td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={isSuper ? 9 : 8} style={muted}>No employees yet.{can.create ? ' Use “Add employee”.' : ''}</td></tr>}
        </tbody>
      </table></div>
      {shifts && <ShiftDays emp={shifts} today={today} onClose={() => setShifts(null)} />}
    </div>
  )
}

function EmployeeForm({ row, card, candidates, isSuper, branchId, branches, can, onClose, onDone }: {
  row: EmployeeRow | null; card?: string; candidates: Cand[]; isSuper: boolean; branchId: string; branches: Opt[]; can: Can; onClose: () => void; onDone: () => void
}) {
  const notify = useNotify()
  const [mode, setMode] = useState<'new' | 'existing'>(candidates.length && !card ? 'existing' : 'new')
  const [f, setF] = useState({
    userId: '', name: '', email: '', phone: '', branchId,
    empCode: row?.empCode ?? '', cardUid: row?.cardUid ?? card ?? '', designation: row?.designation ?? '', department: row?.department ?? '',
    joiningDate: row?.joiningDate ?? '', shiftStart: row?.shiftStart ?? '09:00', shiftEnd: row?.shiftEnd ?? '18:00', paidLeavesYear: row?.paidLeavesYear == null ? '' : String(row.paidLeavesYear),
  })
  const [err, setErr] = useState('')
  const [made, setMade] = useState<NewEmployeeResult | null>(null)
  const [pending, start] = useTransition()
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const profile = { empCode: f.empCode, cardUid: f.cardUid, designation: f.designation, department: f.department, joiningDate: f.joiningDate, shiftStart: f.shiftStart, shiftEnd: f.shiftEnd, paidLeavesYear: can.leave ? f.paidLeavesYear : row?.paidLeavesYear ?? null }
  const editFields = !row || can.update
  const submit = () => start(async () => {
    setErr('')
    if (row) {
      const r = await updateEmployeeAction(row.userId, profile)
      if (!r.ok) return setErr(r.error)
      notify(`${row.name} saved`)
      return onDone()
    }
    const r = await createEmployeeAction({
      userId: mode === 'existing' ? f.userId : null, newLogin: mode === 'new' ? { name: f.name, email: f.email, phone: f.phone } : null,
      branchId: isSuper ? f.branchId : null, profile,
    })
    if (!r.ok) return setErr(r.error)
    const d = r.data!
    if (d.status === 'show') return setMade(d)
    notify(d.status === 'emailed' ? `Employee added; their login was e-mailed to ${d.email}` : d.status === 'pending_activation' ? `Employee added; the login is e-mailed once the branch is activated` : 'Employee added')
    onDone()
  })
  if (made) return (
    <Modal title="Employee added" onClose={onDone}>
      <p>The login could not be e-mailed{made.error ? ` (${made.error})` : ''}. Give these to the employee now; this password is shown only once and must be changed at the first sign-in.</p>
      <div className="wl-form"><label className="wide">Username<input readOnly value={made.email ?? ''} /></label><label className="wide">One-time password<input readOnly className="mono" value={made.tempPassword ?? ''} onFocus={(e) => e.target.select()} /></label></div>
      <div className="modal-actions"><button type="button" className="button primary" onClick={onDone}><Check size={15} /> Done</button></div>
    </Modal>
  )
  return (
    <Modal title={row ? `Edit ${row.name}` : 'Add employee'} onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); submit() }}>
        <div className="wl-form">
          {!row && <>
            {isSuper && <label className="wide">Branch<span className="required-mark">*</span><select required value={f.branchId} onChange={set('branchId')}><option value="">Choose…</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
            <div className="wide" role="radiogroup" style={{ display: 'flex', gap: 16, fontSize: 13 }}>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="radio" checked={mode === 'new'} onChange={() => setMode('new')} /> New login (role Employee)</label>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="radio" checked={mode === 'existing'} disabled={!candidates.length} onChange={() => setMode('existing')} /> A staff member who already has a login{!candidates.length && ' (none without a profile)'}</label>
            </div>
            {mode === 'existing' ? (
              <label className="wide">Staff login<span className="required-mark">*</span><select required value={f.userId} onChange={set('userId')}><option value="">Choose…</option>{candidates.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.email}</option>)}</select></label>
            ) : <>
              <label>Full name<span className="required-mark">*</span><input required minLength={2} maxLength={100} value={f.name} onChange={set('name')} /></label>
              <label>E-mail (their username)<span className="required-mark">*</span><input required type="email" value={f.email} onChange={set('email')} /></label>
              <label>Mobile<input inputMode="tel" value={f.phone} placeholder="10 digits" onChange={set('phone')} /></label>
            </>}
          </>}
          <label>Employee code<span className="required-mark">*</span><input required maxLength={30} value={f.empCode} disabled={!editFields} placeholder="e.g. EMP001" onChange={set('empCode')} /></label>
          <label>RFID card<input className="mono" maxLength={40} value={f.cardUid} disabled={!editFields} placeholder="Tap it on a reader, or type it" onChange={set('cardUid')} /></label>
          <label>Designation<input maxLength={80} value={f.designation} disabled={!editFields} onChange={set('designation')} /></label>
          <label>Department<input maxLength={80} value={f.department} disabled={!editFields} onChange={set('department')} /></label>
          <label>Joining date<DateInput type="date" value={f.joiningDate} disabled={!editFields} onChange={set('joiningDate')} /></label>
          <label>Shift starts<span className="required-mark">*</span><input required type="time" value={f.shiftStart} disabled={!editFields} onChange={set('shiftStart')} /></label>
          <label>Shift ends<span className="required-mark">*</span><input required type="time" value={f.shiftEnd} disabled={!editFields} onChange={set('shiftEnd')} /></label>
          {can.leave && <label>Paid leaves a year<input type="number" min={0} max={365} step={0.5} value={f.paidLeavesYear} placeholder="Branch’s number" onChange={set('paidLeavesYear')} /></label>}
        </div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : row ? 'Save' : <><UserPlus size={15} /> Add employee</>}</button></div>
      </form>
    </Modal>
  )
}

function ShiftDays({ emp, today, onClose }: { emp: EmployeeRow; today: string; onClose: () => void }) {
  const notify = useNotify()
  const [list, setList] = useState<{ day: string; shiftStart: string; shiftEnd: string }[] | null>(null)
  const [f, setF] = useState({ from: today, to: today, start: emp.shiftStart, end: emp.shiftEnd })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const load = () => listShiftDaysAction(emp.userId, today).then((r) => (r.ok ? setList(r.data!) : setErr(r.error)))
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const save = (reset: boolean) => start(async () => {
    setErr('')
    const r = await setShiftDaysAction({ userId: emp.userId, from: f.from, to: f.to || f.from, start: f.start, end: f.end, reset })
    if (!r.ok) return setErr(r.error)
    notify(reset ? 'Back to the usual shift on those days' : `Special shift set on ${r.data} day${r.data === 1 ? '' : 's'}`)
    load()
  })
  return (
    <Modal title={`Special-day shifts · ${emp.name}`} onClose={onClose}>
      <p className="reg-note">Usual shift: {formatShift({ start: emp.shiftStart, end: emp.shiftEnd })}. A special shift changes late / early on those days only.</p>
      <div className="wl-form">
        <label>From<DateInput type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, to: f.to < e.target.value ? e.target.value : f.to })} /></label>
        <label>To<DateInput type="date" value={f.to} min={f.from} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <label>Starts<input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
        <label>Ends<input type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
      </div>
      <Err msg={err} />
      <div className="modal-actions">
        <button type="button" className="button secondary" disabled={pending} onClick={() => save(true)}>Back to usual shift</button>
        <button type="button" className="button primary" disabled={pending} onClick={() => save(false)}>Set special shift</button>
      </div>
      <h3 style={{ fontSize: 13, margin: '14px 0 6px' }}>Coming special shifts</h3>
      {list === null ? <p className="reg-note">Loading…</p> : list.length ? (
        <ul style={{ display: 'grid', gap: 4, fontSize: 13, paddingLeft: 16 }}>{list.map((x) => <li key={x.day}>{fmtDay(x.day)}: {formatShift({ start: x.shiftStart, end: x.shiftEnd })}</li>)}</ul>
      ) : <p className="reg-note">None from today on.</p>}
    </Modal>
  )
}

function CardsTab({ cards, employees, can, onNew }: { cards: Card[]; employees: EmployeeRow[]; can: Can; onNew: (card: string) => void }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [assigning, setAssigning] = useState<string | null>(null)
  const [who, setWho] = useState('')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const active = employees.filter((e) => e.isActive)
  const assign = () => start(async () => {
    setErr('')
    const r = await assignCardAction(who, assigning!)
    if (!r.ok) return setErr(r.error)
    notify(`Card ${assigning} given to ${active.find((e) => e.userId === who)?.name}`)
    setAssigning(null); router.refresh()
  })
  const dismiss = (c: string) => start(async () => { const r = await dismissUnknownCardAction(c); if (!r.ok) notify(r.error); else router.refresh() })
  return (
    <div className="panel table-panel">
      <div className="panel-header"><div><h2>Unassigned cards</h2><span>Tap a new card on any approved reader: it shows up here within 15 seconds, ready to give to someone.</span></div></div>
      <div className="table-scroll"><table>
        <thead><tr><th>Card</th><th>Tapped at</th><th>Last tapped</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
        <tbody>
          {cards.map((c) => (
            <tr key={c.cardUid}>
              <td className="mono"><CreditCard size={14} style={{ verticalAlign: -2 }} /> {c.cardUid}</td>
              <td>{c.readerName ?? '—'}</td>
              <td>{when(c.lastSeenAt)}</td>
              <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                {can.update && <button type="button" className="filter-button" onClick={() => { setAssigning(c.cardUid); setWho(''); setErr('') }}>Give to an employee</button>}
                {can.create && <button type="button" className="button primary" onClick={() => onNew(c.cardUid)}><Plus size={14} /> New employee</button>}
                {can.update && <button type="button" className="filter-button icon-only" title="Dismiss" aria-label={`Dismiss card ${c.cardUid}`} disabled={pending} onClick={() => dismiss(c.cardUid)}><X size={14} /></button>}
              </div></td>
            </tr>
          ))}
          {!cards.length && <tr><td colSpan={4} style={muted}>No cards waiting.</td></tr>}
        </tbody>
      </table></div>
      {assigning && (
        <Modal title={`Give card ${assigning}`} onClose={() => setAssigning(null)}>
          <div className="wl-form"><label className="wide">Employee<select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose…</option>
            {active.map((e) => <option key={e.userId} value={e.userId}>{e.name} ({e.empCode}){e.cardUid ? ` · replaces card ${e.cardUid}` : ''}</option>)}</select></label></div>
          <Err msg={err} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setAssigning(null)}>Cancel</button><button type="button" className="button primary" disabled={!who || pending} onClick={assign}>Give card</button></div>
        </Modal>
      )}
    </div>
  )
}

function ReadersTab({ readers, isSuper, branchId, branches }: { readers: ReaderRow[]; isSuper: boolean; branchId: string; branches: Opt[] }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [pending, start] = useTransition()
  const [approving, setApproving] = useState<ReaderRow | null>(null)
  const [renaming, setRenaming] = useState<ReaderRow | null>(null)
  const [val, setVal] = useState('')
  const [err, setErr] = useState('')
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => start(async () => {
    setErr('')
    const r = await fn()
    if (!r.ok) { setErr(r.error ?? 'Failed'); return notify(r.error ?? 'Failed') }
    notify(done); setApproving(null); setRenaming(null); router.refresh()
  })
  const online = (r: ReaderRow) => !!r.lastSeenAt && Date.now() - new Date(r.lastSeenAt).getTime() < 12 * 60_000
  return (
    <div className="panel table-panel">
      <div className="panel-header"><div><h2>Card readers</h2><span>A reader that is switched on and connected signs up by itself and waits here as Pending. Check its name, then Approve. Revoke stops it; Remove forgets it (it signs up again if still on).</span></div></div>
      <div className="table-scroll"><table>
        <thead><tr><th>Reader</th><th>Status</th>{isSuper && <th>Branch</th>}<th>Signed up</th><th>Last seen</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
        <tbody>
          {readers.map((r) => (
            <tr key={r.id}>
              <td><strong><Router size={14} style={{ verticalAlign: -2 }} /> {r.name}</strong><small className="mono">{r.id.slice(0, 8)}…{r.lastIp ? ` · ${r.lastIp}` : ''}</small></td>
              <td><span className={r.status === 'approved' ? 'text-green' : r.status === 'pending' ? 'text-amber' : 'text-red'}>{r.status === 'approved' ? 'Approved' : r.status === 'pending' ? 'Pending' : 'Revoked'}</span></td>
              {isSuper && <td>{r.branchName ?? '—'}</td>}
              <td>{when(r.requestedAt)}</td>
              <td>{when(r.lastSeenAt)}{r.lastSeenAt && <small className={online(r) ? 'text-green' : 'text-red'}>{online(r) ? 'online' : 'not heard from lately'}</small>}</td>
              <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                {r.status !== 'approved' && <button type="button" className="button primary" disabled={pending} onClick={() => { if (isSuper) { setApproving(r); setVal(r.branchId ?? branchId) } else act(() => approveReaderAction(r.id), `${r.name} approved`) }}><Check size={14} /> Approve</button>}
                <button type="button" className="filter-button icon-only" title="Rename" aria-label={`Rename ${r.name}`} onClick={() => { setRenaming(r); setVal(r.name); setErr('') }}><Pencil size={14} /></button>
                {r.status === 'approved' && <button type="button" className="filter-button" disabled={pending} onClick={() => act(() => revokeReaderAction(r.id), `${r.name} revoked: its taps are refused`)}>Revoke</button>}
                <DeleteButton what={`Card reader “${r.name}”`} word="Remove" run={() => removeReaderAction(r.id)} onDone={() => router.refresh()} />
              </div></td>
            </tr>
          ))}
          {!readers.length && <tr><td colSpan={isSuper ? 6 : 5} style={muted}>No card readers yet. Power on a reader flashed with the panel firmware; it appears here as Pending.</td></tr>}
        </tbody>
      </table></div>
      {approving && (
        <Modal title={`Approve ${approving.name}`} onClose={() => setApproving(null)}>
          <div className="wl-form"><label className="wide">For the branch<select value={val} onChange={(e) => setVal(e.target.value)}><option value="">Choose…</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label></div>
          <p className="reg-note">Only employees of this branch can tap on it.</p>
          <Err msg={err} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setApproving(null)}>Cancel</button><button type="button" className="button primary" disabled={!val || pending} onClick={() => act(() => approveReaderAction(approving.id, val), `${approving.name} approved`)}>Approve</button></div>
        </Modal>
      )}
      {renaming && (
        <Modal title="Rename reader" onClose={() => setRenaming(null)}>
          <div className="wl-form"><label className="wide">Name<input maxLength={40} value={val} onChange={(e) => setVal(e.target.value)} /></label></div>
          <Err msg={err} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setRenaming(null)}>Cancel</button><button type="button" className="button primary" disabled={!val.trim() || pending} onClick={() => act(() => renameReaderAction(renaming.id, val), 'Reader renamed')}>Save</button></div>
        </Modal>
      )}
    </div>
  )
}
