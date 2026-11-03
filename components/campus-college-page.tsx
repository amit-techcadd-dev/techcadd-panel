'use client'
// One college, everything in one place: who it is, its people, its bookings, its seminars, its own calendar, placement drives,
// documents, feedback and messages. Opened from Requests (Approve or View), Colleges and Bookings.
import { useState, useTransition } from 'react'
import Link from 'next/link'
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Download, ExternalLink, Globe, Mail, MapPin, Pencil, Phone, Radio, Trash2, UserCircle, X } from 'lucide-react'
import { decideContactAction } from '@/app/campus-actions'
import { ACTIVITY, DOC_LABEL, SLOT, STATUS, statusTone } from '@/components/campus-labels'
import { Badge, BookingModal, CalendarLegend, CollegeModal, DeleteCollege, TurnDown, fmtDay, fmtWhen, type Can, type College, type Opt } from '@/components/campus-connect-panel'
import { EmptyState } from '@/components/campus-ui'
import { Err } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import type { BookingRow, CollegeDetail, ContactRow } from '@/modules/campus/service'

type Props = { d: Omit<CollegeDetail, 'college'> & { college: College }; can: Can; staff: Opt[]; branches: Opt[]; mail: string; leadsOpen: boolean }
const VIEWS = ['overview', 'bookings', 'seminars', 'calendar', 'placement', 'documents', 'feedback'] as const
type View = (typeof VIEWS)[number]
const CONTACT_STATUS: Record<string, [string, string]> = { pending: ['Waiting to be verified', 'amber'], active: ['Active', 'green'], rejected: ['Turned down', 'red'], blocked: ['Blocked', 'red'] }
const COLLEGE_STATUS: Record<string, [string, string]> = { pending: ['Waiting to be verified', 'amber'], verified: ['Approved', 'green'], blocked: ['Blocked', 'red'] }
const Empty = ({ cols, text }: { cols: number; text: string }) => <tr><td colSpan={cols}><EmptyState text={text} /></td></tr>

export function CollegePage({ d, can, staff, branches, mail, leadsOpen }: Props) {
  const c = d.college
  const [view, setView] = useState<View>('overview')
  const [open, setOpen] = useState<BookingRow | null>(null)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const router = useNavRouter()
  const [status, tone] = COLLEGE_STATUS[c.status] ?? [c.status, 'slate']
  const waiting = d.bookings.filter((b) => ['submitted', 'under_review', 'reschedule_requested'].includes(b.status)).length
  const labels: Record<View, string> = { overview: 'Overview', bookings: `Bookings${d.bookings.length ? ` (${d.bookings.length})` : ''}`, seminars: `Seminars${d.seminars.length ? ` (${d.seminars.length})` : ''}`, calendar: 'Calendar', placement: `Placement${d.drives.length ? ` (${d.drives.length})` : ''}`, documents: `Documents${d.documents.length ? ` (${d.documents.length})` : ''}`, feedback: `Feedback & messages${d.feedback.length + d.messages.length ? ` (${d.feedback.length + d.messages.length})` : ''}` }
  return (
    <section className="page-container table-page">
      <Link href="/campus-connect?tab=requests" className="cx-back"><ArrowLeft size={15} aria-hidden /> Back to requests</Link>
      {mail === 'sent' && <p className="cc-flash" role="status"><Check size={17} aria-hidden /><span>Approved. They can sign in now: the success e-mail and guide have gone out.</span></p>}
      {(mail === 'off' || mail === 'failed') && <p className="fee-note cx-warn" role="alert">Approved, and they can sign in now, but the e-mail {mail === 'off' ? 'is not set up (Settings → E-mail)' : 'could not be sent'}. Please tell them yourself.</p>}
      <header className="panel cx-head">
        <div className="cx-title">
          <p className="eyebrow">Campus Connect / College</p>
          <h1>{c.name}</h1>
          <p className="cx-meta">
            <span className={`status-badge status-${tone}`}><span className="status-dot" />{status}</span>
            {c.siteHost && <a href={`https://${c.siteHost}`} target="_blank" rel="noreferrer noopener"><Globe size={13} aria-hidden /> {c.siteHost}</a>}
            {(c.city || c.state) && <span><MapPin size={13} aria-hidden /> {[c.city, c.state].filter(Boolean).join(', ')}</span>}
            <span>{c.tier} · Score {c.score}</span>
          </p>
        </div>
        <div className="row-actions">
          {can.update && <button type="button" className="button secondary" onClick={() => setEditing(true)}><Pencil size={14} /> Edit college</button>}
          {can.del && <button type="button" className="button secondary wl-danger" onClick={() => setDeleting(true)}><Trash2 size={14} /> Delete</button>}
        </div>
      </header>
      <div className="pp-cards cx-cards">
        <button type="button" className="pp-card cc-link" onClick={() => setView('bookings')}><span>Waiting for an answer</span><strong className={waiting ? 'text-amber' : ''}>{waiting}</strong><small>{d.bookings.length} booking{d.bookings.length === 1 ? '' : 's'} in all</small></button>
        <button type="button" className="pp-card cc-link" onClick={() => setView('calendar')}><span>Coming up</span><strong className="text-green">{c.upcoming}</strong><small>approved or confirmed</small></button>
        <button type="button" className="pp-card cc-link" onClick={() => setView('seminars')}><span>Seminars</span><strong>{d.seminars.length}</strong><small>{d.seminars.reduce((n, s) => n + s.joined, 0)} students signed up</small></button>
        <button type="button" className="pp-card cc-link" onClick={() => setView('bookings')}><span>Completed</span><strong>{c.completed}</strong><small>{c.students} students reached</small></button>
        {leadsOpen ? <Link className="pp-card cc-link" href="/college-leads"><span>College leads</span><strong>{c.leads}</strong><small>Open College Leads</small></Link> : <div className="pp-card"><span>College leads</span><strong>{c.leads}</strong></div>}
      </div>
      <div className="cc-tabs" role="tablist">
        {VIEWS.map((v) => <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{labels[v]}</button>)}
      </div>
      {view === 'overview' && <Overview d={d} can={can} />}
      {view === 'bookings' && <Bookings d={d} onOpen={setOpen} />}
      {view === 'seminars' && <Seminars d={d} can={can} />}
      {view === 'calendar' && <CollegeCalendar d={d} can={can} onOpen={setOpen} />}
      {view === 'placement' && <Placement d={d} />}
      {view === 'documents' && <Documents d={d} />}
      {view === 'feedback' && <Feedback d={d} />}
      {open && <BookingModal b={open} can={can} branches={branches} staff={staff} onClose={() => setOpen(null)} />}
      {editing && <CollegeModal c={c} branches={branches} staff={staff} onClose={() => setEditing(false)} />}
      {deleting && <DeleteCollege c={c} onClose={() => setDeleting(false)} onDone={() => router.push('/campus-connect')} />}
    </section>
  )
}

function Overview({ d, can }: Pick<Props, 'd' | 'can'>) {
  const router = useNavRouter()
  const c = d.college
  const [turnDown, setTurnDown] = useState<ContactRow | null>(null)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const facts: [string, React.ReactNode][] = [['University', c.university], ['NAAC / NBA', c.accreditation], ['Student strength', c.studentStrength], ['Departments', c.departments], ['Courses offered', c.coursesOffered], ['Placement coordinator', c.placementCoordinator], ['Address', [c.address, c.pincode].filter(Boolean).join(', ')], ['Other contacts', c.otherContacts], ['Branch for its leads', c.branch], ['Relationship manager', c.manager]]
  return <div className="cc-grid">
    <div className="panel cc-wide table-panel">
      <div className="panel-header" style={{ padding: 16 }}><div><h2>People</h2><span>Everyone from this college with a login, or asking for one.</span></div></div>
      <Err msg={err} />
      <div className="table-scroll"><table className="cc-tbl">
        <thead><tr><th>Person</th><th>Role</th><th>Status</th><th>Last sign-in</th>{can.staff && <th style={{ textAlign: 'right' }}>Actions</th>}</tr></thead>
        <tbody>{d.contacts.map((k) => { const [label, tone] = CONTACT_STATUS[k.status]; return <tr key={k.id}>
          <td><strong>{k.name}</strong><small><a href={`tel:${k.phone}`}><Phone size={11} aria-hidden /> {k.phone}</a> · <a href={`mailto:${k.email}`}><Mail size={11} aria-hidden /> {k.email}</a></small></td>
          <td>{k.typeLabel}<small>{[k.designation, k.department].filter(Boolean).join(' · ')}</small></td>
          <td><span className={`status-badge status-${tone}`}><span className="status-dot" />{label}</span>{k.statusReason && <small>{k.statusReason}</small>}</td>
          <td>{k.lastLoginAt ? fmtWhen(k.lastLoginAt) : 'Never'}</td>
          {can.staff && <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
            {k.status !== 'active' && <button type="button" className="filter-button" disabled={pending} onClick={() => start(async () => { const r = await decideContactAction(k.id, 'approve'); if (!r.ok) return setErr(r.error); setErr(''); router.push(`/campus-connect/college/${r.data!.collegeId}?mail=${r.data!.mail ?? ''}`); router.refresh() })}><Check size={13} /> Approve</button>}
            {k.status === 'pending' && <button type="button" className="filter-button" disabled={pending} onClick={() => setTurnDown(k)}><X size={13} /> Turn down</button>}
          </div></td>}
        </tr> })}{!d.contacts.length && <Empty cols={can.staff ? 5 : 4} text="Nobody from this college has signed up yet." />}</tbody>
      </table></div>
    </div>
    <div className="panel" style={{ padding: 18 }}>
      <div className="panel-header"><div><h2>College details</h2></div></div>
      <dl className="wl-facts">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {!facts.some(([, v]) => v) && <p className="section-hint">No details yet. They can fill them in under My College Profile, or press Edit college.</p>}
    </div>
    <div className="panel" style={{ padding: 18 }}>
      <div className="panel-header"><div><h2>Latest updates</h2><span>What this college has been told.</span></div></div>
      {d.notices.slice(0, 6).map((n) => <div key={n.id} className="cc-row"><div><strong>{n.title}</strong>{n.body && <small className="cc-pre">{n.body}</small>}</div><small>{fmtDay(n.createdAt)}</small></div>)}
      {!d.notices.length && <p className="section-hint">Nothing yet.</p>}
    </div>
    {turnDown && <TurnDown c={turnDown} onClose={() => setTurnDown(null)} />}
  </div>
}

function Bookings({ d, onOpen }: { d: Props['d']; onOpen: (b: BookingRow) => void }) {
  return <div className="panel table-panel"><div className="table-scroll"><table className="cc-tbl">
    <thead><tr><th>Booking</th><th>Activity</th><th>Date</th><th>Students</th><th>Team</th><th>Status</th><th /></tr></thead>
    <tbody>{d.bookings.map((b) => <tr key={b.id}>
      <td><span className="id-text">{b.bookingNo}</span><small>{fmtDay(b.createdAt)}</small></td>
      <td>{ACTIVITY[b.activity].label}<small>{b.topic ?? b.programme ?? ''}</small>{b.eventId && <small className="cx-sem"><Radio size={11} aria-hidden /> Runs as a seminar</small>}</td>
      <td>{fmtDay(b.confirmedDate ?? b.preferredDate)}<small>{SLOT[b.confirmedTime ?? b.preferredTime]}</small>{b.rescheduleDate && <small className="text-amber">Asks for {fmtDay(b.rescheduleDate)}</small>}</td>
      <td>{b.studentsAttended ?? b.expectedStrength ?? '—'}<small>{b.studentsAttended != null ? 'attended' : b.expectedStrength != null ? 'expected' : ''}</small></td>
      <td>{b.assigned ?? '—'}<small>{b.branch ?? ''}</small></td>
      <td><Badge s={b.status} /></td>
      <td><button type="button" className="filter-button" onClick={() => onOpen(b)}>Open</button></td>
    </tr>)}{!d.bookings.length && <Empty cols={7} text="No bookings from this college yet." />}</tbody>
  </table></div></div>
}

function Seminars({ d, can }: Pick<Props, 'd' | 'can'>) {
  return <div className="panel table-panel">
    <div className="panel-header" style={{ padding: 16 }}><div><h2>Seminars</h2><span>Seminars and workshops held for this college, with who joined. To make one, open a booking and press Run as seminar.</span></div></div>
    <div className="table-scroll"><table className="cc-tbl">
      <thead><tr><th>Seminar</th><th>When</th><th>Signed up</th><th>Certificates</th><th>Leads</th><th>Sign-ups</th><th /></tr></thead>
      <tbody>{d.seminars.map((s) => <tr key={s.id}>
        <td><strong>{s.title}</strong><small>{s.kindLabel}{s.bookingNo ? ` · ${s.bookingNo}` : ''}{s.hasQuiz ? ' · with quiz' : ''}</small></td>
        <td>{fmtWhen(s.startsAt)}<small>{s.venue ?? ''}</small></td>
        <td>{s.joined}</td><td>{s.certified}</td><td>{s.leads}</td>
        <td>{s.open ? <span className="status-badge status-green"><span className="status-dot" />Open</span> : <span className="status-badge status-slate"><span className="status-dot" />Closed</span>}</td>
        <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>{can.eventOpen && <Link className="filter-button" href={`/events/${s.id}`}><Radio size={13} /> Open seminar</Link>}<a className="filter-button" href={`/e/${s.token}`} target="_blank" rel="noreferrer noopener"><ExternalLink size={13} /> Student page</a></div></td>
      </tr>)}{!d.seminars.length && <Empty cols={7} text="No seminars for this college yet." />}</tbody>
    </table></div>
  </div>
}

function CollegeCalendar({ d, can, onOpen }: { d: Props['d']; can: Can; onOpen: (b: BookingRow) => void }) {
  const now = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 7)
  const next = [...d.bookings.map((b) => b.confirmedDate ?? b.preferredDate), ...d.seminars.map((s) => s.day)].filter((x) => x.slice(0, 7) >= now).sort()[0]
  const [month, setMonth] = useState((next ?? now).slice(0, 7))
  const shift = (by: number) => { const [y, m] = month.split('-').map(Number); setMonth(new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7)) }
  const [y, m] = month.split('-').map(Number)
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), total = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const live = d.bookings.filter((b) => !['cancelled', 'rejected', 'draft'].includes(b.status))
  const seminarIds = new Set(d.seminars.map((s) => s.id))
  return <div className="panel" style={{ padding: 18 }}>
    <div className="cc-cal-head"><button type="button" className="filter-button icon-only" aria-label="Previous month" onClick={() => shift(-1)}><ChevronLeft size={16} /></button><h2>{new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h2><button type="button" className="filter-button icon-only" aria-label="Next month" onClick={() => shift(1)}><ChevronRight size={16} /></button></div>
    <div className="cc-master">
      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x) => <b key={x}>{x}</b>)}
      {Array.from({ length: lead }, (_, i) => <span key={`x${i}`} />)}
      {Array.from({ length: total }, (_, i) => {
        const date = `${month}-${String(i + 1).padStart(2, '0')}`
        return <div key={date} className="cc-mday"><span>{i + 1}</span>
          {d.seminars.filter((s) => s.day === date).map((s) => can.eventOpen
            ? <Link key={s.id} href={`/events/${s.id}`} className="chip sem" title={`${s.kindLabel}: ${s.title}`}><Radio size={11} aria-hidden /><span>{s.title}</span></Link>
            : <span key={s.id} className="chip sem" title={`${s.kindLabel}: ${s.title}`}><Radio size={11} aria-hidden /><span>{s.title}</span></span>)}
          {live.filter((b) => (b.confirmedDate ?? b.preferredDate) === date && !(b.eventId && seminarIds.has(b.eventId))).map((b) => <button key={b.id} type="button" className={`chip ${statusTone(b.status)}`} title={`${ACTIVITY[b.activity].label} (${STATUS[b.status]})`} onClick={() => onOpen(b)}>{ACTIVITY[b.activity].label}</button>)}
        </div>
      })}
    </div>
    <CalendarLegend />
  </div>
}

function Placement({ d }: { d: Props['d'] }) {
  return <div className="panel table-panel">
    <div className="panel-header" style={{ padding: 16 }}><div><h2>Placement drives</h2><span>Drives for this college, and those open to every college. Add or change them under the Placement tab.</span></div><Link className="button secondary" href="/campus-connect?tab=placement">Open Placement</Link></div>
    <div className="table-scroll"><table className="cc-tbl">
      <thead><tr><th>Company</th><th>For</th><th>Package</th><th>Register by</th><th>Drive date</th><th>Registered</th></tr></thead>
      <tbody>{d.drives.map((x) => <tr key={x.id}><td><strong>{x.company}</strong><small>{x.jobRole}</small></td><td>{x.college ?? 'Every college'}</td><td>{x.ctc ?? '—'}</td><td>{fmtDay(x.deadline)}</td><td>{fmtDay(x.driveDate)}</td><td>{x.registered}</td></tr>)}
        {!d.drives.length && <Empty cols={6} text="No placement drives yet." />}</tbody>
    </table></div>
  </div>
}

function Documents({ d }: { d: Props['d'] }) {
  return <div className="panel table-panel">
    <div className="panel-header" style={{ padding: 16 }}><div><h2>Documents</h2><span>What this college can see. Upload under the Documents tab.</span></div><Link className="button secondary" href="/campus-connect?tab=documents">Open Documents</Link></div>
    <div className="table-scroll"><table className="cc-tbl">
      <thead><tr><th>Document</th><th>Type</th><th>Booking</th><th>Added</th><th /></tr></thead>
      <tbody>{d.documents.map((x) => <tr key={x.id}><td><strong>{x.title}</strong><small>{x.fileName}</small></td><td>{DOC_LABEL[x.kind]}</td><td>{x.bookingNo ?? '—'}</td><td>{fmtDay(x.createdAt)}</td><td style={{ textAlign: 'right' }}><a className="filter-button" href={`/campus-files/${x.id}`} target="_blank" rel="noreferrer noopener"><Download size={13} /> Open</a></td></tr>)}
        {!d.documents.length && <Empty cols={5} text="No documents yet." />}</tbody>
    </table></div>
  </div>
}

function Feedback({ d }: { d: Props['d'] }) {
  return <div className="cc-grid">
    <div className="panel" style={{ padding: 18 }}>
      <div className="panel-header"><div><h2>Feedback</h2><span>{d.college.rating != null ? `Average rating ${d.college.rating} out of 5` : 'Ratings for completed activities.'}</span></div></div>
      {d.feedback.map((f) => <div key={f.id} className="cc-row cc-msg"><div><strong>{ACTIVITY[f.activity].label} · {f.overall}/5</strong><small>{f.bookingNo} · {fmtDay(f.createdAt)} · Content {f.content}/5 · Speaker {f.speaker}/5</small>{f.suggestions && <p>{f.suggestions}</p>}</div></div>)}
      {!d.feedback.length && <p className="section-hint">No feedback yet.</p>}
    </div>
    <div className="panel" style={{ padding: 18 }}>
      <div className="panel-header"><div><h2>Messages</h2><span>Answer these under the Feedback &amp; messages tab.</span></div><Link className="filter-button" href="/campus-connect?tab=inbox">Open</Link></div>
      {d.messages.map((m) => <div key={m.id} className="cc-row cc-msg"><div><strong>{m.subject}</strong><small><UserCircle size={11} aria-hidden /> {m.contact ?? ''} · {fmtWhen(m.createdAt)}</small><p>{m.body}</p>{m.reply ? <p className="cc-reply"><b>Answer:</b> {m.reply}</p> : <span className="status-badge status-amber"><span className="status-dot" />Waiting for an answer</span>}</div></div>)}
      {!d.messages.length && <p className="section-hint">No messages yet.</p>}
    </div>
  </div>
}
