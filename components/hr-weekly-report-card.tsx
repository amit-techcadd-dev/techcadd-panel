'use client'
// One's own weekly report (My HR): write or change this week's until it is reviewed, and see the earlier weeks with
// the reviewer's note. Props are exactly what modules/hr/reports.ts myReports() returns.
import { useState, useTransition } from 'react'
import { CheckCircle2, NotebookPen } from 'lucide-react'
import { MyReviewsList, RatingPicker, Stars, WeekFactsCard } from '@/components/hr-weekly-summary'
import { saveMyReportAction } from '@/app/hr-report-actions'
import { Err } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import type { LastWeekDue, WeeklyReportRow } from '@/modules/hr/reports'
import type { ReviewRow, WeekFacts } from '@/modules/hr/weekly'

const weekLabel = (monday: string) => {
  const a = new Date(`${monday}T00:00:00`), b = new Date(a)
  b.setDate(b.getDate() + 6)
  const f = (d: Date, y: boolean) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(y ? { year: 'numeric' } : {}) })
  return `${f(a, false)} – ${f(b, true)}`
}

export function WeeklyReportCard({ week: thisWeek, current: thisCurrent, history, reviews = [], facts = null, lastWeek = null }: { week: string; current: WeeklyReportRow | null; history: WeeklyReportRow[]; reviews?: ReviewRow[]; facts?: WeekFacts | null; lastWeek?: LastWeekDue | null }) {
  // last week's report (due this Monday 12:00 noon) can be written from the banner; the card then works on that week
  const [forLast, setForLast] = useState(false)
  const week = forLast && lastWeek ? lastWeek.week : thisWeek
  const current = forLast && lastWeek ? lastWeek.report : thisCurrent
  const router = useNavRouter()
  const [f, setF] = useState({ done: current?.done ?? '', nextPlan: current?.nextPlan ?? '', blockers: current?.blockers ?? '', highlight: current?.highlight ?? '' })
  const [rating, setRating] = useState<number | null>(current?.selfRating ?? null)
  const [editing, setEditing] = useState(!current)
  const [err, setErr] = useState('')
  const [saved, setSaved] = useState('')
  const [pending, start] = useTransition()
  const [openId, setOpenId] = useState<string | null>(null)
  const sharedThisWeek = reviews.some((r) => r.weekStart === week)
  const locked = !!current?.reviewedAt || sharedThisWeek
  const save = () => start(async () => {
    setErr(''); setSaved('')
    if (!rating) return setErr('Rate your week (1 to 5) before sending')
    const r = await saveMyReportAction({ week, ...f, selfRating: rating })
    if (!r.ok) return setErr(r.error)
    setSaved(current ? 'Report saved' : 'Report sent'); setEditing(false); if (forLast) setForLast(false); router.refresh()
  })

  const lastMissing = !!lastWeek && !lastWeek.report
  return (
    <div style={{ display: 'grid', gap: 12 }}>
    {lastMissing && !forLast && (
      <div className="panel" style={{ padding: 14, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', border: `2px solid ${lastWeek!.overdueDays ? '#fca5a5' : '#fcd34d'}`, background: lastWeek!.overdueDays ? '#fef2f2' : '#fffbeb' }}>
        <div style={{ flex: '1 1 260px' }}>
          <strong className={lastWeek!.overdueDays ? 'text-red' : 'text-amber'}>{lastWeek!.overdueDays ? `Last week’s report is overdue · ${lastWeek!.overdueDays} day${lastWeek!.overdueDays === 1 ? '' : 's'}` : 'Last week’s report is due today by 12:00 noon'}</strong>
          <div className="section-hint">{weekLabel(lastWeek!.week)} · due {new Date(lastWeek!.dueAt).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}, 12:00 noon</div>
        </div>
        <button type="button" className="button primary" onClick={() => { setForLast(true); setEditing(true); setF({ done: '', nextPlan: '', blockers: '', highlight: '' }); setRating(null) }}>Write last week’s report</button>
      </div>
    )}
    {forLast && lastWeek && <div className="panel" style={{ padding: 12, display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
      <strong>Writing last week’s report · {weekLabel(lastWeek.week)}{lastWeek.overdueDays ? <span className="text-red"> · overdue {lastWeek.overdueDays} day{lastWeek.overdueDays === 1 ? '' : 's'}</span> : null}</strong>
      <button type="button" className="filter-button" onClick={() => { setForLast(false); setEditing(!thisCurrent); setF({ done: thisCurrent?.done ?? '', nextPlan: thisCurrent?.nextPlan ?? '', blockers: thisCurrent?.blockers ?? '', highlight: thisCurrent?.highlight ?? '' }); setRating(thisCurrent?.selfRating ?? null) }}>Back to this week</button>
    </div>}
    <div className="panel" style={{ padding: 18 }}>
      <div className="panel-header" style={{ padding: 0, marginBottom: 12 }}>
        <div><h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><NotebookPen size={18} /> Weekly report</h2><span>{forLast ? 'Last week' : 'This week'}: {weekLabel(week)} · Step 1 you write it, step 3 your manager adds their summary, step 4 you acknowledge it</span></div>
        {current && !editing && !locked && <button type="button" className="filter-button" onClick={() => setEditing(true)}>Edit</button>}
      </div>

      {editing && !locked ? (
        <form onSubmit={(e) => { e.preventDefault(); save() }}>
          <div className="wl-form">
            <div className="wide" style={{ display: 'grid', gap: 6 }}><strong style={{ fontSize: 12.5 }}>How did your week go?<span className="required-mark">*</span></strong><RatingPicker value={rating} onChange={setRating} label="Your rating of your week" /></div>
            <label className="wide">My win of the week<input maxLength={2000} value={f.highlight} placeholder="The one thing you are proud of" onChange={(e) => setF({ ...f, highlight: e.target.value })} /></label>
            <label className="wide">What I did this week<span className="required-mark">*</span><textarea required minLength={3} rows={4} maxLength={8000} value={f.done} placeholder="The work done, results, numbers" onChange={(e) => setF({ ...f, done: e.target.value })} /></label>
            <label className="wide">Plan for next week<textarea rows={3} maxLength={8000} value={f.nextPlan} onChange={(e) => setF({ ...f, nextPlan: e.target.value })} /></label>
            <label className="wide">Anything in the way<textarea rows={2} maxLength={8000} value={f.blockers} placeholder="Help needed, problems" onChange={(e) => setF({ ...f, blockers: e.target.value })} /></label>
          </div>
          <Err msg={err} />
          <div className="modal-actions">
            {current && <button type="button" className="button secondary" onClick={() => { setEditing(false); setRating(current.selfRating); setF({ done: current.done, nextPlan: current.nextPlan ?? '', blockers: current.blockers ?? '', highlight: current.highlight ?? '' }) }}>Cancel</button>}
            <button className="button primary" disabled={pending}>{pending ? 'Saving…' : current ? 'Save report' : 'Send report'}</button>
          </div>
        </form>
      ) : current ? (
        <div style={{ display: 'grid', gap: 8, fontSize: 13.5 }}>
          {saved && <p className="text-green" style={{ margin: 0, display: 'flex', gap: 6, alignItems: 'center' }}><CheckCircle2 size={15} /> {saved}</p>}
          <ReportBody r={current} />
          {locked ? <p className="section-hint" style={{ margin: 0 }}>Your manager has reviewed it — it can no longer be changed.</p> : <p className="section-hint" style={{ margin: 0 }}>You can change it until it is reviewed.</p>}
        </div>
      ) : null}

      {facts && <div style={{ marginTop: 16 }}><WeekFactsCard facts={facts} title="Your week so far" /></div>}
      <MyReviewsList reviews={reviews} />

      {history.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <h3 style={{ fontSize: 14, margin: '0 0 6px' }}>Earlier weeks</h3>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
            {history.map((r) => (
              <li key={r.id} style={{ border: '1px solid rgba(148,163,184,0.3)', borderRadius: 8, padding: '8px 10px' }}>
                <button type="button" className="link-button" style={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: 8 }} onClick={() => setOpenId(openId === r.id ? null : r.id)}>
                  <span>{weekLabel(r.weekStart)} <Stars value={r.selfRating} small /></span>
                  <small className={r.reviewedAt ? 'text-green' : 'text-amber'}>{r.reviewedAt ? `Reviewed by ${r.reviewedByName ?? '—'}` : 'Not reviewed yet'}</small>
                </button>
                {openId === r.id && <div style={{ marginTop: 8, fontSize: 13.5, display: 'grid', gap: 6 }}><ReportBody r={r} /></div>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
    </div>
  )
}

/** The three parts of a report and the reviewer's note (shared with the team view). */
export function ReportBody({ r }: { r: WeeklyReportRow }) {
  const part = (label: string, text: string | null) => (text ? <div><strong style={{ fontSize: 12.5, color: '#64748b' }}>{label}</strong><p style={{ whiteSpace: 'pre-wrap', margin: '2px 0 0' }}>{text}</p></div> : null)
  return (
    <>
      {r.selfRating ? <div><strong style={{ fontSize: 12.5, color: '#64748b' }}>Own rating</strong><div><Stars value={r.selfRating} /></div></div> : null}
      {part('Win of the week', r.highlight)}
      {part('Done', r.done)}
      {part('Next week', r.nextPlan)}
      {part('In the way', r.blockers)}
      {r.reviewedAt && <div style={{ background: 'rgba(34,197,94,0.08)', borderRadius: 8, padding: '6px 10px' }}><strong style={{ fontSize: 12.5 }}>Reviewed by {r.reviewedByName ?? '—'}</strong>{r.reviewNote && <p style={{ whiteSpace: 'pre-wrap', margin: '2px 0 0' }}>{r.reviewNote}</p>}</div>}
    </>
  )
}
