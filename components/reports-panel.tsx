'use client'

import type { NotificationLog } from '@/modules/notifications/service'
import type { Reports } from '@/modules/reports/service'

const rupees = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')
const STATUS: Record<string, { label: string; tone: string; what: string }> = {
  active: { label: 'Active', tone: 'green', what: 'Studying now' },
  on_hold: { label: 'On hold', tone: 'amber', what: 'Paused: the unpaid fees wait until they come back' },
  discontinued: { label: 'Discontinued', tone: 'red', what: 'Left the course: the unpaid fees are revenue lost' },
  completed: { label: 'Completed', tone: 'blue', what: 'Finished the course' },
}
const LABEL: Record<string, string> = { upcoming: 'Not yet due', '0-15': '1–15 days overdue', '16-30': '16–30 days overdue', '30+': 'Over 30 days overdue' }

export function ReportsPanel({ data, showBranches, log }: { data: Reports | null; showBranches: boolean; log: NotificationLog | null }) {
  // money only with Reports → "See money" (the server sends 0 otherwise): "—" in money cells
  const inr = (paise: number) => (data?.money ? rupees(paise) : '—')
  if (!data) return <section className="page-container"><div className="panel" style={{ padding: 24 }}>Reports are available to managers, accountants and admins.</div></section>
  const f = data.funnel
  const rate = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—')
  const overdueTotal = data.dues.filter((d) => d.bucket !== 'upcoming').reduce((n, d) => n + d.amount, 0)
  const st = (k: string) => data.statuses.find((x) => x.status === k)!
  const all = data.statuses.reduce((t, x) => ({ students: t.students + x.students, fees: t.fees + x.fees, collected: t.collected + x.collected, due: t.due + x.due }), { students: 0, fees: 0, collected: 0, due: 0 })
  return (
    <section className="page-container table-page">
      <div className="page-heading"><div><p className="eyebrow">Reports / Reports</p><h1>Reports</h1><p className="subheading">Every figure is calculated live from the records — nothing is typed in.</p></div></div>

      <div className="table-summary">
        <div><strong>{f.enquiries}</strong><span>Enquiries</span></div>
        <div><strong className="text-blue">{f.demo}</strong><span>Reached demo</span></div>
        <div><strong className="text-green">{f.registered}</strong><span>Registered ({rate(f.registered, f.enquiries)})</span></div>
        <div><strong className="text-amber">{inr(overdueTotal)}</strong><span>Overdue fees</span></div>
      </div>
      <div className="table-summary">
        <div><strong className="text-green">{st('active').students}</strong><span>Active students</span></div>
        <div><strong className="text-amber">{st('on_hold').students}</strong><span>On hold · {inr(st('on_hold').due)} waiting</span></div>
        <div><strong className="text-red">{st('discontinued').students}</strong><span>Discontinued · {inr(st('discontinued').due)} lost</span></div>
        <div><strong className="text-blue">{st('completed').students}</strong><span>Completed</span></div>
      </div>

      <div className="panel table-panel" style={{ marginBottom: 16 }}>
        <div className="panel-header" style={{ padding: '16px 16px 0' }}><div><h2>Students by status</h2><span>Every student as they stand today, with their course fees (after discounts), the money collected and what is still unpaid. Unpaid fees of discontinued students are revenue lost; of students on hold, revenue waiting.</span></div></div>
        <div className="table-scroll"><table><thead><tr><th>Status</th><th>Students</th><th>Share</th><th>Course fees</th><th>Collected</th><th>Still unpaid</th><th>Collected %</th></tr></thead>
          <tbody>{data.statuses.map((x) => { const s = STATUS[x.status]; return (
            <tr key={x.status}>
              <td><span className={`status-badge status-${s.tone}`} title={s.what}><span className="status-dot" />{s.label}</span><small>{s.what}</small></td>
              <td><strong>{x.students}</strong></td><td>{rate(x.students, all.students)}</td><td>{inr(x.fees)}</td><td>{inr(x.collected)}</td>
              <td><strong className={x.due ? (x.status === 'discontinued' ? 'text-red' : x.status === 'on_hold' ? 'text-amber' : '') : ''}>{inr(x.due)}</strong></td>
              <td>{rate(x.collected, x.fees)}</td>
            </tr>) })}
            <tr><td><strong>All students</strong></td><td><strong>{all.students}</strong></td><td>100%</td><td><strong>{inr(all.fees)}</strong></td><td><strong>{inr(all.collected)}</strong></td><td><strong>{inr(all.due)}</strong></td><td>{rate(all.collected, all.fees)}</td></tr>
          </tbody></table></div>
      </div>

      <div className="panel table-panel" style={{ marginBottom: 16 }}>
        <div className="panel-header" style={{ padding: '16px 16px 0' }}><div><h2>Fee dues aging</h2><span>Scheduled installments not yet paid</span></div></div>
        <div className="table-scroll"><table><thead><tr><th>Bucket</th><th>Installments</th><th>Amount</th></tr></thead>
          <tbody>{data.dues.map((d) => <tr key={d.bucket}><td>{LABEL[d.bucket]}</td><td>{d.count}</td><td><strong className={d.bucket === 'upcoming' ? '' : d.amount ? 'text-amber' : ''}>{inr(d.amount)}</strong></td></tr>)}</tbody></table></div>
      </div>

      <div className="panel table-panel" style={{ marginBottom: 16 }}>
        <div className="panel-header" style={{ padding: '16px 16px 0' }}><div><h2>Lead sources</h2><span>Which channels bring students</span></div></div>
        <div className="table-scroll"><table><thead><tr><th>Source</th><th>Enquiries</th><th>Joined</th><th>Conversion</th></tr></thead>
          <tbody>{data.sources.map((s) => <tr key={s.source}><td>{s.source}</td><td>{s.enquiries}</td><td>{s.joined}</td><td>{rate(s.joined, s.enquiries)}</td></tr>)}
            {!data.sources.length && <tr><td colSpan={4} style={{ textAlign: 'center', padding: 24, color: '#8b98aa' }}>No enquiries yet.</td></tr>}</tbody></table></div>
      </div>

      {log && (
        <div className="panel table-panel" style={{ marginBottom: 16 }}>
          <div className="panel-header" style={{ padding: '16px 16px 0' }}><div><h2>Fee reminders</h2><span>{log.counts.sent} sent · {log.counts.queued} waiting · {log.counts.failed} failed{log.counts.queued > 0 && log.counts.sent === 0 ? ' — no SMS/WhatsApp/email provider is connected yet, so messages wait in the queue' : ''}</span></div></div>
          <div className="table-scroll"><table><thead><tr><th>When</th><th>To</th><th>Message</th><th>Status</th></tr></thead>
            <tbody>{log.rows.map((n) => <tr key={n.id}><td>{new Date(n.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</td><td>{n.to}<small>{n.channel}</small></td><td style={{ maxWidth: 420 }}>{n.body}</td><td><span className={`status-badge ${n.status === 'sent' ? 'status-green' : n.status === 'failed' ? 'status-red' : 'status-amber'}`}><span className="status-dot" />{n.status}</span></td></tr>)}
              {!log.rows.length && <tr><td colSpan={4} style={{ textAlign: 'center', padding: 24, color: '#8b98aa' }}>No reminders yet. They are queued daily for installments that are about to fall due or are overdue.</td></tr>}</tbody></table></div>
        </div>
      )}

      {showBranches && (
        <div className="panel table-panel">
          <div className="panel-header" style={{ padding: '16px 16px 0' }}><div><h2>Branch summary</h2><span>Cross-branch comparison</span></div></div>
          <div className="table-scroll"><table><thead><tr><th>Branch</th><th>Enquiries</th><th>Registrations</th><th>Completed</th><th>Collected</th><th>Pending</th><th>On hold</th><th>Discontinued</th><th>Revenue lost</th></tr></thead>
            <tbody>{data.branches.map((b) => <tr key={b.code}><td><strong className="id-text">{b.code}</strong> {b.name}</td><td>{b.enquiries}</td><td>{b.registrations}</td><td className="text-blue">{b.completed}</td><td>{inr(b.collected)}</td><td>{inr(b.pending)}</td><td>{b.onHold}</td><td>{b.discontinued}</td><td className={b.lost ? 'text-red' : ''}>{inr(b.lost)}</td></tr>)}
              {!data.branches.length && <tr><td colSpan={8} style={{ textAlign: 'center', padding: 24, color: '#8b98aa' }}>No branches yet.</td></tr>}</tbody></table></div>
        </div>
      )}
    </section>
  )
}
