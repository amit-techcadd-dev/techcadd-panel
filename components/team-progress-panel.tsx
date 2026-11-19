'use client'
// Team progress: counselors and telecallers ranked (1, 2, 3…) on their leads in a period. Filters live in the address.
import { Medal } from 'lucide-react'
import { DateInput } from '@/components/date-input'
import { useNavRouter } from '@/components/nav-progress'
import type { TeamRow } from '@/modules/reports/team-progress'

const MEDAL = ['#d4a017', '#9aa4b2', '#b87333']
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function TeamProgressPanel({ rows, people, from, to, role, user }: { rows: TeamRow[]; people: { id: string; name: string }[]; from: string; to: string; role: string; user: string }) {
  const router = useNavRouter()
  const go = (p: Partial<{ from: string; to: string; role: string; user: string }>) => {
    const v = { from, to, role, user, ...p }
    const sp = new URLSearchParams(Object.entries(v).filter(([k, x]) => x && !(k === 'role' && x === 'all')))
    router.push(`/team-progress?${sp}`)
  }
  const n = new Date()
  const presets: [string, string, string][] = [
    ['This month', iso(new Date(n.getFullYear(), n.getMonth(), 1)), iso(n)],
    ['Last month', iso(new Date(n.getFullYear(), n.getMonth() - 1, 1)), iso(new Date(n.getFullYear(), n.getMonth(), 0))],
    ['Last 7 days', iso(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 6)), iso(n)],
    ['This year', `${n.getFullYear()}-01-01`, iso(n)],
  ]
  const preset = presets.find(([, a, b]) => a === from && b === to)?.[0] ?? ''
  const sum = rows.reduce((s, r) => ({ leads: s.leads + r.leads + r.calls, reg: s.reg + r.registered, in3: s.in3 + r.inThreeDays, rm: s.rm + r.toRm }), { leads: 0, reg: 0, in3: 0, rm: 0 })
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Overview / Team progress</p><h1>Team progress</h1>
          <p className="subheading">Each counselor&apos;s and telecaller&apos;s random calls and leads in the period (taken by them, given to them, or moved from them to the RM team), how many registered, how many within 3 days, and how many went to the RM team. A registration a telecaller or the RM team asked for (Request registration) counts for them, not for the counselor who registered it. Ranked by registrations, then conversion.</p></div>
      </div>
      <div className="table-summary">
        <div><strong>{sum.leads}</strong><span>Calls &amp; leads</span></div>
        <div><strong className="text-green">{sum.reg}</strong><span>Registered</span></div>
        <div><strong className="text-blue">{sum.in3}</strong><span>Registered within 3 days</span></div>
        <div><strong className="text-amber">{sum.rm}</strong><span>Went to the RM team</span></div>
      </div>
      <div className="panel table-panel">
        <div className="table-toolbar list-toolbar">
          <div className="toolbar-controls" style={{ justifyContent: 'flex-start' }}>
            <select className="toolbar-select is-set" value={preset} onChange={(e) => { const p = presets.find(([l]) => l === e.target.value); if (p) go({ from: p[1], to: p[2] }) }} aria-label="Period">
              {!preset && <option value="">Custom period</option>}
              {presets.map(([l]) => <option key={l} value={l}>{l}</option>)}
            </select>
            <span className="toolbar-range">
              <DateInput type="date" value={from} max={to} onChange={(e) => e.target.value && go({ from: e.target.value })} aria-label="From" /><span>to</span>
              <DateInput type="date" value={to} min={from} onChange={(e) => e.target.value && go({ to: e.target.value })} aria-label="To" />
            </span>
            <select className={`toolbar-select${role !== 'all' ? ' is-set' : ''}`} value={role} onChange={(e) => go({ role: e.target.value, user: '' })} aria-label="Role">
              <option value="all">Role: all</option><option value="counselor">Role: Counselors</option><option value="telecaller">Role: Telecallers</option><option value="rm_team">Role: RM Team</option>
            </select>
            <select className={`toolbar-select${user ? ' is-set' : ''}`} value={user} onChange={(e) => go({ user: e.target.value })} aria-label="Person">
              <option value="">Person: everyone</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Rank</th><th>Name</th><th>Leads</th><th>Random calls</th><th>Registered</th><th title="Registrations they asked a counselor for (Request registration): registered / asked">Reg. requested</th><th>Conversion</th><th>In 3 days</th><th>To RM team</th><th>Dead</th><th>Follow-ups</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.userId}>
                  <td>{r.rank <= 3 ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 800, color: MEDAL[r.rank - 1] }}><Medal size={16} /> {r.rank}</span> : <strong>{r.rank}</strong>}</td>
                  <td><div><strong>{r.name}</strong><span style={{ display: 'block' }}>{[r.roles, r.branch].filter(Boolean).join(' · ')}</span></div></td>
                  <td>{r.leads}</td>
                  <td>{r.calls}</td>
                  <td><strong className="text-green">{r.registered}</strong></td>
                  <td>{r.requested ? <span title={`${r.requestedDone} of ${r.requested} registered`}>{r.requestedDone} / {r.requested}</span> : '—'}</td>
                  <td>{r.conversion}%</td>
                  <td>{r.inThreeDays}</td>
                  <td>{r.toRm ? <span className="text-amber">{r.toRm}</span> : 0}</td>
                  <td>{r.dead}</td>
                  <td>{r.followUps}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={11} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>No calls or leads in this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
