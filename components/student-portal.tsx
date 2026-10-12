'use client'
// The student portal: one page in tabs (in the address as ?tab=). Home (notices, what's next), Course (batch, trainer,
// branch contact), Fees (plan and receipts), Attendance (every class), Grades, Documents (ID card, certificate,
// letters, profile), Help (tickets to the branch) and Account. A student with several enrolments picks one on top.
import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  Award, BadgeCheck, BookOpen, CalendarCheck, ChevronDown, CircleHelp, Clock, FileText, GraduationCap, Home, IdCard, LifeBuoy, LogOut,
  Mail, MapPin, Megaphone, Phone, Pin, Printer, Receipt, Send, ShieldCheck, User, Wallet,
} from 'lucide-react'
import { closeTicketAction, raiseTicketAction, replyTicketAction, requestCertificateAction, ticketMessagesAction } from '@/app/actions'
import { logoutAction } from '@/app/login/actions'
import { ChangePasswordForm } from '@/components/change-password'
import { Err } from '@/components/modal'
import { PortalProfile } from '@/components/portal-profile'
import { WEEKDAYS } from '@/components/timetable'
import { paymentChannel } from '@/modules/fees/plan'
import type { MyProfile, PortalItem } from '@/modules/portal/service'
import type { Study } from '@/modules/portal/study'
import type { Announcement, TicketMessage, TicketRow } from '@/modules/support/service'

const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')
const fmt = (d: string | null) => (d ? new Date(d.length > 10 ? d : `${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const todayIso = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)

/** The profile block (photo, Aadhaar) draws its own box: the same look as the portal cards. */
const PROFILE_CARD: React.CSSProperties = { background: '#fff', border: '1px solid var(--line)', borderRadius: 18, padding: 18, marginBottom: 14, boxShadow: 'var(--shadow)' }

const TABS = [
  ['home', 'Home', Home], ['course', 'Course', BookOpen], ['fees', 'Fees', Wallet], ['attendance', 'Attendance', CalendarCheck],
  ['grades', 'Grades', Award], ['documents', 'Documents', FileText], ['help', 'Help', LifeBuoy], ['account', 'Account', User],
] as const
type Tab = (typeof TABS)[number][0]

type Props = {
  name: string; email: string; items: PortalItem[]; study: Study[]; profile: MyProfile | null
  announcements: Announcement[]; tickets: TicketRow[]; categories: { key: string; label: string }[]
}

export function StudentPortal(p: Props) {
  const router = useRouter()
  const asked = useSearchParams().get('tab')
  const [tab, setTab] = useState<Tab>((TABS.find((t) => t[0] === asked)?.[0] ?? 'home') as Tab)
  const [regId, setRegId] = useState(p.study[0]?.registrationId ?? p.items[0]?.fee.registrationId ?? '')
  const [msg, setMsg] = useState('')
  const go = (t: Tab) => {
    setTab(t)
    try { const u = new URL(window.location.href); u.searchParams.set('tab', t); window.history.replaceState(null, '', u) } catch { /* ignore */ }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const s = p.study.find((x) => x.registrationId === regId) ?? p.study[0] ?? null
  const item = p.items.find((x) => x.fee.registrationId === regId) ?? p.items[0] ?? null
  const say = (m: string) => { setMsg(m); router.refresh() }
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(''), 6000); return () => clearTimeout(t) }, [msg])
  const first = p.name.split(' ')[0]
  const waiting = p.tickets.filter((t) => t.status === 'answered').length

  return (
    <main className="sp">
      <header className="sp-top">
        <div className="sp-top-in">
          <div className="sp-brand"><GraduationCap size={22} /><div><strong>techcadd</strong><small>Student portal</small></div></div>
          <div className="sp-me">
            {p.profile?.photoId ? <img src={`/documents/${p.profile.photoId}`} alt="" className="sp-avatar" /> : <span className="sp-avatar sp-initials">{p.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>}
            <div className="sp-me-text"><strong>{p.name}</strong><small>{s?.regNo ?? p.email}</small></div>
            <form action={logoutAction}><button className="sp-icon-btn" type="submit" title="Sign out" aria-label="Sign out"><LogOut size={17} /></button></form>
          </div>
        </div>
        <nav className="sp-tabs" aria-label="Portal sections">
          {TABS.map(([k, l, I]) => (
            <button key={k} type="button" className={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}>
              <I size={16} /> {l}{k === 'help' && waiting > 0 && <b className="sp-dot">{waiting}</b>}
            </button>
          ))}
        </nav>
      </header>

      <div className="sp-body">
        {msg && <div role="status" className="sp-toast">{msg}</div>}
        {p.study.length > 1 && (
          <div className="sp-enrol">
            <span>Course:</span>
            {p.study.map((x) => <button key={x.registrationId} type="button" className={x.registrationId === regId ? 'on' : ''} onClick={() => setRegId(x.registrationId)}>{x.course} <small>{x.regNo}</small></button>)}
          </div>
        )}
        {!s || !item ? (
          <div className="sp-card sp-empty"><GraduationCap size={34} /><h2>No enrolment yet</h2><p>We could not find a course on your account. Please contact your branch office.</p></div>
        ) : (
          <>
            {tab === 'home' && <HomeTab p={p} s={s} item={item} first={first} go={go} say={say} />}
            {tab === 'course' && <CourseTab s={s} />}
            {tab === 'fees' && <FeesTab s={s} item={item} />}
            {tab === 'attendance' && <AttendanceTab s={s} min={item.cert?.eligibility.minAttendancePct ?? 80} />}
            {tab === 'grades' && <GradesTab s={s} />}
            {tab === 'documents' && <DocumentsTab p={p} s={s} item={item} say={say} />}
            {tab === 'help' && <HelpTab p={p} s={s} say={say} />}
            {tab === 'account' && <AccountTab p={p} s={s} />}
          </>
        )}
      </div>
    </main>
  )
}

// ---- pieces

const Card = ({ title, icon: I, children, aside }: { title: string; icon?: typeof Home; children: React.ReactNode; aside?: React.ReactNode }) => (
  <section className="sp-card"><div className="sp-card-head"><h2>{I && <I size={17} />}{title}</h2>{aside}</div>{children}</section>
)
const Stat = ({ label, value, sub, tone, onClick }: { label: string; value: string; sub?: string; tone?: 'good' | 'warn' | 'bad'; onClick?: () => void }) => (
  <button type="button" className={`sp-stat${tone ? ` ${tone}` : ''}`} onClick={onClick} disabled={!onClick}><small>{label}</small><strong>{value}</strong>{sub && <span>{sub}</span>}</button>
)
const Bar = ({ pct, tone }: { pct: number; tone?: 'good' | 'warn' | 'bad' }) => <div className={`sp-bar${tone ? ` ${tone}` : ''}`}><i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></div>
const timing = (b: Study['batches'][number]) => (b.days?.length && b.start ? `${b.days.map((d) => WEEKDAYS[d - 1]).join(', ')} · ${b.start}–${b.end}` : b.timing ?? 'Timing to be announced')

/** The next class day of the student's batches, from today. */
function nextClass(s: Study) {
  const now = new Date(Date.now() + 5.5 * 3600_000)
  for (let add = 0; add < 8; add++) {
    const d = new Date(now.getTime() + add * 86400_000)
    const wd = ((d.getUTCDay() + 6) % 7) + 1 // 1 = Monday
    const hm = d.toISOString().slice(11, 16)
    const b = s.batches.filter((x) => x.days?.includes(wd) && x.start && (add > 0 || (x.end ?? x.start) > hm)).sort((x, y) => (x.start! < y.start! ? -1 : 1))[0]
    if (b) return { batch: b, day: add === 0 ? 'Today' : add === 1 ? 'Tomorrow' : WEEKDAYS[wd - 1] }
  }
  return null
}

function Announcements({ list }: { list: Announcement[] }) {
  const [open, setOpen] = useState<string | null>(list[0]?.id ?? null)
  if (!list.length) return <p className="sp-muted">No notices right now.</p>
  return (
    <div className="sp-notices">
      {list.map((a) => (
        <div key={a.id} className={`sp-notice${a.pinned ? ' pinned' : ''}`}>
          <button type="button" onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id}>
            <span>{a.pinned && <Pin size={13} />}<strong>{a.title}</strong><small>{fmt(a.createdAt)}{a.branch ? '' : ' · All branches'}</small></span>
            <ChevronDown size={16} className={open === a.id ? 'flip' : ''} />
          </button>
          {open === a.id && <p>{a.body}</p>}
        </div>
      ))}
    </div>
  )
}

// ---- tabs

function HomeTab({ p, s, item, first, go, say }: { p: Props; s: Study; item: PortalItem; first: string; go: (t: Tab) => void; say: (m: string) => void }) {
  const f = item.fee, el = item.cert?.eligibility
  const next = nextClass(s)
  const attTone = !s.attendance.sessions ? undefined : s.attendance.pct >= (el?.minAttendancePct ?? 80) ? 'good' : 'warn'
  const certLabel = item.cert?.certificateId ? (item.cert.revoked ? 'Revoked' : 'Issued') : item.cert?.requestStatus === 'pending' ? 'Requested' : el?.eligible ? 'Ready to request' : 'In progress'
  return (
    <>
      <section className="sp-hero">
        <div><small>Welcome back</small><h1>Hello, {first} 👋</h1><p>{s.course} · {s.branch.name}</p></div>
        <div className="sp-hero-tags"><span>{s.regNo}</span><span className="cap">{s.status.replace('_', ' ')}</span></div>
      </section>
      {p.profile && p.profile.pending.length > 0 && <PortalProfile name={p.name} profile={p.profile} card={PROFILE_CARD} onMsg={say} />}
      <div className="sp-stats">
        <Stat label="Attendance" value={s.attendance.sessions ? `${s.attendance.pct}%` : '—'} sub={s.attendance.sessions ? `${s.attendance.present} of ${s.attendance.sessions} classes` : 'No classes marked yet'} tone={attTone} onClick={() => go('attendance')} />
        <Stat label={f.balance > 0 ? 'Fees due' : 'Fees'} value={f.balance > 0 ? inr(f.balance) : 'Paid'} sub={f.nextDue ? `${inr(f.nextDueAmount ?? 0)} by ${fmt(f.nextDue)}` : f.balance > 0 ? 'Balance left' : 'Nothing left to pay'} tone={f.daysOverdue > 0 ? 'bad' : f.balance > 0 ? undefined : 'good'} onClick={() => go('fees')} />
        <Stat label="Next class" value={next ? next.day : '—'} sub={next ? `${next.batch.start}–${next.batch.end}${next.batch.room ? ` · Room ${next.batch.room}` : ''}` : s.batches.length ? 'See your timetable' : 'Batch not assigned yet'} onClick={() => go('course')} />
        <Stat label="Certificate" value={certLabel} sub={item.cert?.certNo ?? (el?.eligible ? 'All set' : `${el?.reasons.length ?? 0} thing${el?.reasons.length === 1 ? '' : 's'} left`)} tone={item.cert?.certificateId && !item.cert.revoked ? 'good' : undefined} onClick={() => go('documents')} />
      </div>
      {f.daysOverdue > 0 && <div className="sp-alert bad"><Wallet size={16} /> Your installment of {inr(f.nextDueAmount ?? 0)} was due on {fmt(f.nextDue)} ({f.daysOverdue} days ago). Please pay at the branch office.</div>}
      <div className="sp-grid">
        <Card title="Notice board" icon={Megaphone}><Announcements list={p.announcements} /></Card>
        <Card title="Quick links" icon={ShieldCheck}>
          <div className="sp-links">
            <a href={`/registrations/${s.registrationId}/id-card`} target="_blank" rel="noreferrer"><IdCard size={18} /> My ID card</a>
            <button type="button" onClick={() => go('fees')}><Receipt size={18} /> Fee receipts</button>
            <button type="button" onClick={() => go('attendance')}><CalendarCheck size={18} /> My attendance</button>
            <button type="button" onClick={() => go('grades')}><Award size={18} /> My grades</button>
            <button type="button" onClick={() => go('documents')}><BadgeCheck size={18} /> Certificate & letters</button>
            <button type="button" onClick={() => go('help')}><LifeBuoy size={18} /> Ask the branch</button>
          </div>
        </Card>
      </div>
    </>
  )
}

function CourseTab({ s }: { s: Study }) {
  const start = s.joinedOn ?? s.enrolledOn
  const total = s.endsOn ? (new Date(s.endsOn).getTime() - new Date(start).getTime()) : 0
  const pct = total > 0 ? Math.round(((Date.now() - new Date(start).getTime()) / total) * 100) : 0
  return (
    <>
      <Card title="My course" icon={BookOpen}>
        <h3 className="sp-course">{s.course}</h3>
        {s.department && <p className="sp-muted" style={{ marginTop: -6 }}>{s.department}</p>}
        <dl className="sp-dl">
          <div><dt>Registration no.</dt><dd>{s.regNo}</dd></div>
          <div><dt>Enrolled on</dt><dd>{fmt(s.enrolledOn)}</dd></div>
          <div><dt>Classes started</dt><dd>{fmt(s.joinedOn)}</dd></div>
          <div><dt>Course ends</dt><dd>{fmt(s.endsOn)}</dd></div>
          <div><dt>Course length</dt><dd>{s.courseHours ? `${s.courseHours} hours` : '—'}</dd></div>
          <div><dt>Class mode</dt><dd>{s.classMode ?? '—'}</dd></div>
        </dl>
        {s.endsOn && <><div className="sp-progress-label"><span>Course progress</span><span>{Math.max(0, Math.min(100, pct))}%</span></div><Bar pct={pct} tone="good" /></>}
      </Card>
      <Card title="My batch & trainer" icon={GraduationCap}>
        {!s.batches.length ? <p className="sp-muted">You have not been put in a batch yet. Your branch will do it soon; ask on Help if it takes long.</p> : s.batches.map((b) => (
          <div key={b.name} className="sp-batch">
            <div><strong>{b.name}</strong><span><Clock size={14} /> {timing(b)}{b.room ? ` · Room ${b.room}` : ''}</span></div>
            <div className="sp-trainer">
              <span className="sp-avatar sp-initials small">{(b.trainer ?? '?').split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
              <div><small>Trainer</small><strong>{b.trainer ?? 'To be assigned'}</strong>
                {b.trainerEmail && <a href={`mailto:${b.trainerEmail}`}><Mail size={13} /> {b.trainerEmail}</a>}
                {b.trainerPhone && <a href={`tel:${b.trainerPhone}`}><Phone size={13} /> {b.trainerPhone}</a>}
              </div>
            </div>
          </div>
        ))}
      </Card>
      <BranchCard s={s} />
    </>
  )
}

function BranchCard({ s }: { s: Study }) {
  const b = s.branch
  return (
    <Card title="Your branch" icon={MapPin}>
      <p style={{ margin: '0 0 8px' }}><strong>{b.name}</strong>{(b.address || b.city) && <><br /><span className="sp-muted">{[b.address, b.city].filter(Boolean).join(', ')}</span></>}</p>
      <div className="sp-contact">
        {b.phone && <a href={`tel:${b.phone}`}><Phone size={14} /> {b.phone}</a>}
        {b.email && <a href={`mailto:${b.email}`}><Mail size={14} /> {b.email}</a>}
      </div>
    </Card>
  )
}

function FeesTab({ s, item }: { s: Study; item: PortalItem }) {
  const f = item.fee
  const total = f.charged - f.discounted
  const today = todayIso()
  return (
    <>
      <div className="sp-stats three">
        <Stat label="Total fees" value={inr(total)} sub={f.discounted ? `after ${inr(f.discounted)} discount` : undefined} />
        <Stat label="Paid" value={inr(f.paid)} tone="good" sub={total ? `${Math.round((f.paid / total) * 100)}% of the fees` : undefined} />
        <Stat label="Balance" value={f.balance > 0 ? inr(f.balance) : 'Nothing due'} tone={f.daysOverdue > 0 ? 'bad' : f.balance > 0 ? 'warn' : 'good'} sub={f.nextDue ? `Next: ${inr(f.nextDueAmount ?? 0)} by ${fmt(f.nextDue)}` : undefined} />
      </div>
      {total > 0 && <div className="sp-card"><div className="sp-progress-label"><span>Paid so far</span><span>{inr(f.paid)} of {inr(total)}</span></div><Bar pct={(f.paid / total) * 100} tone="good" /></div>}
      <Card title="Payment plan" icon={CalendarCheck}>
        {!s.installments.length ? <p className="sp-muted">{f.balance > 0 ? 'No installment dates are set. Ask the branch office about your payment plan.' : 'Your fees are fully paid.'}</p> : (
          <div className="sp-table"><table>
            <thead><tr><th>Due date</th><th>Amount</th><th>Status</th></tr></thead>
            <tbody>{s.installments.map((i, k) => {
              const st = i.status === 'paid' ? ['Paid', 'good'] : i.dueDate < today ? ['Overdue', 'bad'] : ['Upcoming', '']
              return <tr key={k}><td>{fmt(i.dueDate)}</td><td>{inr(i.amount)}</td><td><span className={`sp-pill ${st[1]}`}>{st[0]}</span></td></tr>
            })}</tbody>
          </table></div>
        )}
      </Card>
      <Card title="Receipts" icon={Receipt}>
        {!item.receipts.length ? <p className="sp-muted">No payments yet.</p> : item.receipts.map((r) => {
          const online = paymentChannel(r.mode) === 'online'
          return (
            <div key={r.receiptNo} className="sp-row">
              <div><strong>{inr(r.amount)}</strong><small>{fmt(r.paidAt)} · {r.receiptNo} · {r.paperSlip ? `Paper slip · ${r.mode}` : online ? 'Online' : r.mode}</small></div>
              <div className="sp-row-actions">
                <a href={`/receipts/${encodeURIComponent(r.receiptNo)}`} target="_blank" rel="noreferrer">View</a>
                <a href={`/receipts/${encodeURIComponent(r.receiptNo)}/pdf`}>Download</a>
              </div>
            </div>
          )
        })}
        <p className="sp-muted" style={{ margin: '10px 0 0', fontSize: 12 }}>All fees are non-refundable. Every receipt has a QR code anyone can scan to check it.</p>
      </Card>
    </>
  )
}

function AttendanceTab({ s, min }: { s: Study; min: number }) {
  const months = useMemo(() => [...new Set(s.classes.map((c) => c.date.slice(0, 7)))], [s.classes])
  const [month, setMonth] = useState(months[0] ?? '')
  const list = s.classes.filter((c) => c.date.startsWith(month))
  const tone = !s.attendance.sessions ? undefined : s.attendance.pct >= min ? 'good' : 'warn'
  const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
  return (
    <>
      <div className="sp-stats three">
        <Stat label="Attendance" value={s.attendance.sessions ? `${s.attendance.pct}%` : '—'} tone={tone} sub={`${min}% needed for the certificate`} />
        <Stat label="Present" value={String(s.attendance.present)} tone="good" sub="classes" />
        <Stat label="Absent" value={String(s.attendance.sessions - s.attendance.present)} tone={s.attendance.sessions - s.attendance.present ? 'bad' : undefined} sub="classes" />
      </div>
      {s.attendance.sessions > 0 && <div className="sp-card"><div className="sp-progress-label"><span>Your attendance</span><span>{s.attendance.pct}% (need {min}%)</span></div><Bar pct={s.attendance.pct} tone={tone} /></div>}
      <Card title="Class by class" icon={CalendarCheck} aside={months.length > 1 ? <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</select> : undefined}>
        {!s.classes.length ? <p className="sp-muted">No class has been marked yet. Your trainer marks attendance after each class.</p> : (
          <div className="sp-table"><table>
            <thead><tr><th>Date</th><th>Topic</th><th>Batch</th><th>Status</th></tr></thead>
            <tbody>{list.map((c, k) => (
              <tr key={k}><td>{new Date(`${c.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</td><td>{c.topic ?? '—'}</td><td>{c.batch}</td>
                <td><span className={`sp-pill ${c.present ? 'good' : 'bad'}`}>{c.present ? 'Present' : 'Absent'}</span></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </>
  )
}

function GradesTab({ s }: { s: Study }) {
  const marked = s.grades.filter((g) => g.kind !== 'capstone' && g.score != null && g.maxScore)
  const avg = marked.length ? Math.round(marked.reduce((a, g) => a + (g.score! / g.maxScore!) * 100, 0) / marked.length) : null
  const cap = s.grades.filter((g) => g.kind === 'capstone')
  const label = { assignment: 'Assignment', test: 'Test', capstone: 'Capstone project' } as const
  return (
    <>
      <div className="sp-stats three">
        <Stat label="Average score" value={avg == null ? '—' : `${avg}%`} tone={avg == null ? undefined : avg >= 60 ? 'good' : 'warn'} sub={`${marked.length} graded`} />
        <Stat label="Tests & assignments" value={String(marked.length)} />
        <Stat label="Capstone project" value={cap.some((c) => c.approved) ? 'Approved' : cap.length ? 'Submitted' : 'Not yet'} tone={cap.some((c) => c.approved) ? 'good' : undefined} sub="needed for the certificate" />
      </div>
      <Card title="All grades" icon={Award}>
        {!s.grades.length ? <p className="sp-muted">No grades yet. Your trainer adds them after tests and assignments.</p> : (
          <div className="sp-table"><table>
            <thead><tr><th>What</th><th>Title</th><th>Score</th><th>Date</th></tr></thead>
            <tbody>{s.grades.map((g, k) => {
              const pct = g.score != null && g.maxScore ? Math.round((g.score / g.maxScore) * 100) : null
              return (
                <tr key={k}><td>{label[g.kind]}</td><td>{g.title}</td>
                  <td>{g.kind === 'capstone' ? <span className={`sp-pill ${g.approved ? 'good' : ''}`}>{g.approved ? 'Approved' : 'Waiting for approval'}</span>
                    : pct == null ? '—' : <span className={`sp-pill ${pct >= 60 ? 'good' : pct >= 40 ? 'warn' : 'bad'}`}>{g.score} / {g.maxScore} · {pct}%</span>}</td>
                  <td>{fmt(g.at)}</td></tr>
              )
            })}</tbody>
          </table></div>
        )}
      </Card>
    </>
  )
}

function DocumentsTab({ p, s, item, say }: { p: Props; s: Study; item: PortalItem; say: (m: string) => void }) {
  const [pending, start] = useTransition()
  const c = item.cert, el = c?.eligibility
  const issuedLetters = s.letters.filter((l) => l.offerIssuedAt || l.completedAt)
  return (
    <>
      <Card title="ID card" icon={IdCard}>
        <div className="sp-doc"><div><strong>Student ID card</strong><small>With your photo and a QR code to check it. Print it or save it as PDF.</small></div>
          <a className="button primary small" href={`/registrations/${s.registrationId}/id-card`} target="_blank" rel="noreferrer"><Printer size={14} /> Open ID card</a></div>
        {!p.profile?.photoId && <p className="sp-muted" style={{ margin: '8px 0 0' }}>Add your photo below so it shows on the card.</p>}
      </Card>
      <Card title="Course certificate" icon={BadgeCheck}>
        {c?.certificateId && c.verificationHash ? (
          <div className="sp-doc"><div><strong>{c.revoked ? 'Certificate revoked' : 'Certificate issued'}</strong><small>{c.certNo}</small></div>
            <div className="sp-row-actions">
              <a className="button primary small" href={`/verify/${c.verificationHash}/certificate`} target="_blank" rel="noreferrer"><Printer size={14} /> View / print</a>
              {c.projectCertificate && <a className="filter-button" href={`/verify/${c.verificationHash}/certificate?kind=project`} target="_blank" rel="noreferrer">Project certificate</a>}
            </div></div>
        ) : c?.requestStatus === 'pending' ? <p style={{ margin: 0 }}>Your request is with the branch for approval. It appears here once issued.</p>
          : el?.eligible ? (
            <div className="sp-doc"><div><strong>You can ask for your certificate</strong><small>Everything needed is complete.</small></div>
              <button className="button primary small" disabled={pending} onClick={() => start(async () => { const r = await requestCertificateAction(s.registrationId); say(r.ok ? 'Certificate requested. It appears here once approved.' : r.error) })}>{pending ? 'Requesting…' : 'Request certificate'}</button></div>
          ) : (
            <div><p style={{ margin: '0 0 6px' }}>Not available yet. What is left:</p><ul className="sp-todo">{el?.reasons.map((x) => <li key={x}>{x}</li>)}</ul></div>
          )}
      </Card>
      <Card title="Internship letters" icon={FileText}>
        {!issuedLetters.length ? <p className="sp-muted">{s.letters.length ? 'Your internship letters are being prepared. They appear here once issued.' : 'No internship letters on your enrolment.'}</p> : issuedLetters.map((l) => (
          <div key={l.id} className="sp-row">
            <div><strong>Internship · {l.refNo}</strong><small>{l.completedAt ? `Completed ${fmt(l.completedAt)}` : `Selection letter ${fmt(l.offerIssuedAt)}`}</small></div>
            <div className="sp-row-actions">
              {l.offerIssuedAt && <a href={`/letters/${l.id}/internship_offer`} target="_blank" rel="noreferrer">Selection letter</a>}
              {l.completedAt && <a href={`/letters/${l.id}/internship_completion`} target="_blank" rel="noreferrer">Completion certificate</a>}
            </div>
          </div>
        ))}
      </Card>
      {p.profile && <PortalProfile name={p.name} profile={p.profile} card={PROFILE_CARD} onMsg={say} />}
    </>
  )
}

const FAQ = [
  ['How do I pay my fees?', 'Pay at your branch office (cash, card or UPI). Every payment gets a receipt here under Fees, with a QR code anyone can scan to check it.'],
  ['My attendance looks wrong.', 'Your trainer marks attendance after each class. If a class is wrong, raise a ticket (Attendance) with the date.'],
  ['When do I get my certificate?', 'When your fees are paid, attendance is above what is needed and your capstone project is approved, request it under Documents. The branch then issues it.'],
  ['I forgot my password.', 'On the sign-in page choose “Forgot password” and enter your e-mail. You get a link to set a new one.'],
  ['How do I change my photo?', 'Under Documents, upload a new photo. It replaces the old one on your ID card.'],
] as const

function HelpTab({ p, s, say }: { p: Props; s: Study; say: (m: string) => void }) {
  const [raising, setRaising] = useState(!p.tickets.length)
  const [form, setForm] = useState({ category: 'fees', subject: '', body: '' })
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const [open, setOpen] = useState<string | null>(null)
  const raise = () => start(async () => {
    setError('')
    const r = await raiseTicketAction({ registrationId: s.registrationId, category: form.category as never, subject: form.subject, body: form.body })
    if (!r.ok) return setError(r.error)
    setForm({ category: 'fees', subject: '', body: '' }); setRaising(false); say(`Ticket ${r.data!.ticketNo} sent. The branch answers here, and you get an e-mail.`)
  })
  return (
    <>
      <Card title="Ask your branch" icon={LifeBuoy} aside={!raising ? <button className="button primary small" onClick={() => setRaising(true)}><Send size={14} /> New question</button> : undefined}>
        {raising ? (
          <div className="sp-form">
            <label>About<select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{p.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
            <label>Subject<input value={form.subject} maxLength={150} placeholder="e.g. My receipt for October is missing" onChange={(e) => setForm({ ...form, subject: e.target.value })} /></label>
            <label className="wide">Your question<textarea rows={4} value={form.body} maxLength={4000} placeholder="Tell us what you need. Add dates or amounts if it helps." onChange={(e) => setForm({ ...form, body: e.target.value })} /></label>
            <Err msg={error} />
            <div className="sp-form-actions">
              {p.tickets.length > 0 && <button type="button" className="button secondary" onClick={() => setRaising(false)}>Cancel</button>}
              <button type="button" className="button primary" disabled={pending || form.subject.trim().length < 3 || form.body.trim().length < 2} onClick={raise}>{pending ? 'Sending…' : 'Send to the branch'}</button>
            </div>
          </div>
        ) : <p className="sp-muted" style={{ margin: 0 }}>Questions about fees, classes, attendance or your certificate go to your branch office. They answer here.</p>}
      </Card>
      {p.tickets.length > 0 && (
        <Card title="My questions" icon={CircleHelp}>
          {p.tickets.map((t) => (
            <div key={t.id} className="sp-ticket">
              <button type="button" className="sp-ticket-head" onClick={() => setOpen(open === t.id ? null : t.id)} aria-expanded={open === t.id}>
                <span><strong>{t.subject}</strong><small>{t.ticketNo} · {p.categories.find((c) => c.key === t.category)?.label ?? t.category} · {when(t.updatedAt)}</small></span>
                <span className={`sp-pill ${t.status === 'answered' ? 'info' : t.status === 'closed' ? '' : 'warn'}`}>{t.status === 'answered' ? 'Answered' : t.status === 'closed' ? 'Closed' : 'Waiting for branch'}</span>
              </button>
              {open === t.id && <TicketThread t={t} say={say} />}
            </div>
          ))}
        </Card>
      )}
      <BranchCard s={s} />
      <Card title="Common questions" icon={CircleHelp}>
        <div className="sp-faq">{FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
      </Card>
    </>
  )
}

function TicketThread({ t, say }: { t: TicketRow; say: (m: string) => void }) {
  const [msgs, setMsgs] = useState<TicketMessage[] | null>(null)
  const [reply, setReply] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const load = () => ticketMessagesAction(t.id).then((r) => (r.ok ? setMsgs(r.data!) : setError(r.error)))
  useEffect(() => { void load() }, [t.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const send = () => start(async () => { setError(''); const r = await replyTicketAction(t.id, reply); if (!r.ok) return setError(r.error); setReply(''); await load(); say('Sent to the branch') })
  const close = () => start(async () => { const r = await closeTicketAction(t.id); if (!r.ok) return setError(r.error); say(`${t.ticketNo} closed. Thank you!`) })
  return (
    <div className="sp-thread">
      {msgs === null ? <p className="sp-muted">Loading…</p> : msgs.map((m) => (
        <div key={m.id} className={`hd-msg${m.fromStaff ? '' : ' staff'}`}>
          <div className="hd-bubble">{m.body}</div><small>{m.fromStaff ? 'Branch office' : 'You'} · {when(m.at)}</small>
        </div>
      ))}
      <textarea rows={2} value={reply} placeholder={t.status === 'closed' ? 'Write again to open it again…' : 'Write a reply…'} onChange={(e) => { setReply(e.target.value); setError('') }} />
      <Err msg={error} />
      <div className="sp-form-actions">
        {t.status !== 'closed' && <button type="button" className="button secondary small" disabled={pending} onClick={close}>Close — my question is answered</button>}
        <button type="button" className="button primary small" disabled={pending || reply.trim().length < 2} onClick={send}><Send size={13} /> Send</button>
      </div>
    </div>
  )
}

function AccountTab({ p, s }: { p: Props; s: Study }) {
  return (
    <>
      <Card title="My details" icon={User}>
        <dl className="sp-dl">
          <div><dt>Name</dt><dd>{p.name}</dd></div>
          <div><dt>Login e-mail</dt><dd>{p.email}</dd></div>
          <div><dt>Registration no.</dt><dd>{s.regNo}</dd></div>
          <div><dt>Branch</dt><dd>{s.branch.name}</dd></div>
          {p.profile?.aadhaarLast4 && <div><dt>Aadhaar</dt><dd>•••• •••• {p.profile.aadhaarLast4}</dd></div>}
        </dl>
        <p className="sp-muted" style={{ margin: '10px 0 0', fontSize: 12 }}>To correct your name, phone or e-mail, ask your branch under Help.</p>
      </Card>
      <Card title="Change my password" icon={ShieldCheck}><ChangePasswordForm /></Card>
      <form action={logoutAction}><button className="button secondary" type="submit" style={{ width: '100%' }}><LogOut size={16} /> Sign out</button></form>
    </>
  )
}
