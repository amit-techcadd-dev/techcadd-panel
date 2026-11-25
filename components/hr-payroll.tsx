'use client'
// Payroll (HR): the month's payroll - made from staff attendance, adjusted (bonus / deduction with a note), locked -
// and every employee's salary. Each button follows its own tick: Salaries (payroll:update), Prepare payroll
// (payroll:create), Lock payroll (payroll:approve), Unlock payroll (payroll:cancel), Download (payroll:export).
// Payslip design (payroll:update): the letterhead company and the stamp the salary slips print with.
import { useEffect, useRef, useState, useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { AlertTriangle, ChevronLeft, ChevronRight, Clock, Download, FileText, Lock, Palette, Pencil, Plus, RefreshCw, Settings2, Stamp, Trash2, Unlock, Users, X } from 'lucide-react'
import { adjustPayslipAction, deletePayrollAction, lockPayrollAction, payrollSheetAction, payslipDesignAction, preparePayrollAction, savePayrollRulesAction, saveLateRulesAction, savePayslipCompanyAction, saveSalaryAction, setPayslipStampAction, unlockPayrollAction } from '@/app/hr-payroll-actions'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import { Stat } from '@/components/summary-cards'
import { inr } from '@/lib/money'
import type { LateCut, LateRule, PayMode, PayrollMonth, PayslipDesign, PayslipRow, SalaryRow } from '@/modules/hr/payroll'

const MODES: [PayMode, string][] = [['bank', 'Bank transfer'], ['cash', 'Cash'], ['upi', 'UPI'], ['cheque', 'Cheque']]

const monthName = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
const shiftMonth = (ym: string, n: number) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7) }
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const days = (n: number | string) => { const v = Number(n); return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100) }
const rs = (paise: number) => String(paise / 100)

export type PayrollCan = { update: boolean; create: boolean; approve: boolean; cancel: boolean; export: boolean }

export function HrPayrollPanel({ m, salaries, tab, can, isSuper = false }: { m: PayrollMonth; salaries: SalaryRow[]; tab: 'payroll' | 'salaries'; can: PayrollCan; isSuper?: boolean }) {
  const router = useNavRouter()
  const notify = useNotify()
  const path = usePathname()
  const go = (p: { month?: string; tab?: string; scope?: string }) => router.push(`${path}?${new URLSearchParams({ month: p.month ?? m.month, tab: p.tab ?? tab, scope: p.scope ?? m.scope })}`)
  const [busy, start] = useTransition()
  const [rules, setRules] = useState(false)
  const [lateRules, setLateRules] = useState(false)
  const [design, setDesign] = useState(false)
  const [editing, setEditing] = useState<SalaryRow | null>(null)
  const [adjusting, setAdjusting] = useState<PayslipRow | null>(null)
  const [unlocking, setUnlocking] = useState(false)
  const [asking, setAsking] = useState<{ title: string; text: string; yes: string; then: () => void } | null>(null)
  const run = m.run
  const locked = run?.status === 'locked'
  const thisMonth = m.today.slice(0, 7)
  const withSalary = salaries.filter((s) => s.salary).length

  const doIt = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => start(async () => {
    const r = await fn()
    if (!r.ok) return notify(r.error ?? 'Something went wrong')
    notify(done); router.refresh()
  })
  const download = () => start(async () => {
    const r = await payrollSheetAction({ month: m.month, branchId: m.branchId, scope: m.scope })
    if (!r.ok) return notify(r.error)
    const url = URL.createObjectURL(new Blob([r.data!.csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a'); a.href = url; a.download = r.data!.name; document.body.appendChild(a); a.click(); a.remove()
    URL.revokeObjectURL(url)
  })

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">HR / Payroll</p>
          <h1>Payroll · {monthName(m.month)}{m.scope === 'head' ? ' · core employees (under head office)' : ''}</h1>
          <p className="subheading">Pay is worked out from Staff Attendance: absent days, unpaid leave, half days (half a day’s pay) and short days (none) cost pay; weekly off, holidays and paid leave are paid{m.rules.lateRules.length ? `; late days cost what the branch’s ${m.rules.lateRules.length} late rule${m.rules.lateRules.length === 1 ? '' : 's'} say` : m.rules.latesPerHalfDay ? `; every ${m.rules.latesPerHalfDay} late days cost half a day` : ''}. A day’s pay is the month’s salary ÷ {m.rules.payDays === 'fixed30' ? '30' : 'the days of the month'}.</p>
        </div>
        <div className="row-actions">
          <button type="button" className="filter-button icon-only" aria-label="Previous month" onClick={() => go({ month: shiftMonth(m.month, -1) })}><ChevronLeft size={16} /></button>
          <button type="button" className="filter-button icon-only" aria-label="Next month" disabled={m.month >= thisMonth} onClick={() => go({ month: shiftMonth(m.month, 1) })}><ChevronRight size={16} /></button>
          {can.update && <button type="button" className="filter-button" onClick={() => setRules(true)}><Settings2 size={15} /> Payroll rules</button>}
          {can.update && <button type="button" className="filter-button" onClick={() => setLateRules(true)}><Clock size={15} /> Late rules</button>}
          {can.update && <button type="button" className="filter-button" onClick={() => setDesign(true)}><Palette size={15} /> Payslip design</button>}
          {can.export && run && <button type="button" className="filter-button" disabled={busy} onClick={download}><Download size={15} /> Download sheet</button>}
        </div>
      </div>

      <div className="table-summary">
        <Stat value={m.totals.employees} label="Payslips" />
        <Stat value={m.totals.gross} format={inr} label="Gross (full month)" />
        <Stat value={m.totals.lop} format={inr} tone={m.totals.lop ? 'text-red' : ''} label="Loss of pay" />
        <Stat value={m.totals.net} format={inr} tone="text-green" label="Net pay" />
      </div>

      {isSuper && (
        <div className="row-actions" style={{ marginBottom: 8 }}>
          <button type="button" className={m.scope === 'branch' ? 'button primary' : 'filter-button'} onClick={() => go({ scope: 'branch' })}>Branch staff</button>
          <button type="button" className={m.scope === 'head' ? 'button primary' : 'filter-button'} onClick={() => go({ scope: 'head' })}>Core employees</button>
          <small className="section-hint">{m.scope === 'head' ? 'Core employees (taken under head office): only head office sees their salary and payslips.' : 'The branch’s own staff: HR prepares, accounts locks.'}</small>
        </div>
      )}

      <div className="cd-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'payroll'} className={tab === 'payroll' ? 'on' : ''} onClick={() => go({ tab: 'payroll' })}>Payroll<b>{m.slips.length}</b></button>
        <button type="button" role="tab" aria-selected={tab === 'salaries'} className={tab === 'salaries' ? 'on' : ''} onClick={() => go({ tab: 'salaries' })}>Salaries<b>{withSalary}/{salaries.length}</b></button>
      </div>

      {tab === 'payroll' ? <>
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2>{!run ? 'Not prepared yet' : locked ? 'Locked' : 'Draft'}</h2>
              <span>{!run ? `No payroll for ${monthName(m.month)} yet.${can.create ? ' Prepare it to work out everyone’s pay from attendance.' : ''}`
                : locked ? `Locked ${run.lockedAt ? when(run.lockedAt) : ''}${run.lockedBy ? ` by ${run.lockedBy}` : ''}. Every employee can see and download their payslip in My HR.`
                : `Worked out ${when(run.updatedAt)}${run.createdBy ? ` (first by ${run.createdBy})` : ''}. Employees do not see it until it is locked. Attendance changed since? Work it out again.`}</span>
            </div>
            <div className="row-actions">
              {can.create && !locked && <button type="button" className={run ? 'filter-button' : 'button primary'} disabled={busy} onClick={() => doIt(() => preparePayrollAction({ month: m.month, branchId: m.branchId, scope: m.scope }), run ? 'Worked out again' : 'Payroll prepared')}><RefreshCw size={15} /> {run ? 'Work out again' : 'Prepare payroll'}</button>}
              {can.approve && run && !locked && <button type="button" className="button primary" disabled={busy || !m.ended} title={m.ended ? undefined : 'A month is locked after it is over'} onClick={() => setAsking({ title: 'Lock payroll', text: `Lock the payroll of ${monthName(m.month)}? Nothing can change after this, and every employee can see and download their payslip.`, yes: 'Lock', then: () => doIt(() => lockPayrollAction(run.id), 'Payroll locked: payslips released') })}><Lock size={15} /> Lock payroll</button>}
              {can.create && run && !locked && <button type="button" className="filter-button" disabled={busy} onClick={() => setAsking({ title: 'Delete draft', text: 'Delete this draft payroll? The bonuses and deductions typed in go with it.', yes: 'Delete', then: () => doIt(() => deletePayrollAction(run.id), 'Draft deleted') })}><Trash2 size={15} /> Delete draft</button>}
              {can.cancel && locked && <button type="button" className="filter-button" disabled={busy} onClick={() => setUnlocking(true)}><Unlock size={15} /> Unlock</button>}
            </div>
          </div>
          {(!locked && (m.waiting.leaves > 0 || m.waiting.corrections > 0 || m.waiting.noCheckout > 0 || !m.ended)) || m.noSalary.length > 0 ? (
            <ul style={{ margin: 0, padding: '0 0 0 4px', listStyle: 'none', display: 'grid', gap: 4, fontSize: 13 }}>
              {!m.ended && !locked && <li className="text-amber"><AlertTriangle size={13} /> {monthName(m.month)} is not over: days still to come are counted as paid. Lock it from the 1st of next month.</li>}
              {!locked && m.waiting.leaves > 0 && <li className="text-amber"><AlertTriangle size={13} /> {m.waiting.leaves} leave application{m.waiting.leaves === 1 ? '' : 's'} of this month still waiting (Leaves): decide them, then work it out again.</li>}
              {!locked && m.waiting.corrections > 0 && <li className="text-amber"><AlertTriangle size={13} /> {m.waiting.corrections} attendance correction{m.waiting.corrections === 1 ? '' : 's'} still waiting (Staff Attendance).</li>}
              {!locked && m.waiting.noCheckout > 0 && <li className="text-amber"><AlertTriangle size={13} /> {m.waiting.noCheckout} day{m.waiting.noCheckout === 1 ? '' : 's'} with no check-out (counted as paid): check them.</li>}
              {m.noSalary.length > 0 && <li className="text-amber"><AlertTriangle size={13} /> No salary set, left out: {m.noSalary.map((e) => `${e.name} (${e.empCode})`).join(', ')}.{can.update ? ' Set it in Salaries.' : ''}</li>}
            </ul>
          ) : null}
        </div>

        {m.slips.length > 0 && (
          <div className="panel table-panel">
            <div className="table-scroll">
              <table>
                <thead><tr><th>Employee</th><th style={{ textAlign: 'right' }}>Paid days</th><th>Loss of pay</th><th style={{ textAlign: 'right' }}>Gross</th><th style={{ textAlign: 'right' }}>Earned</th><th style={{ textAlign: 'right' }}>Bonus</th><th style={{ textAlign: 'right' }}>Deductions</th><th style={{ textAlign: 'right' }}>Net pay</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
                <tbody>
                  {m.slips.map((s) => {
                    const ded = s.pf + s.esi + s.profTax + s.tds + s.otherDeduction
                    const why = [Number(s.absentDays) && `absent ${days(s.absentDays)}`, Number(s.unpaidLeaveDays) && `unpaid leave ${days(s.unpaidLeaveDays)}`, s.halfDays && `half days ${s.halfDays}`,
                      s.shortDays && `short days ${s.shortDays}`, Number(s.lateLopDays) && `${s.lateDays} late → ${days(s.lateLopDays)}`, s.notEmployedDays && `not employed ${s.notEmployedDays}`].filter(Boolean).join(' · ')
                    return (
                      <tr key={s.id}>
                        <td><strong>{s.name}</strong><small>{s.empCode}{s.designation ? ` · ${s.designation}` : ''}</small></td>
                        <td style={{ textAlign: 'right' }}>{days(s.paidDays)} / {s.monthDays}</td>
                        <td>{Number(s.lopDays) ? <><strong className="text-red">{days(s.lopDays)} days</strong><small>{why}</small></> : <span className="section-hint">none</span>}{s.noCheckoutDays > 0 && <small className="text-amber">{s.noCheckoutDays} no check-out</small>}</td>
                        <td style={{ textAlign: 'right' }}>{inr(s.gross)}</td>
                        <td style={{ textAlign: 'right' }}>{inr(s.earned)}{s.lopAmount > 0 && <small className="text-red">−{inr(s.lopAmount)}</small>}</td>
                        <td style={{ textAlign: 'right' }}>{s.bonus ? inr(s.bonus) : '-'}</td>
                        <td style={{ textAlign: 'right' }}>{inr(ded)}{s.otherDeduction > 0 && <small>other {inr(s.otherDeduction)}</small>}{s.adjustNote && <small title={s.adjustNote}>“{s.adjustNote.length > 30 ? s.adjustNote.slice(0, 30) + '…' : s.adjustNote}”</small>}</td>
                        <td style={{ textAlign: 'right' }}><strong>{inr(s.netPay)}</strong></td>
                        <td>
                          <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                            {can.create && !locked && <button type="button" className="filter-button" disabled={busy} onClick={() => setAdjusting(s)}><Pencil size={13} /> Bonus / deduction</button>}
                            <a className="filter-button" href={`/payslips/${s.id}/pdf`} target="_blank" rel="noreferrer"><FileText size={13} /> Payslip</a>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </> : (
        <div className="panel table-panel">
          <div className="panel-header"><div><h2>Salaries</h2><span>The monthly salary of each employee: earnings are paid for the days worked, the fixed deductions come off every month. Each employee sees only their own payslip.</span></div></div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Employee</th><th style={{ textAlign: 'right' }}>Basic</th><th style={{ textAlign: 'right' }}>HRA</th><th style={{ textAlign: 'right' }}>Conveyance + fuel + other</th><th style={{ textAlign: 'right' }}>Gross</th><th style={{ textAlign: 'right' }}>PT / PF / income tax / ESI</th><th style={{ textAlign: 'right' }}>Net a month</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
              <tbody>
                {salaries.map((r) => (
                  <tr key={r.userId}>
                    <td><strong>{r.name}</strong><small>{r.empCode}{r.designation ? ` · ${r.designation}` : ''}{r.exitDate ? ` · left ${r.exitDate}` : ''}</small></td>
                    {r.salary ? <>
                      <td style={{ textAlign: 'right' }}>{inr(r.salary.basic)}</td>
                      <td style={{ textAlign: 'right' }}>{inr(r.salary.hra)}</td>
                      <td style={{ textAlign: 'right' }}>{inr(r.salary.conveyance + r.salary.fuel + r.salary.allowances)}</td>
                      <td style={{ textAlign: 'right' }}><strong>{inr(r.salary.gross)}</strong></td>
                      <td style={{ textAlign: 'right' }}>{inr(r.salary.pf + r.salary.esi + r.salary.profTax + r.salary.tds)}</td>
                      <td style={{ textAlign: 'right' }}>{inr(r.salary.net)}<small>{MODES.find(([k]) => k === r.salary!.payMode)?.[1]}</small></td>
                    </> : <td colSpan={6} className="section-hint">No salary set: left out of the payroll</td>}
                    <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>{can.update && <button type="button" className="filter-button" onClick={() => setEditing(r)}><Pencil size={13} /> {r.salary ? 'Edit' : 'Set salary'}</button>}</div></td>
                  </tr>
                ))}
                {!salaries.length && <tr><td colSpan={8} className="section-hint">No employees in this branch yet (Employees).</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {design && <DesignForm branchId={m.branchId} onClose={() => setDesign(false)} />}
      {lateRules && <LateRulesForm branchId={m.branchId} rules={m.rules.lateRules} people={salaries.map((x) => ({ userId: x.userId, name: x.name, empCode: x.empCode }))} onClose={() => setLateRules(false)} onSaved={() => { setLateRules(false); notify('Late rules saved. Work the draft out again to use them.'); router.refresh() }} />}
      {rules && <RulesForm m={m} onClose={() => setRules(false)} onSaved={() => { setRules(false); notify('Payroll rules saved. Work the draft out again to use them.'); router.refresh() }} />}
      {editing && <SalaryForm row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); notify('Salary saved'); router.refresh() }} />}
      {adjusting && <AdjustForm slip={adjusting} onClose={() => setAdjusting(null)} onSaved={() => { setAdjusting(null); notify('Payslip changed'); router.refresh() }} />}
      {asking && (
        <Modal title={asking.title} onClose={() => setAsking(null)}>
          <p className="section-hint" style={{ margin: 0, fontSize: 13, whiteSpace: 'normal' }}>{asking.text}</p>
          <div className="modal-actions">
            <button type="button" className="button secondary" onClick={() => setAsking(null)}>Cancel</button>
            <button type="button" className="button primary" disabled={busy} onClick={() => { const a = asking; setAsking(null); a.then() }}>{asking.yes}</button>
          </div>
        </Modal>
      )}
      {unlocking && run && <UnlockForm onClose={() => setUnlocking(false)} onConfirm={(reason) => { setUnlocking(false); doIt(() => unlockPayrollAction(run.id, reason), 'Unlocked: payslips taken back until it is locked again') }} />}
    </section>
  )
}

const CUTS: [LateCut, string][] = [['half_day', 'Half a day'], ['full_day', 'A full day'], ['minutes', 'Some minutes’ pay'], ['late_minutes', 'The minutes late']]
/** A rule written as a condition on the minutes late: = 3, > 15, >= 16, <= 3, or between 4 and 15. */
type Cond = 'eq' | 'gt' | 'gte' | 'lte' | 'between'
const CONDS: [Cond, string][] = [['eq', 'is exactly (=)'], ['gt', 'is more than (>)'], ['gte', 'is at least (≥)'], ['lte', 'is up to (≤)'], ['between', 'is between']]
type LateDraft = { cond: Cond; a: string; b: string; deduct: boolean; cut: LateCut; cutMinutes: string; userIds: string[] }
/** The condition as the range the server keeps (from..to minutes, to = null: and more). */
const rangeOf = (d: LateDraft): { fromMins: number; toMins: number | null } => {
  const a = Math.round(Number(d.a)), b = Math.round(Number(d.b))
  return d.cond === 'eq' ? { fromMins: a, toMins: a } : d.cond === 'gt' ? { fromMins: a + 1, toMins: null } : d.cond === 'gte' ? { fromMins: a, toMins: null }
    : d.cond === 'lte' ? { fromMins: 1, toMins: a } : { fromMins: a, toMins: b }
}
/** A saved range back as the simplest condition. */
const condOf = (from: number, to: number | null): Pick<LateDraft, 'cond' | 'a' | 'b'> =>
  to === null ? (from > 1 ? { cond: 'gt', a: String(from - 1), b: '' } : { cond: 'gte', a: '1', b: '' })
    : from === to ? { cond: 'eq', a: String(from), b: '' } : from === 1 ? { cond: 'lte', a: String(to), b: '' } : { cond: 'between', a: String(from), b: String(to) }
const cutText = (d: LateDraft) => !d.deduct ? 'no pay cut' : d.cut === 'half_day' ? 'half a day’s pay is cut' : d.cut === 'full_day' ? 'a full day’s pay is cut' : d.cut === 'minutes' ? `${d.cutMinutes || '?'} minutes’ pay is cut` : 'the minutes late are cut'
const condText = (d: LateDraft) => d.cond === 'eq' ? `exactly ${d.a} min` : d.cond === 'gt' ? `more than ${d.a} min` : d.cond === 'gte' ? `${d.a} min or more` : d.cond === 'lte' ? `up to ${d.a} min` : `${d.a} to ${d.b} min`

/**
 * The branch's late rules: ranges of minutes late, and for each whether it costs pay and how much (half a day, a full
 * day, some minutes' pay, or the minutes late), for everyone or the employees picked.
 */
/** The late rules in a dialog (Payroll) or on a page of their own (HR → Late Rules). */
function Frame({ inline, onClose, children }: { inline?: boolean; onClose: () => void; children: React.ReactNode }) {
  return inline ? <div className="panel" style={{ padding: 18 }}>{children}</div> : <Modal title="Late rules" onClose={onClose} wide>{children}</Modal>
}

export function LateRulesForm({ branchId, rules, people, onClose, onSaved, inline }: { branchId: string; rules: LateRule[]; people: { userId: string; name: string; empCode: string }[]; onClose: () => void; onSaved: () => void; inline?: boolean }) {
  const toDraft = (r: LateRule): LateDraft => ({ ...condOf(r.fromMins, r.toMins), deduct: r.deduct, cut: r.cut, cutMinutes: r.cutMinutes == null ? '' : String(r.cutMinutes), userIds: r.userIds })
  const [list, setList] = useState<LateDraft[]>(rules.length ? rules.map(toDraft) : [
    { cond: 'lte', a: '3', b: '', deduct: false, cut: 'half_day', cutMinutes: '', userIds: [] },
    { cond: 'between', a: '4', b: '15', deduct: true, cut: 'minutes', cutMinutes: '15', userIds: [] },
    { cond: 'gt', a: '15', b: '', deduct: true, cut: 'half_day', cutMinutes: '', userIds: [] },
  ])
  const [picking, setPicking] = useState<number | null>(null)
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const set = (i: number, p: Partial<LateDraft>) => setList(list.map((r, j) => (j === i ? { ...r, ...p } : r)))
  const save = () => start(async () => {
    setErr('')
    const bad = list.findIndex((x) => !Number(x.a) || (x.cond === 'between' && !Number(x.b)))
    if (bad >= 0) return setErr(`Rule ${bad + 1}: type the minutes`)
    const r = await saveLateRulesAction({ branchId, rules: list.map((x) => ({ ...rangeOf(x), deduct: x.deduct, cut: x.cut, cutMinutes: x.cutMinutes, userIds: x.userIds })) })
    if (!r.ok) setErr(r.error); else onSaved()
  })
  const who = (ids: string[]) => (!ids.length ? 'Everyone' : ids.length <= 2 ? ids.map((id) => people.find((p) => p.userId === id)?.name ?? '?').join(', ') : `${ids.length} employees`)
  return (
    <Frame inline={inline} onClose={onClose}>
      <div style={{ display: 'grid', gap: 12 }}>
        <p className="section-hint" style={{ margin: 0 }}>Set what being late costs, by minutes late (counted after the branch’s grace minutes). Write each rule as a condition: “If late is exactly 3 min → cut 15 minutes’ pay”, “If late is more than 15 min → cut half a day”. Each late day costs what its rule says; minutes late no rule covers cost nothing. A rule for picked employees wins over an “Everyone” rule. With rules here, “late days that cost half a day” (Payroll rules) is not used.</p>
        <div className="table-scroll"><table>
          <thead><tr><th>If late…</th><th>Deduct?</th><th>How much</th><th>For</th><th></th></tr></thead>
          <tbody>{list.map((r, i) => (
            <tr key={i}>
              <td><div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <span>Late</span>
                <select value={r.cond} onChange={(e) => set(i, { cond: e.target.value as Cond })} aria-label={`Rule ${i + 1} condition`}>{CONDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <input type="number" min={1} max={1440} style={{ width: 70 }} value={r.a} onChange={(e) => set(i, { a: e.target.value })} aria-label={`Rule ${i + 1} minutes`} />
                {r.cond === 'between' && <>and<input type="number" min={1} max={1440} style={{ width: 70 }} value={r.b} onChange={(e) => set(i, { b: e.target.value })} aria-label={`Rule ${i + 1} up to minutes`} /></>} min</div>
                <small className="section-hint">If late {condText(r)}: {cutText(r)}</small></td>
              <td><select value={r.deduct ? 'yes' : 'no'} onChange={(e) => set(i, { deduct: e.target.value === 'yes' })} aria-label={`Rule ${i + 1} deduct`}><option value="no">No</option><option value="yes">Yes</option></select></td>
              <td>{r.deduct ? <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <select value={r.cut} onChange={(e) => set(i, { cut: e.target.value as LateCut })} aria-label={`Rule ${i + 1} how much`}>{CUTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                {r.cut === 'minutes' && <><input type="number" min={1} max={1440} style={{ width: 70 }} value={r.cutMinutes} onChange={(e) => set(i, { cutMinutes: e.target.value })} aria-label={`Rule ${i + 1} minutes to cut`} /> min</>}
              </div> : <span className="section-hint">Nothing</span>}</td>
              <td><button type="button" className="filter-button" onClick={() => setPicking(i)}><Users size={14} /> {who(r.userIds)}</button></td>
              <td><button type="button" className="filter-button icon-only" aria-label={`Remove rule ${i + 1}`} onClick={() => setList(list.filter((_, j) => j !== i))}><X size={14} /></button></td>
            </tr>
          ))}
          {!list.length && <tr><td colSpan={5} style={{ color: '#8b98aa', padding: 12 }}>No rules: late days follow “late days that cost half a day” (Payroll rules).</td></tr>}</tbody>
        </table></div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="filter-button" onClick={() => setList([...list, { cond: 'eq', a: '', b: '', deduct: true, cut: 'minutes', cutMinutes: '', userIds: [] }])}><Plus size={14} /> Add a rule</button>
          <button type="button" className="filter-button" onClick={() => setList([...list, ...[1, 2, 3, 4, 5].map((n): LateDraft => ({ cond: 'eq', a: String(n), b: '', deduct: true, cut: 'minutes', cutMinutes: '', userIds: [] }))])}><Plus size={14} /> Add 5 rules (late = 1 … 5 min)</button>
        </div>
        {picking !== null && (
          <div className="panel" style={{ padding: 12, display: 'grid', gap: 8 }}>
            <strong>Rule {picking + 1} is for</strong>
            <label className="checkbox-row"><input type="checkbox" checked={!list[picking].userIds.length} onChange={(e) => e.target.checked && set(picking, { userIds: [] })} /> Everyone of the branch</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 4, maxHeight: 220, overflow: 'auto' }}>
              {people.map((p) => <label key={p.userId} className="checkbox-row"><input type="checkbox" checked={list[picking].userIds.includes(p.userId)}
                onChange={(e) => set(picking, { userIds: e.target.checked ? [...list[picking].userIds, p.userId] : list[picking].userIds.filter((x) => x !== p.userId) })} /> {p.name} <small>{p.empCode}</small></label>)}
            </div>
            <div><button type="button" className="button secondary" onClick={() => setPicking(null)}>Done</button></div>
          </div>
        )}
        <Err msg={err} />
        <div className="modal-actions">{!inline && <button type="button" className="button secondary" onClick={onClose}>Cancel</button>}<button type="button" className="button primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save late rules'}</button></div>
      </div>
    </Frame>
  )
}

function RulesForm({ m, onClose, onSaved }: { m: PayrollMonth; onClose: () => void; onSaved: () => void }) {
  const [payDays, setPayDays] = useState(m.rules.payDays)
  const [lates, setLates] = useState(String(m.rules.latesPerHalfDay))
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const save = () => start(async () => {
    const r = await savePayrollRulesAction({ branchId: m.branchId, payDays, latesPerHalfDay: Number(lates) })
    if (!r.ok) setErr(r.error); else onSaved()
  })
  return (
    <Modal title="Payroll rules" onClose={onClose}>
      <div style={{ display: 'grid', gap: 14 }}>
        <label style={{ display: 'grid', gap: 4 }}><strong>A day’s pay</strong>
          <select value={payDays} onChange={(e) => setPayDays(e.target.value as typeof payDays)}>
            <option value="calendar">The month’s salary ÷ the days of that month (28 to 31)</option>
            <option value="fixed30">The month’s salary ÷ 30, every month</option>
          </select></label>
        <label style={{ display: 'grid', gap: 4 }}><strong>Late days that cost half a day’s pay</strong>{m.rules.lateRules.length > 0 && <small className="text-amber">Not used: this branch has its own Late rules.</small>}
          <input type="number" min={0} max={31} step={1} value={lates} onChange={(e) => setLates(e.target.value)} />
          <small className="section-hint">e.g. 3: every 3 late days in a month cost half a day. 0: late days cost nothing. A check-in within the branch’s grace minutes (Staff Attendance → HR rules) is not late.</small></label>
        <Err msg={err} />
        <div><button type="button" className="button primary" disabled={busy} onClick={save}>Save</button></div>
      </div>
    </Modal>
  )
}

function SalaryForm({ row, onClose, onSaved }: { row: SalaryRow; onClose: () => void; onSaved: () => void }) {
  const s = row.salary
  const [f, setF] = useState({ basic: s ? rs(s.basic) : '', conveyance: s ? rs(s.conveyance) : '0', hra: s ? rs(s.hra) : '0', fuel: s ? rs(s.fuel) : '0', allowances: s ? rs(s.allowances) : '0', profTax: s ? rs(s.profTax) : '0', pf: s ? rs(s.pf) : '0', tds: s ? rs(s.tds) : '0', esi: s ? rs(s.esi) : '0' })
  const [payMode, setPayMode] = useState<PayMode>(s?.payMode ?? 'bank')
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }))
  const n = (v: string) => Math.round((Number(v) || 0) * 100)
  const gross = n(f.basic) + n(f.conveyance) + n(f.hra) + n(f.fuel) + n(f.allowances), ded = n(f.pf) + n(f.esi) + n(f.profTax) + n(f.tds)
  const save = () => start(async () => {
    const r = await saveSalaryAction({ userId: row.userId, ...f, payMode })
    if (!r.ok) setErr(r.error); else onSaved()
  })
  const field = (k: keyof typeof f, label: string) => <label>{label}<input type="number" min={0} step="0.01" inputMode="decimal" value={f[k]} onChange={set(k)} /></label>
  return (
    <Modal title={`Salary · ${row.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save() }}>
        <p className="section-hint" style={{ marginTop: 0 }}>Monthly amounts in rupees, as they print on the salary slip. Earnings are paid for the days worked; the deductions come off in full each month the employee earns. 0 prints as “-”.</p>
        <strong style={{ fontSize: 13 }}>Earnings</strong>
        <div className="wl-form">
          {field('basic', 'Basic')}{field('conveyance', 'Conveyance')}{field('hra', 'House rent allowance')}{field('fuel', 'Fuel allowance')}{field('allowances', 'Other allowances')}
        </div>
        <strong style={{ fontSize: 13 }}>Deductions</strong>
        <div className="wl-form">
          {field('profTax', 'Professional tax')}{field('pf', 'Employee PF')}{field('tds', 'Income tax (TDS)')}{field('esi', 'ESI (employee)')}
        </div>
        <div className="wl-form">
          <label>Paid by (Mode on the slip)<select value={payMode} onChange={(e) => setPayMode(e.target.value as PayMode)}>{MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <p style={{ fontSize: 13 }}>Gross <strong>{inr(gross)}</strong> − deductions <strong>{inr(ded)}</strong> = <strong className={gross - ded < 0 ? 'text-red' : 'text-green'}>{inr(gross - ded)}</strong> a month (full attendance)</p>
        <Err msg={err} />
        <button type="submit" className="button primary" disabled={busy}>Save salary</button>
      </form>
    </Modal>
  )
}

function AdjustForm({ slip, onClose, onSaved }: { slip: PayslipRow; onClose: () => void; onSaved: () => void }) {
  const [bonus, setBonus] = useState(rs(slip.bonus))
  const [other, setOther] = useState(rs(slip.otherDeduction))
  const [note, setNote] = useState(slip.adjustNote ?? '')
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const n = (v: string) => Math.round((Number(v) || 0) * 100)
  const net = slip.earned + n(bonus) - slip.pf - slip.esi - slip.profTax - slip.tds - n(other)
  const save = () => start(async () => {
    const r = await adjustPayslipAction({ id: slip.id, bonus, otherDeduction: other, note })
    if (!r.ok) setErr(r.error); else onSaved()
  })
  return (
    <Modal title={`Bonus / deduction · ${slip.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="wl-form">
          <label>Bonus (₹)<input type="number" min={0} step="0.01" value={bonus} onChange={(e) => setBonus(e.target.value)} /></label>
          <label>Other deduction (₹)<input type="number" min={0} step="0.01" value={other} onChange={(e) => setOther(e.target.value)} /><small className="section-hint">An advance paid back, a fine…</small></label>
          <label style={{ gridColumn: '1 / -1' }}>Note (printed on the payslip)<input maxLength={300} value={note} placeholder="e.g. Diwali bonus; advance of 15 Oct" onChange={(e) => setNote(e.target.value)} /></label>
        </div>
        <p style={{ fontSize: 13 }}>Net pay <strong className={net < 0 ? 'text-red' : 'text-green'}>{inr(net)}</strong> (was {inr(slip.netPay)})</p>
        <Err msg={err} />
        <button type="submit" className="button primary" disabled={busy}>Save</button>
      </form>
    </Modal>
  )
}

function UnlockForm({ onClose, onConfirm }: { onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState('')
  return (
    <Modal title="Unlock payroll" onClose={onClose}>
      <p className="section-hint" style={{ marginTop: 0 }}>The payslips are taken back from the employees until the month is locked again. Say why (it is kept in the log).</p>
      <label style={{ display: 'grid', gap: 4 }}>Reason<input maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <div style={{ marginTop: 12 }}><button type="button" className="button primary" disabled={reason.trim().length < 3} onClick={() => onConfirm(reason.trim())}>Unlock</button></div>
    </Modal>
  )
}

/** My HR: one's own payslips, once each month is locked. */
export function MyPayslipsCard({ slips }: { slips: { id: string; month: string; netPay: number; paidDays: number; monthDays: number }[] }) {
  return (
    <div className="panel table-panel">
      <div className="panel-header"><div><h2>My payslips</h2><span>{slips.length ? 'Each month’s payslip, once HR has locked that month’s payroll.' : 'None yet: your payslip shows here once the month’s payroll is locked.'}</span></div></div>
      {slips.length > 0 && <div className="table-scroll"><table>
        <thead><tr><th>Month</th><th style={{ textAlign: 'right' }}>Paid days</th><th style={{ textAlign: 'right' }}>Net pay</th><th style={{ textAlign: 'right' }}>Payslip</th></tr></thead>
        <tbody>{slips.map((s) => (
          <tr key={s.id}>
            <td><strong>{monthName(s.month)}</strong></td>
            <td style={{ textAlign: 'right' }}>{days(s.paidDays)} / {s.monthDays}</td>
            <td style={{ textAlign: 'right' }}><strong>{inr(s.netPay)}</strong></td>
            <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
              <a className="filter-button" href={`/payslips/${s.id}/pdf`} target="_blank" rel="noreferrer"><FileText size={13} /> View</a>
              <a className="filter-button" href={`/payslips/${s.id}/pdf?download`}><Download size={13} /> PDF</a>
            </div></td>
          </tr>
        ))}</tbody>
      </table></div>}
    </div>
  )
}

/** The salary slip's look: the letterhead it prints on (a letter company of Letter Templates → Companies) and the stamp. */
function DesignForm({ branchId, onClose }: { branchId: string; onClose: () => void }) {
  const notify = useNotify()
  const [d, setD] = useState<PayslipDesign | null>(null)
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const [v, setV] = useState(0)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => { payslipDesignAction(branchId).then((r) => (r.ok ? setD(r.data!) : setErr(r.error))) }, [branchId, v])
  const company = (id: string) => start(async () => {
    setErr('')
    const r = await savePayslipCompanyAction({ branchId, companyId: id || null })
    if (!r.ok) return setErr(r.error); notify('Letterhead saved'); setV((x) => x + 1)
  })
  const stamp = (remove: boolean) => start(async () => {
    setErr('')
    const fd = new FormData(); fd.set('branchId', branchId)
    if (remove) fd.set('remove', '1')
    else { const f = file.current?.files?.[0]; if (!f) return setErr('Pick the stamp picture first'); fd.set('stamp', f) }
    const r = await setPayslipStampAction(fd)
    if (!r.ok) return setErr(r.error ?? 'Could not save')
    notify(remove ? 'Stamp removed: the company’s stamp is used' : 'Stamp uploaded'); if (file.current) file.current.value = ''; setV((x) => x + 1)
  })
  const def = d?.companies.find((c) => c.isDefault)
  return (
    <Modal title="Payslip design" onClose={onClose}>
      {!d ? <p className="section-hint">{err || 'Loading…'}</p> : (
        <div style={{ display: 'grid', gap: 16 }}>
          <p className="section-hint" style={{ margin: 0 }}>Salary slips print as head office’s slip: on the letterhead, “Salary Slip” and the month, the employee’s name, location, total days, joining date, days present and mode, then Earnings and Deductions with their totals, the net pay, and the stamp at the foot.</p>
          <label style={{ display: 'grid', gap: 4 }}><strong>Letterhead</strong>
            <select value={d.companyId ?? ''} disabled={busy} onChange={(e) => company(e.target.value)}>
              <option value="">{def ? `${def.name} (the default company)` : 'The default company'}</option>
              {d.companies.filter((c) => !c.isDefault).map((c) => <option key={c.id} value={c.id}>{c.name}{c.hasLetterhead ? '' : ' (no letterhead uploaded: its name prints at the top)'}</option>)}
            </select>
            <small className="section-hint">A company’s letterhead and stamp are uploaded in Letter Templates → Companies.</small></label>
          <div style={{ display: 'grid', gap: 6 }}><strong>Stamp with signature</strong>
            {d.stampUrl ? <img src={`${d.stampUrl}&v=${v}`} alt="The payslip stamp" style={{ maxWidth: 180, maxHeight: 120, objectFit: 'contain', border: '1px dashed var(--line)', borderRadius: 8, padding: 6, background: '#fff' }} />
              : <small className="section-hint">None of this branch’s own: the letterhead company’s stamp prints (techcadd’s, for the default company).</small>}
            <div className="row-actions" style={{ flexWrap: 'wrap' }}>
              <input ref={file} type="file" accept="image/png,image/jpeg" />
              <button type="button" className="button primary" disabled={busy} onClick={() => stamp(false)}><Stamp size={14} /> {d.hasStamp ? 'Replace stamp' : 'Upload stamp'}</button>
              {d.hasStamp && <button type="button" className="filter-button" disabled={busy} onClick={() => stamp(true)}>Remove</button>}
            </div>
            <small className="section-hint">PNG with a clear background looks best; up to 2 MB.</small>
          </div>
          <Err msg={err} />
        </div>
      )}
    </Modal>
  )
}
