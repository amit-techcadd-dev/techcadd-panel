'use client'
// Graphs of the admissions work over a period: the daily (or monthly) activity, the money, the funnel from lead to
// registration, where leads come from, what they ask for, and who did the work. The period lives in the address.
import { useState } from 'react'
import { usePathname } from 'next/navigation'
import { DateInput } from '@/components/date-input'
import type { Graphs } from '@/modules/reports/graphs'
import { useNavRouter } from '@/components/nav-progress'
import { inr as signed, ProfitBars, ProfitLegend } from '@/components/profit-bars'
import { dateFormat } from '@/lib/date-format'

const fmtDM = dateFormat({ day: 'numeric', month: 'short' })
const fmtMYy = dateFormat({ month: 'short', year: '2-digit' })
const fmtDMY = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' })

const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')
const short = (paise: number) => { const r = paise / 100; return r >= 1e7 ? `₹${+(r / 1e7).toFixed(1)}Cr` : r >= 1e5 ? `₹${+(r / 1e5).toFixed(1)}L` : r >= 1000 ? `₹${+(r / 1000).toFixed(1)}K` : `₹${r}` }
const day = (k: string) => fmtDM(new Date(`${k}T00:00:00`))
const mon = (k: string) => fmtMYy(new Date(`${k}-01T00:00:00`))
const long = (k: string) => fmtDMY(new Date(`${k}T00:00:00`))
const pct = (a: number, b: number) => (b ? Math.round((a * 1000) / b) / 10 : 0)
const shiftDays = (k: string, n: number) => new Date(Date.parse(`${k}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)

const STUDENT: Record<string, string> = { active: 'Active', on_hold: 'On hold', discontinued: 'Discontinued', completed: 'Completed' }
const STATUS: Record<string, string> = { new: 'New', contacted: 'Contacted', follow_up: 'Follow-up', demo: 'Demo', joined: 'Joined', not_joined: 'Not joined', dead: 'Dead' }

const LINES = [
  { key: 'calls', label: 'Calls', color: '#3b82f6' },
  { key: 'leads', label: 'Leads', color: '#8b5cf6' },
  { key: 'visits', label: 'Visits', color: '#f59e0b' },
  { key: 'registrations', label: 'Registrations', color: '#10b981' },
  { key: 'completed', label: 'Completed', color: '#0ea5e9' },
  { key: 'discontinued', label: 'Discontinued', color: '#ef4444' },
] as const
/** What a money chart can show: the money collected, or the students who stopped and the fees they leave unpaid. */
const SHOW = [
  { key: 'collected', label: 'Money collected', money: true },
  { key: 'discontinued', label: 'Discontinued: students', money: false },
  { key: 'discontinuedDue', label: 'Discontinued: fees lost', money: true },
  { key: 'onHold', label: 'On hold: students', money: false },
  { key: 'onHoldDue', label: 'On hold: fees waiting', money: true },
] as const
type Show = (typeof SHOW)[number]['key']
const ShowPick = ({ value, onChange }: { value: Show; onChange: (v: Show) => void }) => (
  <label className="col-show">Show<select value={value} onChange={(e) => onChange(e.target.value as Show)}>{SHOW.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></label>
)
const HOLD_LINES = [
  { key: 'onHold', label: 'Put on hold', color: '#f59e0b' },
  { key: 'discontinued', label: 'Discontinued', color: '#ef4444' },
  { key: 'resumed', label: 'Resumed', color: '#10b981' },
] as const

export function GraphsPanel({ data: g, today, showBranches, scope }: { data: Graphs; today: string; showBranches: boolean; scope: string }) {
  // money only with Reports → "See money" (the server sends 0 otherwise): money charts are left out, money cells show "—"
  const rs = (paise: number) => (g.money ? inr(paise) : '—')
  const router = useNavRouter()
  const path = usePathname()
  const go = (from: string, to: string) => router.push(`${path}?${new URLSearchParams({ from, to })}`)
  const t = new Date(`${today}T00:00:00Z`)
  const monthStart = today.slice(0, 8) + '01'
  const fyStart = `${t.getUTCMonth() >= 3 ? t.getUTCFullYear() : t.getUTCFullYear() - 1}-04-01`
  const presets: [string, string, string][] = [
    ['Last 7 days', shiftDays(today, -6), today], ['Last 30 days', shiftDays(today, -29), today], ['This month', monthStart, today],
    ['Last 3 months', shiftDays(today, -89), today], ['This year (Apr–Mar)', fyStart, today],
  ]
  const active = presets.find(([, f, to]) => f === g.from && to === g.to)?.[0]
  const name = (k: string) => (g.by === 'day' ? day(k) : mon(k))
  // the two money charts: what each shows (collected, or discontinued / on hold students and their unpaid fees)
  const [showMonths, setShowMonths] = useState<Show>('collected')
  const [showPeriod, setShowPeriod] = useState<Show>('collected')
  const pick = (show: Show, collected: number, st: { onHold: number; onHoldDue: number; discontinued: number; discontinuedDue: number } | undefined) => (show === 'collected' ? collected : st?.[show] ?? 0)
  const label = (show: Show) => SHOW.find((x) => x.key === show)!

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Reports / Graphs</p>
          <h1>Graphs</h1>
          <p className="subheading">How the admissions work went from {long(g.from)} to {long(g.to)}{scope ? ` · ${scope}` : ''}. Every chart is worked out live from the records; point at a chart for the exact figures.</p>
        </div>
      </div>

      <div className="panel col-filters">
        <div className="col-presets" role="group" aria-label="Period">{presets.map(([label, f, to]) => <button key={label} type="button" className={active === label ? 'on' : ''} onClick={() => go(f, to)}>{label}</button>)}</div>
        <div className="col-controls">
          <label>From<DateInput type="date" value={g.from} max={today} onChange={(e) => e.target.value && go(e.target.value, e.target.value > g.to ? e.target.value : g.to)} /></label>
          <label>To<DateInput type="date" value={g.to} min={g.from} max={today} onChange={(e) => e.target.value && go(g.from, e.target.value)} /></label>
        </div>
      </div>

      <div className="table-summary">
        <div><strong>{g.totals.calls.toLocaleString('en-IN')}</strong><span>Calls</span></div>
        <div><strong>{g.totals.leads.toLocaleString('en-IN')}</strong><span>New leads</span></div>
        <div><strong>{g.totals.visits.toLocaleString('en-IN')}</strong><span>Visits</span></div>
        <div><strong>{g.totals.registrations.toLocaleString('en-IN')}</strong><span>Registrations</span></div>
        <div><strong className="text-blue">{g.totals.completed.toLocaleString('en-IN')}</strong><span>Courses completed</span></div>
        <div><strong className={g.totals.discontinued ? 'text-red' : ''}>{g.totals.discontinued.toLocaleString('en-IN')}</strong><span>Discontinued</span></div>
        <div><strong>{rs(g.totals.collected)}</strong><span>Collected</span></div>
        {g.money && g.profit && <div><strong className="text-red">{inr(g.profit.spent)}</strong><span>Expenses</span></div>}
        {g.money && g.profit && <div><strong className={g.profit.netProfit < 0 ? 'text-red' : 'text-green'}>{signed(g.profit.netProfit)}</strong><span>Net profit</span></div>}
      </div>

      <h2 className="gr-section">Over time</h2>
      <div className="panel">
        <div className="panel-header"><div><h2>Activity per {g.by}</h2><span>One line per kind of work, and the students who discontinued (red). A rising line means more of that work; the gap between leads and registrations is the people still to convert.</span></div>
          <div className="chart-legend">{LINES.map((l) => <span key={l.key}><i style={{ background: l.color }} />{l.label}</span>)}</div></div>
        <Lines series={g.series} lines={LINES} name={name} />
      </div>
      <div className="col-grid">
        <div className="panel">
          <div className="panel-header"><div><h2>Month by month — last 12 months</h2><span>Leads (purple) against registrations (green) each month, up to {mon(g.to.slice(0, 7))}.</span></div>
            <div className="chart-legend"><span><i style={{ background: '#8b5cf6' }} />Leads</span><span><i style={{ background: '#10b981' }} />Registrations</span></div></div>
          <PairBars items={g.months.map((m) => ({ label: mon(m.key), a: m.leads, b: m.registrations }))} />
        </div>
        {g.money && <div className="panel">
          <div className="panel-header"><div><h2>{showMonths === 'collected' ? 'Money' : label(showMonths).label} per month — last 12 months</h2><span>{showMonths === 'collected' ? 'Fee payments received each month.' : 'Students whose status changed that month; fees = what they still owe today.'}</span></div><ShowPick value={showMonths} onChange={setShowMonths} /></div>
          <Bars items={g.months.map((m, i) => ({ key: m.key, label: mon(m.key), value: pick(showMonths, m.collected, g.holds.months[i]) }))} money={label(showMonths).money} />
        </div>}
      </div>

      <h2 className="gr-section">Leads</h2>
      <div className="col-grid three">
        <div className="panel">
          <div className="panel-header"><div><h2>Where the leads stand</h2><span>The period&apos;s {g.funnel.leads} leads by their status today.</span></div></div>
          <Donut items={g.statuses.map((x) => ({ name: STATUS[x.name] ?? x.name, value: x.count }))} unit="leads" />
        </div>
        <div className="panel">
          <div className="panel-header"><div><h2>Lead sources</h2><span>Each source&apos;s share of the new leads.</span></div></div>
          <Donut items={g.sources.map((x) => ({ name: x.name, value: x.count }))} unit="leads" />
        </div>
        <div className="panel">
          <div className="panel-header"><div><h2>From lead to registration</h2><span>How far the period&apos;s leads got by today.</span></div></div>
          <Funnel f={g.funnel} />
        </div>
      </div>
      <div className="col-grid">
        <div className="panel">
          <div className="panel-header"><div><h2>Sources and how they convert</h2><span>Leads per source, and how many of them registered — the best source is the one that registers, not only the one that brings most.</span></div></div>
          <Rank items={g.sources} extraLabel="registered" />
        </div>
        <div className="panel">
          <div className="panel-header"><div><h2>Courses asked for</h2><span>The courses the new leads asked about, and how many registered.</span></div></div>
          <HBars items={g.courses.map((x) => ({ name: x.name, value: x.count, note: `${x.extra ?? 0} registered` }))} color="#8b5cf6" />
        </div>
      </div>

      <h2 className="gr-section">Registrations and courses</h2>
      <div className="col-grid">
        <div className="panel">
          <div className="panel-header"><div><h2>Registrations by course</h2><span>Students registered in the period per course, with the total course fees agreed.</span></div></div>
          <HBars items={g.regCourses.map((x) => ({ name: x.name, value: x.count, note: rs(x.fee) }))} color="#10b981" />
        </div>
        <div className="panel">
          <div className="panel-header"><div><h2>Registrations by department</h2><span>Each department&apos;s share of the registrations.</span></div></div>
          <Donut items={g.departments.map((x) => ({ name: x.name, value: x.count }))} unit="students" />
        </div>
      </div>

      {g.money && <h2 className="gr-section">Money</h2>}
      {g.money && <div className="col-grid">
        <div className="panel">
          <div className="panel-header"><div><h2>{showPeriod === 'collected' ? 'Money collected' : label(showPeriod).label} per {g.by}</h2><span>{showPeriod === 'collected' ? `Fee payments received. Total ${rs(g.totals.collected)}.` : 'Students whose status changed; fees = what they still owe today.'}</span></div><ShowPick value={showPeriod} onChange={setShowPeriod} /></div>
          <Bars items={g.series.map((s, i) => ({ key: s.key, label: name(s.key), value: pick(showPeriod, s.collected, g.holds.series[i]) }))} money={label(showPeriod).money} />
        </div>
        <div className="panel">
          <div className="panel-header"><div><h2>By mode of payment</h2><span>How the money came in: cash, UPI, card, bank transfer…</span></div></div>
          <Donut items={g.modes.map((x) => ({ name: x.name, value: x.total }))} money unit="" />
        </div>
      </div>}
      {g.money && g.profit && <>
        <div className="panel">
          <div className="panel-header"><div><h2>Collected against expenses per {g.by}</h2><span>Money in (green) and money out (red). Net profit in the period: <strong className={g.profit.netProfit < 0 ? 'text-red' : 'text-green'}>{signed(g.profit.netProfit)}</strong>. Point at a pair for its net profit.</span></div><ProfitLegend /></div>
          <ProfitBars series={g.series.map((s, i) => ({ key: s.key, collected: s.collected, spent: g.profit!.series[i] ?? 0 }))} />
        </div>
        <div className="panel">
          <div className="panel-header"><div><h2>Net profit per month — last 12 months</h2><span>Fees collected against expenses each month, up to {mon(g.to.slice(0, 7))}.</span></div><ProfitLegend /></div>
          <ProfitBars series={g.months.map((m, i) => ({ key: m.key, collected: m.collected, spent: g.profit!.months[i] ?? 0 }))} height={220} />
        </div>
      </>}

      <h2 className="gr-section">Hold and discontinued</h2>
      <div className="table-summary">
        <div><strong className="text-amber">{g.holds.totals.onHold}</strong><span>Put on hold</span></div>
        <div><strong className="text-red">{g.holds.totals.discontinued}</strong><span>Discontinued</span></div>
        <div><strong className="text-green">{g.holds.totals.resumed}</strong><span>Came back (resumed)</span></div>
        {g.money && <div><strong className="text-red">{rs(g.holds.money.discontinued.due)}</strong><span>Revenue lost (unpaid by discontinued)</span></div>}
        {g.money && <div><strong className="text-amber">{rs(g.holds.money.onHold.due)}</strong><span>Revenue waiting (unpaid by on hold)</span></div>}
      </div>
      <div className="panel">
        <div className="panel-header"><div><h2>On hold, discontinued and resumed per {g.by}</h2><span>Students whose status changed in the period. A student who came back after a hold or a break counts as resumed.</span></div>
          <div className="chart-legend">{HOLD_LINES.map((l) => <span key={l.key}><i style={{ background: l.color }} />{l.label}</span>)}</div></div>
        <Lines series={g.holds.series} lines={HOLD_LINES} name={name} />
      </div>
      <div className="col-grid three">
        <div className="panel">
          <div className="panel-header"><div><h2>The period&apos;s admissions today</h2><span>Students registered in the period, by where they stand now.</span></div></div>
          <Donut items={g.holds.intake.map((x) => ({ name: STUDENT[x.status], value: x.students }))} unit="students" />
        </div>
        {g.money && <div className="panel">
          <div className="panel-header"><div><h2>Money of those who stopped</h2><span>Course fees of the students discontinued or put on hold in the period: collected against unpaid.</span></div></div>
          <ul className="col-rank">
            {([['Discontinued', g.holds.totals.discontinued, g.holds.money.discontinued, 'lost', '#ef4444'], ['On hold', g.holds.totals.onHold, g.holds.money.onHold, 'waiting', '#f59e0b']] as const).map(([label, count, m, word, color]) => (
              <li key={label}>
                <div><span>{label} · {count} student{count === 1 ? '' : 's'}</span><strong style={{ color: m.due ? color : undefined }}>{rs(m.due)} {word}</strong></div>
                <div className="track"><i style={{ width: `${m.fees ? Math.max(1.5, (m.collected / m.fees) * 100) : 0}%`, background: '#10b981' }} /></div>
                <small>Course fees {rs(m.fees)} · collected {rs(m.collected)} ({pct(m.collected, m.fees)}%)</small>
              </li>
            ))}
          </ul>
        </div>}
        <div className="panel">
          <div className="panel-header"><div><h2>Discontinued by course</h2><span>Which courses students left in the period, with the fees left unpaid.</span></div></div>
          <HBars items={g.holds.courses.map((x) => ({ name: x.name, value: x.count, note: `${rs(x.due)} lost` }))} color="#ef4444" />
        </div>
      </div>
      <div className="col-grid">
        <div className="panel">
          <div className="panel-header"><div><h2>Month by month — last 12 months</h2><span>Put on hold (amber) against discontinued (red) each month, up to {mon(g.to.slice(0, 7))}.</span></div>
            <div className="chart-legend"><span><i style={{ background: '#f59e0b' }} />On hold</span><span><i style={{ background: '#ef4444' }} />Discontinued</span></div></div>
          <PairBars items={g.holds.months.map((m) => ({ label: mon(m.key), a: m.onHold, b: m.discontinued }))} names={['On hold', 'Discontinued']} colors={['#f59e0b', '#ef4444']} />
        </div>
        {g.money && <div className="panel">
          <div className="panel-header"><div><h2>Admissions by status — the money</h2><span>For the period&apos;s admissions: course fees, collected and still unpaid, by where they stand now.</span></div></div>
          <div className="table-scroll"><table>
            <thead><tr><th>Status</th><th>Students</th><th>Fees</th><th>Collected</th><th>Unpaid</th></tr></thead>
            <tbody>{g.holds.intake.map((x) => <tr key={x.status}><td><strong>{STUDENT[x.status]}</strong></td><td>{x.students}</td><td>{rs(x.fees)}</td><td>{rs(x.collected)}</td><td className={x.due && x.status === 'discontinued' ? 'text-red' : x.due && x.status === 'on_hold' ? 'text-amber' : ''}>{rs(x.due)}</td></tr>)}</tbody>
          </table></div>
        </div>}
      </div>
      {showBranches && (
        <div className="panel table-panel">
          <div className="panel-header"><div><h2>Hold and discontinued per branch</h2><span>Students put on hold or discontinued in the period, and the fees the discontinued ones left unpaid.</span></div></div>
          <div className="table-scroll"><table>
            <thead><tr><th>Branch</th><th>On hold</th><th>Discontinued</th><th>Revenue lost</th></tr></thead>
            <tbody>{g.holds.branches.map((b) => <tr key={b.name}><td><strong>{b.name}</strong></td><td><Cell v={b.onHold} max={Math.max(...g.holds.branches.map((x) => x.onHold), 1)} /></td><td><Cell v={b.discontinued} max={Math.max(...g.holds.branches.map((x) => x.discontinued), 1)} /></td><td className={b.lost ? 'text-red' : ''}>{rs(b.lost)}</td></tr>)}</tbody>
          </table></div>
        </div>
      )}
      <div className="panel table-panel">
        <div className="panel-header"><div><h2>Latest put on hold or discontinued</h2><span>The last {g.holds.recent.length} in the period, with the reason written and their fees. &quot;Since resumed&quot;: they are no longer in that status.</span></div></div>
        <div className="table-scroll"><table>
          <thead><tr><th>Student</th><th>Course</th>{showBranches && <th>Branch</th>}<th>What</th><th>When</th><th>Reason</th><th>Fees</th><th>Collected</th><th>Unpaid</th></tr></thead>
          <tbody>{g.holds.recent.map((r) => (
            <tr key={r.regNo + r.at}>
              <td><strong>{r.name}</strong><small>{r.regNo}</small></td><td>{r.course}</td>{showBranches && <td>{r.branch}</td>}
              <td><span className={`status-badge status-${r.status === 'discontinued' ? 'red' : 'amber'}`}><span className="status-dot" />{STUDENT[r.status]}</span>{!r.stillSo && <small className="text-green">Since resumed</small>}</td>
              <td>{long(r.at.slice(0, 10))}</td><td style={{ maxWidth: 280 }}>{r.note || '—'}</td><td>{rs(r.fees)}</td><td>{rs(r.collected)}</td><td className={r.due ? (r.status === 'discontinued' ? 'text-red' : 'text-amber') : ''}>{rs(r.due)}</td>
            </tr>))}
            {!g.holds.recent.length && <tr><td colSpan={showBranches ? 9 : 8} style={{ textAlign: 'center', padding: 24, color: '#8b98aa' }}>Nobody was put on hold or discontinued in this period.</td></tr>}</tbody>
        </table></div>
      </div>

      {showBranches && (<>
        <h2 className="gr-section">Branches</h2>
        <div className="col-grid three">
          <div className="panel">
            <div className="panel-header"><div><h2>Share of leads</h2><span>Each branch&apos;s part of all the leads.</span></div></div>
            <Donut items={g.branches.map((b) => ({ name: b.name, value: b.leads }))} unit="leads" />
          </div>
          <div className="panel">
            <div className="panel-header"><div><h2>Registrations per branch</h2><span>Students registered in the period.</span></div></div>
            <HBars items={g.branches.map((b) => ({ name: b.name, value: b.registrations, note: `${pct(b.registrations, b.leads)}% of leads` }))} color="#10b981" />
          </div>
          <div className="panel">
            <div className="panel-header"><div><h2>Collection per branch</h2><span>Fee payments received in the period.</span></div></div>
            <HBars items={g.branches.map((b) => ({ name: b.name, value: b.collected }))} money color="#059669" />
          </div>
        </div>
        <div className="panel table-panel">
          <div className="panel-header"><div><h2>Branches side by side</h2><span>Leads, registrations and money per branch in this period. Conversion = registrations ÷ leads.</span></div></div>
          <div className="table-scroll"><table>
            <thead><tr><th>Branch</th><th>Leads</th><th>Registrations</th><th>Conversion</th><th>Collected</th>{g.money && g.profit && <><th>Expenses</th><th>Net profit</th></>}</tr></thead>
            <tbody>{g.branches.map((b, i) => <tr key={b.name}><td><strong>{b.name}</strong></td><td><Cell v={b.leads} max={Math.max(...g.branches.map((x) => x.leads), 1)} /></td><td><Cell v={b.registrations} max={Math.max(...g.branches.map((x) => x.registrations), 1)} /></td><td>{pct(b.registrations, b.leads)}%</td><td>{rs(b.collected)}</td>
              {g.money && g.profit && <><td>{inr(g.profit.branches[i] ?? 0)}</td><td className={b.collected - (g.profit.branches[i] ?? 0) < 0 ? 'text-red' : 'text-green'}>{signed(b.collected - (g.profit.branches[i] ?? 0))}</td></>}</tr>)}
              {g.money && g.profit && g.profit.headOffice > 0 && <tr><td><strong>Head office</strong><small>its own expenses</small></td><td /><td /><td /><td>—</td><td>{inr(g.profit.headOffice)}</td><td className="text-red">{signed(-g.profit.headOffice)}</td></tr>}</tbody>
          </table></div>
        </div>
      </>)}

      <h2 className="gr-section">Counsellors and staff</h2>
      {g.staff.length ? (<>
        <div className="col-grid">
          <div className="panel">
            <div className="panel-header"><div><h2>Calls per counsellor</h2><span>New and follow-up calls each person made in the period.</span></div></div>
            <HBars items={g.staff.map((s) => ({ name: s.name, value: s.calls }))} color="#3b82f6" />
          </div>
          <div className="panel">
            <div className="panel-header"><div><h2>Registrations per counsellor</h2><span>Registrations each person entered, and the visits of their leads.</span></div></div>
            <HBars items={[...g.staff].sort((a, b) => b.registrations - a.registrations).map((s) => ({ name: s.name, value: s.registrations, note: `${s.visits} visits` }))} color="#10b981" />
          </div>
        </div>
        <div className="panel table-panel">
          <div className="panel-header"><div><h2>Who did the work</h2><span>All three figures per person; the bar shows each one against the busiest.</span></div></div>
          <div className="table-scroll"><table>
            <thead><tr><th>Staff</th><th>Calls</th><th>Visits</th><th>Registrations</th></tr></thead>
            <tbody>{g.staff.map((s) => <tr key={s.name}><td><strong>{s.name}</strong></td><td><Cell v={s.calls} max={Math.max(...g.staff.map((x) => x.calls), 1)} /></td><td><Cell v={s.visits} max={Math.max(...g.staff.map((x) => x.visits), 1)} /></td><td><Cell v={s.registrations} max={Math.max(...g.staff.map((x) => x.registrations), 1)} /></td></tr>)}</tbody>
          </table></div>
        </div>
      </>) : <div className="panel"><p className="section-hint" style={{ margin: 0 }}>No work recorded in this period.</p></div>}
    </section>
  )
}

/** Several counts over time as lines; one tooltip lists them all for the column under the pointer. */
export type Line = { readonly key: string; readonly label: string; readonly color: string }
export function Lines<S extends { key: string }>({ series, lines, name }: { series: S[]; lines: readonly Line[]; name: (k: string) => string }) {
  const [hover, setHover] = useState<number | null>(null)
  const v = (s: S, k: string) => Number((s as unknown as Record<string, unknown>)[k] ?? 0)
  const max = Math.max(4, ...series.flatMap((s) => lines.map((l) => v(s, l.key))))
  const pow = 10 ** Math.floor(Math.log10(max)), top = max <= 4 ? 4 : [1, 2, 5, 10].map((k) => k * pow).find((v) => v >= max)! // small counts: 0–4 in whole steps
  const W = 960, H = 280, L = 44, B = 28, T = 12, pw = W - L - 12, ph = H - T - B
  const x = (i: number) => L + (series.length === 1 ? pw / 2 : (i * pw) / (series.length - 1))
  const y = (v: number) => T + ph - (v / top) * ph
  const every = Math.ceil(series.length / 12)
  const h = hover != null ? series[hover] : null
  return (
    <div className="col-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Activity over time" onMouseLeave={() => setHover(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => <g key={f}><line x1={L} x2={W - 12} y1={y(f * top)} y2={y(f * top)} className="grid" /><text x={L - 8} y={y(f * top) + 4} textAnchor="end" className="tick">{Math.round(f * top)}</text></g>)}
        {lines.map((l) => <polyline key={l.key} fill="none" stroke={l.color} strokeWidth={2.2} strokeLinejoin="round" points={series.map((s, i) => `${x(i)},${y(v(s, l.key))}`).join(' ')} />)}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={T + ph} className="axis" />}
        {hover != null && lines.map((l) => <circle key={l.key} cx={x(hover)} cy={y(v(series[hover], l.key))} r={4} fill={l.color} />)}
        {series.map((s, i) => (
          <g key={s.key}>
            <rect x={x(i) - pw / series.length / 2} y={T} width={Math.max(pw / series.length, 4)} height={ph} fill="transparent" onMouseEnter={() => setHover(i)} />
            {i % every === 0 && <text x={x(i)} y={H - 8} textAnchor="middle" className="tick">{name(s.key)}</text>}
          </g>
        ))}
        <line x1={L} x2={W - 12} y1={T + ph} y2={T + ph} className="axis" />
      </svg>
      {h && <div className="col-tip" style={{ left: `${(x(hover!) / W) * 100}%` }}><strong>{name(h.key)}</strong>{lines.map((l) => <span key={l.key}>{l.label}: {v(h, l.key)}</span>)}</div>}
    </div>
  )
}

function Bars({ items, money }: { items: { key: string; label: string; value: number }[]; money?: boolean }) {
  const [hover, setHover] = useState<number | null>(null)
  if (!items.some((i) => i.value > 0)) return <p className="section-hint" style={{ margin: 0, padding: '28px 0', textAlign: 'center' }}>Nothing in this period.</p>
  const max = Math.max(money ? 1 : 4, ...items.map((i) => i.value))
  const W = 480, H = 220, L = 52, B = 26, T = 10, pw = W - L - 6, ph = H - T - B
  const slot = pw / items.length, bw = Math.max(2, Math.min(26, slot - 2))
  const every = Math.ceil(items.length / 6)
  const fmt = (v: number) => (money ? short(v) : String(Math.round(v)))
  const h = hover != null ? items[hover] : null
  return (
    <div className="col-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Bars" onMouseLeave={() => setHover(null)}>
        {[0, 0.5, 1].map((f) => <g key={f}><line x1={L} x2={W - 6} y1={T + ph - f * ph} y2={T + ph - f * ph} className="grid" /><text x={L - 6} y={T + ph - f * ph + 4} textAnchor="end" className="tick">{fmt(f * max)}</text></g>)}
        {items.map((it, i) => { const bh = (it.value / max) * ph; return (
          <g key={it.key}>
            <rect x={L + i * slot} y={T} width={slot} height={ph} fill="transparent" onMouseEnter={() => setHover(i)} />
            {bh > 0 && <rect x={L + i * slot + (slot - bw) / 2} y={T + ph - bh} width={bw} height={bh} rx={Math.min(3, bw / 2)} className={`bar${hover === i ? ' on' : ''}`} pointerEvents="none" />}
            {i % every === 0 && <text x={L + i * slot + slot / 2} y={H - 8} textAnchor="middle" className="tick">{it.label}</text>}
          </g>) })}
        <line x1={L} x2={W - 6} y1={T + ph} y2={T + ph} className="axis" />
      </svg>
      {h && <div className="col-tip" style={{ left: `${((L + hover! * slot + slot / 2) / W) * 100}%` }}><strong>{money ? inr(h.value) : `${h.value} student${h.value === 1 ? '' : 's'}`}</strong><span>{h.label}</span></div>}
    </div>
  )
}

function Funnel({ f }: { f: Graphs['funnel'] }) {
  const steps = [
    { label: 'Leads came in', n: f.leads, note: 'every lead added in the period' },
    { label: 'Visited the branch', n: f.visited, note: `${pct(f.visited, f.leads)}% of the leads` },
    { label: 'Took a demo', n: f.demo, note: `${pct(f.demo, f.leads)}% of the leads` },
    { label: 'Registered', n: f.registered, note: `${pct(f.registered, f.leads)}% of the leads — the conversion` },
    { label: 'Dead (dropped)', n: f.dead, note: `${pct(f.dead, f.leads)}% of the leads` },
  ]
  return (
    <ul className="col-rank">
      {steps.map((s, i) => (
        <li key={s.label}>
          <div><span>{s.label}</span><strong>{s.n.toLocaleString('en-IN')}</strong></div>
          <div className="track"><i style={{ width: `${Math.max(1.5, f.leads ? (s.n / f.leads) * 100 : 0)}%`, background: i === 4 ? '#ef4444' : i === 3 ? '#10b981' : undefined }} /></div>
          <small>{s.note}</small>
        </li>
      ))}
    </ul>
  )
}

function Rank({ items, extraLabel }: { items: { name: string; count: number; extra?: number }[]; extraLabel: string }) {
  if (!items.length) return <p className="section-hint" style={{ margin: 0 }}>Nothing in this period.</p>
  const max = Math.max(1, ...items.map((i) => i.count))
  return (
    <ul className="col-rank">
      {items.map((i) => (
        <li key={i.name}>
          <div><span>{i.name}</span><strong>{i.count}</strong></div>
          <div className="track"><i style={{ width: `${Math.max(1.5, (i.count / max) * 100)}%` }} /></div>
          <small>{i.extra ?? 0} {extraLabel} · {pct(i.extra ?? 0, i.count)}% conversion</small>
        </li>
      ))}
    </ul>
  )
}

const PALETTE = ['#6366f1', '#10b981', '#f59e0b', '#3b82f6', '#ef4444', '#8b5cf6', '#14b8a6', '#f97316', '#ec4899', '#64748b']

/** A circle (donut) chart: each slice is a share; the legend gives every name, figure and percentage. */
export function Donut({ items, unit, money }: { items: { name: string; value: number; color?: string }[]; unit: string; money?: boolean }) {
  const [hover, setHover] = useState<number | null>(null)
  const list = items.filter((i) => i.value > 0)
  const total = list.reduce((n, i) => n + i.value, 0)
  if (!total) return <p className="section-hint" style={{ margin: 0 }}>Nothing in this period.</p>
  // the top 7 slices, the rest as "Other"
  const shown: { name: string; value: number; color?: string }[] = list.length > 8 ? [...list.slice(0, 7), { name: 'Other', value: list.slice(7).reduce((n, i) => n + i.value, 0) }] : list
  const fmt = (v: number) => (money ? inr(v) : v.toLocaleString('en-IN'))
  const R = 70, C = 2 * Math.PI * R
  let acc = 0
  const h = hover != null ? shown[hover] : null
  return (
    <div className="gr-donut">
      <svg viewBox="0 0 180 180" role="img" aria-label="Share chart" onMouseLeave={() => setHover(null)}>
        {shown.map((s, i) => {
          const len = (s.value / total) * C, off = acc
          acc += len
          return <circle key={s.name} cx={90} cy={90} r={R} fill="none" stroke={s.color ?? PALETTE[i % PALETTE.length]} strokeWidth={hover === i ? 30 : 24}
            strokeDasharray={`${Math.max(len - 1.5, 0.5)} ${C}`} strokeDashoffset={-off} transform="rotate(-90 90 90)" onMouseEnter={() => setHover(i)} style={{ cursor: 'pointer', transition: 'stroke-width .15s' }} />
        })}
        <text x={90} y={86} textAnchor="middle" className="gr-donut-big">{h ? `${Math.round((h.value * 100) / total)}%` : money ? short(total) : total.toLocaleString('en-IN')}</text>
        <text x={90} y={106} textAnchor="middle" className="gr-donut-small">{h ? h.name.slice(0, 18) : unit || 'total'}</text>
      </svg>
      <ul className="gr-legend">
        {shown.map((s, i) => (
          <li key={s.name} className={hover === i ? 'on' : ''} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <i style={{ background: s.color ?? PALETTE[i % PALETTE.length] }} /><span>{s.name}</span><b>{fmt(s.value)}</b><small>{Math.round((s.value * 1000) / total) / 10}%</small>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A ranked bar chart lying on its side, so long names stay readable. */
export function HBars({ items, color, money }: { items: { name: string; value: number; note?: string }[]; color: string; money?: boolean }) {
  const list = items.filter((i) => i.value > 0)
  if (!list.length) return <p className="section-hint" style={{ margin: 0 }}>Nothing in this period.</p>
  const max = Math.max(...list.map((i) => i.value))
  return (
    <ul className="gr-hbars">
      {list.slice(0, 12).map((i) => (
        <li key={i.name} title={`${i.name}: ${money ? inr(i.value) : i.value}${i.note ? ` · ${i.note}` : ''}`}>
          <span className="name">{i.name}</span>
          <span className="bar"><i style={{ width: `${Math.max(2, (i.value / max) * 100)}%`, background: color }} /></span>
          <b>{money ? short(i.value) : i.value.toLocaleString('en-IN')}</b>
          {i.note && <small>{i.note}</small>}
        </li>
      ))}
    </ul>
  )
}

/** Two bars per month side by side (leads and registrations). */
function PairBars({ items, names = ['Leads', 'Registrations'], colors = ['#8b5cf6', '#10b981'] }: { items: { label: string; a: number; b: number }[]; names?: [string, string]; colors?: [string, string] }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...items.flatMap((i) => [i.a, i.b]))
  const W = 480, H = 220, L = 36, B = 26, T = 10, pw = W - L - 6, ph = H - T - B
  const slot = pw / items.length, bw = Math.max(2, Math.min(14, slot / 2 - 2))
  const h = hover != null ? items[hover] : null
  return (
    <div className="col-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${names[0]} and ${names[1]} per month`} onMouseLeave={() => setHover(null)}>
        {[0, 0.5, 1].map((f) => <g key={f}><line x1={L} x2={W - 6} y1={T + ph - f * ph} y2={T + ph - f * ph} className="grid" /><text x={L - 6} y={T + ph - f * ph + 4} textAnchor="end" className="tick">{Math.round(f * max)}</text></g>)}
        {items.map((it, i) => {
          const cx = L + i * slot + slot / 2, ha = (it.a / max) * ph, hb = (it.b / max) * ph
          return (
            <g key={it.label}>
              <rect x={L + i * slot} y={T} width={slot} height={ph} fill="transparent" onMouseEnter={() => setHover(i)} />
              {ha > 0 && <rect x={cx - bw - 1} y={T + ph - ha} width={bw} height={ha} rx={2} fill={colors[0]} opacity={hover == null || hover === i ? 1 : 0.45} pointerEvents="none" />}
              {hb > 0 && <rect x={cx + 1} y={T + ph - hb} width={bw} height={hb} rx={2} fill={colors[1]} opacity={hover == null || hover === i ? 1 : 0.45} pointerEvents="none" />}
              <text x={cx} y={H - 8} textAnchor="middle" className="tick">{it.label}</text>
            </g>
          )
        })}
        <line x1={L} x2={W - 6} y1={T + ph} y2={T + ph} className="axis" />
      </svg>
      {h && <div className="col-tip" style={{ left: `${((L + hover! * slot + slot / 2) / W) * 100}%` }}><strong>{h.label}</strong><span>{names[0]}: {h.a}</span><span>{names[1]}: {h.b}{names[0] === 'Leads' ? ` (${pct(h.b, h.a)}%)` : ''}</span></div>}
    </div>
  )
}

export const Cell = ({ v, max }: { v: number; max: number }) => (
  <div className="gr-cell"><span>{v}</span><div className="track"><i style={{ width: `${Math.max(v ? 3 : 0, (v / max) * 100)}%` }} /></div></div>
)
