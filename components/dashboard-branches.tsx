'use client'
// Super admin, all branches: one small card per branch (today and the period picked, fees due today and tomorrow,
// follow-ups today and tomorrow), then bars comparing the branches: enquiries, registrations and random calls, and
// fees collected. modules/reports/branch-board.ts.
import { useState } from 'react'
import { Building2 } from 'lucide-react'
import type { BranchBoard as Data, BranchCard } from '@/modules/reports/branch-board'
import { dateFormat } from '@/lib/date-format'

const fmtDMUtc = dateFormat({ day: 'numeric', month: 'short', timeZone: 'UTC' })

const inr = (paise: number) => {
  const r = paise / 100
  return r >= 10000000 ? `₹${(r / 10000000).toFixed(2)}Cr` : r >= 100000 ? `₹${(r / 100000).toFixed(1)}L` : `₹${Math.round(r).toLocaleString('en-IN')}`
}
const fmtDay = (d: string) => fmtDMUtc(new Date(`${d}T00:00:00Z`))
const num = (v: number) => v.toLocaleString('en-IN')

function Row({ label, today, period, money, tone }: { label: string; today: number; period: number; money?: boolean; tone?: string }) {
  const f = money ? inr : num
  return (
    <div className="bb-row">
      <span>{label}</span>
      <b className={tone}>{f(today)}</b>
      <em>{f(period)}</em>
    </div>
  )
}

function Card({ b, money, periodLabel }: { b: BranchCard; money: boolean; periodLabel: string }) {
  return (
    <div className="panel bb-card">
      <div className="bb-card-head">
        <span className="bb-ico"><Building2 size={15} /></span>
        <div><strong title={b.name}>{b.name}</strong><small>{b.code} · {num(b.activeStudents)} active students</small></div>
      </div>
      <div className="bb-row bb-row-head"><span /><b>Today</b><em>{periodLabel}</em></div>
      <Row label="Enquiries" today={b.enquiries.today} period={b.enquiries.period} />
      <Row label="Registrations" today={b.registrations.today} period={b.registrations.period} tone="text-green" />
      <Row label="Random calls" today={b.calls.today} period={b.calls.period} />
      {money && <Row label="Fees collected" today={b.collected.today} period={b.collected.period} money tone="text-green" />}
      <Row label="Discontinued" today={b.discontinued.today} period={b.discontinued.period} tone={b.discontinued.today ? 'text-red' : ''} />
      <div className="bb-split">
        <div><span>Fees due today</span><b className={b.dueToday.count ? 'text-amber' : ''}>{num(b.dueToday.count)}</b>{money && <small>{inr(b.dueToday.amount)}</small>}</div>
        <div><span>Due tomorrow</span><b>{num(b.dueTomorrow.count)}</b>{money && <small>{inr(b.dueTomorrow.amount)}</small>}</div>
        <div><span>Follow-ups today</span><b className={b.followUps.today ? 'text-amber' : ''}>{num(b.followUps.today)}</b><small>incl. overdue</small></div>
        <div><span>Follow-ups tomorrow</span><b>{num(b.followUps.tomorrow)}</b></div>
      </div>
    </div>
  )
}

type Key = 'enquiries' | 'registrations' | 'calls' | 'discontinued'
const SERIES: { key: Key; label: string; color: string }[] = [
  { key: 'enquiries', label: 'Enquiries', color: '#4a4af4' },
  { key: 'registrations', label: 'Registrations', color: '#5cc8ff' },
  { key: 'calls', label: 'Random calls', color: '#10186a' },
  { key: 'discontinued', label: 'Discontinued', color: '#e5484d' },
]

/** Grouped bars, one group per branch. */
function GroupBars({ rows, series, value, fmt }: { rows: BranchCard[]; series: { key: string; label: string; color: string }[]; value: (b: BranchCard, key: string) => number; fmt: (v: number) => string }) {
  const max = Math.max(1, ...rows.flatMap((b) => series.map((s) => value(b, s.key))))
  return (
    <div className="bb-bars" role="img" aria-label={`${series.map((s) => s.label).join(', ')} by branch`}>
      {rows.map((b) => (
        <div className="bb-group" key={b.id}>
          <div className="bb-group-bars">
            {series.map((s) => {
              const v = value(b, s.key)
              return <span key={s.key} title={`${b.name} · ${s.label}: ${fmt(v)}`}><b>{v ? fmt(v) : ''}</b><i style={{ height: `${Math.max(v ? 4 : 1, (v / max) * 100)}%`, background: s.color }} /></span>
            })}
          </div>
          <em title={b.name}>{b.code || b.name}</em>
        </div>
      ))}
    </div>
  )
}

export function BranchBoardView({ data, periodText }: { data: Data; periodText: string }) {
  const [span, setSpan] = useState<'today' | 'period'>('period')
  const rows = data.branches
  if (!rows.length) return null
  const periodLabel = data.from === data.to ? fmtDay(data.from) : 'Period'
  const tot = (f: (b: BranchCard) => number) => rows.reduce((s, b) => s + f(b), 0)
  const spanText = span === 'today' ? `Today, ${fmtDay(data.today)}` : periodText
  return (
    <div className="bb">
      <div className="panel-header" style={{ margin: '4px 0 10px' }}>
        <div><h2>Branches</h2><span>Each branch today and {periodText} · fees due and follow-ups today and tomorrow ({fmtDay(data.tomorrow)})</span></div>
      </div>
      <div className="bb-grid">
        {rows.map((b) => <Card key={b.id} b={b} money={data.money} periodLabel={periodLabel} />)}
      </div>

      <div className="panel" style={{ marginTop: 16 }}>
        <div className="panel-header">
          <div><h2>Branches compared</h2><span>{spanText}</span></div>
          <div className="db-period-chips" role="group" aria-label="Span of the bars">
            <button type="button" className={span === 'today' ? 'on' : ''} aria-pressed={span === 'today'} onClick={() => setSpan('today')}>Today</button>
            <button type="button" className={span === 'period' ? 'on' : ''} aria-pressed={span === 'period'} onClick={() => setSpan('period')}>{periodText}</button>
          </div>
        </div>
        <div className="chart-legend" style={{ marginBottom: 8 }}>{SERIES.map((s) => <span key={s.key}><i style={{ background: s.color, display: 'inline-block', width: 10, height: 10, borderRadius: 3, marginRight: 4 }} />{s.label} <b>{num(tot((b) => b[s.key][span]))}</b></span>)}</div>
        <GroupBars rows={rows} series={SERIES} value={(b, k) => b[k as Key][span]} fmt={num} />
      </div>

      <div className="bb-two">
        {data.money && (
          <div className="panel">
            <div className="panel-header"><div><h2>Fees collected by branch</h2><span>{spanText} · {inr(tot((b) => b.collected[span]))} in all</span></div></div>
            <GroupBars rows={rows} series={[{ key: 'c', label: 'Fees collected', color: '#16a34a' }]} value={(b) => b.collected[span]} fmt={inr} />
          </div>
        )}
        <div className="panel">
          <div className="panel-header"><div><h2>Fees due by branch</h2><span>Installments due today and tomorrow{data.money ? ` · ${inr(tot((b) => b.dueToday.amount + b.dueTomorrow.amount))}` : ''}</span></div></div>
          <div className="chart-legend" style={{ marginBottom: 8 }}>
            <span><i style={{ background: '#f59e0b', display: 'inline-block', width: 10, height: 10, borderRadius: 3, marginRight: 4 }} />Today <b>{num(tot((b) => b.dueToday.count))}</b></span>
            <span><i style={{ background: '#a78bfa', display: 'inline-block', width: 10, height: 10, borderRadius: 3, marginRight: 4 }} />Tomorrow <b>{num(tot((b) => b.dueTomorrow.count))}</b></span>
          </div>
          <GroupBars rows={rows} series={[{ key: 't', label: 'Due today', color: '#f59e0b' }, { key: 'm', label: 'Due tomorrow', color: '#a78bfa' }]}
            value={(b, k) => (data.money ? (k === 't' ? b.dueToday.amount : b.dueTomorrow.amount) : k === 't' ? b.dueToday.count : b.dueTomorrow.count)} fmt={data.money ? inr : num} />
        </div>
      </div>
    </div>
  )
}
