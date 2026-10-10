'use client'
// Graphs of the admissions work over a period: the daily (or monthly) activity, the money, the funnel from lead to
// registration, where leads come from, what they ask for, and who did the work. The period lives in the address.
import { useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { DateInput } from '@/components/date-input'
import type { Graphs } from '@/modules/reports/graphs'

const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')
const short = (paise: number) => { const r = paise / 100; return r >= 1e7 ? `₹${+(r / 1e7).toFixed(1)}Cr` : r >= 1e5 ? `₹${+(r / 1e5).toFixed(1)}L` : r >= 1000 ? `₹${+(r / 1000).toFixed(1)}K` : `₹${r}` }
const day = (k: string) => new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const mon = (k: string) => new Date(`${k}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
const long = (k: string) => new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const pct = (a: number, b: number) => (b ? Math.round((a * 1000) / b) / 10 : 0)
const shiftDays = (k: string, n: number) => new Date(Date.parse(`${k}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)

const LINES = [
  { key: 'calls', label: 'Calls', color: '#3b82f6' },
  { key: 'leads', label: 'Leads', color: '#8b5cf6' },
  { key: 'visits', label: 'Visits', color: '#f59e0b' },
  { key: 'registrations', label: 'Registrations', color: '#10b981' },
] as const

export function GraphsPanel({ data: g, today, showBranches, scope }: { data: Graphs; today: string; showBranches: boolean; scope: string }) {
  const router = useRouter()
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
        <div><strong>{inr(g.totals.collected)}</strong><span>Collected</span></div>
      </div>

      <div className="panel">
        <div className="panel-header"><div><h2>Activity per {g.by}</h2><span>Four lines, one per kind of work. A rising line means more of that work; the gap between leads and registrations is the people still to convert.</span></div>
          <div className="chart-legend">{LINES.map((l) => <span key={l.key}><i style={{ background: l.color }} />{l.label}</span>)}</div></div>
        <Lines series={g.series} name={name} />
      </div>

      <div className="col-grid">
        <div className="panel">
          <div className="panel-header"><div><h2>Money collected per {g.by}</h2><span>Fee payments received. Total {inr(g.totals.collected)}.</span></div></div>
          <Bars items={g.series.map((s) => ({ key: s.key, label: name(s.key), value: s.collected }))} money />
        </div>
        <div className="panel">
          <div className="panel-header"><div><h2>From lead to registration</h2><span>The {g.funnel.leads} leads that came in this period, and how far each got by today. Each bar is a share of all the leads.</span></div></div>
          <Funnel f={g.funnel} />
        </div>
      </div>

      <div className="col-grid">
        <div className="panel">
          <div className="panel-header"><div><h2>Where leads come from</h2><span>Leads per source, and how many of them registered — the best source is the one that registers, not only the one that brings most.</span></div></div>
          <Rank items={g.sources} extraLabel="registered" />
        </div>
        <div className="panel">
          <div className="panel-header"><div><h2>Courses asked for</h2><span>The courses the new leads asked about, and how many registered.</span></div></div>
          <Rank items={g.courses} extraLabel="registered" />
        </div>
      </div>

      <div className="panel table-panel">
        <div className="panel-header"><div><h2>Who did the work</h2><span>Per staff member in this period: calls made (new and follow-up), visits of their leads, and registrations they entered. The bar shows each one against the busiest.</span></div></div>
        {g.staff.length ? (
          <div className="table-scroll"><table>
            <thead><tr><th>Staff</th><th>Calls</th><th>Visits</th><th>Registrations</th></tr></thead>
            <tbody>{g.staff.map((s) => <tr key={s.name}><td><strong>{s.name}</strong></td><td><Cell v={s.calls} max={Math.max(...g.staff.map((x) => x.calls), 1)} /></td><td><Cell v={s.visits} max={Math.max(...g.staff.map((x) => x.visits), 1)} /></td><td><Cell v={s.registrations} max={Math.max(...g.staff.map((x) => x.registrations), 1)} /></td></tr>)}</tbody>
          </table></div>
        ) : <p className="section-hint" style={{ margin: 0 }}>No work recorded in this period.</p>}
      </div>

      {showBranches && (
        <div className="panel table-panel">
          <div className="panel-header"><div><h2>Branches side by side</h2><span>Leads, registrations and money per branch in this period. Leads that turned into registrations are the conversion.</span></div></div>
          <div className="table-scroll"><table>
            <thead><tr><th>Branch</th><th>Leads</th><th>Registrations</th><th>Conversion</th><th>Collected</th></tr></thead>
            <tbody>{g.branches.map((b) => <tr key={b.name}><td><strong>{b.name}</strong></td><td><Cell v={b.leads} max={Math.max(...g.branches.map((x) => x.leads), 1)} /></td><td><Cell v={b.registrations} max={Math.max(...g.branches.map((x) => x.registrations), 1)} /></td><td>{pct(b.registrations, b.leads)}%</td><td>{inr(b.collected)}</td></tr>)}</tbody>
          </table></div>
        </div>
      )}
    </section>
  )
}

/** Several counts over time as lines; one tooltip lists them all for the column under the pointer. */
function Lines({ series, name }: { series: Graphs['series']; name: (k: string) => string }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...series.flatMap((s) => LINES.map((l) => s[l.key])))
  const pow = 10 ** Math.floor(Math.log10(max)), top = [1, 2, 5, 10].map((k) => k * pow).find((v) => v >= max)!
  const W = 960, H = 280, L = 44, B = 28, T = 12, pw = W - L - 12, ph = H - T - B
  const x = (i: number) => L + (series.length === 1 ? pw / 2 : (i * pw) / (series.length - 1))
  const y = (v: number) => T + ph - (v / top) * ph
  const every = Math.ceil(series.length / 12)
  const h = hover != null ? series[hover] : null
  return (
    <div className="col-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Activity over time" onMouseLeave={() => setHover(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => <g key={f}><line x1={L} x2={W - 12} y1={y(f * top)} y2={y(f * top)} className="grid" /><text x={L - 8} y={y(f * top) + 4} textAnchor="end" className="tick">{Math.round(f * top)}</text></g>)}
        {LINES.map((l) => <polyline key={l.key} fill="none" stroke={l.color} strokeWidth={2.2} strokeLinejoin="round" points={series.map((s, i) => `${x(i)},${y(s[l.key])}`).join(' ')} />)}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={T + ph} className="axis" />}
        {hover != null && LINES.map((l) => <circle key={l.key} cx={x(hover)} cy={y(series[hover][l.key])} r={4} fill={l.color} />)}
        {series.map((s, i) => (
          <g key={s.key}>
            <rect x={x(i) - pw / series.length / 2} y={T} width={Math.max(pw / series.length, 4)} height={ph} fill="transparent" onMouseEnter={() => setHover(i)} />
            {i % every === 0 && <text x={x(i)} y={H - 8} textAnchor="middle" className="tick">{name(s.key)}</text>}
          </g>
        ))}
        <line x1={L} x2={W - 12} y1={T + ph} y2={T + ph} className="axis" />
      </svg>
      {h && <div className="col-tip" style={{ left: `${(x(hover!) / W) * 100}%` }}><strong>{name(h.key)}</strong>{LINES.map((l) => <span key={l.key}>{l.label}: {h[l.key]}</span>)}</div>}
    </div>
  )
}

function Bars({ items, money }: { items: { key: string; label: string; value: number }[]; money?: boolean }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...items.map((i) => i.value))
  const W = 480, H = 220, L = 52, B = 26, T = 10, pw = W - L - 6, ph = H - T - B
  const slot = pw / items.length, bw = Math.max(2, Math.min(26, slot - 2))
  const every = Math.ceil(items.length / 6)
  const fmt = (v: number) => (money ? short(v) : String(v))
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
      {h && <div className="col-tip" style={{ left: `${((L + hover! * slot + slot / 2) / W) * 100}%` }}><strong>{money ? inr(h.value) : h.value}</strong><span>{h.label}</span></div>}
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

const Cell = ({ v, max }: { v: number; max: number }) => (
  <div className="gr-cell"><span>{v}</span><div className="track"><i style={{ width: `${Math.max(v ? 3 : 0, (v / max) * 100)}%` }} /></div></div>
)
