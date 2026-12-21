'use client'
// My HR: one employee's own profile, today's in / out, the month's calendar and totals (time deducted included), the
// paid-leave balance with the apply form and their applications, and (server-rendered, passed in) the weekly report.
import { useState, useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { CalendarPlus, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { downloadMonth } from '@/components/hr-attendance'
import { cancelLeaveAction } from '@/app/hr-leave-actions'
import { LeaveApplyForm, leaveDates, STATUS_LABEL, STATUS_TONE } from '@/components/hr-leave-form'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import { Stat } from '@/components/summary-cards'
import { ampm, duration, formatShift, inRemark, outRemark, leaveYearLabel, leaveYearOf, type Tone } from '@/modules/hr/days'
import type { MyHr } from '@/modules/hr/my'
import type { Celebration, HrFileRow, Personal } from '@/modules/hr/file'

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const TONE_BG: Record<Tone, string> = { done: '#dcfce7', info: '#dbeafe', late: '#fef3c7', error: '#fee2e2', off: '#f1f5f9', leave: '#ede9fe', '': 'transparent' }
const TONE_INK: Record<Tone, string> = { done: '#166534', info: '#1e40af', late: '#92400e', error: '#991b1b', off: '#64748b', leave: '#5b21b6', '': '#94a3b8' }
const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const shiftMonth = (ym: string, n: number) => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7) }
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })

/** The employee's own figures at a glance: leaves of this leave year, and what being late costs this month. */
export function MySummary({ d, link }: { d: MyHr; link?: boolean }) {
  const year = leaveYearLabel(leaveYearOf(`${d.month}-01`))
  const types = d.balance?.types ?? []
  const paid = types.filter((x) => x.paid && x.allowance !== null)
  const paidLeft = paid.reduce((n, x) => n + Math.max(0, x.left ?? 0), 0)
  const paidAll = paid.reduce((n, x) => n + (x.allowance ?? 0), 0)
  const taken = types.reduce((n, x) => n + x.used, 0)
  const waiting = types.reduce((n, x) => n + x.pending, 0)
  const monthly = types.find((x) => x.monthly != null)
  const r = (v: number) => Math.round(v * 100) / 100
  const how = d.lateRule.rules ? 'by the branch’s late rules' : d.lateRule.perN ? `every ${d.lateRule.perN} late days cost half a day` : 'late days cost no pay here'
  return (
    <div className="panel">
      <div className="panel-header"><div><h2>My summary</h2><span>Leaves for {year} (April to March) · {monthName(d.month)} so far. Payslips have the exact pay.</span></div>{link && <a className="filter-button" href="/my-hr">My HR: attendance, leaves, payslips</a>}</div>
      <div className="table-summary" style={{ margin: 0 }}>
        <Stat value={r(paidLeft)} tone={paidLeft > 0 ? 'text-green' : 'text-red'} label={`Paid leaves left (of ${r(paidAll)})`} />
        {monthly && <Stat value={monthly.monthly!} label={`Paid leaves earned a month (${r(monthly.allowance ?? 0)} so far)`} />}
        <Stat value={r(taken)} label={`Leave days taken in ${year}${waiting ? ` · ${r(waiting)} waiting` : ''}`} />
        <Stat value={d.totals.late} tone={d.totals.late ? 'text-amber' : ''} label="Late days this month" />
        <Stat value={d.totals.lateCut ? `${r(d.totals.lateCut)} day${d.totals.lateCut === 1 ? '' : 's'}` : '0'} tone={d.totals.lateCut ? 'text-red' : ''} label={`Pay cut for being late (${how})`} />
        <Stat value={d.totals.absent} tone={d.totals.absent ? 'text-red' : ''} label="Absent days this month" />
        {d.shortLeave && <Stat value={`${d.shortLeave.left} h`} tone={d.shortLeave.left ? 'text-green' : 'text-amber'} label={`Short leave left this month (of ${d.shortLeave.allowed} h; ${d.shortLeave.used} h taken)`} />}
      </div>
      {types.length > 0 && <p className="section-hint" style={{ margin: '8px 0 0' }}>{types.map((x) => `${x.name}: ${x.used} taken${x.allowance !== null ? `, ${x.left} left of ${x.allowance}` : ''}${x.usedBefore ? ` (${x.usedBefore} before joining this system)` : ''}`).join(' · ')}</p>}
    </div>
  )
}

export function HrMyPanel({ d, report, corrections, top, phone }: { d: MyHr; report?: React.ReactNode; corrections?: React.ReactNode; top?: React.ReactNode; phone?: React.ReactNode }) {
  const router = useNavRouter()
  const notify = useNotify()
  const path = usePathname()
  const [applying, setApplying] = useState(false)
  const [pending, start] = useTransition()
  const p = d.profile
  const t = d.totals
  const first = new Date(`${d.month}-01T00:00:00Z`).getUTCDay()
  const go = (ym: string) => router.push(ym === d.today.slice(0, 7) ? path : `${path}?month=${ym}`)
  const cancel = (id: string) => start(async () => {
    const r = await cancelLeaveAction(id)
    if (!r.ok) return notify(r.error)
    notify('Leave cancelled'); router.refresh()
  })

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">HR / My HR</p>
          <h1>My HR</h1>
          <p className="subheading">{p.name} · {p.empCode}{p.designation ? ` · ${p.designation}` : ''}. Your attendance, time deducted, leaves and weekly report.</p>
        </div>
        <div className="row-actions">
          {p.isActive && <button type="button" className="button primary" onClick={() => setApplying(true)}><CalendarPlus size={16} /> Apply for leave</button>}
        </div>
      </div>

      {!p.isActive && <div className="panel budget-alert near" role="alert"><div><strong>Your HR profile is switched off</strong><span>Ask HR if this is a mistake.</span></div></div>}
      {top}
      <MySummary d={d} />

      <div className="col-grid">
        <div className="panel">
          <div className="panel-header"><div><h2>Today</h2><span>{fmtDay(d.today)} · Shift {formatShift(p.shift)}</span></div></div>
          <div className="table-summary" style={{ margin: 0 }}>
            <Stat value={d.todayRec?.checkIn ? ampm(d.todayRec.checkIn) : '—'} tone={d.todayRec?.checkIn ? 'text-green' : ''} label="Checked in" />
            {d.todayRec?.freeTime && <Stat value={d.todayRec.breakOut ? ampm(d.todayRec.breakOut) : '—'} label="Out for free time" />}
            {d.todayRec?.freeTime && <Stat value={d.todayRec.breakIn ? ampm(d.todayRec.breakIn) : '—'} label="Back from free time" />}
            <Stat value={d.todayRec?.checkOut ? ampm(d.todayRec.checkOut) : '—'} label="Checked out" />
          </div>
          {!d.todayRec?.checkIn && <p className="section-hint" style={{ margin: '8px 0 0' }}>Mark it at the branch tablet (or tap your card), or from your phone below, when you arrive.</p>}
          {phone}
        </div>
        <div className="panel">
          <div className="panel-header"><div><h2>My profile</h2><span>Changes are made by HR.</span></div></div>
          <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 14px', margin: 0, fontSize: 13.5 }}>
            <dt>Employee code</dt><dd style={{ margin: 0 }}><strong>{p.empCode}</strong></dd>
            <dt>Card</dt><dd style={{ margin: 0 }}>{p.cardUid ?? 'No card yet'}</dd>
            <dt>Designation</dt><dd style={{ margin: 0 }}>{p.designation ?? '—'}</dd>
            <dt>Department</dt><dd style={{ margin: 0 }}>{p.department ?? '—'}</dd>
            <dt>Joined</dt><dd style={{ margin: 0 }}>{p.joiningDate ? fmtDay(p.joiningDate) : '—'}</dd>
            <dt>Shift</dt><dd style={{ margin: 0 }}>{formatShift(p.shift)}</dd>
            <dt>Weekly off</dt><dd style={{ margin: 0 }}>{d.weeklyOff.length ? d.weeklyOff.map((w) => WEEK[w]).join(', ') : 'None'}</dd>
          </dl>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div><h2>{monthName(d.month)}</h2><span>Point at a day for its times. Weekly off, holidays and leaves are never absent.</span></div>
          <div className="row-actions">
            <button type="button" className="filter-button icon-only" aria-label="Previous month" onClick={() => go(shiftMonth(d.month, -1))}><ChevronLeft size={16} /></button>
            <button type="button" className="filter-button" disabled={pending} onClick={() => start(async () => { const e = await downloadMonth(d.me, d.month); if (e) notify(e) })}><Download size={14} /> Download month</button>
            {d.month !== d.today.slice(0, 7) && <button type="button" className="filter-button" onClick={() => go(d.today.slice(0, 7))}>This month</button>}
            <button type="button" className="filter-button icon-only" aria-label="Next month" onClick={() => go(shiftMonth(d.month, 1))}><ChevronRight size={16} /></button>
          </div>
        </div>
        <div className="table-summary">
          <Stat value={t.full} tone="text-green" label="Full days" />
          <Stat value={t.half + t.short} label={`Half / short days${t.short ? ` (${t.short} short)` : ''}`} />
          <Stat value={t.absent} tone={t.absent ? 'text-red' : ''} label="Absent" />
          <Stat value={t.leave} label="Leave days" />
          <Stat value={t.late} tone={t.late ? 'text-amber' : ''} label="Late days" />
          <Stat value={t.deductionMins ? duration(t.deductionMins) : '0 min'} tone={t.deductionMins ? 'text-red' : ''} label="Time deducted (late + left early + over short leave)" />
          <Stat value={duration(t.workedMins)} label="Hours worked" />
          {t.awayMins > 0 && <Stat value={duration(t.awayMins)} label="Short leave (taken off hours worked)" />}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
          {WEEK.map((w) => <div key={w} style={{ textAlign: 'center', fontSize: 12, fontWeight: 700, color: '#64748b' }}>{w}</div>)}
          {Array.from({ length: first }, (_, i) => <div key={`e${i}`} />)}
          {d.days.map((x) => {
            const tip = [x.type || 'Upcoming', x.holiday ? `Holiday: ${x.holiday}` : '', `Shift ${formatShift(x.shift)}${x.shift.custom ? ' (special)' : x.shift.season ? ` (${x.shift.season} timing)` : ''}`,
              x.checkIn ? `In ${ampm(x.checkIn)} (${inRemark(x.timing)})` : '', x.checkOut ? `Out ${ampm(x.checkOut)} (${outRemark(x.timing)})` : '',
              ...x.shortLeaves.map((s) => `Short leave: out ${ampm(s.out)}${s.back ? `, back ${ampm(s.back)}` : ', not back'}`),
              x.awayMins ? `Short leave ${duration(x.awayMins)} (off hours worked)` : '', x.workedMins ? `Worked ${duration(x.workedMins)}` : '',
              x.deductionMins ? `Deducted ${duration(x.deductionMins)}` : '', x.presentReason ? `Marked present: ${x.presentReason}` : ''].filter(Boolean).join(' · ')
            return (
              <div key={x.day} title={tip} style={{ minHeight: 74, borderRadius: 10, padding: 6, background: TONE_BG[x.tone], border: x.day === d.today ? '2px solid #4a4af4' : '1px solid #e2e8f0', fontSize: 11.5, display: 'grid', alignContent: 'start', gap: 2 }}>
                <strong style={{ fontSize: 13 }}>{Number(x.day.slice(8))}</strong>
                {x.type && <span style={{ color: TONE_INK[x.tone], fontWeight: 600 }}>{x.type}</span>}
                {x.checkIn && <span>In {ampm(x.checkIn)}</span>}
                {x.checkOut && <span>Out {ampm(x.checkOut)}</span>}
                {x.awayMins > 0 && <span style={{ color: '#7c3aed' }}>Short leave {duration(x.awayMins)}</span>}
                {x.deductionMins > 0 && <span style={{ color: '#b91c1c' }}>-{duration(x.deductionMins)}</span>}
                {x.shift.custom && <span style={{ color: '#64748b' }}>{formatShift(x.shift)}</span>}
              </div>
            )
          })}
        </div>
      </div>

      <div className="panel table-panel">
        <div className="panel-header">
          <div><h2>Leaves</h2><span>{d.balance ? d.balance.types.filter((t) => t.allowance !== null).map((t, i) => <span key={t.typeId}>{i ? ' · ' : `${leaveYearLabel(leaveYearOf(`${d.month}-01`))}: `}{t.name} <strong className={t.left !== null && t.left <= 0 ? 'text-red' : 'text-green'}>{t.left} left</strong> of {t.allowance}{t.pending ? ` (${t.pending} waiting)` : ''}</span>) : null}</span></div>
          {p.isActive && <button type="button" className="filter-button" onClick={() => setApplying(true)}><CalendarPlus size={14} /> Apply</button>}
        </div>
        <div className="table-scroll"><table>
          <thead><tr><th>Dates</th><th>Kind</th><th style={{ textAlign: 'right' }}>Days</th><th>Reason</th><th>Status</th><th style={{ textAlign: 'right' }}></th></tr></thead>
          <tbody>
            {d.leaves.map((l) => (
              <tr key={l.id}>
                <td>{leaveDates(l)}</td>
                <td>{l.typeName}</td>
                <td style={{ textAlign: 'right' }}>{l.hours ? `${l.hours} h` : l.days}</td>
                <td className="cal-remark" style={{ maxWidth: 280 }}>{l.reason}{!l.appliedBySelf && l.appliedBy && <small>Applied by {l.appliedBy}</small>}</td>
                <td><span className={STATUS_TONE[l.status]}>{STATUS_LABEL[l.status]}</span>{l.decisionNote && <small>“{l.decisionNote}”</small>}</td>
                <td style={{ textAlign: 'right' }}>{l.status === 'pending' && <button type="button" className="filter-button" disabled={pending} onClick={() => cancel(l.id)}>Cancel</button>}</td>
              </tr>
            ))}
            {!d.leaves.length && <tr><td colSpan={6} style={{ textAlign: 'center', padding: 22, color: '#8b98aa' }}>No leave applications yet.</td></tr>}
          </tbody>
        </table></div>
      </div>

      {corrections}

      {report}

      {applying && <LeaveApplyForm today={d.today} types={d.leaveTypes} onClose={() => setApplying(false)} onDone={(m) => { setApplying(false); notify(m); router.refresh() }} />}
    </section>
  )
}

/** Shown on My HR to someone who has a login but no HR profile yet. */
export function HrMyNoProfile({ name }: { name: string }) {
  return (
    <section className="page-container col-page">
      <div className="page-heading"><div><p className="eyebrow">HR / My HR</p><h1>My HR</h1></div></div>
      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Not set up yet, {name.split(' ')[0]}</h2>
        <p className="section-hint" style={{ margin: 0 }}>You do not have an HR profile yet, so there is no attendance, leave or weekly report to show. Ask HR to add you as an employee (with your employee code and card); this page then fills in by itself.</p>
      </div>
    </section>
  )
}

const GENDER: Record<string, string> = { female: 'Female', male: 'Male', other: 'Other' }

/** My HR: one's own personal details and documents (read-only: HR keeps them), and this week's birthdays and work anniversaries. */
export function MyFilePanel({ file, week, today, me }: { file: { personal: Personal; files: HrFileRow[] }; week: Celebration[]; today: string; me: string }) {
  const p = file.personal
  const dayName = (d: string) => (d === today ? 'Today' : new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' }))
  return (
    <div className="col-grid">
      <div className="panel">
        <div className="panel-header"><div><h2>My file</h2><span>Kept by HR; only you and HR see it. Something wrong? Tell HR.</span></div></div>
        <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 14px', margin: 0, fontSize: 13.5 }}>
          <dt>Date of birth</dt><dd style={{ margin: 0 }}>{p.dateOfBirth ? fmtDay(p.dateOfBirth) : '—'}</dd>
          <dt>Gender</dt><dd style={{ margin: 0 }}>{p.gender ? GENDER[p.gender] ?? p.gender : '—'}</dd>
          <dt>Blood group</dt><dd style={{ margin: 0 }}>{p.bloodGroup ?? '—'}</dd>
          <dt>Address</dt><dd style={{ margin: 0, whiteSpace: 'pre-line' }}>{p.address ?? '—'}</dd>
          <dt>Emergency contact</dt><dd style={{ margin: 0 }}>{p.emergencyName ?? '—'}{p.emergencyPhone ? ` · ${p.emergencyPhone}` : ''}</dd>
          <dt>Documents</dt><dd style={{ margin: 0 }}>{file.files.length ? file.files.map((f, i) => <span key={f.id}>{i ? ' · ' : ''}<a href={`/hr-files/${f.id}`} target="_blank" rel="noreferrer">{f.label}</a></span>) : '—'}</dd>
        </dl>
      </div>
      <div className="panel">
        <div className="panel-header"><div><h2>This week</h2><span>Birthdays and work anniversaries in your branch.</span></div></div>
        {week.length ? <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4, fontSize: 13.5 }}>
          {week.map((c) => <li key={`${c.userId}-${c.kind}-${c.day}`}><strong>{c.userId === me ? 'You' : c.name}</strong> · {c.kind === 'birthday' ? 'Birthday' : 'Work anniversary'} · {dayName(c.day)}</li>)}
        </ul> : <p className="section-hint" style={{ margin: 0 }}>None this week.</p>}
      </div>
    </div>
  )
}
