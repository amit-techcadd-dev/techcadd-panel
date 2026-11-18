'use client'
// Class Ratings: what students said about each day's class (stars, and a remark under 4). Period and "under 4 only" live in the address.
import { Star } from 'lucide-react'
import { useNavRouter } from '@/components/nav-progress'
import type { RatingRow, RatingSummary } from '@/modules/academics/class-ratings'

const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const PERIODS: [number, string][] = [[1, 'Today'], [7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days']]

function Stars({ n }: { n: number }) {
  return (
    <span style={{ display: 'inline-flex', gap: 2 }} title={`${n} of 5 stars`} aria-label={`${n} of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} size={14} fill={i <= n ? '#f5a524' : 'none'} color={i <= n ? '#f5a524' : '#c3c9d6'} />)}
    </span>
  )
}

export function ClassRatingsPanel({ rows, summary: s, days, low, showBranch }: { rows: RatingRow[]; summary: RatingSummary; days: number; low: boolean; showBranch: boolean }) {
  const router = useNavRouter()
  const go = (p: { days?: number; low?: boolean }) => {
    const q = new URLSearchParams({ days: String(p.days ?? days), ...((p.low ?? low) ? { low: '1' } : {}) })
    router.push(`/class-ratings?${q}`)
  }
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Overview / Class ratings</p><h1>Class ratings</h1>
          <p className="subheading">The stars students give each day&apos;s class from their portal. Under 4 stars they must say what went wrong. Trainers do not see these.</p></div>
      </div>
      <div className="table-summary">
        <div><strong className="text-blue">{s.todayAvg ?? '—'}</strong><span>Today&apos;s average ({s.todayCount} rating{s.todayCount === 1 ? '' : 's'})</span></div>
        <div><strong>{s.avg ?? '—'}</strong><span>Average, {PERIODS.find(([d]) => d === days)?.[1].toLowerCase()}</span></div>
        <div><strong>{s.count}</strong><span>Ratings in the period</span></div>
        <div><strong className={s.low ? 'text-red' : 'text-green'}>{s.low}</strong><span>Under 4 stars</span></div>
      </div>
      <div className="panel table-panel">
        <div className="table-toolbar list-toolbar">
          <div className="toolbar-controls" style={{ justifyContent: 'flex-start' }}>
            <select className="toolbar-select is-set" value={days} onChange={(e) => go({ days: Number(e.target.value) })} aria-label="Period">
              {PERIODS.map(([d, l]) => <option key={d} value={d}>{l}</option>)}
            </select>
            <select className={`toolbar-select${low ? ' is-set' : ''}`} value={low ? '1' : ''} onChange={(e) => go({ low: e.target.value === '1' })} aria-label="Stars">
              <option value="">Stars: all</option>
              <option value="1">Stars: under 4 only</option>
            </select>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Day</th><th>Student</th><th>Course &amp; batch</th><th>Trainer</th>{showBranch && <th>Branch</th>}<th>Stars</th><th>Remark</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.stars < 4 ? 'row-picked' : undefined}>
                  <td>{fmtDay(r.day)}</td>
                  <td><div><strong>{r.student}</strong><span style={{ display: 'block' }}>{r.regNo ?? r.phone ?? ''}</span></div></td>
                  <td>{r.course ?? '—'}{r.batch && <small style={{ display: 'block' }}>{r.batch}</small>}</td>
                  <td>{r.trainer ?? '—'}</td>
                  {showBranch && <td>{r.branch}</td>}
                  <td><Stars n={r.stars} /></td>
                  <td style={{ maxWidth: 360, whiteSpace: 'pre-wrap' }}>{r.remark ?? '—'}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={showBranch ? 7 : 6} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{low ? 'No class was rated under 4 stars in this period.' : 'No ratings in this period yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
