'use client'
// A staff member's page and a student's progress page (modules/users/profile.ts). The period lives in the address.
import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, BookOpen, CalendarCheck, GraduationCap, HandHelping, PhoneCall, Star, Users, Wallet, History } from 'lucide-react'
import { useNavRouter } from '@/components/nav-progress'
import type { ProfileStudent, StaffProfile, StudentProgress } from '@/modules/users/profile'

const inr = (paise: number) => '₹' + Math.round(paise / 100).toLocaleString('en-IN')
const day = (d: string | null) => (d ? new Date(d.length > 10 ? d : `${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—')
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const ENTITY: Record<string, string> = { enquiry: 'Leads', call: 'Random calls', registration: 'Admissions', payment: 'Payments', certificate: 'Certificates', web_lead: 'Website leads', lead: 'Leads (RM)', user: 'Staff logins', batch: 'Batches', attendance: 'Attendance', assessment: 'Tests & marks', setting: 'Settings', expense: 'Expenses' }

function Kpi({ label, value, sub, tone }: { label: string; value: string | number; sub?: string; tone?: string }) {
  return <div><strong className={tone}>{value}</strong><span>{label}</span>{sub && <small style={{ display: 'block', color: 'var(--muted)' }}>{sub}</small>}</div>
}
function Section({ title, icon: I, hint, children }: { title: string; icon: typeof Users; hint?: string; children: React.ReactNode }) {
  return (
    <div className="panel" style={{ marginTop: 16 }}>
      <div className="panel-header"><div><h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><I size={17} /> {title}</h2>{hint && <span>{hint}</span>}</div></div>
      <div style={{ padding: '0 16px 16px' }}>{children}</div>
    </div>
  )
}

/** Month + year, or This month / Last month / This year. */
function PeriodPick({ from, to, go }: { from: string; to: string; go: (from: string, to: string) => void }) {
  const n = new Date()
  const y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7)) - 1
  const wholeMonth = from.endsWith('-01') && (to === iso(new Date(y, m + 1, 0)) || (y === n.getFullYear() && m === n.getMonth() && to === iso(n)))
  const wholeYear = from === `${y}-01-01` && (to === `${y}-12-31` || (y === n.getFullYear() && to === iso(n)))
  const monthTo = (yy: number, mm: number) => (yy === n.getFullYear() && mm === n.getMonth() ? iso(n) : iso(new Date(yy, mm + 1, 0)))
  const years = Array.from({ length: n.getFullYear() - 2018 + 1 }, (_, i) => n.getFullYear() - i)
  return (
    <div className="toolbar-controls" style={{ justifyContent: 'flex-start' }}>
      <select className="toolbar-select is-set" aria-label="Month" value={wholeYear ? 'all' : wholeMonth ? m : ''} onChange={(e) => (e.target.value === 'all' ? go(`${y}-01-01`, y === n.getFullYear() ? iso(n) : `${y}-12-31`) : go(iso(new Date(y, Number(e.target.value), 1)), monthTo(y, Number(e.target.value))))}>
        {!wholeMonth && !wholeYear && <option value="">{day(from)} – {day(to)}</option>}
        <option value="all">Whole year</option>
        {MONTHS.map((name, i) => <option key={name} value={i} disabled={y === n.getFullYear() && i > n.getMonth()}>{name}</option>)}
      </select>
      <select className="toolbar-select is-set" aria-label="Year" value={y} onChange={(e) => { const yy = Number(e.target.value); const mm = yy === n.getFullYear() ? Math.min(m, n.getMonth()) : m; return wholeYear ? go(`${yy}-01-01`, yy === n.getFullYear() ? iso(n) : `${yy}-12-31`) : go(iso(new Date(yy, mm, 1)), monthTo(yy, mm)) }}>
        {years.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <button type="button" className="filter-button" onClick={() => go(iso(new Date(n.getFullYear(), n.getMonth(), 1)), iso(n))}>This month</button>
      <button type="button" className="filter-button" onClick={() => go(iso(new Date(n.getFullYear(), n.getMonth() - 1, 1)), iso(new Date(n.getFullYear(), n.getMonth(), 0)))}>Last month</button>
    </div>
  )
}

export function StaffProfilePanel({ p, from, to, work }: { p: StaffProfile; from: string; to: string; work?: React.ReactNode }) {
  const router = useNavRouter()
  const [tab, setTab] = useState<'active' | 'done' | 'other'>('active')
  const go = (f: string, t: string) => router.push(`/users/${p.user.id}?from=${f}&to=${t}`)
  const L = p.leads
  const t = p.trainer
  const groups: Record<'active' | 'done' | 'other', ProfileStudent[]> | null = t ? {
    active: t.students.filter((s) => s.status === 'active' || s.status === 'on_hold'),
    done: t.students.filter((s) => s.status === 'completed'),
    other: t.students.filter((s) => s.status === 'discontinued' || s.status === 'transferred'),
  } : null
  const shown = groups?.[tab] ?? []
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow"><Link href="/users" className="lead-name-link"><ArrowLeft size={12} /> Users &amp; staff</Link> / {p.user.name}</p>
          <h1>{p.user.name}</h1>
          <p className="subheading">{p.user.roles.join(' · ') || 'No role'}{p.user.branch ? ` · ${p.user.branch}` : ' · Head office'} · {p.user.email}{p.user.phone ? ` · ${p.user.phone}` : ''} · {p.user.active ? 'Active' : 'Inactive'} · Last sign-in {when(p.user.lastLogin)} · Since {day(p.user.joined)}</p>
        </div>
      </div>
      <div className="panel table-panel"><div className="table-toolbar list-toolbar"><PeriodPick from={from} to={to} go={go} /></div></div>
      {work}

      {p.show.leads && (
        <Section title="Leads & admissions" icon={PhoneCall} hint="Random calls and leads that were theirs in the period (taken by them, given to them, or moved from them to the RM team).">
          <div className="table-summary">
            <Kpi label="Leads" value={L?.leads ?? 0} />
            <Kpi label="Random calls" value={L?.calls ?? 0} />
            <Kpi label="Registered" value={L?.registered ?? 0} tone="text-green" sub={`${L?.conversion ?? 0}% conversion`} />
            <Kpi label="Registered within 3 days" value={L?.inThreeDays ?? 0} tone="text-blue" />
            <Kpi label="Went to the RM team" value={L?.toRm ?? 0} tone="text-amber" />
            <Kpi label="Dead" value={L?.dead ?? 0} />
            <Kpi label="Follow-ups made" value={L?.followUps ?? 0} />
            <Kpi label="Admissions made" value={p.admissions.count} sub={p.admissions.fees != null ? `${inr(p.admissions.fees)} course fees` : undefined} />
            {p.collected && <Kpi label="Fees collected" value={p.collected.amount != null ? inr(p.collected.amount) : p.collected.count} sub={`${p.collected.count} payment${p.collected.count === 1 ? '' : 's'}`} tone="text-green" />}
            {L && <Kpi label="Team rank" value={`#${L.rank}`} sub="Team Progress, this period" />}
          </div>
          {p.recentLeads.length > 0 && (
            <div className="table-scroll" style={{ marginTop: 12 }}>
              <table><thead><tr><th>Lead</th><th>Name</th><th>Status</th><th>Added</th></tr></thead>
                <tbody>{p.recentLeads.map((r) => <tr key={r.id}><td><Link href={`/lead-cycle/${r.id}`} className="lead-name-link">{r.ref}</Link></td><td>{r.name}</td><td>{r.status.replace('_', ' ')}</td><td>{when(r.at)}</td></tr>)}</tbody></table>
            </div>
          )}
        </Section>
      )}

      {p.show.rm && p.rm && (p.rm.received + p.rm.givenOut + p.rm.returned > 0) && (
        <Section title="RM team" icon={Users} hint="Calls and leads moved to them as the RM user, and what they gave out.">
          <div className="table-summary"><Kpi label="Came to them" value={p.rm.received} /><Kpi label="Given to telecallers" value={p.rm.givenOut} tone="text-green" /><Kpi label="Given back to counselors" value={p.rm.returned} /></div>
        </Section>
      )}

      {t && (
        <Section title="Teaching" icon={GraduationCap} hint="Their batches' classes, tests and syllabus in the period; project help they finished; what their students said.">
          <div className="table-summary">
            <Kpi label="Classes taken" value={t.sessions} />
            <Kpi label="Students taught" value={t.studentsTaught} />
            <Kpi label="Attendance" value={t.attendance == null ? '—' : `${t.attendance}%`} />
            <Kpi label="Syllabus covered" value={t.syllabus == null ? '—' : `${t.syllabus}%`} sub="Running batches" />
            <Kpi label="Tests" value={t.tests} sub={t.testAvg == null ? undefined : `${t.testAvg}% average`} />
            <Kpi label="Project help done" value={t.help.done} sub={t.help.byKind.map((h) => `${h.kind} ${h.n}`).join(' · ') || undefined} />
            {t.rating && <Kpi label="Students' rating" value={t.rating.avg == null ? '—' : `${t.rating.avg} ★`} sub={`${t.rating.count} ratings · ${t.rating.low} under 4`} tone={t.rating.low ? 'text-amber' : undefined} />}
            {t.index != null && <Kpi label="Trainer index" value={t.index} sub="Out of 100 (Leaderboards)" tone="text-blue" />}
          </div>
          {t.batches.length > 0 && (
            <div className="table-scroll" style={{ marginTop: 12 }}>
              <table><thead><tr><th>Batch</th><th>Course</th><th>Students</th><th>Syllabus</th><th>Last class</th><th>Status</th></tr></thead>
                <tbody>{t.batches.map((b) => (
                  <tr key={b.id}><td><strong>{b.name}</strong></td><td>{b.course ?? '—'}</td><td>{b.students}</td>
                    <td>{b.topics ? `${b.covered}/${b.topics} (${Math.min(100, Math.round((b.covered / b.topics) * 100))}%)` : '—'}</td><td>{day(b.lastClass)}</td>
                    <td><span className={`status-badge ${b.active ? 'status-green' : 'status-slate'}`}><span className="status-dot" />{b.active ? 'Running' : 'Closed'}</span></td></tr>
                ))}</tbody></table>
            </div>
          )}
          {groups && (
            <>
              <div className="seg" style={{ margin: '14px 0 8px' }}>
                <button type="button" className={tab === 'active' ? 'on' : ''} onClick={() => setTab('active')}>Active students ({groups.active.length})</button>
                <button type="button" className={tab === 'done' ? 'on' : ''} onClick={() => setTab('done')}>Course completed ({groups.done.length})</button>
                <button type="button" className={tab === 'other' ? 'on' : ''} onClick={() => setTab('other')}>Left / moved ({groups.other.length})</button>
              </div>
              <div className="table-scroll">
                <table><thead><tr><th>Student</th><th>Course &amp; batch</th><th>Start</th><th>End</th><th>Attendance</th><th>Syllabus</th>{p.show.ratings && <th>Rating</th>}<th>Status</th></tr></thead>
                  <tbody>
                    {shown.map((s) => (
                      <tr key={s.registrationId}>
                        <td><Link href={`/users/${p.user.id}/student/${s.registrationId}`} className="lead-name-link" title="Open: attendance, syllabus, tests, ratings, history"><strong>{s.name}</strong></Link><span style={{ display: 'block' }}>{s.regNo}</span></td>
                        <td>{s.course}{s.batch && <small style={{ display: 'block' }}>{s.batch}</small>}</td>
                        <td>{day(s.start)}</td><td>{day(s.end)}</td>
                        <td>{s.attendance == null ? '—' : <span className={s.attendance < 75 ? 'text-red' : ''}>{s.attendance}%</span>}<small style={{ display: 'block' }}>{s.sessions} classes</small></td>
                        <td>{s.syllabus == null ? '—' : `${s.syllabus}%`}</td>
                        {p.show.ratings && <td>{s.rating == null ? '—' : `${s.rating} ★`}{s.ratings > 0 && <small style={{ display: 'block' }}>{s.ratings} ratings</small>}</td>}
                        <td>{s.status.replace('_', ' ')}</td>
                      </tr>
                    ))}
                    {!shown.length && <tr><td colSpan={8} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>No students here.</td></tr>}
                  </tbody></table>
              </div>
            </>
          )}
        </Section>
      )}

      <Section title="Everything else they did" icon={History} hint="From the log, in the period.">
        {p.activity.length ? (
          <div className="table-scroll"><table><thead><tr><th>Area</th><th>What</th><th>Times</th></tr></thead>
            <tbody>{p.activity.map((a) => <tr key={`${a.entity}:${a.action}`}><td>{ENTITY[a.entity] ?? a.entity.replace('_', ' ')}</td><td>{a.action.replace(/_/g, ' ')}</td><td><strong>{a.n}</strong></td></tr>)}</tbody></table></div>
        ) : <p className="section-hint">Nothing recorded in this period.</p>}
      </Section>
    </section>
  )
}

export function StudentProgressPanel({ d, backTo }: { d: StudentProgress; backTo: string }) {
  const s = d.student
  const covered = d.syllabus.filter((x) => x.coveredOn).length
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow"><Link href={backTo} className="lead-name-link"><ArrowLeft size={12} /> Back to the trainer</Link></p>
          <h1>{s.name}</h1>
          <p className="subheading">{s.regNo} · {s.course} · {s.branch} · {s.status.replace('_', ' ')} · {day(s.start)} – {day(s.end)}{s.batches.length ? ` · ${s.batches.map((b) => `${b.name}${b.trainer ? ` (${b.trainer})` : ''}`).join(', ')}` : ''}</p>
        </div>
      </div>
      <div className="table-summary">
        <Kpi label="Attendance" value={d.attendance.pct == null ? '—' : `${d.attendance.pct}%`} sub={`${d.attendance.present}/${d.attendance.sessions} classes`} />
        <Kpi label="Syllabus covered" value={d.syllabus.length ? `${Math.round((covered / d.syllabus.length) * 100)}%` : '—'} sub={`${covered}/${d.syllabus.length} topics`} />
        <Kpi label="Tests" value={d.tests.length} />
        {d.ratings && <Kpi label="Their ratings" value={d.ratings.length ? `${(d.ratings.reduce((a, r) => a + r.stars, 0) / d.ratings.length).toFixed(1)} ★` : '—'} sub={`${d.ratings.length} given`} />}
      </div>
      <Section title="Syllabus" icon={BookOpen}>
        <div className="table-scroll"><table><thead><tr><th>Module</th><th>Topic</th><th>Taught on</th><th>Marked done by the student</th></tr></thead>
          <tbody>{d.syllabus.map((x, i) => <tr key={i}><td>{x.module ?? '—'}</td><td>{x.title}</td><td>{x.coveredOn ? day(x.coveredOn) : <span className="text-amber">Not yet</span>}</td><td>{x.doneByStudent ? 'Yes' : '—'}</td></tr>)}
            {!d.syllabus.length && <tr><td colSpan={4} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>The course has no syllabus set.</td></tr>}</tbody></table></div>
      </Section>
      <Section title="Attendance" icon={CalendarCheck}>
        <div className="table-scroll" style={{ maxHeight: 420 }}><table><thead><tr><th>Day</th><th>Batch</th><th>Present</th><th>Topic</th></tr></thead>
          <tbody>{d.attendance.days.map((x, i) => <tr key={i}><td>{day(x.date)}</td><td>{x.batch}</td><td>{x.present ? <span className="text-green">Present</span> : <span className="text-red">Absent</span>}</td><td>{x.topic ?? '—'}</td></tr>)}
            {!d.attendance.days.length && <tr><td colSpan={4} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>No class marked yet.</td></tr>}</tbody></table></div>
      </Section>
      <Section title="Tests" icon={Wallet}>
        <div className="table-scroll"><table><thead><tr><th>Day</th><th>Test</th><th>Marks</th></tr></thead>
          <tbody>{d.tests.map((x, i) => <tr key={i}><td>{day(x.date)}</td><td>{x.title}</td><td>{x.score == null ? 'Not marked' : `${x.score}/${x.max}`}</td></tr>)}
            {!d.tests.length && <tr><td colSpan={3} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>No tests yet.</td></tr>}</tbody></table></div>
      </Section>
      {d.ratings && (
        <Section title="Class ratings" icon={Star}>
          <div className="table-scroll"><table><thead><tr><th>Day</th><th>Stars</th><th>Remark</th></tr></thead>
            <tbody>{d.ratings.map((x, i) => <tr key={i}><td>{day(x.day)}</td><td>{'★'.repeat(x.stars)}{'☆'.repeat(5 - x.stars)}</td><td>{x.remark ?? '—'}</td></tr>)}
              {!d.ratings.length && <tr><td colSpan={3} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>No ratings yet.</td></tr>}</tbody></table></div>
        </Section>
      )}
      <Section title="Project & study help" icon={HandHelping}>
        <div className="table-scroll"><table><thead><tr><th>Asked</th><th>Kind</th><th>About</th><th>Trainer</th><th>Status</th></tr></thead>
          <tbody>{d.help.map((x, i) => <tr key={i}><td>{when(x.at)}</td><td>{x.kind}</td><td>{x.title}</td><td>{x.trainer ?? '—'}</td><td>{x.status}</td></tr>)}
            {!d.help.length && <tr><td colSpan={5} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>No help asked.</td></tr>}</tbody></table></div>
      </Section>
      <Section title="History" icon={History}>
        {d.history.map((h, i) => <div className="detail-note" key={i} style={{ marginTop: 8 }}><span>{when(h.at)}{h.by ? ` · ${h.by}` : ''} · {h.what}</span>{h.note ?? '—'}</div>)}
        {!d.history.length && <p className="section-hint">Nothing recorded.</p>}
      </Section>
    </section>
  )
}
