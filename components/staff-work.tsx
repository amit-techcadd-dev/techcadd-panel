'use client'
// Users & Staff -> a name -> the HR side, in one place: attendance (time worked, late, deducted, short leave), leaves,
// tasks (charts, every task, the daily work) and weekly reports with the manager's summary. Each part comes only with
// the viewer's own tick (modules/users/staff-work.ts).
import { useState } from 'react'
import Link from 'next/link'
import { CalendarCheck, CalendarDays, ClipboardList, Download, NotebookPen, Plane } from 'lucide-react'
import { downloadMonth, MonthCalendar } from '@/components/hr-attendance'
import { PersonTasks } from '@/components/task-report'
import { ampm, duration } from '@/modules/hr/days'
import type { StaffWork } from '@/modules/users/staff-work'

const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const mins = (m: number) => (m ? duration(m) : '0 min')
const STATUS_TONE: Record<string, string> = { approved: 'text-green', rejected: 'text-red', pending: 'text-amber', cancelled: '' }
const TONE: Record<string, string> = { done: 'text-green', late: 'text-amber', error: 'text-red', leave: 'text-blue', info: 'text-blue' }
const stars = (n: number | null) => (n == null ? '—' : '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n)))

function Kpi({ label, value, tone }: { label: string; value: string | number; tone?: string }) {
  return <div><strong className={tone}>{value}</strong><span>{label}</span></div>
}
function Part({ title, icon: I, hint, action, children }: { title: string; icon: typeof CalendarCheck; hint?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="panel" style={{ marginTop: 16 }}>
      <div className="panel-header"><div><h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><I size={17} /> {title}</h2>{hint && <span>{hint}</span>}</div>{action}</div>
      <div style={{ padding: '0 16px 16px' }}>{children}</div>
    </div>
  )
}

export function StaffWorkParts({ w, userId, name, from, to, canExport }: { w: StaffWork; userId: string; name: string; from: string; to: string; canExport: boolean }) {
  const [calendar, setCalendar] = useState(false)
  const [dl, setDl] = useState('')
  const a = w.attendance
  const month = to.slice(0, 7)
  const download = async () => { setDl('Preparing…'); const e = await downloadMonth(userId, month); setDl(e ?? '') }
  if (!w.employee && !w.tasks && !w.weekly) return null
  return (
    <>
      {w.employee && <p className="section-hint" style={{ margin: '12px 0 0' }}>HR profile: <strong>{w.employee.empCode}</strong>{w.employee.designation ? ` · ${w.employee.designation}` : ''}{w.employee.department ? ` · ${w.employee.department}` : ''}{w.employee.joiningDate ? ` · joined ${day(w.employee.joiningDate)}` : ''}</p>}

      {a && (
        <Part title="Attendance" icon={CalendarCheck} hint={`${day(a.from)} to ${day(a.to)}. Time away on short leave is off the hours worked; late, left early and over short leave are deducted.`}
          action={<div className="row-actions">
            <button type="button" className="filter-button" onClick={() => setCalendar(true)}><CalendarDays size={14} /> Month calendar</button>
            {canExport && <button type="button" className="filter-button" disabled={dl === 'Preparing…'} onClick={download}><Download size={14} /> {dl === 'Preparing…' ? dl : `Download ${new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}`}</button>}
          </div>}>
          {dl && dl !== 'Preparing…' && <p className="text-red" style={{ margin: '0 0 8px' }}>{dl}</p>}
          <div className="table-summary">
            <Kpi label="Present days" value={a.present} tone="text-green" />
            <Kpi label="Full days" value={a.full} />
            <Kpi label={`Half / short days${a.short ? ` (${a.short} short)` : ''}`} value={a.half + a.short} tone={a.half + a.short ? 'text-amber' : ''} />
            <Kpi label="Absent" value={a.absent} tone={a.absent ? 'text-red' : ''} />
            <Kpi label="Leave days" value={a.leave} />
            <Kpi label="No check-out" value={a.noCheckOut} tone={a.noCheckOut ? 'text-amber' : ''} />
            <Kpi label={`Late days (${mins(a.lateMins)})`} value={a.late} tone={a.late ? 'text-amber' : ''} />
            <Kpi label="Left early (total)" value={mins(a.earlyMins)} />
            <Kpi label="Overtime" value={mins(a.overtimeMins)} tone={a.overtimeMins ? 'text-green' : ''} />
            <Kpi label={`Short leave (${a.shortLeaves} taken)`} value={mins(a.awayMins)} />
            <Kpi label="Hours worked" value={mins(a.workedMins)} />
            <Kpi label="Time deducted" value={mins(a.deductionMins)} tone={a.deductionMins ? 'text-red' : ''} />
          </div>
          {a.notable.length > 0 && (
            <div className="table-scroll" style={{ marginTop: 12 }}>
              <table>
                <thead><tr><th>Date</th><th>Status</th><th>In</th><th>Out</th><th>Late / early</th><th>Worked</th><th>Deducted</th><th>Note</th></tr></thead>
                <tbody>{a.notable.map((r) => (
                  <tr key={r.day}>
                    <td style={{ whiteSpace: 'nowrap' }}>{day(r.day)} <small>{r.weekday}</small></td>
                    <td><strong className={TONE[r.tone] ?? ''}>{r.type}</strong></td>
                    <td>{r.checkIn ? ampm(r.checkIn) : '—'}</td>
                    <td>{r.checkOut ? ampm(r.checkOut) : '—'}</td>
                    <td style={{ fontSize: 12.5 }}>{r.lateMins ? <div className="text-red">{duration(r.lateMins)} late</div> : null}{r.earlyMins ? <div className="text-red">left {duration(r.earlyMins)} early</div> : null}{!r.lateMins && !r.earlyMins ? '—' : null}</td>
                    <td>{r.workedMins ? duration(r.workedMins) : '—'}{r.awayMins ? <small>after {duration(r.awayMins)} short leave</small> : null}</td>
                    <td className={r.deductionMins ? 'text-red' : ''}>{r.deductionMins ? duration(r.deductionMins) : '—'}</td>
                    <td style={{ fontSize: 12.5, maxWidth: 260 }}>{r.note || '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
              <p className="section-hint" style={{ margin: '6px 0 0' }}>Days that were not plain full days (late, short, absent, leave, short leave), newest first. Every day: Month calendar or the download.</p>
            </div>
          )}
          {calendar && <MonthCalendar userId={userId} name={name} start={month} canExport={canExport} onClose={() => setCalendar(false)} />}
        </Part>
      )}

      {w.leaves && (
        <Part title="Leaves" icon={Plane} hint="Leave applications that touch the period.">
          {!w.leaves.length ? <p className="section-hint" style={{ margin: 0 }}>No leaves in this period.</p> : (
            <div className="table-scroll"><table>
              <thead><tr><th>Dates</th><th>Kind</th><th>Days</th><th>Reason</th><th>Status</th></tr></thead>
              <tbody>{w.leaves.map((l) => (
                <tr key={l.id}><td style={{ whiteSpace: 'nowrap' }}>{l.from === l.to ? day(l.from) : `${day(l.from)} – ${day(l.to)}`}</td><td>{l.type}</td><td>{l.hours ? `${l.hours} h` : l.days}</td>
                  <td style={{ maxWidth: 320 }}>{l.reason ?? '—'}</td><td><strong className={STATUS_TONE[l.status] ?? ''}>{l.status[0].toUpperCase() + l.status.slice(1)}</strong></td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Part>
      )}

      {w.tasks && (
        <div style={{ marginTop: 16 }}>
          <h2 className="gr-section" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><ClipboardList size={18} /> Tasks</h2>
          {w.tasks.list.length ? <PersonTasks id={userId} name={name} tasks={w.tasks.list} gave={w.tasks.gave} from={from} to={to} />
            : <div className="panel"><p className="section-hint" style={{ margin: 0 }}>No tasks given to {name} in this period{w.tasks.gave ? ` (they gave ${w.tasks.gave})` : ''}.</p></div>}
        </div>
      )}

      {w.weekly && (
        <Part title="Weekly reports" icon={NotebookPen} hint="What they wrote each week, their own rating, and the manager's summary. Open a week for all of it.">
          {!w.weekly.length ? <p className="section-hint" style={{ margin: 0 }}>No weekly reports in this period.</p> : (
            <div style={{ display: 'grid', gap: 10 }}>
              {w.weekly.map((r) => (
                <div key={r.week} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 12px', display: 'grid', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
                    <strong><Link href={`/weekly-reports/${userId}?week=${r.week}`} className="lead-name-link">Week of {day(r.week)}</Link></strong>
                    <span style={{ fontSize: 13 }}>
                      Self <span style={{ color: '#f59e0b' }}>{stars(r.selfRating)}</span> · Manager <span style={{ color: '#6366f1' }}>{stars(r.reviewRating)}</span>
                      {' · '}{!r.submittedAt ? <span className="text-red">not written</span> : r.ackAt ? <span className="text-green">acknowledged</span> : r.reviewStatus === 'shared' ? 'summary shared' : r.reviewStatus === 'draft' ? 'summary in draft' : <span className="text-amber">waiting for the manager</span>}
                    </span>
                  </div>
                  {r.done && <div style={{ fontSize: 13.5, whiteSpace: 'pre-wrap' }}><b>Did:</b> {r.done.length > 600 ? `${r.done.slice(0, 600)}…` : r.done}</div>}
                  {r.highlight && <div style={{ fontSize: 13.5 }}><b>Win of the week:</b> {r.highlight}</div>}
                  {r.blockers && <div style={{ fontSize: 13.5 }} className="text-red"><b>In the way:</b> {r.blockers}</div>}
                  {r.nextPlan && <div style={{ fontSize: 13.5 }}><b>Next:</b> {r.nextPlan}</div>}
                  {(r.wentWell || r.toImprove) && <div style={{ fontSize: 13.5, background: '#f8fafc', borderRadius: 8, padding: '6px 10px' }}>
                    <b>{r.reviewer ?? 'Manager'}:</b>{r.wentWell ? ` Went well: ${r.wentWell}.` : ''}{r.toImprove ? ` To improve: ${r.toImprove}.` : ''}</div>}
                </div>
              ))}
            </div>
          )}
        </Part>
      )}
    </>
  )
}
