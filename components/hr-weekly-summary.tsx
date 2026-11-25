'use client'
// The weekly summary (modules/hr/weekly.ts): the team's week (who is at which step), one person's week (the step
// tracker, the week's facts, their report, the manager's summary), and the pieces My HR shares with it.
import { useState, useTransition } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AlertTriangle, CalendarCheck, Check, ChevronLeft, ChevronRight, CircleDot, ClipboardList, MessageSquareReply, Send, Star } from 'lucide-react'
import { ackReviewAction, saveReviewAction } from '@/app/hr-report-actions'
import { GroupFilter } from '@/components/hr-groups'
import { Err } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import { Stat } from '@/components/summary-cards'
import type { WeeklyReportRow } from '@/modules/hr/reports'
import type { PersonWeek, ReviewRow, SummaryStatus, TeamSummary, WeekFacts } from '@/modules/hr/weekly'

export const RATING = ['', 'Needs attention', 'Below expectations', 'Met expectations', 'Strong', 'Outstanding']
export const shiftWeek = (monday: string, weeks: number) => { const d = new Date(`${monday}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + weeks * 7); return d.toISOString().slice(0, 10) }
export const weekLabel = (monday: string) => {
  const a = new Date(`${monday}T00:00:00`), b = new Date(a)
  b.setDate(b.getDate() + 6)
  const f = (d: Date, y: boolean) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(y ? { year: 'numeric' } : {}) })
  return `${f(a, false)} – ${f(b, true)}`
}
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const hours = (mins: number) => `${Math.floor(mins / 60)}h${mins % 60 ? ` ${mins % 60}m` : ''}`

export const STATUS: Record<SummaryStatus, { label: string; tone: string; step: number }> = {
  missing: { label: 'Report not written', tone: 'text-red', step: 0 },
  written: { label: 'Waiting for manager', tone: 'text-amber', step: 2 },
  draft: { label: 'Manager’s draft', tone: 'text-amber', step: 2 },
  shared: { label: 'Shared, not acknowledged', tone: 'text-blue', step: 3 },
  acknowledged: { label: 'Acknowledged', tone: 'text-green', step: 4 },
}

/** 1-5 as stars with the word, read-only. */
export function Stars({ value, small }: { value: number | null | undefined; small?: boolean }) {
  if (!value) return <span className="section-hint">—</span>
  return (
    <span title={RATING[value]} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <span style={{ display: 'inline-flex', gap: 1 }} aria-label={`${value} of 5`}>
        {[1, 2, 3, 4, 5].map((i) => <Star key={i} size={small ? 12 : 15} fill={i <= value ? '#f59e0b' : 'none'} color={i <= value ? '#f59e0b' : '#cbd5e1'} />)}
      </span>
      {!small && <small style={{ color: '#64748b' }}>{RATING[value]}</small>}
    </span>
  )
}

/** Pick 1-5 (click the chosen one again to clear). */
export function RatingPicker({ value, onChange, label }: { value: number | null; onChange: (v: number | null) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <button key={i} type="button" role="radio" aria-checked={value === i} onClick={() => onChange(value === i ? null : i)}
          className={value === i ? 'button primary' : 'filter-button'} style={{ padding: '4px 10px', fontSize: 12.5 }}>
          {i} · {RATING[i]}
        </button>
      ))}
    </div>
  )
}

/** The four steps of a week, with the one reached. */
export function StepTracker({ status, hasReport }: { status: SummaryStatus; hasReport: boolean }) {
  const steps = [
    { n: 1, label: 'Employee writes the report', done: hasReport },
    { n: 2, label: 'Week’s facts (automatic)', done: true },
    { n: 3, label: 'Manager writes & shares the summary', done: status === 'shared' || status === 'acknowledged' },
    { n: 4, label: 'Employee acknowledges', done: status === 'acknowledged' },
  ]
  const current = steps.find((s) => !s.done)?.n
  return (
    <ol style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8, listStyle: 'none', padding: 0, margin: 0 }}>
      {steps.map((s) => (
        <li key={s.n} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 10px', borderRadius: 10, fontSize: 12.5,
          border: `1px solid ${s.n === current ? '#4a4af4' : 'rgba(148,163,184,0.35)'}`, background: s.done ? 'rgba(34,197,94,0.08)' : s.n === current ? 'rgba(74,74,244,0.06)' : 'transparent' }}>
          <span style={{ display: 'grid', placeItems: 'center', width: 22, height: 22, borderRadius: 99, flex: 'none', fontWeight: 700, fontSize: 11.5,
            background: s.done ? '#16a34a' : s.n === current ? '#4a4af4' : '#e2e8f0', color: s.done || s.n === current ? '#fff' : '#64748b' }}>{s.done ? <Check size={13} /> : s.n}</span>
          <span style={{ fontWeight: s.n === current ? 700 : 500 }}>{s.label}</span>
        </li>
      ))}
    </ol>
  )
}

/** The week at a glance: attendance and tasks (each only when the reader may see it). */
export function WeekFactsCard({ facts, title = 'Week at a glance' }: { facts: WeekFacts; title?: string }) {
  const a = facts.attendance, t = facts.tasks
  const cell = (v: React.ReactNode, label: string, tone = '') => <div style={{ display: 'grid', gap: 2 }}><strong className={tone} style={{ fontSize: 18 }}>{v}</strong><small style={{ color: '#64748b' }}>{label}</small></div>
  return (
    <div className="panel" style={{ padding: 16 }}>
      <div className="panel-header" style={{ padding: 0, marginBottom: 10 }}><div><h2 style={{ display: 'flex', gap: 8, alignItems: 'center' }}><CalendarCheck size={17} /> {title}</h2><span>{facts.from === facts.to ? facts.from : `${facts.from} to ${facts.to}`} · from Staff Attendance and Tasks, never typed</span></div></div>
      {a ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))', gap: 12, marginBottom: 12 }}>
          {cell(`${a.present}/${a.workDays}`, 'Days present')}
          {cell(a.late, 'Late days', a.late ? 'text-amber' : '')}
          {cell(a.absent, 'Absent', a.absent ? 'text-red' : '')}
          {cell(a.leave, 'On leave')}
          {cell(a.halfOrShort, 'Half / short days', a.halfOrShort ? 'text-amber' : '')}
          {cell(hours(a.workedMins), 'Hours worked')}
          {a.noCheckout > 0 && cell(a.noCheckout, 'No check-out', 'text-amber')}
        </div>
      ) : <p className="section-hint" style={{ margin: '0 0 10px' }}>Attendance is shown with “See” on Staff Attendance.</p>}
      {t ? (
        <div style={{ display: 'grid', gap: 6 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))', gap: 12 }}>
            {cell(t.done, 'Tasks done', t.done ? 'text-green' : '')}
            {cell(t.given, 'New tasks given')}
            {cell(t.open, 'Open now')}
            {cell(t.overdue, 'Overdue', t.overdue ? 'text-red' : '')}
          </div>
          {t.doneTitles.length > 0 && <small style={{ color: '#64748b' }}><ClipboardList size={12} /> Done: {t.doneTitles.join(' · ')}</small>}
        </div>
      ) : <p className="section-hint" style={{ margin: 0 }}>Tasks are shown with “See every task”.</p>}
    </div>
  )
}

/** The employee's own part of the week. */
export function ReportCardView({ r, name }: { r: WeeklyReportRow | null; name: string }) {
  const part = (label: string, text: string | null, tone?: string) => (text ? <div><strong style={{ fontSize: 12.5, color: '#64748b' }}>{label}</strong><p className={tone} style={{ whiteSpace: 'pre-wrap', margin: '2px 0 0' }}>{text}</p></div> : null)
  return (
    <div className="panel" style={{ padding: 16 }}>
      <div className="panel-header" style={{ padding: 0, marginBottom: 10 }}><div><h2>Step 1 · {name}’s report</h2><span>{r ? `Sent ${when(r.submittedAt)}${r.updatedAt !== r.submittedAt ? `, changed ${when(r.updatedAt)}` : ''}` : 'Not written for this week.'}</span></div></div>
      {r ? (
        <div style={{ display: 'grid', gap: 8, fontSize: 13.5 }}>
          <div><strong style={{ fontSize: 12.5, color: '#64748b' }}>Their own rating of the week</strong><div><Stars value={r.selfRating} /></div></div>
          {part('Win of the week', r.highlight)}
          {part('Done', r.done)}
          {part('Plan for next week', r.nextPlan)}
          {r.blockers && <div style={{ background: 'rgba(245,158,11,0.1)', borderRadius: 8, padding: '6px 10px' }}><strong style={{ fontSize: 12.5 }}><AlertTriangle size={13} /> In the way</strong><p style={{ whiteSpace: 'pre-wrap', margin: '2px 0 0' }}>{r.blockers}</p></div>}
        </div>
      ) : <p className="section-hint" style={{ margin: 0 }}>The manager can still write their summary; once it is shared the week is closed.</p>}
    </div>
  )
}

/** The manager's part, read-only (the employee's view, and the manager's after acknowledgement). */
export function ReviewView({ rv, forEmployee }: { rv: ReviewRow; forEmployee?: boolean }) {
  const part = (label: string, text: string | null) => (text ? <div><strong style={{ fontSize: 12.5, color: '#64748b' }}>{label}</strong><p style={{ whiteSpace: 'pre-wrap', margin: '2px 0 0' }}>{text}</p></div> : null)
  return (
    <div style={{ display: 'grid', gap: 8, fontSize: 13.5 }}>
      <div><strong style={{ fontSize: 12.5, color: '#64748b' }}>{forEmployee ? 'Your manager’s rating' : 'Rating'}</strong><div><Stars value={rv.rating} /></div></div>
      {part('What went well', rv.wentWell)}
      {part('What to improve', rv.toImprove)}
      {part('Goals for next week', rv.goalsNext)}
      <small style={{ color: '#64748b' }}>By {rv.reviewerName ?? '—'}{rv.sharedAt ? `, shared ${when(rv.sharedAt)}` : ' · draft, not shared'}</small>
      {rv.ackAt && (
        <div style={{ background: 'rgba(34,197,94,0.08)', borderRadius: 8, padding: '6px 10px' }}>
          <strong style={{ fontSize: 12.5 }}><Check size={13} /> Acknowledged {when(rv.ackAt)}</strong>
          {rv.employeeReply && <p style={{ whiteSpace: 'pre-wrap', margin: '2px 0 0' }}><MessageSquareReply size={13} /> {rv.employeeReply}</p>}
        </div>
      )}
    </div>
  )
}

/** Step 3: the manager's form - save a draft or share. */
function ReviewForm({ d, onSaved }: { d: PersonWeek; onSaved: (msg: string) => void }) {
  const rv = d.review
  const [rating, setRating] = useState<number | null>(rv?.rating ?? null)
  const [f, setF] = useState({ wentWell: rv?.wentWell ?? '', toImprove: rv?.toImprove ?? '', goalsNext: rv?.goalsNext ?? '' })
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const shared = rv?.status === 'shared'
  const save = (share: boolean) => start(async () => {
    setErr('')
    const r = await saveReviewAction({ userId: d.employee.userId, week: d.week, rating, ...f, share })
    if (!r.ok) return setErr(r.error)
    onSaved(share || shared ? 'Summary shared with them' : 'Draft saved (they do not see it yet)')
  })
  const area = (k: keyof typeof f, label: string, hint: string) => (
    <label className="wide">{label}<textarea rows={3} maxLength={4000} value={f[k]} placeholder={hint} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  )
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(true) }}>
      <div style={{ display: 'grid', gap: 6, marginBottom: 10 }}><strong style={{ fontSize: 12.5 }}>Your rating of their week<span className="required-mark">*</span></strong><RatingPicker value={rating} onChange={setRating} label="Rating" /></div>
      <div className="wl-form">
        {area('wentWell', 'What went well', 'Results, effort, behaviour worth repeating')}
        {area('toImprove', 'What to improve', 'Be specific: what, and how')}
        {area('goalsNext', 'Goals for next week', 'Numbers and dates where you can')}
      </div>
      <Err msg={err} />
      <div className="modal-actions">
        {!shared && <button type="button" className="button secondary" disabled={busy} onClick={() => save(false)}>Save draft</button>}
        <button className="button primary" disabled={busy}><Send size={14} /> {shared ? 'Save changes (shared)' : 'Share with them'}</button>
      </div>
      <p className="section-hint" style={{ margin: '6px 0 0' }}>{shared ? 'They already see it; changes show at once, until they acknowledge it.' : 'A draft stays with you. Sharing closes their report for changes and asks them to acknowledge.'}</p>
    </form>
  )
}

/** One person's week (Weekly Reports → Open). */
export function PersonWeekPanel({ d, base }: { d: PersonWeek; base: string }) {
  const router = useNavRouter()
  const notify = useNotify()
  const go = (week: string) => router.push(`${base}/${d.employee.userId}?week=${week}`)
  const st = STATUS[d.status]
  return (
    <section className="page-container col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow"><Link href={`${base}?week=${d.week}`}>HR / Weekly Reports</Link> / {d.employee.name}</p>
          <h1>{d.employee.name} · {weekLabel(d.week)}</h1>
          <p className="subheading">{d.employee.empCode}{d.employee.designation ? ` · ${d.employee.designation}` : ''}{d.employee.department ? ` · ${d.employee.department}` : ''} · {d.employee.branch} · <span className={st.tone}>{st.label}</span></p>
        </div>
        <div className="row-actions">
          <button type="button" className="filter-button" onClick={() => go(shiftWeek(d.week, -1))}><ChevronLeft size={15} /> Earlier week</button>
          {d.week < d.thisWeek && <button type="button" className="filter-button" onClick={() => go(shiftWeek(d.week, 1))}>Later week <ChevronRight size={15} /></button>}
        </div>
      </div>

      <StepTracker status={d.status} hasReport={!!d.report} />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16, alignItems: 'start', marginTop: 16 }}>
        <div style={{ display: 'grid', gap: 16 }}>
          <WeekFactsCard facts={d.facts} title="Step 2 · Week at a glance" />
          <ReportCardView r={d.report} name={d.employee.name} />
        </div>
        <div style={{ display: 'grid', gap: 16 }}>
          <div className="panel" style={{ padding: 16 }}>
            <div className="panel-header" style={{ padding: 0, marginBottom: 10 }}><div><h2>Step 3 · Manager’s summary</h2><span>{d.review ? (d.review.status === 'shared' ? 'Shared with them' : 'Draft: only managers see it') : d.canWrite ? 'Not written yet' : 'Not written yet'}</span></div></div>
            {d.canWrite ? <ReviewForm d={d} onSaved={(m) => { notify(m); router.refresh() }} /> : d.review ? <ReviewView rv={d.review} /> : <p className="section-hint" style={{ margin: 0 }}>Written by someone with “Review” on Weekly reports (never about their own week).</p>}
          </div>
          <div className="panel" style={{ padding: 16 }}>
            <div className="panel-header" style={{ padding: 0, marginBottom: 10 }}><div><h2>Step 4 · Their acknowledgement</h2><span>{d.review?.ackAt ? `Acknowledged ${when(d.review.ackAt)}` : d.review?.status === 'shared' ? 'Waiting for them (My HR → Weekly report)' : 'After the summary is shared'}</span></div></div>
            {d.review?.ackAt ? (d.review.employeeReply ? <p style={{ whiteSpace: 'pre-wrap', margin: 0, fontSize: 13.5 }}><MessageSquareReply size={14} /> {d.review.employeeReply}</p> : <p className="section-hint" style={{ margin: 0 }}>No reply.</p>) : <p className="section-hint" style={{ margin: 0 }}><CircleDot size={13} /> Not yet.</p>}
          </div>
          {d.history.length > 0 && (
            <div className="panel table-panel">
              <div className="panel-header"><div><h2>Earlier weeks</h2><span>Their rating and the manager’s, side by side.</span></div></div>
              <div className="table-scroll"><table>
                <thead><tr><th>Week</th><th>Self</th><th>Manager</th><th>Step</th></tr></thead>
                <tbody>{d.history.map((h) => (
                  <tr key={h.week} style={{ cursor: 'pointer' }} onClick={() => go(h.week)}>
                    <td><Link href={`${base}/${d.employee.userId}?week=${h.week}`}>{weekLabel(h.week)}</Link></td>
                    <td><Stars value={h.selfRating} small /></td><td><Stars value={h.rating} small /></td>
                    <td><small className={STATUS[h.status].tone}>{STATUS[h.status].label}</small></td>
                  </tr>
                ))}</tbody>
              </table></div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

/** Weekly Reports: the team's week, one row per person, at the step they are at. */
/** "Mon 1 Dec, 12:00 noon" (India time) */
export const dueText = (iso: string) => `${new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}, 12:00 noon`

export function TeamSummaryPanel({ data, base, canReview, me, allBranches, groups = [], group = '' }: { data: TeamSummary; base: string; canReview: boolean; me: string; allBranches: boolean; groups?: { id: string; name: string }[]; group?: string }) {
  const router = useNavRouter()
  const path = usePathname()
  const [filter, setFilter] = useState<'' | SummaryStatus | 'overdue'>('')
  const [q, setQ] = useState('')
  const [dept, setDept] = useState('')
  const [branch, setBranch] = useState('')
  const go = (week: string, g = group) => router.push(`${path}?${new URLSearchParams(Object.entries({ week: week === data.thisWeek ? '' : week, group: g }).filter(([, v]) => v))}`)
  const s = data.stats
  const depts = [...new Set(data.rows.map((r) => r.department).filter((x): x is string => !!x))].sort()
  const branchNames = [...new Set(data.rows.map((r) => r.branch).filter((x): x is string => !!x))].sort()
  const rows = data.rows.filter((r) => (!filter || (filter === 'overdue' ? r.overdueDays > 0 : r.status === filter))
    && (!q || `${r.name} ${r.empCode} ${r.designation ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    && (!dept || r.department === dept) && (!branch || r.branch === branch))
  const count = (k: SummaryStatus) => data.rows.filter((r) => r.status === k).length
  const due = data.rows[0]?.dueAt
  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">HR / Weekly Reports</p>
          <h1>Weekly summary · {weekLabel(data.week)}</h1>
          <p className="subheading">Each person’s week in four steps: they write their report, the week’s attendance and tasks are added, {canReview ? 'you' : 'the manager'} write{canReview ? '' : 's'} the summary and share it, they acknowledge it.{allBranches ? ' All branches.' : ''}{due ? ` Reports are due ${dueText(due)}; after that a missing one is overdue (days counted).` : ''}</p>
        </div>
        <div className="row-actions">
          <GroupFilter groups={groups} value={group} onChange={(g) => go(data.week, g)} />
          <label className="filter-button" style={{ gap: 6 }}>Week of<input type="date" value={data.week} max={data.thisWeek} onChange={(e) => e.target.value && go(e.target.value)} style={{ border: 0, background: 'transparent' }} /></label>
          <button type="button" className="filter-button" onClick={() => go(shiftWeek(data.week, -1))}><ChevronLeft size={15} /> Earlier week</button>
          {data.week !== data.thisWeek && <button type="button" className="filter-button" onClick={() => go(data.thisWeek)}>This week</button>}
          {data.week < data.thisWeek && <button type="button" className="filter-button" onClick={() => go(shiftWeek(data.week, 1))}>Later week <ChevronRight size={15} /></button>}
        </div>
      </div>

      <div className="table-summary">
        <Stat value={s.written} of={s.people} label="Reports written" />
        <Stat value={s.shared} of={s.people} label="Summaries shared" />
        <Stat value={s.acknowledged} of={s.people} tone="text-green" label="Acknowledged" />
        <Stat value={s.avgSelf ?? '—'} label="Average self-rating" />
        <Stat value={s.avgRating ?? '—'} label="Average manager rating" />
        <Stat value={s.blockers} tone={s.blockers ? 'text-amber' : ''} label="Something in the way" />
        <Stat value={s.overdue} tone={s.overdue ? 'text-red' : ''} label="Overdue reports" />
      </div>

      <div className="panel table-panel">
        <div className="table-toolbar" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input placeholder="Search name or code" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 200 }} />
          {depts.length > 0 && <select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department"><option value="">All departments</option>{depts.map((d) => <option key={d}>{d}</option>)}</select>}
          {allBranches && branchNames.length > 1 && <select value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch"><option value="">All branches</option>{branchNames.map((b) => <option key={b}>{b}</option>)}</select>}
        </div>
        <div className="table-toolbar" style={{ gap: 8, flexWrap: 'wrap', paddingTop: 0 }}>
          {([['', 'Everyone', data.rows.length], ['overdue', 'Overdue', s.overdue], ['missing', 'Not written', count('missing')], ['written', 'Waiting for manager', count('written')], ['draft', 'Draft', count('draft')], ['shared', 'Not acknowledged', count('shared')], ['acknowledged', 'Done', count('acknowledged')]] as const).map(([k, label, n]) => (
            <button key={k || 'all'} type="button" className={filter === k ? 'button primary' : 'filter-button'} style={{ padding: '4px 10px' }} onClick={() => setFilter(k)}>{label} · {n}</button>
          ))}
        </div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Person</th><th>Step 1 · Their report</th><th>Self-rating</th><th>Step 3 · Manager’s summary</th><th>Step 4</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.userId}>
                  <td><strong>{r.name}</strong><small>{r.empCode}{r.designation ? ` · ${r.designation}` : ''}{allBranches && r.branch ? ` · ${r.branch}` : ''}</small></td>
                  <td>{r.report ? <span className="text-green">Written<small>{when(r.report.submittedAt)}</small>{r.lateDays > 0 && <small className="text-amber">Late by {r.lateDays} day{r.lateDays === 1 ? '' : 's'}</small>}{r.report.blockers && <small className="text-amber">Something in the way</small>}</span>
                    : r.overdueDays > 0 ? <span className="text-red"><strong>Overdue · {r.overdueDays} day{r.overdueDays === 1 ? '' : 's'}</strong><small>was due {dueText(r.dueAt)}</small></span>
                    : <span className="section-hint">Not written yet<small>due {dueText(r.dueAt)}</small></span>}</td>
                  <td><Stars value={r.report?.selfRating} small /></td>
                  <td>{r.review ? <span className={r.review.status === 'shared' ? 'text-green' : 'text-amber'}>{r.review.status === 'shared' ? 'Shared' : 'Draft'} <Stars value={r.review.rating} small /><small>{r.review.reviewerName}</small></span> : <span className="section-hint">Not written</span>}</td>
                  <td><small className={STATUS[r.status].tone}>{r.status === 'acknowledged' ? 'Acknowledged' : r.status === 'shared' ? 'Waiting for them' : '—'}</small></td>
                  <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                    <Link className={canReview && r.userId !== me && (r.status === 'written' || r.status === 'draft' || r.status === 'missing') ? 'button primary' : 'filter-button'} style={{ padding: '4px 10px' }} href={`${base}/${r.userId}?week=${data.week}`}>
                      {canReview && r.userId !== me && !r.review ? 'Write summary' : canReview && r.userId !== me && r.status === 'draft' ? 'Finish & share' : 'Open'}
                    </Link>
                  </div></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={6} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>Nobody here.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}

/** My HR: the manager's summaries shared with me; acknowledge with a reply. */
export function MyReviewsList({ reviews }: { reviews: ReviewRow[] }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [reply, setReply] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  if (!reviews.length) return null
  const ack = (rv: ReviewRow) => start(async () => {
    setErr('')
    const r = await ackReviewAction(rv.weekStart, reply[rv.id] ?? '')
    if (!r.ok) return setErr(r.error)
    notify('Acknowledged'); router.refresh()
  })
  const waiting = reviews.filter((r) => !r.ackAt)
  return (
    <div style={{ marginTop: 16, display: 'grid', gap: 10 }}>
      <h3 style={{ fontSize: 14, margin: 0 }}>From your manager{waiting.length ? <small className="text-amber"> · {waiting.length} to acknowledge</small> : null}</h3>
      {reviews.slice(0, 6).map((rv) => (
        <div key={rv.id} style={{ border: `1px solid ${rv.ackAt ? 'rgba(148,163,184,0.3)' : '#f59e0b'}`, borderRadius: 10, padding: 12 }}>
          <strong style={{ fontSize: 13 }}>{weekLabel(rv.weekStart)}</strong>
          <div style={{ marginTop: 6 }}><ReviewView rv={rv} forEmployee /></div>
          {!rv.ackAt && (
            <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
              <label style={{ display: 'grid', gap: 4, fontSize: 12.5, fontWeight: 600 }}>Your reply (optional)
                <textarea rows={2} maxLength={2000} value={reply[rv.id] ?? ''} placeholder="Thanks / a question / what you will do" onChange={(e) => setReply({ ...reply, [rv.id]: e.target.value })} /></label>
              <div><button type="button" className="button primary" disabled={busy} onClick={() => ack(rv)}><Check size={14} /> Acknowledge</button></div>
            </div>
          )}
        </div>
      ))}
      <Err msg={err} />
    </div>
  )
}
