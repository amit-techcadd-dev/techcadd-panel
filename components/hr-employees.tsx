'use client'
// HR → Employees: employees (login + HR profile), cards tapped that belong to nobody yet, and the card readers.
import { useEffect, useMemo, useState, useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { CalendarClock, Check, CreditCard, Pencil, Plus, Power, RefreshCw, Router, UserPlus, X } from 'lucide-react'
import {
  approveReaderAction, assignCardAction, createEmployeeAction, dismissUnknownCardAction, listShiftDaysAction, removeReaderAction, renameReaderAction,
  revokeReaderAction, setEmployeeActiveAction, setHeadOfficeAction, setShiftDaysAction, updateEmployeeAction, type NewEmployeeResult,
  deleteEmployeeFileAction, employeeFileAction, savePersonalAction,
} from '@/app/hr-employee-actions'
import { DateInput } from '@/components/date-input'
import { DeleteButton } from '@/components/delete-button'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import type { EmployeeRow, ReaderRow } from '@/modules/hr/employees'
import type { DeviceRow } from '@/modules/hr/face'
import { setDeviceAction } from '@/app/hr-face-actions'
import type { HrFileRow, Personal, PersonalInput } from '@/modules/hr/file'
import { formatShift } from '@/modules/hr/days'

export type HrCan = { create: boolean; update: boolean; leave: boolean; active: boolean; readers: boolean; pii: boolean }
type Can = HrCan
type Opt = { id: string; name: string }
type Card = { cardUid: string; readerName: string | null; lastSeenAt: string; branchId: string | null }
type Cand = { id: string; name: string; email: string }

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—')
const fmtDay = (k: string | null) => (k ? new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const muted = { textAlign: 'center' as const, padding: 24, color: '#8b98aa' }

export function HrEmployeesPanel({ tab, employees, cards, readers, tablets = [], today, isSuper, branchId, branchFilter, branches, can }: {
  tab: string; employees: EmployeeRow[]; cards: Card[]; readers: ReaderRow[]; tablets?: DeviceRow[]; today: string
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
          <p className="eyebrow">HR / Cards &amp; readers</p>
          <h1>Cards &amp; readers</h1>
          <p className="subheading">Cards tapped on a reader that belong to nobody yet, and the card readers. People (and each one’s code, card, shift and personal file) are in one list: <a href="/users">Users &amp; Staff</a>.</p>
        </div>
        <div className="row-actions">
          {isSuper && <label className="filter-button" style={{ gap: 6 }}>Branch<select value={branchFilter} onChange={(e) => go({ branch: e.target.value })} style={{ border: 0, background: 'transparent' }}><option value="">All branches</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          <button type="button" className="filter-button" onClick={() => router.refresh()}><RefreshCw size={15} /> Refresh</button>
          {can.create && <a className="button primary" href="/users?add=1"><Plus size={16} /> Add a person</a>}
        </div>
      </div>

      <div className="table-summary">
        <div><strong>{employees.filter((e) => e.isActive).length}</strong><span>Active employees</span></div>
        <div><strong>{employees.filter((e) => e.isActive && !e.cardUid).length}</strong><span>Without a card</span></div>
        <div><strong className={waiting.length ? 'text-amber' : ''}>{waiting.length}</strong><span>Cards waiting to be assigned</span></div>
        {can.readers && <div><strong className={pending ? 'text-amber' : ''}>{readers.filter((r) => r.status === 'approved').length}</strong><span>Readers approved{pending ? ` · ${pending} waiting` : ''}</span></div>}
      </div>

      <div className="cd-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'cards'} className={tab === 'cards' ? 'on' : ''} onClick={() => go({ tab: 'cards' })}>Unassigned cards<b>{waiting.length}</b></button>
        {can.readers && <button type="button" role="tab" aria-selected={tab === 'readers'} className={tab === 'readers' ? 'on' : ''} onClick={() => go({ tab: 'readers' })}>Card readers<b>{readers.length}</b></button>}
        <button type="button" role="tab" aria-selected={tab === 'tablets'} className={tab === 'tablets' ? 'on' : ''} onClick={() => go({ tab: 'tablets' })}>Face tablets<b>{tablets.filter((t) => t.status === 'pending').length || tablets.length}</b></button>
      </div>

            {tab === 'cards' && <CardsTab cards={waiting} employees={employees} can={can} onNew={(card) => { window.location.href = `/users?add=1&card=${encodeURIComponent(card)}` }} />}
      {tab === 'readers' && can.readers && <ReadersTab readers={readers} isSuper={isSuper} branchId={branchId} branches={branches} />}
      {tab === 'tablets' && <TabletsTab tablets={tablets} isSuper={isSuper} branches={branches} />}

      {form?.row && <EmployeeForm row={form.row} isSuper={isSuper} branchId={branchId} branches={branches} can={can}
        onClose={() => setForm(null)} onDone={() => { setForm(null); router.refresh() }} />}
    </section>
  )
}


export function EmployeeForm({ row, isSuper, can, onClose, onDone }: {
  row: EmployeeRow; isSuper?: boolean; branchId?: string; branches?: Opt[]; can: Can; onClose: () => void; onDone: () => void
}) {
  const notify = useNotify()
  const [tab, setTab] = useState<'job' | 'personal'>(can.update || can.leave ? 'job' : 'personal')
  const [f, setF] = useState({
    empCode: row.empCode, cardUid: row.cardUid ?? '', designation: row.designation ?? '', department: row.department ?? '',
    joiningDate: row.joiningDate ?? '', shiftStart: row.shiftStart, shiftEnd: row.shiftEnd, paidLeavesYear: row.paidLeavesYear == null ? '' : String(row.paidLeavesYear),
    probationEnd: row.probationEnd ?? '', confirmedOn: row.confirmedOn ?? '', exitDate: row.exitDate ?? '', exitReason: row.exitReason ?? '',
  })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const editFields = can.update
  const submit = () => start(async () => {
    setErr('')
    const r = await updateEmployeeAction(row.userId, { ...f, paidLeavesYear: can.leave ? f.paidLeavesYear : row.paidLeavesYear ?? null })
    if (!r.ok) return setErr(r.error)
    notify(`${row.name} saved`)
    onDone()
  })
  return (
    <Modal title={`${row.name} · ${row.empCode}`} onClose={onClose} wide>
      {can.pii && (can.update || can.leave) && (
        <div className="row-actions" role="tablist" style={{ marginBottom: 12 }}>
          <button type="button" className={tab === 'job' ? 'button primary' : 'filter-button'} onClick={() => setTab('job')}>Job</button>
          <button type="button" className={tab === 'personal' ? 'button primary' : 'filter-button'} onClick={() => setTab('personal')}>Personal &amp; documents</button>
        </div>
      )}
      {tab === 'job' ? (
        <form onSubmit={(e) => { e.preventDefault(); submit() }}>
          <div className="wl-form">
            <label>Employee code<span className="required-mark">*</span><input required maxLength={30} value={f.empCode} disabled={!editFields} placeholder="e.g. EMP001" onChange={set('empCode')} /></label>
            <label>RFID card<input className="mono" maxLength={40} value={f.cardUid} disabled={!editFields} placeholder="Tap it on a reader, or type it" onChange={set('cardUid')} /></label>
            <label>Designation<input maxLength={80} value={f.designation} disabled={!editFields} onChange={set('designation')} /></label>
            <label>Department<input maxLength={80} value={f.department} disabled={!editFields} onChange={set('department')} /></label>
            <label>Shift starts<span className="required-mark">*</span><input required type="time" value={f.shiftStart} disabled={!editFields} onChange={set('shiftStart')} /></label>
            <label>Shift ends<span className="required-mark">*</span><input required type="time" value={f.shiftEnd} disabled={!editFields} onChange={set('shiftEnd')} /></label>
            {can.leave && <label>Casual leaves a year<input type="number" min={0} max={365} step={0.5} value={f.paidLeavesYear} placeholder="Branch’s number" onChange={set('paidLeavesYear')} /></label>}
            <label>Joining date<DateInput type="date" value={f.joiningDate} disabled={!editFields} onChange={set('joiningDate')} /></label>
            <label>Probation ends<DateInput type="date" value={f.probationEnd} disabled={!editFields} onChange={set('probationEnd')} /></label>
            <label>Confirmed on<DateInput type="date" value={f.confirmedOn} disabled={!editFields} onChange={set('confirmedOn')} /></label>
            <label>Last working day<DateInput type="date" value={f.exitDate} disabled={!editFields} onChange={set('exitDate')} /><small className="reg-note">Leaving: attendance stops after this day, and the login is switched off automatically once it has passed.</small></label>
            {f.exitDate && <label className="wide">Why they left<input maxLength={500} value={f.exitReason} disabled={!editFields} placeholder="e.g. Resigned, better offer" onChange={set('exitReason')} /></label>}
          </div>
          {isSuper && <HeadOfficeSwitch row={row} onDone={onDone} />}
          <Err msg={err} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button>{(can.update || can.leave) && <button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>}</div>
        </form>
      ) : <PersonalFile userId={row.userId} name={row.name} onClose={onClose} />}
    </Modal>
  )
}

const GENDERS = [['', '—'], ['female', 'Female'], ['male', 'Male'], ['other', 'Other']]
const BLOOD = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

/** Personal details and documents of an employee ("See personal details" only). */
function PersonalFile({ userId, name, onClose }: { userId: string; name: string; onClose: () => void }) {
  const notify = useNotify()
  const [data, setData] = useState<{ personal: Personal; files: HrFileRow[] } | null>(null)
  const [p, setP] = useState<Personal | null>(null)
  const [label, setLabel] = useState('')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const load = () => employeeFileAction(userId).then((r) => { if (r.ok) { setData(r.data!); setP(r.data!.personal) } else setErr(r.error) })
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (!data || !p) return <p className="section-hint">{err || 'Loading…'}</p>
  const set = (k: keyof Personal) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value || null })
  const save = () => start(async () => {
    setErr('')
    const r = await savePersonalAction(userId, p as PersonalInput)
    if (!r.ok) return setErr(r.error)
    notify(`${name}: personal details saved`); load()
  })
  const upload = (file: File | null) => {
    if (!file) return
    if (!label.trim()) return setErr('First say what the document is (e.g. Offer letter)')
    start(async () => {
      setErr('')
      const fd = new FormData(); fd.set('userId', userId); fd.set('label', label.trim()); fd.set('file', file)
      const res = await fetch('/api/hr-files', { method: 'POST', body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: 'Upload failed' }))
      if (!res.ok) return setErr(res.error)
      setLabel(''); notify('Document added'); load()
    })
  }
  const remove = (id: string) => start(async () => {
    const r = await deleteEmployeeFileAction(id)
    if (!r.ok) return setErr(r.error)
    notify('Document removed'); load()
  })
  return (
    <div>
      <p className="section-hint" style={{ marginTop: 0 }}>Personal data: only {name.split(' ')[0]} and people with “See personal details” see this.</p>
      <div className="wl-form">
        <label>Date of birth<DateInput type="date" value={p.dateOfBirth ?? ''} onChange={set('dateOfBirth')} /></label>
        <label>Gender<select value={p.gender ?? ''} onChange={set('gender')}>{GENDERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label>Blood group<select value={p.bloodGroup ?? ''} onChange={set('bloodGroup')}>{BLOOD.map((v) => <option key={v} value={v}>{v || '—'}</option>)}</select></label>
        <label className="wide">Address<textarea rows={2} maxLength={500} value={p.address ?? ''} onChange={set('address')} /></label>
        <label>Emergency contact<input maxLength={100} value={p.emergencyName ?? ''} placeholder="Name and relation" onChange={set('emergencyName')} /></label>
        <label>Emergency phone<input inputMode="tel" maxLength={20} value={p.emergencyPhone ?? ''} onChange={set('emergencyPhone')} /></label>
      </div>
      <div className="modal-actions" style={{ marginTop: 8 }}><button type="button" className="button primary" disabled={pending} onClick={save}>{pending ? 'Saving…' : 'Save personal details'}</button></div>
      <h3 style={{ margin: '14px 0 6px', fontSize: 14 }}>Documents</h3>
      <div className="table-scroll"><table>
        <tbody>
          {data.files.map((d) => (
            <tr key={d.id}>
              <td><a href={`/hr-files/${d.id}`} target="_blank" rel="noreferrer"><strong>{d.label}</strong></a><small>{d.fileName} · {kb(d.sizeBytes)}</small></td>
              <td><small>{new Date(d.uploadedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</small></td>
              <td style={{ textAlign: 'right' }}><button type="button" className="filter-button" disabled={pending} onClick={() => remove(d.id)}>Remove</button></td>
            </tr>
          ))}
          {!data.files.length && <tr><td colSpan={3} style={{ color: '#8b98aa', padding: 12 }}>No documents yet.</td></tr>}
        </tbody>
      </table></div>
      <div className="wl-form" style={{ marginTop: 8 }}>
        <label>What it is<input maxLength={80} value={label} placeholder="e.g. Offer letter, Aadhaar, Degree" onChange={(e) => setLabel(e.target.value)} /></label>
        <label>File (PDF or picture, up to 5 MB)<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={pending} onChange={(e) => { upload(e.target.files?.[0] ?? null); e.target.value = '' }} /></label>
      </div>
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Close</button></div>
    </div>
  )
}

export function ShiftDays({ emp, today, onClose }: { emp: EmployeeRow; today: string; onClose: () => void }) {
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

/** Head office only: take this employee under head office (their leaves, corrections and pay become head office's). */
function HeadOfficeSwitch({ row, onDone }: { row: EmployeeRow; onDone: () => void }) {
  const notify = useNotify()
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const flip = () => start(async () => {
    setErr('')
    const r = await setHeadOfficeAction(row.userId, !row.headOffice)
    if (!r.ok) return setErr(r.error)
    notify(row.headOffice ? `${row.name} is back with the branch` : `${row.name} is now under head office`)
    onDone()
  })
  return (
    <div style={{ marginTop: 14, border: '1px solid rgba(74,74,244,0.35)', borderRadius: 10, padding: 12, display: 'grid', gap: 6, fontSize: 13 }}>
      <strong>{row.headOffice ? 'Under head office' : 'Branch employee'}</strong>
      <span className="section-hint" style={{ whiteSpace: 'normal' }}>{row.headOffice
        ? 'Head office alone approves their leaves and attendance corrections and marks them present; their salary, deductions and payslips are head office’s (Payroll → Under head office). HR still sees their attendance and leaves.'
        : 'Take them under head office: only head office will approve their leaves and corrections, and their salary and payslips leave the branch’s payroll (HR no longer sees their pay).'}</span>
      <div><button type="button" className="filter-button" disabled={pending} onClick={flip}>{row.headOffice ? 'Give back to the branch' : 'Take under head office'}</button></div>
      <Err msg={err} />
    </div>
  )
}

/**
 * Face tablets: a branch tablet asks from the public /tablet link (or its kiosk screen); head office accepts it, which
 * makes the tablet's own login (login ID and password shown here once; "New password" gives another), switches it off
 * or removes it (its login is switched off too).
 */
function TabletsTab({ tablets, isSuper, branches }: { tablets: DeviceRow[]; isSuper: boolean; branches: Opt[] }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [pending, start] = useTransition()
  const [shown, setShown] = useState<{ tablet: DeviceRow; email: string; password: string } | null>(null)
  const act = (t: DeviceRow, a: 'approve' | 'revoke' | 'remove' | 'password') => start(async () => {
    const r = await setDeviceAction(t.id, a)
    if (!r.ok) return notify(r.error)
    if (r.data) setShown({ tablet: t, ...r.data })
    else notify(a === 'approve' ? `${t.name} accepted` : a === 'revoke' ? `${t.name} switched off` : `${t.name} removed`)
    router.refresh()
  })
  const link = typeof window === 'undefined' ? '/tablet' : `${window.location.origin}/tablet`
  return (
    <div className="panel table-panel">
      <div className="panel-header"><div><h2>Face tablets</h2><span>Face attendance and face saving work only on a tablet accepted here. On the tablet open <strong className="mono">{link}</strong>, name it and pick its branch; its code shows here.{isSuper ? ' Accepting it makes the tablet’s own login (shown once): it signs in only on that tablet.' : ' Head office accepts it.'}</span></div></div>
      <div className="table-scroll"><table>
        <thead><tr><th>Tablet</th><th>Status</th>{isSuper && <th>Branch</th>}<th>Login</th><th>Asked</th><th>Last seen</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
        <tbody>
          {tablets.map((t) => (
            <tr key={t.id}>
              <td><strong>{t.name}</strong><small className="mono">{t.code}</small></td>
              <td><span className={t.status === 'approved' ? 'text-green' : t.status === 'pending' ? 'text-amber' : 'text-red'}>{t.status === 'approved' ? 'Accepted' : t.status === 'pending' ? 'Waiting' : 'Switched off'}</span>{t.approvedBy && <small>by {t.approvedBy}</small>}</td>
              {isSuper && <td>{t.branch ?? branches.find((b) => b.id === t.branchId)?.name ?? '—'}</td>}
              <td>{t.login ? <span className="mono">{t.login}</span> : '—'}</td>
              <td>{when(t.requestedAt)}{t.requestedBy && <small>{t.requestedBy}</small>}</td>
              <td>{when(t.lastSeenAt)}</td>
              <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                {isSuper && t.status !== 'approved' && <button type="button" className="button primary" disabled={pending} onClick={() => act(t, 'approve')}><Check size={14} /> {t.status === 'revoked' ? 'Switch on' : 'Accept'}</button>}
                {isSuper && t.status === 'approved' && <button type="button" className="filter-button" disabled={pending} onClick={() => act(t, 'password')}><RefreshCw size={14} /> New password</button>}
                {isSuper && t.status === 'approved' && <button type="button" className="filter-button" disabled={pending} onClick={() => act(t, 'revoke')}><Power size={14} /> Switch off</button>}
                {isSuper && <DeleteButton what={`${t.name} (${t.code})`} word="Remove" text="The tablet is removed and its login switched off. To use it again it asks once more from the /tablet link." done={`${t.name} removed`} run={() => setDeviceAction(t.id, 'remove')} onDone={() => router.refresh()} />}
              </div></td>
            </tr>
          ))}
          {!tablets.length && <tr><td colSpan={isSuper ? 7 : 6} style={{ color: '#8b98aa', padding: 16 }}>No tablets yet.</td></tr>}
        </tbody>
      </table></div>
      {shown && (
        <Modal title={`${shown.tablet.name} · its login`} onClose={() => setShown(null)}>
          <div style={{ display: 'grid', gap: 12 }}>
            <p style={{ margin: 0 }}>Sign in on the tablet ({shown.tablet.code}) with this. The password is shown only now: write it down or give it to the branch. It works only on that tablet, which then shows Attendance and Face save.</p>
            <div className="panel" style={{ padding: 14, display: 'grid', gap: 8 }}>
              <div>Login ID <strong className="mono" style={{ userSelect: 'all' }}>{shown.email}</strong></div>
              <div>Password <strong className="mono" style={{ userSelect: 'all', fontSize: 18 }}>{shown.password}</strong></div>
            </div>
            <div className="modal-actions">
              <button type="button" className="filter-button" onClick={() => { void navigator.clipboard?.writeText(`Login ID: ${shown.email}
Password: ${shown.password}`).then(() => notify('Copied'), () => {}) }}>Copy</button>
              <button type="button" className="button primary" onClick={() => setShown(null)}>Done</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
