'use client'
// The branch's weekly reports for one week: who wrote theirs (open, review with a note) and who has not yet.
import { useState, useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { reviewReportAction } from '@/app/hr-report-actions'
import { ReportBody } from '@/components/hr-weekly-report-card'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import type { TeamWeek, WeeklyReportRow } from '@/modules/hr/reports'

const shift = (monday: string, weeks: number) => { const d = new Date(`${monday}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + weeks * 7); return d.toISOString().slice(0, 10) }
const weekLabel = (monday: string) => {
  const a = new Date(`${monday}T00:00:00`), b = new Date(a)
  b.setDate(b.getDate() + 6)
  const f = (d: Date, y: boolean) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(y ? { year: 'numeric' } : {}) })
  return `${f(a, false)} – ${f(b, true)}`
}
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export function WeeklyReportsPanel({ data, thisWeek, me, canReview, allBranches }: { data: TeamWeek; thisWeek: string; me: string; canReview: boolean; allBranches: boolean }) {
  const router = useNavRouter()
  const path = usePathname()
  const notify = useNotify()
  const [open, setOpen] = useState<WeeklyReportRow | null>(null)
  const go = (week: string) => router.push(week === thisWeek ? path : `${path}?week=${week}`)
  const total = data.reports.length + data.missing.length
  const reviewed = data.reports.filter((r) => r.reviewedAt).length

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">HR / Weekly Reports</p>
          <h1>Weekly reports</h1>
          <p className="subheading">{weekLabel(data.week)}{allBranches ? ' · all branches' : ''}. {data.reports.length} of {total} written, {reviewed} reviewed.</p>
        </div>
        <div className="row-actions">
          <button type="button" className="filter-button" onClick={() => go(shift(data.week, -1))}><ChevronLeft size={15} /> Earlier week</button>
          {data.week !== thisWeek && <button type="button" className="filter-button" onClick={() => go(thisWeek)}>This week</button>}
          {data.week < thisWeek && <button type="button" className="filter-button" onClick={() => go(shift(data.week, 1))}>Later week <ChevronRight size={15} /></button>}
        </div>
      </div>

      {data.missing.length > 0 && (
        <div className="panel budget-alert near" role="status">
          <div>
            <strong>{data.missing.length} {data.missing.length === 1 ? 'person has' : 'people have'} not written this week’s report</strong>
            <span>{data.missing.map((m) => `${m.name} (${m.empCode})`).join(' · ')}</span>
          </div>
        </div>
      )}

      <div className="panel table-panel">
        <div className="panel-header"><div><h2>Written</h2><span>Open a report to read it{canReview ? ' and review it' : ''}.</span></div></div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Person</th><th>Done</th><th>Sent</th><th>Review</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
            <tbody>
              {data.reports.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.name}</strong></td>
                  <td style={{ maxWidth: 420 }}><span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.done}</span>{r.blockers && <small className="text-amber">Something in the way</small>}</td>
                  <td>{when(r.submittedAt)}</td>
                  <td>{r.reviewedAt ? <span className="text-green">Reviewed<small>{r.reviewedByName}</small></span> : <span className="text-amber">Waiting</span>}</td>
                  <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}><button type="button" className="filter-button" onClick={() => setOpen(r)}>Open</button></div></td>
                </tr>
              ))}
              {!data.reports.length && <tr><td colSpan={5} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>No reports written for this week yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {open && <ReportModal r={open} mayReview={canReview && open.userId !== me} onClose={() => setOpen(null)} onDone={() => { setOpen(null); notify('Report reviewed'); router.refresh() }} />}
    </section>
  )
}

function ReportModal({ r, mayReview, onClose, onDone }: { r: WeeklyReportRow; mayReview: boolean; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState(r.reviewNote ?? '')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const review = () => start(async () => {
    setErr('')
    const res = await reviewReportAction(r.id, note)
    if (!res.ok) return setErr(res.error)
    onDone()
  })
  return (
    <Modal title={`${r.name} — ${weekLabel(r.weekStart)}`} onClose={onClose} wide>
      <div style={{ display: 'grid', gap: 10, fontSize: 13.5 }}>
        <ReportBody r={r} />
        {mayReview && (
          <form onSubmit={(e) => { e.preventDefault(); review() }}>
            <label style={{ display: 'grid', gap: 4, fontSize: 12.5, fontWeight: 600 }}>{r.reviewedAt ? 'Change the review note' : 'Note for them (optional)'}
              <textarea rows={3} maxLength={2000} value={note} placeholder="Good work, a question, what to change…" onChange={(e) => setNote(e.target.value)} /></label>
            <Err msg={err} />
            <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Close</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : r.reviewedAt ? 'Save note' : 'Mark reviewed'}</button></div>
          </form>
        )}
      </div>
    </Modal>
  )
}
