'use client'
// Trainers: the students in numbers (total, active, online, on hold, taking classes), a line per branch for the Online
// Academic Manager and head office, then every trainer (their students online / offline and the classes they took).
// A trainer's name opens their students in full: syllabus %, attendance %, class ratings and flags.
// Period, trainer and "flagged only" live in the address (?period=&trainer=&flagged=1).
import Link from 'next/link'
import { ChevronLeft, Star } from 'lucide-react'
import { useNavRouter } from '@/components/nav-progress'
import type { BoardPeriod, TrainerBoard, TrainerDetail } from '@/modules/academics/trainer-board'

const BOARD_PERIODS: [BoardPeriod, string][] = [['month', 'This month'], ['last-month', 'Last month'], ['30d', 'Last 30 days'], ['all', 'All time']]

const STATUS: Record<string, [string, string]> = { active: ['Active', 'green'], on_hold: ['On hold', 'amber'], completed: ['Completed', 'blue'], discontinued: ['Discontinued', 'red'] }
const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const pctTone = (p: number) => (p >= 75 ? 'text-green' : p >= 50 ? 'text-amber' : 'text-red')
const empty = (cols: number, text: string) => <tr><td colSpan={cols} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{text}</td></tr>

function Bar({ pct }: { pct: number }) {
  return (
    <div style={{ minWidth: 90 }}>
      <strong className={pctTone(pct)}>{pct}%</strong>
      <div style={{ height: 5, borderRadius: 4, background: '#eef0f6', marginTop: 4 }}><div style={{ width: `${Math.min(100, pct)}%`, height: '100%', borderRadius: 4, background: pct >= 75 ? '#12a150' : pct >= 50 ? '#e08a00' : '#e5484d' }} /></div>
    </div>
  )
}
function Stars({ avg, count }: { avg: number | null; count: number }) {
  if (avg == null) return <span style={{ color: '#8b98aa' }}>—</span>
  return <span title={`${count} rating${count === 1 ? '' : 's'}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Star size={14} fill="#f5a524" color="#f5a524" /><strong className={avg < 4 ? 'text-red' : undefined}>{avg}</strong><small>({count})</small></span>
}

export function TrainersPanel({ board: b, detail, flagged }: { board: TrainerBoard; detail: TrainerDetail | null; flagged: boolean }) {
  const router = useNavRouter()
  const go = (p: { period?: BoardPeriod; trainer?: string | null; flagged?: boolean }) => {
    const q = new URLSearchParams()
    const period = p.period ?? b.period
    if (period !== 'month') q.set('period', period)
    const trainer = p.trainer === undefined ? detail?.id ?? null : p.trainer
    if (trainer) q.set('trainer', trainer)
    if (p.flagged ?? flagged) q.set('flagged', '1')
    router.push(`/trainers${q.size ? `?${q}` : ''}`)
  }
  const periodLabel = BOARD_PERIODS.find(([k]) => k === b.period)?.[1] ?? ''
  const c = b.counts
  const title = b.online ? 'Online students & trainers' : 'Students & trainers'
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Overview / Trainers</p><h1>{detail ? detail.name : title}</h1>
          <p className="subheading">{detail
            ? `${detail.branch ? `${detail.branch} · ` : ''}${detail.students.length} student${detail.students.length === 1 ? '' : 's'} · classes taken ${periodLabel.toLowerCase()}: ${detail.classes.offline} offline, ${detail.classes.online} online`
            : b.online ? 'The online students of every branch, and the trainers of the online batches.' : 'Every student of the branch, and each trainer’s students and classes.'}</p></div>
        <div className="toolbar-controls">
          <select className="toolbar-select is-set" value={b.period} onChange={(e) => go({ period: e.target.value as BoardPeriod })} aria-label="Period">
            {BOARD_PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
      </div>

      {detail ? <Detail d={detail} showRatings={b.showRatings} flagged={flagged} onBack={() => go({ trainer: null, flagged: false })} onFlagged={(v) => go({ flagged: v })} /> : <>
        <div className="table-summary" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <div><strong>{c.total}</strong><span>Total students</span></div>
          <div><strong className="text-green">{c.active}</strong><span>Active students</span></div>
          <div><strong className="text-blue">{c.online}</strong><span>Online students</span></div>
          <div><strong className={c.hold ? 'text-amber' : undefined}>{c.hold}</strong><span>On hold</span></div>
          <div><strong className="text-green">{c.taking}</strong><span>Class taken ({periodLabel.toLowerCase()})</span></div>
          <div><strong>{c.trainers}</strong><span>Trainers</span></div>
        </div>

        {b.branches && (
          <div className="panel table-panel" style={{ marginBottom: 16 }}>
            <div className="table-toolbar list-toolbar"><strong>{b.online ? 'Online students by branch' : 'By branch'}</strong></div>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Branch</th><th>Total</th><th>Active</th><th>Online</th><th>On hold</th><th>Class taken</th><th>Trainers</th></tr></thead>
                <tbody>
                  {b.branches.map((x) => (
                    <tr key={x.branchId}><td><strong>{x.branch}</strong></td><td>{x.total}</td><td className="text-green">{x.active}</td><td>{x.online}</td>
                      <td className={x.hold ? 'text-amber' : undefined}>{x.hold}</td><td>{x.taking}</td><td>{x.trainers}</td></tr>
                  ))}
                  {!b.branches.length && empty(7, 'No students yet.')}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="panel table-panel">
          <div className="table-toolbar list-toolbar"><strong>Trainers</strong><small style={{ marginLeft: 8, color: '#8b98aa' }}>Click a trainer to see their students in full</small></div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Trainer</th><th>Total students</th><th>Active</th><th>Online assigned</th><th>Offline assigned</th><th>Offline classes taken</th><th>Online classes taken</th>{b.showRatings && <th>Class rating</th>}</tr></thead>
              <tbody>
                {b.trainers.map((t) => (
                  <tr key={t.id} style={{ cursor: 'pointer' }} onClick={() => go({ trainer: t.id })}>
                    <td><Link href={`/trainers?trainer=${t.id}${b.period !== 'month' ? `&period=${b.period}` : ''}`} onClick={(e) => { e.preventDefault(); go({ trainer: t.id }) }}><strong>{t.name}</strong></Link>
                      {t.branch && <small style={{ display: 'block' }}>{t.branch}</small>}</td>
                    <td>{t.total}</td><td className="text-green">{t.active}</td><td>{t.onlineAssigned}</td><td>{t.offlineAssigned}</td>
                    <td>{t.offlineClasses}</td><td>{t.onlineClasses}</td>
                    {b.showRatings && <td><Stars avg={t.rating} count={t.ratings} /></td>}
                  </tr>
                ))}
                {!b.trainers.length && empty(b.showRatings ? 8 : 7, b.online ? 'No online batch has a trainer yet.' : 'No batch has a trainer yet.')}
              </tbody>
            </table>
          </div>
        </div>
      </>}
    </section>
  )
}

function Detail({ d, showRatings, flagged, onBack, onFlagged }: { d: TrainerDetail; showRatings: boolean; flagged: boolean; onBack: () => void; onFlagged: (v: boolean) => void }) {
  const s = d.students
  const rows = flagged ? s.filter((x) => x.flags.length) : s
  const avg = (f: (x: (typeof s)[number]) => number) => { const a = s.filter((x) => x.status === 'active'); return a.length ? Math.round(a.reduce((t, x) => t + f(x), 0) / a.length) : 0 }
  const cols = showRatings ? 8 : 7
  return <>
    <div style={{ marginBottom: 12 }}><button type="button" className="filter-button" onClick={onBack}><ChevronLeft size={16} /> All trainers</button></div>
    <div className="table-summary" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
      <div><strong>{s.length}</strong><span>Students</span></div>
      <div><strong className="text-green">{s.filter((x) => x.status === 'active').length}</strong><span>Active</span></div>
      <div><strong className="text-blue">{s.filter((x) => x.online).length}</strong><span>Online · {s.filter((x) => !x.online).length} offline</span></div>
      <div><strong className={pctTone(avg((x) => x.syllabus.pct))}>{avg((x) => x.syllabus.pct)}%</strong><span>Average syllabus (active)</span></div>
      <div><strong className={pctTone(avg((x) => x.attendance.pct))}>{avg((x) => x.attendance.pct)}%</strong><span>Average attendance (active)</span></div>
      <div><strong className={s.some((x) => x.flags.length) ? 'text-red' : 'text-green'}>{s.filter((x) => x.flags.length).length}</strong><span>Students with flags</span></div>
    </div>
    <div className="panel table-panel">
      <div className="table-toolbar list-toolbar">
        <div className="toolbar-controls" style={{ justifyContent: 'flex-start' }}>
          <select className={`toolbar-select${flagged ? ' is-set' : ''}`} value={flagged ? '1' : ''} onChange={(e) => onFlagged(e.target.value === '1')} aria-label="Flags">
            <option value="">Every student</option>
            <option value="1">Only students with flags</option>
          </select>
        </div>
      </div>
      <div className="table-scroll">
        <table>
          <thead><tr><th>Student</th><th>Course &amp; batch</th><th>Status</th><th>Syllabus</th><th>Attendance</th><th>Last present</th>{showRatings && <th>Class rating</th>}<th>Flags</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const st = STATUS[r.status] ?? [r.status, 'slate']
              return (
                <tr key={r.registrationId} className={r.flags.some((f) => f.tone === 'red') ? 'row-picked' : undefined}>
                  <td><div><strong>{r.name}</strong><span style={{ display: 'block' }}>{r.regNo} · {r.branch}</span></div></td>
                  <td>{r.course ?? '—'}<small style={{ display: 'block' }}>{r.batches} · {r.online ? 'Online' : 'Offline'}</small></td>
                  <td><span className={`status-badge status-${st[1]}`}><span className="status-dot" />{st[0]}</span></td>
                  <td title={`${r.syllabus.covered} of ${r.syllabus.total} topics ticked by the trainer`}>{r.syllabus.total ? <><Bar pct={r.syllabus.pct} /><small>{r.syllabus.covered}/{r.syllabus.total} topics</small></> : '—'}</td>
                  <td title={`${r.attendance.present} of ${r.attendance.classDays} class days present`}><Bar pct={r.attendance.pct} /><small>{r.attendance.present}/{r.attendance.classDays} days</small></td>
                  <td>{r.lastPresent ? fmtDay(r.lastPresent) : '—'}{r.expectedEnd && <small style={{ display: 'block' }}>Ends {fmtDay(r.expectedEnd)}</small>}</td>
                  {showRatings && <td>{r.rating ? <Stars avg={r.rating.avg} count={r.rating.count} /> : '—'}</td>}
                  <td style={{ maxWidth: 280 }}>
                    {r.flags.length ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>{r.flags.map((f) => <span key={f.text} className={`status-badge status-${f.tone}`}>{f.text}</span>)}</div>
                      : <span className="status-badge status-green">All good</span>}
                  </td>
                </tr>
              )
            })}
            {!rows.length && empty(cols, flagged ? 'No student of this trainer has a flag.' : 'This trainer has no students in their batches.')}
          </tbody>
        </table>
      </div>
    </div>
  </>
}
