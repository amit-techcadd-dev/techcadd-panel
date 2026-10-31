'use client'
// Compare: the comparison charts this person built, on one screen. "Add chart" opens the builder: what to compare
// (collection, expenses, net profit, registrations…), how (periods against each other, branches side by side, expense
// categories), day or month, line or bars, running total; a live preview; saved for this person only.
import { useEffect, useRef, useState, useTransition } from 'react'
import { ArrowDown, ArrowUp, BarChart3, Copy, LineChart, Pencil, Plus, Trash2, X } from 'lucide-react'
import { deleteCompareChartAction, orderCompareChartsAction, previewCompareAction, saveCompareChartAction } from '@/app/compare-actions'
import { DateInput } from '@/components/date-input'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import { COLORS, METRICS, RELATIVE, STARTERS, type CompareSpec, type Metric, type Period, type Relative } from '@/lib/panel/compare-spec'
import type { CompareData } from '@/modules/reports/compare'

type Chart = { id: string; spec: CompareSpec; data: CompareData | null; error: string | null }
type Opt = { id: string; name: string }

const money = (paise: number) => (paise < 0 ? '−' : '') + '₹' + Math.round(Math.abs(paise) / 100).toLocaleString('en-IN')
const short = (paise: number) => { const r = Math.abs(paise) / 100, s = paise < 0 ? '−' : ''; return r >= 1e7 ? `${s}₹${+(r / 1e7).toFixed(1)}Cr` : r >= 1e5 ? `${s}₹${+(r / 1e5).toFixed(1)}L` : r >= 1000 ? `${s}₹${+(r / 1000).toFixed(1)}K` : `${s}₹${Math.round(r)}` }
const fmt = (v: number, isMoney: boolean) => (isMoney ? money(v) : v.toLocaleString('en-IN'))
const change = (v: number, base: number) => (base ? Math.round(((v - base) * 1000) / Math.abs(base)) / 10 : null)

export function ComparePanel({ charts, metrics, isSuper, branches, canExpense }: { charts: Chart[]; metrics: Metric[]; isSuper: boolean; branches: Opt[]; canExpense: boolean }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [editing, setEditing] = useState<{ id: string | null; spec: CompareSpec } | null>(null)
  const [, start] = useTransition()
  const starters = STARTERS.filter((s) => metrics.includes(s.spec.metric) && (s.needs !== 'super' || isSuper) && (s.spec.mode !== 'categories' || canExpense))
  const blank: CompareSpec = { ...(starters[0]?.spec ?? { title: '', metric: metrics[0], mode: 'periods', chart: 'line', by: 'day', cumulative: true, periods: [{ rel: 'this_month' }, { rel: 'last_month' }], range: { rel: 'last_6_months' }, branches: [] }), title: '' }
  const move = (i: number, d: -1 | 1) => start(async () => {
    const ids = charts.map((c) => c.id); const t = i + d
    if (t < 0 || t >= ids.length) return
    ;[ids[i], ids[t]] = [ids[t], ids[i]]
    const r = await orderCompareChartsAction(ids)
    if (!r.ok) notify(r.error); else router.refresh()
  })

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Reports / Compare</p>
          <h1>Compare</h1>
          <p className="subheading">Your own comparison charts on one screen: this month against last month, this year against last year, branch against branch, category against category. Each one is worked out live; only you see your charts.</p>
        </div>
        {metrics.length > 0 && <button type="button" className="button primary" onClick={() => setEditing({ id: null, spec: blank })}><Plus size={16} /> Add chart</button>}
      </div>

      {!charts.length && (
        <div className="panel">
          <div className="panel-header"><div><h2>Start with a ready-made chart</h2><span>Pick one and change anything before saving it, or build your own with “Add chart”.</span></div></div>
          <div className="cmp-starters">{starters.map((s) => <button key={s.label} type="button" className="filter-button" onClick={() => setEditing({ id: null, spec: s.spec })}><Plus size={14} /> {s.label}</button>)}</div>
        </div>
      )}

      <div className="cmp-grid">
        {charts.map((c, i) => (
          <div className="panel cmp-card" key={c.id}>
            <div className="panel-header">
              <div><h2>{c.spec.title}</h2><span>{describe(c.spec)}{c.data?.note ? ` · ${c.data.note}` : ''}</span></div>
              <div className="row-actions">
                <button type="button" className="filter-button icon-only" title="Move up" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={14} /></button>
                <button type="button" className="filter-button icon-only" title="Move down" aria-label="Move down" disabled={i === charts.length - 1} onClick={() => move(i, 1)}><ArrowDown size={14} /></button>
                <button type="button" className="filter-button icon-only" title="Edit" aria-label={`Edit ${c.spec.title}`} onClick={() => setEditing({ id: c.id, spec: c.spec })}><Pencil size={14} /></button>
                <button type="button" className="filter-button icon-only" title="Make a copy to change" aria-label={`Copy ${c.spec.title}`} onClick={() => setEditing({ id: null, spec: { ...c.spec, title: `${c.spec.title} (copy)` } })}><Copy size={14} /></button>
                <button type="button" className="filter-button icon-only" title="Remove" aria-label={`Remove ${c.spec.title}`} onClick={() => start(async () => { const r = await deleteCompareChartAction(c.id); notify(r.ok ? 'Chart removed' : r.error); router.refresh() })}><Trash2 size={14} /></button>
              </div>
            </div>
            {c.data ? <CompareView data={c.data} spec={c.spec} /> : <p className="section-hint text-red">{c.error}</p>}
          </div>
        ))}
      </div>

      {editing && <Builder initial={editing.spec} id={editing.id} metrics={metrics} isSuper={isSuper} branches={branches} canExpense={canExpense}
        onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notify(m); router.refresh() }} />}
    </section>
  )
}

const periodName = (p: Period) => ('rel' in p ? RELATIVE[p.rel] : `${p.from} to ${p.to}`)
function describe(s: CompareSpec) {
  const what = METRICS[s.metric].label
  const how = s.mode === 'periods' ? s.periods.map(periodName).join(' vs ') : s.mode === 'branches' ? `branch by branch, ${periodName(s.range).toLowerCase()}` : `by category, ${periodName(s.range).toLowerCase()}`
  return `${what} · ${how} · ${s.by === 'day' ? 'day by day' : 'month by month'}${s.cumulative ? ', running total' : ''}`
}

/** The chart, its legend and the totals with the change against the first line. */
function CompareView({ data, spec }: { data: CompareData; spec: CompareSpec }) {
  const base = data.series[0]?.total ?? 0
  if (!data.series.length) return <p className="section-hint" style={{ padding: '24px 0', textAlign: 'center' }}>Nothing to compare in this period.</p>
  // totals: with a running total the last point is the total; otherwise the sum
  const total = (s: CompareData['series'][number]) => (spec.cumulative ? s.values[s.values.length - 1] ?? 0 : s.total)
  return (
    <>
      <MultiChart data={data} kind={spec.chart} />
      <div className="table-scroll"><table style={{ minWidth: 0 }}>
        <thead><tr><th /><th style={{ textAlign: 'right' }}>Total</th>{data.series.length > 1 && <th style={{ textAlign: 'right' }}>vs {data.series[0].name}</th>}</tr></thead>
        <tbody>{data.series.map((s, i) => { const c = i ? change(total(s), total(data.series[0])) : null; return (
          <tr key={s.name}><td><span className="cmp-dot" style={{ background: COLORS[i % COLORS.length] }} />{s.name}</td><td style={{ textAlign: 'right' }}><strong>{fmt(total(s), data.money)}</strong></td>
            {data.series.length > 1 && <td style={{ textAlign: 'right' }} className={c == null ? '' : c >= 0 ? 'text-green' : 'text-red'}>{i === 0 ? '—' : c == null ? 'new' : `${c > 0 ? '+' : ''}${c}% (${fmt(total(s) - total(data.series[0]), data.money)})`}</td>}</tr>
        ) })}</tbody>
      </table></div>
      {base === 0 && data.series.every((s) => s.total === 0) && <p className="section-hint">Nothing recorded in these periods yet.</p>}
    </>
  )
}

function MultiChart({ data, kind }: { data: CompareData; kind: 'line' | 'bar' }) {
  const [hover, setHover] = useState<number | null>(null)
  const n = data.labels.length
  const all = data.series.flatMap((s) => s.values)
  const hi = Math.max(0, ...all), lo = Math.min(0, ...all)
  const nice = (v: number) => { if (v <= 0) return data.money ? 100 : 4; const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 5, 10].map((k) => k * p).find((x) => x >= v)! }
  const top = nice(hi), bottom = lo < 0 ? -nice(-lo) : 0
  const W = 960, H = 280, L = 64, B = 30, T = 12, pw = W - L - 12, ph = H - T - B
  const y = (v: number) => T + ph - ((v - bottom) / (top - bottom)) * ph
  const slot = pw / Math.max(n, 1)
  const x = (i: number) => L + slot * i + slot / 2
  const every = Math.ceil(n / 12)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => bottom + f * (top - bottom))
  const k = data.series.length, bw = Math.max(1.5, Math.min(18, (slot - 4) / k))
  return (
    <div className="col-chart">
      <div className="chart-legend" style={{ marginBottom: 6 }}>{data.series.map((s, i) => <span key={s.name}><i style={{ background: COLORS[i % COLORS.length] }} />{s.name}</span>)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Comparison chart" onMouseLeave={() => setHover(null)}>
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - 12} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 8} y={y(v) + 4} textAnchor="end" className="tick">{data.money ? short(v) : Math.round(v).toLocaleString('en-IN')}</text></g>)}
        {bottom < 0 && <line x1={L} x2={W - 12} y1={y(0)} y2={y(0)} className="axis" />}
        {kind === 'bar'
          ? data.series.map((s, si) => s.values.map((v, i) => { const x0 = x(i) - (bw * k) / 2 + si * bw, y0 = Math.min(y(v), y(0)), h = Math.abs(y(v) - y(0)); return h > 0 ? <rect key={`${si}-${i}`} x={x0} y={y0} width={Math.max(1, bw - 1)} height={h} rx={Math.min(2, bw / 3)} fill={COLORS[si % COLORS.length]} opacity={hover === null || hover === i ? 1 : 0.55} pointerEvents="none" /> : null }))
          : data.series.map((s, si) => <polyline key={s.name} fill="none" stroke={COLORS[si % COLORS.length]} strokeWidth={si === 0 ? 2.6 : 2} strokeLinejoin="round" strokeLinecap="round" points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} pointerEvents="none" />)}
        {kind === 'line' && hover != null && data.series.map((s, si) => s.values[hover] !== undefined && <circle key={s.name} cx={x(hover)} cy={y(s.values[hover])} r={4} fill={COLORS[si % COLORS.length]} />)}
        {Array.from({ length: n }, (_, i) => (
          <g key={i}>
            <rect x={L + slot * i} y={T} width={slot} height={ph} fill="transparent" onMouseEnter={() => setHover(i)} />
            {i % every === 0 && <text x={x(i)} y={H - 9} textAnchor="middle" className="tick">{data.labels[i]}</text>}
          </g>
        ))}
        {hover != null && kind === 'line' && <line x1={x(hover)} x2={x(hover)} y1={T} y2={T + ph} className="axis" pointerEvents="none" />}
        <line x1={L} x2={W - 12} y1={T + ph} y2={T + ph} className="axis" />
      </svg>
      {hover != null && <div className="col-tip" style={{ left: `${Math.min(85, Math.max(15, (x(hover) / W) * 100))}%` }}>
        <strong>{data.labels[hover]}</strong>
        {data.series.map((s, si) => s.values[hover] !== undefined && <span key={s.name}><i className="cmp-dot" style={{ background: COLORS[si % COLORS.length] }} />{s.name}{s.at[hover] && s.at[hover] !== data.labels[hover] ? ` (${s.at[hover]})` : ''}: {fmt(s.values[hover], data.money)}</span>)}
      </div>}
    </div>
  )
}

/** One period: a period in words (moves with the calendar) or fixed dates. */
function PeriodPick({ value, onChange, onRemove }: { value: Period; onChange: (p: Period) => void; onRemove?: () => void }) {
  const fixed = !('rel' in value)
  return (
    <div className="cmp-period">
      <select value={fixed ? 'custom' : value.rel} onChange={(e) => onChange(e.target.value === 'custom' ? { from: new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10) } : { rel: e.target.value as Relative })}>
        {Object.entries(RELATIVE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        <option value="custom">Pick dates…</option>
      </select>
      {fixed && <><DateInput type="date" value={value.from} onChange={(e) => e.target.value && onChange({ from: e.target.value, to: e.target.value > value.to ? e.target.value : value.to })} /><DateInput type="date" value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ from: value.from, to: e.target.value })} /></>}
      {onRemove && <button type="button" className="filter-button icon-only" aria-label="Remove this period" onClick={onRemove}><X size={14} /></button>}
    </div>
  )
}

function Builder({ initial, id, metrics, isSuper, branches, canExpense, onClose, onSaved }: {
  initial: CompareSpec; id: string | null; metrics: Metric[]; isSuper: boolean; branches: Opt[]; canExpense: boolean; onClose: () => void; onSaved: (m: string) => void
}) {
  const [s, setS] = useState<CompareSpec>(initial)
  const [preview, setPreview] = useState<CompareData | null>(null)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const seq = useRef(0)
  const set = (patch: Partial<CompareSpec>) => setS((cur) => {
    const next = { ...cur, ...patch }
    if (next.mode === 'categories') next.metric = 'expenses'
    if (next.mode !== 'branches' && next.branches.length > 1) next.branches = next.branches.slice(0, 1)
    if (next.mode === 'periods' && next.periods.length < 2) next.periods = [{ rel: 'this_month' }, { rel: 'last_month' }]
    return next
  })
  // live preview, a moment after the last change
  useEffect(() => {
    const n = ++seq.current
    const t = window.setTimeout(async () => {
      const r = await previewCompareAction(s)
      if (n !== seq.current) return
      if (r.ok) { setPreview(r.data ?? null); setErr('') } else { setPreview(null); setErr(r.error) }
    }, 400)
    return () => window.clearTimeout(t)
  }, [s])
  const save = () => start(async () => {
    const r = await saveCompareChartAction(id, s)
    if (!r.ok) return setErr(r.error)
    onSaved(id ? 'Chart saved' : 'Chart added')
  })
  const scopeOne = s.branches[0] ?? ''
  return (
    <Modal title={id ? 'Edit chart' : 'Add a comparison chart'} onClose={onClose} wide>
      <div className="wl-form">
        <label className="wide">Name<input value={s.title} maxLength={80} placeholder={METRICS[s.metric].label} onChange={(e) => set({ title: e.target.value })} /></label>
        <label>Compare<select value={s.mode} onChange={(e) => set({ mode: e.target.value as CompareSpec['mode'] })}>
          <option value="periods">Periods against each other (month vs month, year vs year…)</option>
          {isSuper && <option value="branches">Branches side by side</option>}
          {canExpense && <option value="categories">Expense categories side by side</option>}
        </select></label>
        <label>What<select value={s.metric} disabled={s.mode === 'categories'} onChange={(e) => set({ metric: e.target.value as Metric })}>{metrics.map((m) => <option key={m} value={m}>{METRICS[m].label}</option>)}</select></label>

        {s.mode === 'periods' ? (
          <div className="wide">
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>Periods (each is one line; the first is the one the others are measured against)</label>
            <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
              {s.periods.map((p, i) => <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="cmp-dot" style={{ background: COLORS[i % COLORS.length] }} />
                <PeriodPick value={p} onChange={(v) => set({ periods: s.periods.map((x, j) => (j === i ? v : x)) })} onRemove={s.periods.length > 2 ? () => set({ periods: s.periods.filter((_, j) => j !== i) }) : undefined} /></div>)}
              {s.periods.length < 8 && <button type="button" className="filter-button" style={{ justifySelf: 'start' }} onClick={() => set({ periods: [...s.periods, { rel: 'month_back_2' }] })}><Plus size={14} /> Add a period</button>}
            </div>
          </div>
        ) : (
          <div className="wide"><label style={{ fontSize: 12.5, fontWeight: 600 }}>Period</label><div style={{ marginTop: 6 }}><PeriodPick value={s.range} onChange={(v) => set({ range: v })} /></div></div>
        )}

        {isSuper && s.mode === 'branches' && (
          <div className="wide"><label style={{ fontSize: 12.5, fontWeight: 600 }}>Branches (none ticked = every branch)</label>
            <div className="cmp-branches">{[...branches, ...(s.metric === 'expenses' || s.metric === 'net' ? [{ id: 'head', name: 'Head office (own)' }] : [])].map((b) => (
              <label key={b.id}><input type="checkbox" checked={s.branches.includes(b.id)} onChange={(e) => set({ branches: e.target.checked ? [...s.branches, b.id] : s.branches.filter((x) => x !== b.id) })} /> {b.name}</label>))}</div></div>
        )}
        {isSuper && s.mode !== 'branches' && (
          <label className="wide">Branch<select value={scopeOne} onChange={(e) => set({ branches: e.target.value ? [e.target.value] : [] })}><option value="">Every branch together</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}{(s.metric === 'expenses' || s.metric === 'net') && <option value="head">Head office (own)</option>}</select></label>
        )}

        <label>Points<select value={s.by} onChange={(e) => set({ by: e.target.value as 'day' | 'month' })}><option value="day">Day by day</option><option value="month">Month by month</option></select></label>
        <div><label style={{ fontSize: 12.5, fontWeight: 600 }}>Chart</label>
          <div className="reg-seg" role="group" aria-label="Chart type" style={{ marginTop: 6 }}>
            <button type="button" className={s.chart === 'line' ? 'on' : ''} onClick={() => set({ chart: 'line' })}><LineChart size={14} /> Lines</button>
            <button type="button" className={s.chart === 'bar' ? 'on' : ''} onClick={() => set({ chart: 'bar' })}><BarChart3 size={14} /> Bars</button>
          </div></div>
        <label className="wide" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={s.cumulative} onChange={(e) => set({ cumulative: e.target.checked })} style={{ width: 'auto', margin: 0 }} /> Running total (each point adds up everything before it: handy for “are we ahead of last month?”)</label>
      </div>
      <div className="cmp-preview">{preview ? <CompareView data={preview} spec={s} /> : !err && <p className="section-hint" style={{ textAlign: 'center', padding: 24 }}>Working it out…</p>}</div>
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={pending || !!err} onClick={save}>{pending ? 'Saving…' : id ? 'Save chart' : 'Add to my screen'}</button></div>
    </Modal>
  )
}
