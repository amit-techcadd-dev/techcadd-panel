'use client'

import { ArrowDownRight, ArrowUpRight, ChevronRight, CircleDollarSign, ClipboardList, Clock3, FileText, GraduationCap, Plus, Sparkles, WalletCards } from 'lucide-react'
import type { Dashboard as Data } from '@/modules/reports/service'
import type { SystemAlert } from '@/modules/ops/status'

const inr = (paise: number) => {
  const r = paise / 100
  return r >= 10000000 ? `₹${(r / 10000000).toFixed(2)}Cr` : r >= 100000 ? `₹${(r / 100000).toFixed(1)}L` : `₹${r.toLocaleString('en-IN')}`
}
const COLORS = ['#3b82f6', '#8b5cf6', '#f59e0b', '#10b981', '#ef4444', '#06b6d4', '#cbd5e1']

function Change({ pct }: { pct: number | null }) {
  if (pct === null) return <div className="stat-change up"><span>—</span><em>no last-month data</em></div>
  const up = pct >= 0
  return <div className={`stat-change ${up ? 'up' : 'down'}`}><span>{up ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />} {up ? '+' : ''}{pct}%</span><em>vs last month</em></div>
}

function Trend({ series }: { series: Data['series'] }) {
  const max = Math.max(1, ...series.flatMap((s) => [s.enquiries, s.registrations]))
  const pts = (key: 'enquiries' | 'registrations') => series.map((s, i) => `${(i / (series.length - 1)) * 640},${180 - (s[key] / max) * 160}`)
  const line = (key: 'enquiries' | 'registrations') => 'M' + pts(key).join(' L')
  return (
    <div className="trend-wrap">
      <svg viewBox="0 0 640 190" preserveAspectRatio="none" role="img" aria-label="Enquiries and registrations, last 12 months">
        <defs><linearGradient id="blueFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#3b82f6" stopOpacity=".18" /><stop offset="100%" stopColor="#3b82f6" stopOpacity="0" /></linearGradient></defs>
        <path d={`${line('enquiries')} L640,190 L0,190Z`} fill="url(#blueFill)" />
        <path d={line('enquiries')} fill="none" stroke="#3b82f6" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <path d={line('registrations')} fill="none" stroke="#a5b4fc" strokeWidth="2.5" strokeDasharray="5 5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div className="chart-x">{series.filter((_, i) => i % 2 === 0).map((s) => <span key={s.label}>{s.label}</span>)}</div>
    </div>
  )
}

const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} d ago`
}

export function DashboardView({ data, firstName, scopeLabel, onNavigate, canAddEnquiry, alerts = [] }: { data: Data | null; firstName: string; scopeLabel: string; onNavigate: (m: string) => void; canAddEnquiry: boolean; alerts?: SystemAlert[] }) {
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const greeting = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 17 ? 'Good afternoon' : 'Good evening'
  const head = (
    <div className="page-heading">
      <div><p className="eyebrow">{today} · {scopeLabel}</p><h1>{greeting}, {firstName} <span>✦</span></h1><p className="subheading">Here&apos;s what&apos;s happening at your institute today.</p></div>
      {canAddEnquiry && <div className="heading-actions"><button className="button primary" onClick={() => onNavigate('Enquiry')}><Plus size={17} /> Add enquiry</button></div>}
    </div>
  )
  if (!data) return <section className="page-container">{head}<div className="panel" style={{ padding: 24 }}>Use the menu on the left to get started. Reports are available to managers and accountants.</div></section>

  const cards = [
    { label: 'Total enquiries', value: data.enquiries.total.toLocaleString('en-IN'), change: null as number | null, hideChange: true, icon: ClipboardList, tone: 'blue' },
    { label: 'New enquiries (this month)', value: data.enquiries.value.toLocaleString('en-IN'), change: data.enquiries.changePct, icon: Sparkles, tone: 'violet' },
    { label: 'Follow-ups due', value: String(data.followUpsDue), change: null, hideChange: true, icon: Clock3, tone: 'amber' },
    { label: 'Registrations (this month)', value: data.registrations.value.toLocaleString('en-IN'), change: data.registrations.changePct, icon: FileText, tone: 'green' },
    { label: 'Active students', value: data.students.toLocaleString('en-IN'), change: null, hideChange: true, icon: GraduationCap, tone: 'navy' },
    { label: 'Fees collected (this month)', value: inr(data.feesCollected.value), change: data.feesCollected.changePct, icon: CircleDollarSign, tone: 'teal' },
  ]
  const totalDept = data.byDepartment.reduce((n, d) => n + d.count, 0)
  let acc = 0
  const stops = data.byDepartment.map((d, i) => { const from = (acc / Math.max(totalDept, 1)) * 100; acc += d.count; return `${COLORS[i % COLORS.length]} ${from}% ${(acc / Math.max(totalDept, 1)) * 100}%` })
  const maxReg = Math.max(1, ...data.series.map((s) => s.registrations))

  return (
    <section className="page-container">
      {head}
      {alerts.length > 0 && (
        <div className="panel system-alerts" role="alert">
          <strong>System alerts</strong>
          <ul>{alerts.map((a) => <li key={a.job}>{a.text}</li>)}</ul>
        </div>
      )}
      <div className="stats-grid">
        {cards.map(({ label, value, change, hideChange, icon: Icon, tone }) => (
          <div className="stat-card" key={label}>
            <div className={`stat-icon ${tone}`}><Icon size={18} /></div>
            <div className="stat-label">{label}</div>
            <div className="stat-value">{value}</div>
            {hideChange ? <div className="stat-change up"><em>{label === 'Total enquiries' ? 'all time' : label === 'Follow-ups due' ? 'today or overdue' : 'currently active'}</em></div> : <Change pct={change} />}
          </div>
        ))}
      </div>

      <div className="dashboard-grid">
        <div className="panel trend-panel">
          <div className="panel-header"><div><h2>Enquiries vs registrations</h2><span>Last 12 months</span></div></div>
          <div className="chart-legend"><span><i className="legend-blue" /> Enquiries <strong>{data.enquiries.total}</strong></span><span><i className="legend-light" /> Registrations <strong>{data.registrations.total}</strong></span></div>
          <Trend series={data.series} />
        </div>

        <div className="panel follow-panel">
          <div className="panel-header"><div><h2>Follow-ups due</h2></div><button className="text-button" onClick={() => onNavigate('Enquiry')}>View all <ChevronRight size={14} /></button></div>
          <div className="follow-list">
            {data.todaysFollowUps.map((f) => (
              <div className="follow-item" key={f.enquiryNo}>
                <div className={`small-avatar ${f.overdue ? 'amber' : 'blue'}`}>{f.name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</div>
                <div className="follow-info"><strong>{f.name}</strong><span>{f.course ?? f.enquiryNo}</span></div>
                <div className="follow-time"><Clock3 size={13} />{f.overdue ? 'Overdue' : 'Today'}</div>
              </div>
            ))}
            {!data.todaysFollowUps.length && <p style={{ color: '#8b98aa', fontSize: 12, padding: 12 }}>Nothing due — nice.</p>}
          </div>
        </div>

        <div className="panel admissions-panel">
          <div className="panel-header"><div><h2>Monthly registrations</h2><span>Last 12 months</span></div></div>
          <div className="bars-chart">{data.series.map((s, i) => <div className="bar-group" key={i}><div className="bar-value" style={{ height: `${Math.max(4, (s.registrations / maxReg) * 100)}%` }} title={`${s.registrations}`} /><span>{s.label}</span></div>)}</div>
        </div>

        <div className="panel activity-panel">
          <div className="panel-header"><div><h2>Recent activity</h2></div></div>
          <div className="activity-list">
            {data.recentActivity.map((a, i) => (
              <div className="activity-item" key={i}><div className="activity-avatar">{a.who.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</div><div><strong>{a.who}</strong><span>{a.what}</span></div><time>{ago(a.at)}</time></div>
            ))}
            {!data.recentActivity.length && <p style={{ color: '#8b98aa', fontSize: 12, padding: 12 }}>No activity yet.</p>}
          </div>
        </div>
      </div>

      <div className="bottom-grid">
        <div className="panel course-panel">
          <div className="panel-header"><div><h2>Students by department</h2><span>{totalDept} active</span></div></div>
          <div className="course-content">
            <div className="donut" style={totalDept ? { background: `conic-gradient(${stops.join(',')})` } : undefined}><div><strong>{totalDept}</strong><span>Students</span></div></div>
            <div className="course-legend">{data.byDepartment.map((d, i) => <div key={d.name}><i style={{ background: COLORS[i % COLORS.length] }} /><span>{d.name}</span><strong>{Math.round((d.count / Math.max(totalDept, 1)) * 100)}%</strong></div>)}</div>
          </div>
        </div>
        <div className="panel quick-panel">
          <div className="panel-header"><div><h2>Money at a glance</h2><span>All time</span></div></div>
          <div className="quick-grid">
            <button onClick={() => onNavigate('Fees')}><span className="quick-icon green"><CircleDollarSign size={17} /></span>Collected {inr(data.feesCollected.total)}<ChevronRight size={14} /></button>
            <button onClick={() => onNavigate('Fees')}><span className="quick-icon amber"><WalletCards size={17} /></span>Pending {inr(data.pendingDues)}<ChevronRight size={14} /></button>
            <button onClick={() => onNavigate('Reports')}><span className="quick-icon blue"><ClipboardList size={17} /></span>Dues aging &amp; funnel<ChevronRight size={14} /></button>
          </div>
        </div>
      </div>
    </section>
  )
}
