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
import { cancelSpecialLeaveAction, employeeLeaveSetupAction, giveSpecialLeaveAction, saveEmployeeLeaveSetupAction } from '@/app/hr-leave-actions'
import type { LeaveSetup } from '@/modules/hr/leaves'
import type { HrFileRow, Personal, PersonalInput } from '@/modules/hr/file'
import { formatShift } from '@/modules/hr/days'
import { salaryOfAction, saveSalaryAction } from '@/app/hr-payroll-actions'
import { SalaryParts, type SalaryKey } from '@/components/salary-parts'
import { PhoneInput } from '@/components/phone-input'

export type HrCan = { create: boolean; update: boolean; leave: boolean; active: boolean; readers: boolean; pii: boolean; approve?: boolean
  /** payroll: see (paySee) and set (pay) the salary on the employee's Salary tab */
  pay?: boolean; paySee?: boolean }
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


/**
 * The employee's monthly salary as the payslip shows it (payroll): the total split into Basic, HRA, Conveyance, Fuel
 * and other allowances, the deductions (PF, ESI, professional tax, income tax) and how it is paid. Payroll works each
 * month's payslip out from it (attendance, leaves, late rules).
 */
function SalaryTab({ row, canSet, onClose }: { row: EmployeeRow; canSet: boolean; onClose: () => void }) {
  const notify = useNotify()
  const blank: Record<SalaryKey, string> = { total: '', basic: '', hra: '', conveyance: '', fuel: '', allowances: '', pf: '', esi: '', profTax: '', tds: '' }
  const [pay, setPay] = useState(blank)
  const [payMode, setPayMode] = useState('bank')
  const [state, setState] = useState<'loading' | 'none' | 'set'>('loading')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => {
    void salaryOfAction(row.userId).then((r) => {
      if (!r.ok) { setErr(r.error); setState('none'); return }
      const s = r.data
      if (!s) { setState('none'); return }
      const rs = (p: number) => String(p / 100)
      const earn = s.basic + s.hra + s.conveyance + s.fuel + s.allowances
      setPay({ total: rs(earn), basic: rs(s.basic), hra: rs(s.hra), conveyance: rs(s.conveyance), fuel: rs(s.fuel), allowances: rs(s.allowances), pf: rs(s.pf), esi: rs(s.esi), profTax: rs(s.profTax), tds: rs(s.tds) })
      setPayMode(s.payMode); setState('set')
    })
  }, [row.userId])
  const save = () => start(async () => {
    setErr('')
    const n = (k: SalaryKey) => Number(pay[k] || 0)
    const r = await saveSalaryAction({ userId: row.userId, basic: n('basic'), hra: n('hra'), conveyance: n('conveyance'), fuel: n('fuel'), allowances: n('allowances'), pf: n('pf'), esi: n('esi'), profTax: n('profTax'), tds: n('tds'), payMode: payMode as 'bank' | 'cash' | 'upi' | 'cheque' })
    if (!r.ok) return setErr(r.error)
    notify(`${row.name}’s salary saved: payslips follow it`); setState('set')
  })
  if (state === 'loading') return <p className="section-hint">Loading the salary…</p>
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <p className="section-hint" style={{ margin: 0 }}>{state === 'none' ? 'No salary set yet: ' : ''}Type the monthly total and press “Split the total”, or type each part. Each month’s payslip is worked out from it (Payroll), with absent days, unpaid leave and the late rules taken off.</p>
      {canSet ? <div className="form-grid"><SalaryParts pay={pay} setPay={setPay} payMode={payMode} setPayMode={setPayMode} /></div>
        : <fieldset disabled className="form-grid" style={{ border: 0, padding: 0, margin: 0 }}><SalaryParts pay={pay} setPay={() => {}} payMode={payMode} setPayMode={() => {}} /></fieldset>}
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Close</button>{canSet && <button type="button" className="button primary" disabled={pending} onClick={save}>{pending ? 'Saving…' : 'Save salary'}</button>}</div>
    </div>
  )
}

export function EmployeeForm({ row, isSuper, can, onClose, onDone }: {
  row: EmployeeRow; isSuper?: boolean; branchId?: string; branches?: Opt[]; can: Can; onClose: () => void; onDone: () => void
}) {
  const notify = useNotify()
  const tabs = [...(can.update || can.leave ? [['job', 'Job']] : []), ...(can.leave || can.approve ? [['leaves', 'Leaves']] : []), ...(can.pay || can.paySee ? [['salary', 'Salary']] : []), ...(can.pii ? [['personal', 'Personal & documents']] : [])] as [string, string][]
  const [tab, setTab] = useState<string>(tabs[0]?.[0] ?? 'personal')
  const [f, setF] = useState({
    empCode: row.empCode, cardUid: row.cardUid ?? '', designation: row.designation ?? '', department: row.department ?? '',
    joiningDate: row.joiningDate ?? '', shiftStart: row.shiftStart, shiftEnd: row.shiftEnd, breakStart: row.breakStart ?? '', breakEnd: row.breakEnd ?? '', paidLeavesYear: row.paidLeavesYear == null ? '' : String(row.paidLeavesYear),
    probationEnd: row.probationEnd ?? '', confirmedOn: row.confirmedOn ?? '', exitDate: row.exitDate ?? '', exitReason: row.exitReason ?? '',
    attendanceMode: row.attendanceMode ?? 'both',
  })
  const [manager, setManager] = useState(row.isManager)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const editFields = can.update
  const submit = () => start(async () => {
    setErr('')
    // Casual Leave's own days a year are set on the Leaves tab
    const r = await updateEmployeeAction(row.userId, { ...f, attendanceMode: f.attendanceMode as 'card' | 'face' | 'both', isManager: manager, paidLeavesYear: row.paidLeavesYear ?? null })
    if (!r.ok) return setErr(r.error)
    notify(`${row.name} saved`)
    onDone()
  })
  return (
    <Modal title={`${row.name} · ${row.empCode}`} onClose={onClose} wide>
      {/* head office: take the employee under admin (HR no longer sees them) or give them back - on every tab */}
      {isSuper && <div style={{ marginBottom: 12 }}><HeadOfficeSwitch row={row} onDone={onDone} /></div>}
      {tabs.length > 1 && (
        <div className="row-actions" role="tablist" style={{ marginBottom: 12 }}>
          {tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'button primary' : 'filter-button'} onClick={() => setTab(k)}>{l}</button>)}
        </div>
      )}
      {tab === 'salary' ? <SalaryTab row={row} canSet={!!can.pay} onClose={onClose} /> : tab === 'leaves' ? <LeaveSetupTab row={row} can={can} onClose={onClose} /> : tab === 'job' ? (
        <form onSubmit={(e) => { e.preventDefault(); submit() }}>
          <div className="wl-form">
            <label>Employee code<span className="required-mark">*</span><input required maxLength={30} value={f.empCode} disabled={!editFields} placeholder="e.g. EMP001" onChange={set('empCode')} /></label>
            <label>RFID card<input className="mono" maxLength={40} value={f.cardUid} disabled={!editFields} placeholder="Tap it on a reader, or type it" onChange={set('cardUid')} /></label>
            <label>Designation<input maxLength={80} value={f.designation} disabled={!editFields} onChange={set('designation')} /></label>
            <label>Department<input maxLength={80} value={f.department} disabled={!editFields} onChange={set('department')} /></label>
            <label>Shift starts<span className="required-mark">*</span><input required type="time" value={f.shiftStart} disabled={!editFields} onChange={set('shiftStart')} /></label>
            <label>Shift ends<span className="required-mark">*</span><input required type="time" value={f.shiftEnd} disabled={!editFields} onChange={set('shiftEnd')} /></label>
            <label>Free time from<input type="time" value={f.breakStart} disabled={!editFields} onChange={set('breakStart')} />
              <small className="reg-note">Optional: a gap in the shift, e.g. shift 9 AM - 8 PM, free 4 - 6 PM (works 9-4 and 6-8). They check out for it and check in again after it.</small></label>
            <label>Free time to<input type="time" value={f.breakEnd} disabled={!editFields} onChange={set('breakEnd')} />
              {(f.breakStart || f.breakEnd) && <small className="reg-note">Works {formatShift({ start: f.shiftStart, end: f.shiftEnd, breakStart: f.breakStart, breakEnd: f.breakEnd })} · <button type="button" className="link-button" disabled={!editFields} onClick={() => setF({ ...f, breakStart: '', breakEnd: '' })}>No free time</button></small>}</label>
            <label>Attendance by<select value={f.attendanceMode} disabled={!editFields} onChange={set('attendanceMode')}>
              <option value="both">Card or face</option><option value="card">Card only</option><option value="face">Face only</option></select>
              <small className="reg-note">The other way is refused at the reader / tablet.</small></label>
            <label>Joining date<DateInput type="date" value={f.joiningDate} disabled={!editFields} onChange={set('joiningDate')} /></label>
            <label>Probation ends<DateInput type="date" value={f.probationEnd} disabled={!editFields} onChange={set('probationEnd')} /></label>
            <label>Confirmed on<DateInput type="date" value={f.confirmedOn} disabled={!editFields} onChange={set('confirmedOn')} /></label>
            <label>Last working day<DateInput type="date" value={f.exitDate} disabled={!editFields} onChange={set('exitDate')} /><small className="reg-note">Leaving: attendance stops after this day, and the login is switched off automatically once it has passed.</small></label>
            {f.exitDate && <label className="wide">Why they left<input maxLength={500} value={f.exitReason} disabled={!editFields} placeholder="e.g. Resigned, better offer" onChange={set('exitReason')} /></label>}
          </div>
          <label className="checkbox-row" style={{ marginTop: 10, whiteSpace: 'normal' }}><input type="checkbox" checked={manager} disabled={!editFields} onChange={(e) => setManager(e.target.checked)} />
            <span><strong>Manager</strong>: can give tasks to the staff of every branch (Tasks → Give a task).</span></label>
          <Err msg={err} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button>{(can.update || can.leave) && <button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>}</div>
        </form>
      ) : <PersonalFile userId={row.userId} name={row.name} onClose={onClose} />}
    </Modal>
  )
}

/**
 * An employee's leaves: paid leaves earned each month (or a yearly number), their own days a year of each paid type,
 * the days already used this leave year before they were added here, and special leaves (days, or some hours).
 */
function LeaveSetupTab({ row, can, onClose }: { row: EmployeeRow; can: Can; onClose: () => void }) {
  const notify = useNotify()
  const [d, setD] = useState<LeaveSetup | null>(null)
  const [monthly, setMonthly] = useState('')
  const [shortH, setShortH] = useState('')
  const [types, setTypes] = useState<{ typeId: string; daysAYear: string; usedBefore: string }[]>([])
  const [sp, setSp] = useState({ unit: 'days' as 'days' | 'hours', fromDay: '', toDay: '', hours: '2', reason: '' })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const load = () => employeeLeaveSetupAction(row.userId).then((r) => {
    if (!r.ok) return setErr(r.error)
    setD(r.data!); setMonthly(r.data!.monthlyPaidLeaves == null ? '' : String(r.data!.monthlyPaidLeaves)); setShortH(r.data!.shortLeaveHours == null ? '' : String(r.data!.shortLeaveHours))
    setTypes(r.data!.types.map((t) => ({ typeId: t.typeId, daysAYear: t.daysAYear == null ? '' : String(t.daysAYear), usedBefore: t.usedBefore ? String(t.usedBefore) : '' })))
  })
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <p className="section-hint">{err || 'Loading…'}</p>
  const setT = (i: number, k: 'daysAYear' | 'usedBefore', v: string) => setTypes(types.map((t, j) => (j === i ? { ...t, [k]: v } : t)))
  const save = () => start(async () => {
    setErr('')
    const r = await saveEmployeeLeaveSetupAction(row.userId, { monthlyPaidLeaves: monthly, shortLeaveHours: shortH, types })
    if (!r.ok) return setErr(r.error)
    notify(`${row.name}: leaves saved`); load()
  })
  const give = () => start(async () => {
    setErr('')
    const r = await giveSpecialLeaveAction({ userId: row.userId, fromDay: sp.fromDay, toDay: sp.unit === 'days' ? sp.toDay || sp.fromDay : null, hours: sp.unit === 'hours' ? sp.hours : null, reason: sp.reason })
    if (!r.ok) return setErr(r.error)
    notify(sp.unit === 'hours' ? `Special leave of ${sp.hours} hours given` : `Special leave of ${r.data!.days} day${r.data!.days === 1 ? '' : 's'} given`)
    setSp({ ...sp, fromDay: '', toDay: '', reason: '' }); load()
  })
  const takeBack = (id: string) => start(async () => { const r = await cancelSpecialLeaveAction(id); if (!r.ok) return setErr(r.error); notify('Special leave taken back'); load() })
  const casual = d.types.find((t) => t.key === 'casual')
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {can.leave && <>
        <p className="section-hint" style={{ margin: 0 }}>Leave year {d.yearLabel} (1 April to 31 March). Empty boxes use the leave type’s days (Leaves → Leave types) or the branch’s.</p>
        <div className="wl-form">
          <label>Paid leaves a month<input type="number" min={0} max={10} step={0.5} value={monthly} placeholder="Off: a yearly number" onChange={(e) => setMonthly(e.target.value)} />
            <small className="reg-note">E.g. 1: one paid leave earned each month. Unused ones carry to the next month; on 31 March what is left goes back to zero. Replaces {casual?.name ?? 'Casual Leave'}’s yearly number.</small></label>
          <label>Short leave hours a month<input type="number" min={0} max={24} step={0.5} value={shortH} placeholder={`The branch’s: ${d?.branchShortLeaveHours ?? 2}`} onChange={(e) => setShortH(e.target.value)} /><small className="section-hint">This month: {d?.shortUsed ?? 0} h used, {d?.shortLeft ?? 0} h left. Taken at the tablet, 1 or 2 hours at a time.</small></label>
        </div>
        <div className="table-scroll"><table>
          <thead><tr><th>Leave</th><th style={{ textAlign: 'right' }}>Days a year</th><th style={{ textAlign: 'right' }}>Already used this year</th></tr></thead>
          <tbody>{d.types.map((t, i) => (
            <tr key={t.typeId}>
              <td><strong>{t.name}</strong>{t.key === 'casual' && monthly !== '' && <small>Monthly: {monthly} a month</small>}</td>
              <td style={{ textAlign: 'right' }}><input type="number" min={0} max={365} step={0.5} style={{ width: 110 }} value={types[i]?.daysAYear ?? ''} disabled={t.key === 'casual' && monthly !== ''}
                placeholder={t.defaultDays == null ? 'No limit' : `${t.defaultDays}`} onChange={(e) => setT(i, 'daysAYear', e.target.value)} aria-label={`${t.name} days a year`} /></td>
              <td style={{ textAlign: 'right' }}><input type="number" min={0} max={365} step={0.5} style={{ width: 110 }} value={types[i]?.usedBefore ?? ''} placeholder="0"
                onChange={(e) => setT(i, 'usedBefore', e.target.value)} aria-label={`${t.name} already used`} /></td>
            </tr>
          ))}</tbody>
        </table></div>
        <small className="reg-note">Already used: when someone joins this system mid-year, the days they took since April before being added here, so their balance is right.</small>
        <div className="modal-actions" style={{ marginTop: 0 }}><button type="button" className="button primary" disabled={pending} onClick={save}>{pending ? 'Saving…' : 'Save leaves'}</button></div>
      </>}
      {can.approve && <>
        <h3 style={{ margin: '4px 0 0', fontSize: 14 }}>Special leave</h3>
        <p className="section-hint" style={{ margin: 0 }}>Given to {row.name.split(' ')[0]} only, approved at once, counted against nothing. Some hours on one day (e.g. 2 hours) excuse that much of coming late or leaving early that day.</p>
        <div className="wl-form">
          <label>For<select value={sp.unit} onChange={(e) => setSp({ ...sp, unit: e.target.value as 'days' | 'hours' })}><option value="days">Whole days</option><option value="hours">Some hours</option></select></label>
          <label>{sp.unit === 'hours' ? 'Day' : 'From'}<DateInput type="date" value={sp.fromDay} onChange={(e) => setSp({ ...sp, fromDay: e.target.value })} /></label>
          {sp.unit === 'days' ? <label>To<DateInput type="date" value={sp.toDay} min={sp.fromDay} onChange={(e) => setSp({ ...sp, toDay: e.target.value })} /></label>
            : <label>Hours<input type="number" min={0.5} max={12} step={0.5} value={sp.hours} onChange={(e) => setSp({ ...sp, hours: e.target.value })} /></label>}
          <label className="wide">Reason<input maxLength={500} value={sp.reason} placeholder="e.g. Hospital visit" onChange={(e) => setSp({ ...sp, reason: e.target.value })} /></label>
        </div>
        <div className="modal-actions" style={{ marginTop: 0 }}><button type="button" className="button primary" disabled={pending || !sp.fromDay || sp.reason.trim().length < 3} onClick={give}>Give special leave</button></div>
        {d.special.length > 0 && <div className="table-scroll"><table><tbody>{d.special.map((x) => (
          <tr key={x.id}>
            <td>{fmtDay(x.fromDay)}{x.toDay !== x.fromDay ? ` to ${fmtDay(x.toDay)}` : ''}<small>{x.hours ? `${x.hours} hours` : `${x.days} day${x.days === 1 ? '' : 's'}`} · {x.reason}</small></td>
            <td>{x.status === 'cancelled' ? <span className="text-red">Taken back</span> : <span className="text-green">Given</span>}</td>
            <td style={{ textAlign: 'right' }}>{x.status === 'approved' && <button type="button" className="filter-button" disabled={pending} onClick={() => takeBack(x.id)}>Take back</button>}</td>
          </tr>
        ))}</tbody></table></div>}
      </>}
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Close</button></div>
    </div>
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
        <label>Emergency phone<PhoneInput maxLength={20} value={p.emergencyPhone ?? ''} onChange={(v) => setP({ ...p, emergencyPhone: v })} placeholder="Optional" /></label>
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
  const [list, setList] = useState<{ day: string; shiftStart: string; shiftEnd: string; breakStart: string | null; breakEnd: string | null }[] | null>(null)
  const [f, setF] = useState({ from: today, to: today, start: emp.shiftStart, end: emp.shiftEnd, breakStart: emp.breakStart ?? '', breakEnd: emp.breakEnd ?? '' })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const load = () => listShiftDaysAction(emp.userId, today).then((r) => (r.ok ? setList(r.data!) : setErr(r.error)))
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const save = (reset: boolean) => start(async () => {
    setErr('')
    const r = await setShiftDaysAction({ userId: emp.userId, from: f.from, to: f.to || f.from, start: f.start, end: f.end, breakStart: f.breakStart || null, breakEnd: f.breakEnd || null, reset })
    if (!r.ok) return setErr(r.error)
    notify(reset ? 'Back to the usual shift on those days' : `Special shift set on ${r.data} day${r.data === 1 ? '' : 's'}`)
    load()
  })
  return (
    <Modal title={`Special-day shifts · ${emp.name}`} onClose={onClose}>
      <p className="reg-note">Usual shift: {formatShift({ start: emp.shiftStart, end: emp.shiftEnd, breakStart: emp.breakStart, breakEnd: emp.breakEnd })}. A special shift changes late / early on those days only.</p>
      <div className="wl-form">
        <label>From<DateInput type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, to: f.to < e.target.value ? e.target.value : f.to })} /></label>
        <label>To<DateInput type="date" value={f.to} min={f.from} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <label>Starts<input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
        <label>Ends<input type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
        <label>Free time from<input type="time" value={f.breakStart} onChange={(e) => setF({ ...f, breakStart: e.target.value })} /><small className="reg-note">Optional (a gap in the shift)</small></label>
        <label>Free time to<input type="time" value={f.breakEnd} onChange={(e) => setF({ ...f, breakEnd: e.target.value })} /></label>
      </div>
      <Err msg={err} />
      <div className="modal-actions">
        <button type="button" className="button secondary" disabled={pending} onClick={() => save(true)}>Back to usual shift</button>
        <button type="button" className="button primary" disabled={pending} onClick={() => save(false)}>Set special shift</button>
      </div>
      <h3 style={{ fontSize: 13, margin: '14px 0 6px' }}>Coming special shifts</h3>
      {list === null ? <p className="reg-note">Loading…</p> : list.length ? (
        <ul style={{ display: 'grid', gap: 4, fontSize: 13, paddingLeft: 16 }}>{list.map((x) => <li key={x.day}>{fmtDay(x.day)}: {formatShift({ start: x.shiftStart, end: x.shiftEnd, breakStart: x.breakStart, breakEnd: x.breakEnd })}</li>)}</ul>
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

/** Head office only: make this a core employee, under head office (their leaves, corrections and pay become head office's). */
function HeadOfficeSwitch({ row, onDone }: { row: EmployeeRow; onDone: () => void }) {
  const notify = useNotify()
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const flip = () => start(async () => {
    setErr('')
    const r = await setHeadOfficeAction(row.userId, !row.headOffice)
    if (!r.ok) return setErr(r.error)
    notify(row.headOffice ? `${row.name} is back with the branch: HR sees them again` : `${row.name} is now under admin: only head office sees them`)
    onDone()
  })
  return (
    <div style={{ border: '1px solid rgba(74,74,244,0.35)', borderRadius: 10, padding: 12, display: 'grid', gap: 6, fontSize: 13 }}>
      <strong>{row.headOffice ? 'Under admin (core employee)' : 'Branch employee'}</strong>
      <span className="section-hint" style={{ whiteSpace: 'normal' }}>{row.headOffice
        ? 'Only head office sees them: HR, the branch manager and the rest of the branch no longer see their profile, attendance, leaves, corrections, personal file, salary or payslips (Payroll → Core employees). They still mark attendance on the branch tablet and see their own My HR.'
        : 'Take them under admin: they leave HR. Only head office will see them and decide their leaves, corrections, salary and payslips; HR and the branch no longer see them anywhere. They still mark attendance on the branch tablet.'}</span>
      <div><button type="button" className="filter-button" disabled={pending} onClick={flip}>{row.headOffice ? 'Give back to HR (the branch)' : 'Take under admin'}</button></div>
      <Err msg={err} />
    </div>
  )
}

/**
 * Face tablets: a branch tablet asks from the public /tablet link (or its kiosk screen); head office accepts it, which
 * makes the tablet's own login (login ID and password shown here once; "New password" gives another), switches it off
 * or removes it (its login is switched off too).
 */
export function TabletsTab({ tablets, isSuper, branches }: { tablets: DeviceRow[]; isSuper: boolean; branches: Opt[] }) {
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
