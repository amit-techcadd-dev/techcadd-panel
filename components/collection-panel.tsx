'use client'
// Fee collection: totals, a chart of the money received per day or month, where it came from (mode, course,
// branch) and the list of payments. The period and filters are kept in the address.
import { useState } from 'react'
import { usePathname } from 'next/navigation'
import { DateInput } from '@/components/date-input'
import { paymentChannel } from '@/modules/fees/plan'
import type { CollectionReport } from '@/modules/fees/collection'
import { useNavRouter } from '@/components/nav-progress'
import { Pager } from '@/components/pager'
import { storeSize } from '@/components/use-paged-list'
import { ProfitBars, ProfitLegend } from '@/components/profit-bars'
import { Stat } from '@/components/summary-cards'
import { dateFormat } from '@/lib/date-format'

const fmtDM = dateFormat({ day: 'numeric', month: 'short' })
const fmtWDMY = dateFormat({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const fmtMYy = dateFormat({ month: 'short', year: '2-digit' })
const fmtDMH = dateFormat({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')
/** ₹1.2L / ₹45K: short amounts for axis ticks. */
const short = (paise: number) => { const r = paise / 100; return r >= 1e7 ? `₹${+(r / 1e7).toFixed(1)}Cr` : r >= 1e5 ? `₹${+(r / 1e5).toFixed(1)}L` : r >= 1000 ? `₹${+(r / 1000).toFixed(1)}K` : `₹${r}` }
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const fmtDay = (k: string) => fmtDM(new Date(`${k}T00:00:00`))
const fmtLong = (k: string) => fmtWDMY(new Date(`${k}T00:00:00`))
const fmtMonth = (k: string) => fmtMYy(new Date(`${k}-01T00:00:00`))
const fmtTime = (s: string) => fmtDMH(new Date(s))

/** The periods offered as one-tap choices. */
function presets(today: string): [string, string, string][] {
  const t = new Date(`${today}T00:00:00`)
  const add = (n: number) => { const d = new Date(t); d.setDate(d.getDate() + n); return iso(d) }
  const monthStart = iso(new Date(t.getFullYear(), t.getMonth(), 1))
  const weekStart = add(-((t.getDay() + 6) % 7)) // Monday
  return [
    ['Today', today, today], ['Yesterday', add(-1), add(-1)], ['This week', weekStart, today], ['This month', monthStart, today],
    ['Last month', iso(new Date(t.getFullYear(), t.getMonth() - 1, 1)), iso(new Date(t.getFullYear(), t.getMonth(), 0))],
    ['Last 3 months', iso(new Date(t.getFullYear(), t.getMonth() - 2, 1)), today], ['This year', iso(new Date(t.getMonth() >= 3 ? t.getFullYear() : t.getFullYear() - 1, 3, 1)), today],
  ]
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const pad = (n: number) => String(n).padStart(2, '0')
const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate() // m: 1-12
/**
 * The Month / Year filters over the From-To dates. Year "2026" = Jan-Dec 2026, "fy:2026" = financial year Apr 2026 -
 * Mar 2027; a month with a year = that month. The end never goes past today. What the current From-To matches is shown.
 */
function monthYear(from: string, to: string, today: string) {
  const [fy, fm] = from.split('-').map(Number)
  const [ty, tm] = to.split('-').map(Number)
  const cap = (d: string) => (d > today ? today : d)
  const isMonth = fy === ty && fm === tm && from.endsWith('-01') && (to === cap(`${ty}-${pad(tm)}-${pad(lastDay(ty, tm))}`))
  const isYear = from === `${fy}-01-01` && to === cap(`${fy}-12-31`)
  const isFy = from === `${fy}-04-01` && to === cap(`${fy + 1}-03-31`)
  return { month: isMonth ? String(fm) : '', year: isMonth || isYear ? String(fy) : isFy ? `fy:${fy}` : '', cap }
}
function rangeOf(year: string, month: string, today: string): [string, string] | null {
  const cap = (d: string) => (d > today ? today : d)
  if (!year) return null
  if (year.startsWith('fy:')) { const y = Number(year.slice(3)); return month ? null : [`${y}-04-01`, cap(`${y + 1}-03-31`)] }
  const y = Number(year)
  if (!month) return [`${y}-01-01`, cap(`${y}-12-31`)]
  const m = Number(month)
  const start = `${y}-${pad(m)}-01`
  return start > today ? null : [start, cap(`${y}-${pad(m)}-${pad(lastDay(y, m))}`)]
}

/** What the "per day / month" chart can show: the money collected, or the students who stopped and their unpaid fees. */
const SHOW = [
  { key: 'total', label: 'Money collected', money: true },
  { key: 'discontinued', label: 'Discontinued: students', money: false },
  { key: 'discontinuedDue', label: 'Discontinued: fees lost', money: true },
  { key: 'onHold', label: 'On hold: students', money: false },
  { key: 'onHoldDue', label: 'On hold: fees waiting', money: true },
] as const
type Show = (typeof SHOW)[number]['key']

export function CollectionPanel({ report: r, today, branchId, modeId, paymentModes, branches, canReceipts = true }: {
  report: CollectionReport; today: string; branchId: string; modeId: string
  /** Receipts → See: the receipt links */
  canReceipts?: boolean
  paymentModes: { id: string; value: string }[]
  /** Head office only: the branches to narrow to. Empty for branch staff. */
  branches: { id: string; name: string }[]
}) {
  const router = useNavRouter()
  const path = usePathname()
  const go = (patch: Partial<{ from: string; to: string; branch: string; mode: string; page: string; size: string }>) => {
    // a new period or filter starts at the first page; the rows per page stay
    const q = { from: r.from, to: r.to, branch: branches.length ? branchId || 'all' : '', mode: modeId, size: String(r.size), ...('page' in patch ? {} : { page: '' }), ...patch }
    const sp = new URLSearchParams(Object.entries(q).filter(([, v]) => v))
    router.push(`${path}?${sp}`)
  }
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const [show, setShow] = useState<Show>('total')
  const shown = SHOW.find((x) => x.key === show)!
  const points = r.series.map((s, i) => ({ key: s.key, value: show === 'total' ? s.total : r.stops[i]?.[show] ?? 0, count: show === 'total' ? s.count : null }))
  const ps = presets(today)
  const active = ps.find(([, f, t]) => f === r.from && t === r.to)?.[0]
  const online = r.byMode.filter((m) => paymentChannel(m.name) === 'online').reduce((n, m) => n + m.total, 0)
  const single = r.from === r.to
  const u = r.unfiltered // with a branch or mode picked: the period's numbers without it
  const bz = (k: string) => r.business.find((x) => x.status === k) ?? { students: 0, fees: 0, collected: 0, due: 0 }
  const biz = r.business.reduce((t, x) => ({ students: t.students + x.students, fees: t.fees + x.fees, collected: t.collected + x.collected }), { students: 0, fees: 0, collected: 0 })
  const live = { due: bz('active').due + bz('completed').due }
  const pctOf = (v: number) => `${biz.fees ? Math.round((v * 100) / biz.fees) : 0}%`
  const title = single ? (r.from === today ? 'Today' : fmtLong(r.from)) : `${fmtLong(r.from)} to ${fmtLong(r.to)}`

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Reports / Collections</p>
          <h1>Fee collection</h1>
          <p className="subheading">{title}{branches.length ? ` · ${branches.find((b) => b.id === branchId)?.name ?? 'All branches'}` : ''}{modeId ? ` · ${paymentModes.find((m) => m.id === modeId)?.value ?? ''}` : ''}</p>
        </div>
      </div>

      {/* one row of filters above everything they change */}
      <div className="panel col-filters">
        <div className="col-presets" role="group" aria-label="Period">
          {ps.map(([label, f, t]) => <button key={label} type="button" className={active === label ? 'on' : ''} onClick={() => go({ from: f, to: t })}>{label}</button>)}
        </div>
        <div className="col-controls">
          {(() => {
            const now = Number(today.slice(0, 4))
            const years = Array.from({ length: 7 }, (_, k) => now - k)
            const sel = monthYear(r.from, r.to, today)
            const pick = (year: string, month: string) => { const x = rangeOf(year, month, today); if (x) go({ from: x[0], to: x[1] }) }
            const yearOfMonth = sel.year && !sel.year.startsWith('fy:') ? sel.year : String(now)
            return (<>
              <label>Month<select value={sel.month} onChange={(e) => (e.target.value ? pick(yearOfMonth, e.target.value) : pick(yearOfMonth, ''))} aria-label="Month">
                <option value="">{sel.month ? 'Whole year' : 'Any month'}</option>
                {MONTHS.map((m, k) => <option key={m} value={k + 1} disabled={`${yearOfMonth}-${pad(k + 1)}-01` > today}>{m}</option>)}
              </select></label>
              <label>Year<select value={sel.year} onChange={(e) => pick(e.target.value, e.target.value.startsWith('fy:') ? '' : sel.month)} aria-label="Year">
                <option value="" disabled>Pick a year</option>
                <optgroup label="Calendar year (Jan–Dec)">{years.map((y) => <option key={y} value={y}>{y}</option>)}</optgroup>
                <optgroup label="Financial year (Apr–Mar)">{years.map((y) => <option key={`fy${y}`} value={`fy:${y}`} disabled={`${y}-04-01` > today}>FY {y}-{String(y + 1).slice(2)}</option>)}</optgroup>
              </select></label>
            </>)
          })()}
          <label>From<DateInput type="date" value={r.from} max={today} onChange={(e) => e.target.value && go({ from: e.target.value, to: e.target.value > r.to ? e.target.value : r.to })} /></label>
          <label>To<DateInput type="date" value={r.to} min={r.from} max={today} onChange={(e) => e.target.value && go({ to: e.target.value })} /></label>
          {branches.length > 0 && <label>Branch<select value={branchId || 'all'} onChange={(e) => go({ branch: e.target.value })}><option value="all">All branches</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          <label>Mode of payment<select value={modeId} onChange={(e) => go({ mode: e.target.value })}><option value="">All modes</option>{paymentModes.map((m) => <option key={m.id} value={m.id}>{m.value}</option>)}</select></label>
        </div>
      </div>

      <div className="table-summary">
        {/* a branch or mode picked: the small "of" number is the whole period without it */}
        <Stat value={r.total} of={u?.total} format={inr} label="Collected" />
        <Stat value={r.count} of={u?.count} label={`Payments from ${r.students.toLocaleString('en-IN')}${u ? ` of ${u.students.toLocaleString('en-IN')}` : ''} student${r.students === 1 ? '' : 's'}`} />
        <Stat value={online} of={u?.online} format={inr} label={`Online (${r.total ? Math.round(online * 100 / r.total) : 0}%)`} />
        <Stat value={r.total - online} of={u ? u.total - u.online : undefined} format={inr} label={`Offline: cash and cheques (${r.total ? 100 - Math.round(online * 100 / r.total) : 0}%)`} />
      </div>

      {/* money out and what is left: with Expenses → See */}
      {r.expenses && (
        <div className="panel col-business">
          <div className="panel-header"><div><h2>Net profit</h2><span>Fees collected minus the expenses entered for {single ? 'this day' : 'this period'}{branches.length ? (branchId ? ' in this branch' : ' in every branch and head office') : ' in this branch'}{modeId ? ' (collection of this mode only; expenses of every mode)' : ''}. <a href={`/expenses?${new URLSearchParams(Object.entries({ from: r.from, to: r.to, branch: branchId || 'all' }).filter(([, v]) => v))}`}>See the expenses</a></span></div></div>
          <div className="table-summary">
            <div><strong className="text-green">{inr(r.total)}</strong><span>Collected</span></div>
            <div><strong className="text-red">{inr(r.expenses.total)}</strong><span>Expenses</span></div>
            <div><strong className={r.expenses.net < 0 ? 'text-red' : 'text-green'}>{r.expenses.net < 0 ? '−' : ''}{inr(Math.abs(r.expenses.net))}</strong><span>Net profit{r.total ? ` · ${Math.round((r.expenses.net * 100) / r.total)}% margin` : ''}</span></div>
          </div>
          {!single && <><div className="panel-header" style={{ marginTop: 8 }}><div><span>Collected against expenses per {r.by}.</span></div><ProfitLegend /></div>
            <ProfitBars series={r.series.map((s, i) => ({ key: s.key, collected: s.total, spent: r.expenses!.series[i] ?? 0 }))} height={220} /></>}
        </div>
      )}

      {/* the business of the period's admissions: what they agreed to pay, what came in, and where the rest stands */}
      <div className="panel col-business">
        <div className="panel-header"><div><h2>Business from admissions in this period</h2><span>Students who joined {single ? 'on this day' : 'in this period'}{branches.length ? '' : ' in this branch'}: their course fees (after discounts) and where that money stands today, whatever the mode of payment. Dead business = fees discontinued students will not pay.</span></div></div>
        <div className="table-summary">
          <div><strong>{inr(biz.fees)}</strong><span>Total business expected · {biz.students} admission{biz.students === 1 ? '' : 's'}</span></div>
          <div><strong className="text-green">{inr(biz.collected)}</strong><span>Business got (collected) · {pctOf(biz.collected)}</span></div>
          <div><strong className="text-blue">{inr(live.due)}</strong><span>Pending (active / completed) · {pctOf(live.due)}</span></div>
          <div><strong className="text-amber">{inr(bz('on_hold').due)}</strong><span>On hold · {bz('on_hold').students} student{bz('on_hold').students === 1 ? '' : 's'} · {pctOf(bz('on_hold').due)}</span></div>
          <div><strong className="text-red">{inr(bz('discontinued').due)}</strong><span>Dead business (discontinued) · {bz('discontinued').students} student{bz('discontinued').students === 1 ? '' : 's'} · {pctOf(bz('discontinued').due)}</span></div>
        </div>
      </div>

      {!single && (
        <div className="panel">
          <div className="panel-header">
            <div><h2>{show === 'total' ? 'Collection' : shown.label} per {r.by}</h2><span>{r.by === 'day' ? 'Each bar is one day.' : 'Each bar is one month.'} Point at a bar for the figure.{show !== 'total' ? ' Fees = what those students still owe today.' : ''}</span></div>
            <label className="col-show">Show<select value={show} onChange={(e) => setShow(e.target.value as Show)}>{SHOW.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></label>
            <div className="reg-seg" role="group" aria-label="Show as"><button type="button" className={view === 'chart' ? 'on' : ''} onClick={() => setView('chart')}>Chart</button><button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button></div>
          </div>
          {view === 'chart' ? <TimeBars series={points} by={r.by} money={shown.money} what={shown.label} /> : (
            <div className="table-scroll" style={{ maxHeight: 340 }}><table style={{ minWidth: 0 }}>
              <thead><tr><th>{r.by === 'day' ? 'Day' : 'Month'}</th><th style={{ textAlign: 'right' }}>Payments</th><th style={{ textAlign: 'right' }}>Collected</th><th style={{ textAlign: 'right' }}>Discontinued</th><th style={{ textAlign: 'right' }}>Fees lost</th><th style={{ textAlign: 'right' }}>On hold</th><th style={{ textAlign: 'right' }}>Fees waiting</th></tr></thead>
              <tbody>{r.series.map((s, i) => { const st = r.stops[i]; return <tr key={s.key}><td>{r.by === 'day' ? fmtLong(s.key) : fmtMonth(s.key)}</td><td style={{ textAlign: 'right' }}>{s.count}</td><td style={{ textAlign: 'right' }}>{inr(s.total)}</td><td style={{ textAlign: 'right' }}>{st?.discontinued ?? 0}</td><td style={{ textAlign: 'right' }} className={st?.discontinuedDue ? 'text-red' : ''}>{inr(st?.discontinuedDue ?? 0)}</td><td style={{ textAlign: 'right' }}>{st?.onHold ?? 0}</td><td style={{ textAlign: 'right' }} className={st?.onHoldDue ? 'text-amber' : ''}>{inr(st?.onHoldDue ?? 0)}</td></tr> })}</tbody>
            </table></div>
          )}
        </div>
      )}

      <div className={`col-grid${branches.length && !branchId ? ' three' : ''}`}>
        <div className="panel"><div className="panel-header"><div><h2>By mode of payment</h2><span>How the money came in.</span></div></div><RankBars items={r.byMode} total={r.total} /></div>
        <div className="panel"><div className="panel-header"><div><h2>By course</h2><span>The courses the fees were for.</span></div></div><RankBars items={r.byCourse} total={r.total} /></div>
        {branches.length > 0 && !branchId && <div className="panel"><div className="panel-header"><div><h2>By branch</h2><span>Each branch&apos;s share.</span></div></div><RankBars items={r.byBranch} total={r.total} /></div>}
      </div>

      <div className="panel table-panel">
        <div className="panel-header"><div><h2>Payments</h2><span>{`${r.count.toLocaleString('en-IN')} payment${r.count === 1 ? '' : 's'}, newest first.`}</span></div></div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Received</th><th>Receipt</th><th>Student</th><th>Course</th>{branches.length > 0 && <th>Branch</th>}<th>Mode</th><th>Received by</th><th style={{ textAlign: 'right' }}>Amount</th><th /></tr></thead>
            <tbody>
              {r.rows.map((x) => (
                <tr key={x.receiptNo}>
                  <td>{fmtTime(x.paidAt)}</td>
                  <td><strong className="id-text">{x.receiptNo}</strong><small>{x.paperSlip ? 'Paper slip' : paymentChannel(x.mode) === 'online' ? 'E-receipt' : 'Receipt'}</small></td>
                  <td><div><strong>{x.student}</strong><span style={{ display: 'block' }}>{x.phone} · {x.regNo}</span></div></td>
                  <td>{x.course}{x.department && x.department !== x.course && <small>{x.department}</small>}</td>
                  {branches.length > 0 && <td>{x.branch}</td>}
                  <td>{x.mode}{x.txnRef && <small>{x.txnRef}</small>}</td>
                  <td>{x.receivedBy ?? '—'}</td>
                  <td style={{ textAlign: 'right' }}><strong>{inr(x.amount)}</strong></td>
                  <td><div className="row-actions">{canReceipts && <a className="filter-button" href={`/receipts/${encodeURIComponent(x.receiptNo)}`} target="_blank" rel="noreferrer">{x.paperSlip ? 'Slip' : 'Receipt'}</a>}<a className="filter-button" href={`/fees/${x.registrationId}`}>Fees</a></div></td>
                </tr>
              ))}
              {!r.rows.length && <tr><td colSpan={branches.length ? 9 : 8} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>Nothing was collected in this period.</td></tr>}
            </tbody>
            {r.rows.length > 0 && <tfoot><tr><td colSpan={branches.length ? 7 : 6} style={{ textAlign: 'right', fontWeight: 700 }}>{r.count > r.rows.length ? 'Total of the period (every page)' : 'Total collected'}</td><td style={{ textAlign: 'right', fontWeight: 800 }}>{inr(r.total)}</td><td /></tr></tfoot>}
          </table>
        </div>
        <Pager page={r.page} pages={Math.max(1, Math.ceil(r.count / r.size))} total={r.count} shown={r.rows.length} loading={false} noun="payments"
          setPage={(p) => go({ page: p ? String(p + 1) : '' })} size={r.size} setSize={(n) => { storeSize(n); go({ size: String(n) }) }} />
      </div>
    </section>
  )
}

/** One figure per day or month (money, or a count of students): one series, so one colour and no legend; the tooltip gives the exact figure. */
function TimeBars({ series, by, money, what }: { series: { key: string; value: number; count: number | null }[]; by: 'day' | 'month'; money: boolean; what: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const fmt = (v: number) => (money ? inr(v) : `${v} student${v === 1 ? '' : 's'}`)
  // nothing at all (a quiet period, nobody stopped): say so rather than draw an empty scale
  if (!series.some((s) => s.value > 0)) return <p className="section-hint" style={{ margin: 0, padding: '28px 0', textAlign: 'center' }}>Nothing in this period ({what.toLowerCase()}: none).</p>
  // students are whole people: the scale goes to at least 4, in steps of whole numbers
  const max = Math.max(...series.map((s) => s.value), money ? 1 : 4)
  // a round top for the scale: 1, 2 or 5 times a power of ten
  const pow = 10 ** Math.floor(Math.log10(max)), top = !money && max <= 4 ? 4 : [1, 2, 5, 10].map((k) => k * pow).find((v) => v >= max)! // a few students: 0–4 in whole steps
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * top)
  const W = 960, H = 260, L = 56, B = 28, T = 10, plotW = W - L - 8, plotH = H - T - B
  const slot = plotW / series.length, bw = Math.max(2, Math.min(34, slot - 2))
  const labelEvery = Math.ceil(series.length / 12)
  const name = (k: string) => (by === 'day' ? fmtDay(k) : fmtMonth(k))
  const h = hover != null ? series[hover] : null
  return (
    <div className="col-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${what} per ${by}`} onMouseLeave={() => setHover(null)}>
        {ticks.map((v) => { const y = T + plotH - (v / top) * plotH; return <g key={v}><line x1={L} x2={W - 8} y1={y} y2={y} className="grid" /><text x={L - 8} y={y + 4} textAnchor="end" className="tick">{money ? short(v) : Math.round(v)}</text></g> })}
        {series.map((s, i) => {
          const x = L + i * slot + (slot - bw) / 2, bh = (s.value / top) * plotH, y = T + plotH - bh, rr = Math.min(4, bw / 2, bh)
          return (
            <g key={s.key}>
              {/* the whole column is the hit target, not only the bar */}
              <rect x={L + i * slot} y={T} width={slot} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0} aria-label={`${name(s.key)}: ${fmt(s.value)}${s.count != null ? `, ${s.count} payments` : ''}`} />
              {bh > 0 && <path d={`M${x},${T + plotH} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + bw - rr} Q${x + bw},${y} ${x + bw},${y + rr} V${T + plotH} Z`} className={`bar${hover === i ? ' on' : ''}`} pointerEvents="none" />}
              {i % labelEvery === 0 && <text x={L + i * slot + slot / 2} y={H - 8} textAnchor="middle" className="tick">{name(s.key)}</text>}
            </g>
          )
        })}
        <line x1={L} x2={W - 8} y1={T + plotH} y2={T + plotH} className="axis" />
      </svg>
      {h && <div className="col-tip" style={{ left: `${((L + hover! * slot + slot / 2) / W) * 100}%` }}><strong>{fmt(h.value)}</strong><span>{by === 'day' ? fmtLong(h.key) : fmtMonth(h.key)}{h.count != null ? ` · ${h.count} payment${h.count === 1 ? '' : 's'}` : ` · ${what}`}</span></div>}
    </div>
  )
}

/** A ranked list with bars: the name and the figure are text, the bar only shows the share. */
function RankBars({ items, total }: { items: { name: string; total: number; count: number }[]; total: number }) {
  const max = Math.max(...items.map((i) => i.total), 1)
  if (!items.length) return <p className="section-hint" style={{ margin: 0 }}>Nothing in this period.</p>
  return (
    <ul className="col-rank">
      {items.map((i) => (
        <li key={i.name} title={`${i.name}: ${inr(i.total)} from ${i.count} payment${i.count === 1 ? '' : 's'}`}>
          <div><span>{i.name}</span><strong>{inr(i.total)}</strong></div>
          <div className="track"><i style={{ width: `${Math.max(1.5, (i.total / max) * 100)}%` }} /></div>
          <small>{i.count} payment{i.count === 1 ? '' : 's'} · {total ? Math.round(i.total * 1000 / total) / 10 : 0}% of the collection</small>
        </li>
      ))}
    </ul>
  )
}
