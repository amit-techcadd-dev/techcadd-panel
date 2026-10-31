'use client'
// Money in against money out: per day or month, the fees collected (green) next to the expenses (red), and the net
// profit (collected - expenses) in the tooltip and the table. Used by Expenses, Collections and Graphs.
import { useState } from 'react'

export const inr = (paise: number) => (paise < 0 ? '−' : '') + '₹' + (Math.abs(paise) / 100).toLocaleString('en-IN')
const short = (paise: number) => { const r = paise / 100; return r >= 1e7 ? `₹${+(r / 1e7).toFixed(1)}Cr` : r >= 1e5 ? `₹${+(r / 1e5).toFixed(1)}L` : r >= 1000 ? `₹${+(r / 1000).toFixed(1)}K` : `₹${r}` }
const fmtDay = (k: string) => new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const fmtMonth = (k: string) => new Date(`${k}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
export const periodName = (k: string) => (k.length === 7 ? fmtMonth(k) : fmtDay(k))

export const IN_COLOR = '#10b981'
export const OUT_COLOR = '#ef4444'

/** The legend of the chart. */
export const ProfitLegend = () => (
  <div className="chart-legend"><span><i style={{ background: IN_COLOR }} />Collected</span><span><i style={{ background: OUT_COLOR }} />Expenses</span></div>
)

export function ProfitBars({ series, height = 240 }: { series: { key: string; collected: number; spent: number }[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null)
  if (!series.some((s) => s.collected > 0 || s.spent > 0)) return <p className="section-hint" style={{ margin: 0, padding: '28px 0', textAlign: 'center' }}>No money in or out in this period.</p>
  const max = Math.max(1, ...series.map((s) => Math.max(s.collected, s.spent)))
  const pow = 10 ** Math.floor(Math.log10(max)), top = [1, 2, 5, 10].map((k) => k * pow).find((v) => v >= max)!
  const W = 960, H = height, L = 60, B = 28, T = 10, pw = W - L - 8, ph = H - T - B
  const slot = pw / series.length, bw = Math.max(1.5, Math.min(16, slot / 2 - 2))
  const every = Math.ceil(series.length / 12)
  const h = hover != null ? series[hover] : null
  const bar = (x: number, v: number, color: string, on: boolean) => { const bh = (v / top) * ph; return bh > 0 ? <rect x={x} y={T + ph - bh} width={bw} height={bh} rx={Math.min(3, bw / 2)} fill={color} opacity={on ? 1 : 0.85} pointerEvents="none" /> : null }
  return (
    <div className="col-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Money collected against expenses" onMouseLeave={() => setHover(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => { const y = T + ph - f * ph; return <g key={f}><line x1={L} x2={W - 8} y1={y} y2={y} className="grid" /><text x={L - 8} y={y + 4} textAnchor="end" className="tick">{short(f * top)}</text></g> })}
        {series.map((s, i) => {
          const cx = L + i * slot + slot / 2
          return (
            <g key={s.key}>
              <rect x={L + i * slot} y={T} width={slot} height={ph} fill="transparent" tabIndex={0} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)}
                aria-label={`${periodName(s.key)}: collected ${inr(s.collected)}, expenses ${inr(s.spent)}, net ${inr(s.collected - s.spent)}`} />
              {bar(cx - bw - 1, s.collected, IN_COLOR, hover === i)}
              {bar(cx + 1, s.spent, OUT_COLOR, hover === i)}
              {i % every === 0 && <text x={cx} y={H - 8} textAnchor="middle" className="tick">{periodName(s.key)}</text>}
            </g>
          )
        })}
        <line x1={L} x2={W - 8} y1={T + ph} y2={T + ph} className="axis" />
      </svg>
      {h && <div className="col-tip" style={{ left: `${((L + hover! * slot + slot / 2) / W) * 100}%` }}>
        <strong>Net {inr(h.collected - h.spent)}</strong>
        <span>{periodName(h.key)}</span><span>Collected {inr(h.collected)}</span><span>Expenses {inr(h.spent)}</span>
      </div>}
    </div>
  )
}
