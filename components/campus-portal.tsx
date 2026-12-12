'use client'
// The college's portal, with the sidebar from the Campus Connect plan: Dashboard, Book an Activity, Booking Calendar,
// Placement & Recruitment, Training & Technology Catalogue, My College Profile, My Bookings & Activity History,
// Certificates & Documents, Feedback & Suggestions, Notifications & Announcements, Help & Support, and the account.
import { useEffect, useState, useTransition } from 'react'
import Image from 'next/image'
import { Bell, BookOpen, BriefcaseBusiness, Building2, CalendarDays, CalendarPlus, Check, CheckCircle2, ChevronLeft, ChevronRight, ClipboardList, Download, ExternalLink, FileText, FolderOpen, Clock, Headset, LayoutDashboard, LogOut, Mail, Menu, MessageSquare, Phone, Repeat, Star, UserCircle, X } from 'lucide-react'
import { portalCalendarAction, portalCancelBookingAction, portalFeedbackAction, portalMessageAction, portalNoticesSeenAction, portalProfileAction, portalRescheduleAction, portalSaveBookingAction } from '@/app/campus-actions'
import { ChangePasswordForm } from '@/components/change-password'
import { logoutAction } from '@/app/login/actions'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import type { ActivityKind, BookingStatus } from '@/lib/db/schema'
import type { PortalData } from '@/modules/campus/service'
import { ACTIVITY, DOC_LABEL, STATUS, SLOT, statusTone } from '@/components/campus-labels'
import { BookingTrack } from '@/components/campus-track'
import { ACTIVITY_ICON, EmptyState } from '@/components/campus-ui'
import { PhoneInput } from '@/components/phone-input'

type Section = 'dashboard' | 'book' | 'calendar' | 'placement' | 'catalogue' | 'profile' | 'bookings' | 'documents' | 'feedback' | 'notices' | 'help' | 'account'
type Booking = PortalData['bookings'][number]
const NAV: [Section, string, typeof Bell][] = [['dashboard', 'Dashboard', LayoutDashboard], ['book', 'Book an Activity', CalendarPlus], ['calendar', 'Booking Calendar', CalendarDays], ['placement', 'Placement & Recruitment', BriefcaseBusiness], ['catalogue', 'Training & Technology Catalogue', BookOpen], ['profile', 'My College Profile', Building2], ['bookings', 'My Bookings & Activity History', ClipboardList], ['documents', 'Certificates & Documents', FolderOpen], ['feedback', 'Feedback & Suggestions', MessageSquare], ['notices', 'Notifications & Announcements', Bell], ['help', 'Help & Support', Headset]]
/** A day, as the date it says: a full time is shown as its day in India. */
const fmtDay = (d: string | null | undefined) => (!d ? '—' : (d.length > 10 ? new Date(d) : new Date(`${d}T00:00:00+05:30`)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }))
const fmtWhen = (s: string) => new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const OPEN: BookingStatus[] = ['submitted', 'under_review', 'approved', 'confirmed', 'reschedule_requested']
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
const Badge = ({ s }: { s: BookingStatus }) => <span className={`status-badge status-${statusTone(s)}`}><span className="status-dot" />{STATUS[s]}</span>

export function CampusPortal(d: PortalData) {
  const [section, setSection] = useState<Section>('dashboard')
  const [navOpen, setNavOpen] = useState(false)
  const [draft, setDraft] = useState<{ id: string | null; from?: Booking; activity?: ActivityKind; programmeId?: string; date?: string } | null>(null)
  const [flash, setFlash] = useState('')
  const unread = d.notices.filter((n) => n.isNew).length
  const go = (s: Section) => { setSection(s); setNavOpen(false); setFlash(''); window.scrollTo?.({ top: 0 }) }
  const book = (x: { id?: string | null; from?: Booking; activity?: ActivityKind; programmeId?: string; date?: string }) => { setDraft({ id: x.id ?? null, ...x }); go('book') }
  const title = section === 'account' ? 'Profile & Account Settings' : NAV.find(([k]) => k === section)![1]
  return (
    <div className="cc-shell">
      <aside className={`cc-side${navOpen ? ' open' : ''}`}>
        <div className="cc-brand">
          <Image src="/tce.webp" alt="techcadd" width={940} height={270} className="cc-logo" priority />
          <div className="cc-brand-tag"><small>CAMPUS CONNECT | TPO PORTAL</small><span className="cc-online"><span className="cc-dot" />Online</span></div>
          <button type="button" className="cc-close" aria-label="Close menu" onClick={() => setNavOpen(false)}><X size={18} /></button>
        </div>
        <nav aria-label="Campus Connect">
          {NAV.map(([k, label, Icon]) => <button key={k} type="button" className={section === k ? 'on' : ''} aria-current={section === k ? 'page' : undefined} onClick={() => { if (k === 'book') setDraft(null); go(k) }}><Icon size={17} aria-hidden /><span>{label}</span>{k === 'notices' && unread > 0 && <em>{unread}</em>}</button>)}
        </nav>
        <div className="cc-account">
          <button type="button" className={section === 'account' ? 'on' : ''} onClick={() => go('account')}><UserCircle size={24} aria-hidden /><span><b>{d.contact.typeLabel.startsWith('TPO') ? 'TPO Account' : d.contact.name}</b><small>Profile &amp; Account Settings</small></span></button>
          <form action={logoutAction}><button type="submit" aria-label="Sign out" title="Sign out"><LogOut size={17} /></button></form>
        </div>
      </aside>
      {navOpen && <button type="button" className="cc-scrim" aria-label="Close menu" onClick={() => setNavOpen(false)} />}
      <div className="cc-body">
        <header className="cc-top">
          <button type="button" className="cc-burger" aria-label="Open menu" onClick={() => setNavOpen(true)}><Menu size={20} /></button>
          <div className="cc-top-title"><h1>{title}</h1><span>{d.college.name}</span></div>
          <div className="cc-top-tools">
            {section !== 'dashboard' && section !== 'book' && <button type="button" className="button primary" onClick={() => { setDraft(null); go('book') }}><CalendarPlus size={15} aria-hidden /> Book an activity</button>}
            <button type="button" className="cc-bell" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} onClick={() => go('notices')}><Bell size={18} aria-hidden />{unread > 0 && <em>{unread}</em>}</button>
          </div>
        </header>
        <main className="cc-main">
          {flash && <p className="cc-flash" role="status"><CheckCircle2 size={17} aria-hidden /><span>{flash}</span><button type="button" aria-label="Dismiss" onClick={() => setFlash('')}><X size={15} /></button></p>}
          {section === 'dashboard' && <Dashboard d={d} go={go} book={book} unread={unread} />}
          {section === 'book' && <BookForm key={`${draft?.id ?? ''}${draft?.from?.id ?? ''}${draft?.activity ?? ''}${draft?.programmeId ?? ''}${draft?.date ?? ''}`} d={d} draft={draft} done={(msg) => { setDraft(null); go('bookings'); setFlash(msg) }} />}
          {section === 'calendar' && <CalendarView initial={d.calendar} onPick={(date) => book({ date })} />}
          {section === 'placement' && <Placement d={d} book={book} />}
          {section === 'catalogue' && <Catalogue d={d} book={book} />}
          {section === 'profile' && <Profile d={d} />}
          {section === 'bookings' && <Bookings d={d} book={book} go={go} tell={setFlash} />}
          {section === 'documents' && <Documents d={d} />}
          {section === 'feedback' && <FeedbackPage d={d} />}
          {section === 'notices' && <Notices d={d} />}
          {section === 'help' && <Help d={d} />}
          {section === 'account' && <Account d={d} />}
        </main>
      </div>
    </div>
  )
}

function Dashboard({ d, go, book, unread }: { d: PortalData; go: (s: Section) => void; book: (x: { activity?: ActivityKind }) => void; unread: number }) {
  const count = (...s: BookingStatus[]) => d.bookings.filter((b) => s.includes(b.status)).length
  const upcoming = d.bookings.filter((b) => ['approved', 'confirmed', 'reschedule_requested'].includes(b.status) && (b.confirmedDate ?? b.preferredDate) >= today()).sort((a, b) => (a.confirmedDate ?? a.preferredDate).localeCompare(b.confirmedDate ?? b.preferredDate))
  const due = d.bookings.filter((b) => b.status === 'completed' && !b.feedbackGiven)
  const profileDone = !!(d.college.city && d.college.departments && d.college.studentStrength)
  const booked = d.bookings.some((b) => b.status !== 'draft')
  const steps = [
    { done: true, title: 'Your account is verified', about: 'You and your college are set up on Campus Connect.' },
    { done: profileDone, title: 'Complete your college profile', about: 'Your city, departments and student strength help us plan for you.', action: 'Open profile', to: () => go('profile') },
    { done: booked, title: 'Request your first activity', about: 'Pick an activity and a date: we confirm it with you.', action: 'Book an activity', to: () => book({}) },
  ]
  return <>
    <section className="cc-welcome"><div><p>Welcome, {d.contact.name}</p><h2>{d.college.name}</h2><span>{d.college.tier} · Partnership score {d.college.score}</span></div><button type="button" className="button primary" onClick={() => book({})}><CalendarPlus size={15} /> Book an activity</button></section>
    {!(profileDone && booked) && <section className="panel cc-start" aria-label="Getting started">
      <div className="panel-header"><div><h2>Getting started</h2><span>{steps.filter((s) => s.done).length} of {steps.length} done. A couple of minutes, and you are ready.</span></div><a className="filter-button" href={GUIDE} target="_blank" rel="noreferrer noopener"><FileText size={13} /> How-to guide (PDF)</a></div>
      <ol>{steps.map((s) => <li key={s.title} className={s.done ? 'done' : ''}><i>{s.done && <Check size={14} aria-hidden />}</i><div><strong>{s.title}</strong><small>{s.about}</small></div>{!s.done && s.action && <button type="button" className="filter-button" onClick={s.to}>{s.action}</button>}</li>)}</ol>
    </section>}
    <div className="pp-cards cc-cards-5">
      <button type="button" className="pp-card cc-link" onClick={() => go('bookings')}><i className="cc-card-ico"><ClipboardList size={17} aria-hidden /></i><span>Activities booked</span><strong>{d.bookings.filter((b) => b.status !== 'draft').length}</strong><small>{count('draft')} draft{count('draft') === 1 ? '' : 's'}</small></button>
      <button type="button" className="pp-card cc-link" onClick={() => go('bookings')}><i className="cc-card-ico green"><CalendarDays size={17} aria-hidden /></i><span>Upcoming</span><strong className="text-green">{upcoming.length}</strong><small>approved or confirmed</small></button>
      <button type="button" className="pp-card cc-link" onClick={() => go('bookings')}><i className="cc-card-ico amber"><Clock size={17} aria-hidden /></i><span>Waiting for approval</span><strong className="text-amber">{count('submitted', 'under_review', 'reschedule_requested')}</strong><small>with the institute</small></button>
      <button type="button" className="pp-card cc-link" onClick={() => go('bookings')}><i className="cc-card-ico"><CheckCircle2 size={17} aria-hidden /></i><span>Completed</span><strong>{count('completed')}</strong><small>{d.college.students.toLocaleString('en-IN')} students reached</small></button>
      <button type="button" className="pp-card cc-link" onClick={() => go('notices')}><i className="cc-card-ico"><Bell size={17} aria-hidden /></i><span>New notifications</span><strong>{unread}</strong><small>{d.notices.length} in all</small></button>
    </div>
    {due.length > 0 && <div className="fee-note" role="status">{due.length} completed activit{due.length === 1 ? 'y is' : 'ies are'} waiting for your feedback. <button type="button" className="cc-inline" onClick={() => go('feedback')}>Give feedback</button></div>}
    <div className="cc-grid">
      <div className="panel" style={{ padding: 18 }}>
        <div className="panel-header"><div><h2>Upcoming activities</h2><span>The next on your calendar.</span></div></div>
        {upcoming.slice(0, 5).map((b) => <div key={b.id} className="cc-row"><div><strong>{ACTIVITY[b.activity].label}{b.topic ? `: ${b.topic}` : ''}</strong><small>{fmtDay(b.confirmedDate ?? b.preferredDate)} · {SLOT[b.confirmedTime ?? b.preferredTime]} · {b.bookingNo}</small></div><Badge s={b.status} /></div>)}
        {!upcoming.length && <p className="section-hint">Nothing booked yet. Book your first activity: it takes a minute.</p>}
      </div>
      <div className="panel" style={{ padding: 18 }}>
        <div className="panel-header"><div><h2>Your TECHCADD contact</h2><span>Your relationship manager.</span></div></div>
        {d.manager ? <div className="cc-contact"><UserCircle size={36} aria-hidden /><div><strong>{d.manager.name}</strong>{d.manager.phone && <a href={`tel:${d.manager.phone}`}><Phone size={13} /> {d.manager.phone}</a>}<a href={`mailto:${d.manager.email}`}><Mail size={13} /> {d.manager.email}</a></div></div> : <p className="section-hint">A relationship manager will be assigned to your college soon. Until then, use Help &amp; Support.</p>}
      </div>
      <div className="panel cc-wide" style={{ padding: 18 }}>
        <div className="panel-header"><div><h2>Latest notifications</h2></div><button type="button" className="filter-button" onClick={() => go('notices')}>See all</button></div>
        {d.notices.slice(0, 4).map((n) => <div key={n.id} className="cc-row"><div><strong>{n.title}</strong>{n.body && <small className="cc-pre">{n.body}</small>}</div><small>{fmtWhen(n.createdAt)}</small></div>)}
        {!d.notices.length && <p className="section-hint">No notifications yet.</p>}
      </div>
    </div>
  </>
}

const EMPTY_BOOKING = { activity: '' as ActivityKind | '', programmeId: '', topic: '', preferredDate: '', alternateDate: '', preferredTime: 'morning' as 'morning' | 'afternoon' | 'full_day', department: '', targetStudents: '', expectedStrength: '', semester: '', venue: '', requirements: '' }
function BookForm({ d, draft, done }: { d: PortalData; draft: { id: string | null; from?: Booking; activity?: ActivityKind; programmeId?: string; date?: string } | null; done: (msg: string) => void }) {
  const router = useNavRouter()
  const src = draft?.from
  const [f, setF] = useState(() => ({
    ...EMPTY_BOOKING,
    ...(src ? { activity: src.activity, programmeId: src.programmeId ?? '', topic: src.topic ?? '', preferredTime: src.preferredTime, department: src.department ?? '', targetStudents: src.targetStudents ?? '', expectedStrength: src.expectedStrength == null ? '' : String(src.expectedStrength), semester: src.semester ?? '', venue: src.venue ?? '', requirements: src.requirements ?? '' } : {}),
    ...(src && draft?.id ? { preferredDate: src.preferredDate, alternateDate: src.alternateDate ?? '' } : {}),
    ...(draft?.activity ? { activity: draft.activity } : {}), ...(draft?.programmeId ? { programmeId: draft.programmeId } : {}), ...(draft?.date ? { preferredDate: draft.date } : {}),
  }))
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const set = (k: keyof typeof EMPTY_BOOKING) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  const send = (asDraft: boolean) => start(async () => {
    if (!f.activity) return setErr('Choose the activity')
    if (!f.preferredDate) return setErr('Pick the preferred date')
    const r = await portalSaveBookingAction(draft?.id ?? null, { ...f, activity: f.activity }, asDraft)
    if (!r.ok) return setErr(r.error)
    router.refresh()
    done(asDraft ? `Draft ${r.data!.bookingNo} saved: send it whenever you are ready.` : `Request ${r.data!.bookingNo} sent. We will review it and e-mail you as soon as it is approved.`)
  })
  const domains = [...new Set(d.programmes.map((p) => p.domain))]
  return <>
    {!f.activity && <p className="section-hint" style={{ margin: 0 }}>Choose what you would like to organise. We will review your request and confirm the date with you.</p>}
    <div className="cc-activities">
      {(Object.entries(ACTIVITY) as [ActivityKind, { label: string; about: string }][]).map(([k, a]) => { const Icon = ACTIVITY_ICON[k]; return <button key={k} type="button" aria-pressed={f.activity === k} className={f.activity === k ? 'on' : ''} onClick={() => setF({ ...f, activity: k })}><i><Icon size={20} aria-hidden /></i><strong>{a.label}</strong><small>{a.about}</small></button> })}
    </div>
    {f.activity && <form className="panel" style={{ padding: 18 }} onSubmit={(e) => { e.preventDefault(); send(false) }}>
      <div className="panel-header"><div><h2>{ACTIVITY[f.activity].label}</h2><span>Tell us what you would like and when. We review it and confirm the date with you.</span></div></div>
      <p className="cc-who"><UserCircle size={17} aria-hidden /><span><b>{d.contact.name}</b>, {d.college.name} · {d.contact.phone} · {d.contact.email}</span></p>
      <h3 className="cc-h3">What and when</h3>
      <div className="wl-form">
        <label>Programme<select value={f.programmeId} onChange={set('programmeId')}><option value="">Not from the catalogue</option>{domains.map((dm) => <optgroup key={dm} label={dm}>{d.programmes.filter((p) => p.domain === dm).map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</optgroup>)}</select></label>
        <label>Topic<input maxLength={200} value={f.topic} onChange={set('topic')} placeholder="What it should cover" /></label>
        <label>Preferred date<span className="required-mark">*</span><input type="date" required min={today()} value={f.preferredDate} onChange={set('preferredDate')} /></label>
        <label>Alternate date<input type="date" min={today()} value={f.alternateDate} onChange={set('alternateDate')} /></label>
        <label>Preferred time<select value={f.preferredTime} onChange={set('preferredTime')}><option value="morning">Morning</option><option value="afternoon">Afternoon</option><option value="full_day">Full day</option></select></label>
      </div>
      <h3 className="cc-h3">Who and where</h3>
      <div className="wl-form">
        <label>Department<input maxLength={150} value={f.department} onChange={set('department')} placeholder="CSE, IT, Mechanical, Civil…" /></label>
        <label>Target students<input maxLength={150} value={f.targetStudents} onChange={set('targetStudents')} placeholder="B.Tech, BCA, MCA, MBA…" /></label>
        <label>Expected strength<input type="number" min={0} value={f.expectedStrength} onChange={set('expectedStrength')} placeholder="Number of students" /></label>
        <label>Semester / year<input maxLength={60} value={f.semester} onChange={set('semester')} /></label>
        <label>Venue<input maxLength={200} value={f.venue} onChange={set('venue')} placeholder="Auditorium, lab, classroom" /></label>
        <label className="wide">Special requirements<textarea rows={3} maxLength={2000} value={f.requirements} onChange={set('requirements')} /></label>
      </div>
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="button secondary" disabled={pending} onClick={() => send(true)}>Save as draft</button><button className="button primary" disabled={pending}>{pending ? 'Sending…' : 'Submit request'}</button></div>
    </form>}
  </>
}

const STATE: Record<string, [string, string]> = { available: ['Available', 'green'], pending: ['Your request is waiting', 'amber'], full: ['Full or closed', 'red'], mine: ['Your booking', 'blue'] }
function CalendarView({ initial, onPick }: { initial: PortalData['calendar']; onPick: (date: string) => void }) {
  const [month, setMonth] = useState(today().slice(0, 7))
  const [days, setDays] = useState(initial)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const shift = (by: number) => { const [y, m] = month.split('-').map(Number); const next = new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7); setMonth(next); start(async () => { const r = await portalCalendarAction(next); if (r.ok) { setDays(r.data!); setErr('') } else setErr(r.error) }) }
  const [y, m] = month.split('-').map(Number)
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), total = new Date(Date.UTC(y, m, 0)).getUTCDate(), now = today()
  return <div className="panel" style={{ padding: 18 }}>
    <div className="cc-cal-head"><button type="button" className="filter-button icon-only" aria-label="Previous month" disabled={pending || month <= now.slice(0, 7)} onClick={() => shift(-1)}><ChevronLeft size={16} /></button><h2>{new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h2><button type="button" className="filter-button icon-only" aria-label="Next month" disabled={pending} onClick={() => shift(1)}><ChevronRight size={16} /></button></div>
    <Err msg={err} />
    <div className="cc-cal" aria-busy={pending}>
      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x) => <b key={x}>{x}</b>)}
      {Array.from({ length: lead }, (_, i) => <span key={`x${i}`} />)}
      {Array.from({ length: total }, (_, i) => {
        const date = `${month}-${String(i + 1).padStart(2, '0')}`, s = days[date]?.state ?? 'available', past = date < now
        return <button key={date} type="button" className={`cc-day ${past ? 'past' : s}${date === now ? ' today' : ''}`} disabled={past || s === 'full'} title={past ? 'Passed' : STATE[s][0]} aria-label={`${date}: ${past ? 'passed' : STATE[s][0]}`} onClick={() => onPick(date)}><span>{i + 1}</span>{days[date]?.label && !past && <small>{days[date].label}</small>}</button>
      })}
    </div>
    <div className="cc-legend">{Object.entries(STATE).map(([k, [label]]) => <span key={k}><i className={`cc-day ${k}`} />{label}</span>)}<span><i className="cc-day past" />Passed</span></div>
    <p className="section-hint">Choose an available date to start a request. A request is only a request: the date is yours once the institute approves it.</p>
  </div>
}

function Placement({ d, book }: { d: PortalData; book: (x: { activity?: ActivityKind }) => void }) {
  return <>
    {d.drives.length > 0 && <div className="panel-header cc-intro"><div><span>Drives open to your college, with their details and student registration link.</span></div><button type="button" className="button primary" onClick={() => book({ activity: 'placement_drive' })}><CalendarPlus size={15} /> Request a placement drive</button></div>}
    <div className="cc-cards">{d.drives.map((x) => (
      <article key={x.id} className="panel cc-drive">
        <h2>{x.company}</h2><p className="cc-role">{x.jobRole}</p>
        <dl>
          {([['Qualification', x.qualification], ['Eligible branches', x.eligibleBranches], ['Passing-out batch', x.batch], ['Minimum % / CGPA', x.minScore], ['Package (CTC)', x.ctc], ['Location', x.location], ['Selection process', x.selectionProcess], ['Register by', x.deadline && fmtDay(x.deadline)], ['Drive date', x.driveDate && fmtDay(x.driveDate)], ['Interview schedule', x.interviewSchedule]] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        {x.description && <p className="cc-pre section-hint">{x.description}</p>}
        {x.results && <div className="wl-message"><strong>Results</strong><p>{x.results}</p></div>}
        {x.token && <div className="cc-drive-foot"><span><b>{x.registered}</b> students registered</span><a className="filter-button" href={`/e/${x.token}`} target="_blank" rel="noreferrer noopener"><ExternalLink size={13} /> Student registration link</a></div>}
      </article>
    ))}</div>
    {!d.drives.length && <div className="panel"><EmptyState Icon={BriefcaseBusiness} title="No placement drives right now" text="New drives will appear here and in your notifications. You can also ask us to organise one for your college."><button type="button" className="button secondary" onClick={() => book({ activity: 'placement_drive' })}><CalendarPlus size={14} aria-hidden /> Request a placement drive</button></EmptyState></div>}
  </>
}

function Catalogue({ d, book }: { d: PortalData; book: (x: { programmeId?: string; activity?: ActivityKind }) => void }) {
  const [domain, setDomain] = useState('')
  const domains = [...new Set(d.programmes.map((p) => p.domain))]
  return <>
    <div className="pp-tabs"><button type="button" className={!domain ? 'on' : ''} onClick={() => setDomain('')}>All</button>{domains.map((x) => <button key={x} type="button" className={domain === x ? 'on' : ''} onClick={() => setDomain(x)}>{x}</button>)}</div>
    <div className="cc-cards">{d.programmes.filter((p) => !domain || p.domain === domain).map((p) => (
      <article key={p.id} className="panel cc-prog">
        <small>{p.domain}</small><h2>{p.title}</h2>
        {p.description && <p>{p.description}</p>}
        <dl>{([['Learning outcomes', p.outcomes], ['Duration', p.duration], ['Target audience', p.audience], ['Prerequisites', p.prerequisites], ['Mode', p.mode === 'both' ? 'Online or offline' : p.mode === 'online' ? 'Online' : 'Offline'], ['Certificate', p.certificate ? 'Yes' : 'No']] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <button type="button" className="button secondary" onClick={() => book({ programmeId: p.id, activity: 'workshop' })}><CalendarPlus size={14} /> Request a session</button>
      </article>
    ))}</div>
  </>
}

function Profile({ d }: { d: PortalData }) {
  const router = useNavRouter()
  const c = d.college
  const pend = (c.pendingChanges ?? {}) as Record<string, string | number | null>
  const val = (k: string, cur: string | number | null) => String(pend[k] ?? cur ?? '')
  const [me, setMe] = useState({ name: d.contact.name, designation: d.contact.designation ?? '', department: d.contact.department ?? '', phone: d.contact.phone })
  const [f, setF] = useState({ name: val('name', c.name), website: val('website', c.website), address: val('address', c.address), city: val('city', c.city), state: val('state', c.state), pincode: val('pincode', c.pincode), university: val('university', c.university), accreditation: val('accreditation', c.accreditation), departments: val('departments', c.departments), coursesOffered: val('coursesOffered', c.coursesOffered), studentStrength: val('studentStrength', c.studentStrength), placementCoordinator: val('placementCoordinator', c.placementCoordinator), otherContacts: val('otherContacts', c.otherContacts) })
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [pending, start] = useTransition()
  const field = (k: keyof typeof f, label: string, wide = false) => <label className={wide ? 'wide' : ''}>{label}<input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  const fill = [f.website, f.university, f.accreditation, f.studentStrength, f.address, f.city, f.state, f.pincode, f.placementCoordinator, f.departments, f.coursesOffered]
  const percent = Math.round((fill.filter((x) => String(x).trim()).length / fill.length) * 100)
  return <form className="cc-stack" onSubmit={(e) => { e.preventDefault(); setOk(''); start(async () => {
    const r = await portalProfileAction({ me, college: f })
    if (!r.ok) return setErr(r.error)
    setErr(''); setOk(r.data!.waiting ? 'Saved. Your own details changed at once; the college’s changes are waiting for the institute to verify them.' : 'Saved.'); router.refresh()
  }) }}>
    {c.pendingChanges && <p className="fee-note" role="status">Your changes to the college’s details are waiting for the institute to verify them.</p>}
    <div className="panel cc-meter"><div><strong>Your college profile is {percent}% complete</strong><small>{percent === 100 ? 'Thank you: this helps us plan better for you.' : 'The more we know, the better we can plan for your college.'}</small></div><span role="progressbar" aria-label="Profile complete" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${percent}%` }} /></span></div>
    <section className="panel cc-section">
    <div className="panel-header"><div><h2>Your details</h2><span>{d.contact.typeLabel} · {d.contact.email}</span></div></div>
    <div className="wl-form">
      <label>Your name<input required value={me.name} onChange={(e) => setMe({ ...me, name: e.target.value })} /></label>
      <label>Designation<input value={me.designation} onChange={(e) => setMe({ ...me, designation: e.target.value })} /></label>
      <label>Department<input value={me.department} onChange={(e) => setMe({ ...me, department: e.target.value })} /></label>
      <label>Contact number<PhoneInput required value={me.phone} onChange={(v) => setMe({ ...me, phone: v })} /></label>
    </div>
    </section>
    <section className="panel cc-section">
    <div className="panel-header"><div><h2>College</h2><span>Changes here are verified by the institute before they show.</span></div></div>
    <div className="wl-form">
      {field('name', 'College / university name', true)}{field('website', 'Website')}{field('university', 'University affiliation')}{field('accreditation', 'NAAC / NBA details')}{field('studentStrength', 'Total student strength')}
      {field('address', 'Address', true)}{field('city', 'City')}{field('state', 'State')}{field('pincode', 'Pincode')}{field('placementCoordinator', 'Placement coordinator')}
      {field('departments', 'Departments available', true)}{field('coursesOffered', 'Courses offered', true)}{field('otherContacts', 'Additional contact persons', true)}
    </div>
    </section>
    <div className="panel cc-savebar"><div><Err msg={err} />{ok ? <p className="section-hint text-green" role="status">{ok}</p> : !err && <p className="section-hint">Remember to save your changes.</p>}</div><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button></div>
  </form>
}

function Bookings({ d, book, go, tell }: { d: PortalData; book: (x: { id?: string | null; from?: Booking }) => void; go: (s: Section) => void; tell: (msg: string) => void }) {
  const router = useNavRouter()
  const [open, setOpen] = useState<Booking | null>(null)
  const [moving, setMoving] = useState<Booking | null>(null)
  const [cancelling, setCancelling] = useState<Booking | null>(null)
  const done = d.bookings.filter((b) => b.status === 'completed')
  const by = (k: ActivityKind) => done.filter((b) => b.activity === k).length
  return <>
    <div className="pp-cards cc-cards-6">
      <div className="pp-card"><span>Seminars conducted</span><strong>{by('technical_seminar')}</strong></div>
      <div className="pp-card"><span>Workshops completed</span><strong>{by('workshop')}</strong></div>
      <div className="pp-card"><span>Industrial visits</span><strong>{by('industrial_visit')}</strong></div>
      <div className="pp-card"><span>Guest lectures</span><strong>{by('guest_lecture')}</strong></div>
      <div className="pp-card"><span>Placement drives</span><strong>{by('placement_drive')}</strong></div>
      <div className="pp-card"><span>Students reached</span><strong>{d.college.students.toLocaleString('en-IN')}</strong><small>{d.bookings.reduce((n, b) => n + b.certified, 0)} certificates issued</small></div>
    </div>
    <div className="panel table-panel"><div className="table-scroll"><table>
      <thead><tr><th>Booking</th><th>Activity</th><th>Date</th><th>Status</th><th>Team</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
      <tbody>{d.bookings.map((b) => (
        <tr key={b.id}>
          <td><button type="button" className="cc-inline id-text" onClick={() => setOpen(b)}>{b.bookingNo}</button><small>{fmtDay(b.createdAt)}</small></td>
          <td><strong>{ACTIVITY[b.activity].label}</strong><small>{b.topic ?? b.programme ?? ''}</small></td>
          <td>{fmtDay(b.confirmedDate ?? b.preferredDate)}<small>{SLOT[b.confirmedTime ?? b.preferredTime]}{b.confirmedDate ? '' : ' · requested'}</small></td>
          <td><Badge s={b.status} />{b.staffNote && <small>{b.staffNote}</small>}</td>
          <td>{b.assigned ?? '—'}<small>{b.branch ?? ''}</small></td>
          <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
            {b.status === 'draft' && <button type="button" className="filter-button" onClick={() => book({ id: b.id, from: b })}>Continue</button>}
            {['approved', 'confirmed'].includes(b.status) && <button type="button" className="filter-button" onClick={() => setMoving(b)}>Reschedule</button>}
            {(OPEN as string[]).concat('draft').includes(b.status) && <button type="button" className="filter-button" onClick={() => setCancelling(b)}>{b.status === 'draft' ? 'Discard' : 'Cancel'}</button>}
            {b.status === 'completed' && !b.feedbackGiven && <button type="button" className="filter-button" onClick={() => go('feedback')}><Star size={13} /> Feedback</button>}
            {b.status !== 'draft' && <button type="button" className="filter-button" title="Book the same again" onClick={() => book({ from: b })}><Repeat size={13} /> Repeat</button>}
          </div></td>
        </tr>
      ))}
        {!d.bookings.length && <tr><td colSpan={6}><EmptyState Icon={ClipboardList} title="No bookings yet" text="Your seminars, workshops and visits will be listed here."><button type="button" className="button primary" onClick={() => book({})}><CalendarPlus size={14} aria-hidden /> Request your first activity</button></EmptyState></td></tr>}</tbody>
    </table></div></div>
    {open && <BookingModal b={open} onClose={() => setOpen(null)} />}
    {moving && <Reschedule b={moving} onClose={() => setMoving(null)} tell={tell} />}
    {cancelling && <CancelBooking b={cancelling} onClose={() => setCancelling(null)} tell={tell} />}
  </>
}

function CancelBooking({ b, onClose, tell }: { b: Booking; onClose: () => void; tell: (msg: string) => void }) {
  const router = useNavRouter()
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const draft = b.status === 'draft', held = ['approved', 'confirmed', 'reschedule_requested'].includes(b.status)
  return <Modal title={draft ? `Discard draft ${b.bookingNo}?` : `Cancel booking ${b.bookingNo}?`} onClose={onClose}>
    <p className="section-hint">{ACTIVITY[b.activity].label}{b.topic ? `: ${b.topic}` : ''}, {fmtDay(b.confirmedDate ?? b.preferredDate)}.</p>
    {held && <p className="fee-note">Your date is held for this activity and our team is planning for it. If you only need another day, use Reschedule instead.</p>}
    {b.eventToken && <p className="fee-note">Students will no longer be able to sign up on its link.</p>}
    <Err msg={err} />
    <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Keep it</button><button type="button" className="button primary wl-danger-fill" disabled={pending} onClick={() => start(async () => { const r = await portalCancelBookingAction(b.id); if (!r.ok) return setErr(r.error); router.refresh(); tell(draft ? 'Draft discarded.' : `Booking ${b.bookingNo} is cancelled. We have told the team.`); onClose() })}>{pending ? 'Cancelling…' : draft ? 'Discard draft' : 'Cancel booking'}</button></div>
  </Modal>
}

function BookingModal({ b, onClose }: { b: Booking; onClose: () => void }) {
  const facts: [string, React.ReactNode][] = [['Activity', ACTIVITY[b.activity].label], ['Programme', b.programme ?? '—'], ['Topic', b.topic ?? '—'], ['Status', STATUS[b.status]], ['Preferred date', fmtDay(b.preferredDate)], ['Alternate date', fmtDay(b.alternateDate)], ['Confirmed date', fmtDay(b.confirmedDate)], ['Time', SLOT[b.confirmedTime ?? b.preferredTime]], ['Department', b.department ?? '—'], ['Target students', b.targetStudents ?? '—'], ['Expected strength', b.expectedStrength ?? '—'], ['Semester / year', b.semester ?? '—'], ['Venue', b.venue ?? '—'], ['Team', b.assigned ?? '—'], ['Team contact', b.assignedPhone ?? '—'], ['Branch', b.branch ?? '—'], ['Students attended', b.studentsAttended ?? '—']]
  return <Modal title={`Booking ${b.bookingNo}`} onClose={onClose}>
    <BookingTrack status={b.status} />
    <dl className="wl-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {b.requirements && <div className="wl-message"><strong>Special requirements</strong><p>{b.requirements}</p></div>}
    {b.staffNote && <div className="wl-message"><strong>From the institute</strong><p>{b.staffNote}</p></div>}
    {b.eventToken && <div className="wl-message"><strong>Student sign-up &amp; attendance</strong><p>{b.joined} signed up · {b.certified} certificates. Share this link or its QR code with your students.</p><p><a href={`/e/${b.eventToken}`} target="_blank" rel="noreferrer noopener">Open the student sign-up page <ExternalLink size={12} /></a></p><p><a href={`/api/campus/attendance/${b.id}`} download><Download size={12} /> Attendance sheet (CSV)</a></p></div>}
    <div className="modal-actions"><button type="button" className="button primary" onClick={onClose}>Close</button></div>
  </Modal>
}

function Reschedule({ b, onClose, tell }: { b: Booking; onClose: () => void; tell: (msg: string) => void }) {
  const router = useNavRouter()
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return <Modal title={`Reschedule ${b.bookingNo}`} onClose={onClose}>
    <form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await portalRescheduleAction(b.id, { date, reason }); if (!r.ok) return setErr(r.error); router.refresh(); tell('Your request is sent. Your current date stays booked until we answer.'); onClose() }) }}>
      <p className="section-hint">Your current date stays booked until the institute answers.</p>
      <div className="wl-form"><label>New date<span className="required-mark">*</span><input type="date" required min={today()} value={date} onChange={(e) => setDate(e.target.value)} /></label><label className="wide">Why<span className="required-mark">*</span><textarea required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></label></div>
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Close</button><button className="button primary" disabled={pending}>{pending ? 'Sending…' : 'Send request'}</button></div>
    </form>
  </Modal>
}

function Documents({ d }: { d: PortalData }) {
  const events = d.bookings.filter((b) => b.eventToken)
  return <>
    <div className="panel table-panel"><div className="panel-header" style={{ padding: 16 }}><div><h2>Documents</h2><span>Certificates, photographs, reports, attendance sheets, placement reports, feedback summaries and brochures.</span></div></div><div className="table-scroll"><table>
      <thead><tr><th>Document</th><th>Type</th><th>Booking</th><th>Added</th><th /></tr></thead>
      <tbody>{d.docs.map((x) => <tr key={x.id}><td><strong>{x.title}</strong><small>{x.fileName}</small></td><td>{DOC_LABEL[x.kind]}</td><td>{x.bookingNo ?? '—'}</td><td>{fmtDay(x.createdAt)}</td><td style={{ textAlign: 'right' }}><a className="filter-button" href={`/campus-files/${x.id}`} target="_blank" rel="noreferrer noopener"><Download size={13} /> Open</a></td></tr>)}
        {!d.docs.length && <tr><td colSpan={5}><EmptyState Icon={FolderOpen} title="No documents yet" text="Certificates, photographs and reports appear here after your activities." /></td></tr>}</tbody>
    </table></div></div>
    {events.length > 0 && <div className="panel table-panel"><div className="panel-header" style={{ padding: 16 }}><div><h2>Attendance &amp; certificates</h2><span>From the student sign-up of your activities.</span></div></div><div className="table-scroll"><table>
      <thead><tr><th>Activity</th><th>Signed up</th><th>Certificates</th><th /></tr></thead>
      <tbody>{events.map((b) => <tr key={b.id}><td><strong>{b.eventTitle}</strong><small>{b.bookingNo}</small></td><td>{b.joined}</td><td>{b.certified}</td><td style={{ textAlign: 'right' }}><a className="filter-button" href={`/api/campus/attendance/${b.id}`} download><Download size={13} /> Attendance sheet</a></td></tr>)}</tbody>
    </table></div></div>}
  </>
}

const QUESTIONS: ['overall' | 'content' | 'speaker' | 'interactive', string][] = [['overall', 'How would you rate the overall programme?'], ['content', 'Was the content relevant to students?'], ['speaker', 'How would you rate the trainer / speaker?'], ['interactive', 'Was the session interactive?']]
function Stars({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return <div className="cc-stars" role="radiogroup" aria-label={label}>{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n === 1 ? '' : 's'}`} className={n <= value ? 'on' : ''} onClick={() => onChange(n)}><Star size={22} /></button>)}</div>
}
function FeedbackPage({ d }: { d: PortalData }) {
  const due = d.bookings.filter((b) => b.status === 'completed' && !b.feedbackGiven)
  const [rate, setRate] = useState<Booking | null>(null)
  return <div className="cc-grid">
    <div className="panel" style={{ padding: 18 }}>
      <div className="panel-header"><div><h2>Activities waiting for your feedback</h2><span>Ratings help us improve what we bring to your college.</span></div></div>
      {due.map((b) => <div key={b.id} className="cc-row"><div><strong>{ACTIVITY[b.activity].label}{b.topic ? `: ${b.topic}` : ''}</strong><small>{b.bookingNo} · {fmtDay(b.confirmedDate ?? b.preferredDate)}</small></div><button type="button" className="button secondary" onClick={() => setRate(b)}><Star size={14} /> Give feedback</button></div>)}
      {!due.length && <EmptyState Icon={Star} text="Nothing is waiting for your feedback. Thank you!" />}
    </div>
    <MessageForm d={d} kind="suggestion" />
    {rate && <FeedbackModal b={rate} onClose={() => setRate(null)} />}
  </div>
}
function FeedbackModal({ b, onClose }: { b: Booking; onClose: () => void }) {
  const router = useNavRouter()
  const [f, setF] = useState({ overall: 0, content: 0, speaker: 0, interactive: 0, wouldRepeat: true, suggestions: '' })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return <Modal title={`Feedback — ${b.bookingNo}`} onClose={onClose}>
    <form onSubmit={(e) => { e.preventDefault(); if (QUESTIONS.some(([k]) => !f[k])) return setErr('Give every question a rating'); start(async () => { const r = await portalFeedbackAction(b.id, f); if (!r.ok) return setErr(r.error); router.refresh(); onClose() }) }}>
      {QUESTIONS.map(([k, q]) => <div key={k} className="cc-q"><span>{q}</span><Stars label={q} value={f[k]} onChange={(n) => setF({ ...f, [k]: n })} /></div>)}
      <div className="cc-q"><span>Would you like to organise similar activities?</span><div className="seg"><button type="button" className={f.wouldRepeat ? 'on' : ''} aria-pressed={f.wouldRepeat} onClick={() => setF({ ...f, wouldRepeat: true })}>Yes</button><button type="button" className={!f.wouldRepeat ? 'on' : ''} aria-pressed={!f.wouldRepeat} onClick={() => setF({ ...f, wouldRepeat: false })}>No</button></div></div>
      <div className="wl-form"><label className="wide">Suggestions for improvement<textarea rows={3} maxLength={2000} value={f.suggestions} onChange={(e) => setF({ ...f, suggestions: e.target.value })} /></label></div>
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Close</button><button className="button primary" disabled={pending}>{pending ? 'Sending…' : 'Send feedback'}</button></div>
    </form>
  </Modal>
}

function MessageForm({ d, kind }: { d: PortalData; kind: 'suggestion' | 'support' }) {
  const router = useNavRouter()
  const [f, setF] = useState({ subject: '', body: '' })
  const [err, setErr] = useState('')
  const [sent, setSent] = useState(false)
  const [pending, start] = useTransition()
  const mine = d.messages.filter((m) => m.kind === kind)
  return <div className="panel" style={{ padding: 18 }}>
    <div className="panel-header"><div><h2>{kind === 'support' ? 'Ask for help' : 'Send a suggestion'}</h2><span>{kind === 'support' ? 'The institute answers here and by e-mail.' : 'Anything we could do better, or would like us to offer.'}</span></div></div>
    <form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await portalMessageAction({ kind, ...f }); if (!r.ok) { setSent(false); return setErr(r.error) } setErr(''); setSent(true); setF({ subject: '', body: '' }); router.refresh() }) }}>
      <div className="wl-form"><label className="wide">Subject<span className="required-mark">*</span><input required maxLength={160} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></label><label className="wide">Message<span className="required-mark">*</span><textarea required rows={3} maxLength={3000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label></div>
      <Err msg={err} />{sent && <p className="section-hint text-green" role="status">Sent. Thank you.</p>}
      <div className="modal-actions"><button className="button primary" disabled={pending}>{pending ? 'Sending…' : 'Send'}</button></div>
    </form>
    {mine.map((m) => <div key={m.id} className="cc-row cc-msg"><div><strong>{m.subject}</strong><small>{fmtWhen(m.createdAt)}{m.contact ? ` · ${m.contact}` : ''}</small><p>{m.body}</p>{m.reply ? <p className="cc-reply"><b>Answer:</b> {m.reply}</p> : <span className="status-badge status-amber"><span className="status-dot" />Waiting for an answer</span>}</div></div>)}
  </div>
}

function Notices({ d }: { d: PortalData }) {
  const router = useNavRouter()
  useEffect(() => { if (d.notices.some((n) => n.isNew)) portalNoticesSeenAction().then(() => router.refresh()).catch(() => {}) // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <div className="panel cc-notices">
    {d.notices.map((n) => <div key={n.id} className={`cc-notice${n.isNew ? ' new' : ''}`}><i><Bell size={16} aria-hidden /></i><div><strong>{n.title}{n.isNew && <em className="cc-new">New</em>}</strong>{n.body && <small className="cc-pre">{n.body}</small>}</div><small>{fmtWhen(n.createdAt)}</small></div>)}
    {!d.notices.length && <EmptyState Icon={Bell} title="No notifications yet" text="Updates on your bookings and announcements from techcadd will appear here." />}
  </div>
}

const GUIDE = '/guides/campus-connect-college-guide.pdf'
function Help({ d }: { d: PortalData }) {
  return <>
    <div className="panel cc-guide"><span><FileText size={22} aria-hidden /></span><div><strong>How to use Campus Connect</strong><small>Step by step with pictures: booking, the calendar, student sign-up, certificates and more.</small></div><a className="button primary" href={GUIDE} target="_blank" rel="noreferrer noopener"><Download size={14} /> Download the guide (PDF)</a></div>
    <div className="cc-grid">
    <div className="panel" style={{ padding: 18 }}>
      <div className="panel-header"><div><h2>Your relationship manager</h2><span>Your person at techcadd.</span></div></div>
      {d.manager ? <div className="cc-contact"><UserCircle size={36} aria-hidden /><div><strong>{d.manager.name}</strong>{d.manager.phone && <a href={`tel:${d.manager.phone}`}><Phone size={13} /> {d.manager.phone}</a>}<a href={`mailto:${d.manager.email}`}><Mail size={13} /> {d.manager.email}</a></div></div> : <EmptyState Icon={UserCircle} text="Not assigned yet. Write to us here, and we will answer." />}
    </div>
    <MessageForm d={d} kind="support" />
    </div>
  </>
}

function Account({ d }: { d: PortalData }) {
  return <div className="panel" style={{ padding: 18 }}>
    <div className="panel-header"><div><h2>{d.contact.name}</h2><span>{d.contact.typeLabel} · {d.contact.email}</span></div><form action={logoutAction}><button type="submit" className="button secondary"><LogOut size={14} /> Sign out</button></form></div>
    <h3 className="cc-h3">Change password</h3>
    <ChangePasswordForm />
  </div>
}
