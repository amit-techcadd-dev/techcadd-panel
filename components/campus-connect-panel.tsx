'use client'
// Campus Connect, head office's side: the open sign-up link, booking approvals, the master calendar, accounts, colleges,
// placement drives, the catalogue, documents, feedback and messages, notices and reports.
import { useState, useTransition } from 'react'
import Link from 'next/link'
import { CalendarDays, Check, ChevronLeft, ChevronRight, Copy, Download, ExternalLink, FileText, FileUp, Globe, KeyRound, Pencil, Plus, Radio, Trash2, X } from 'lucide-react'
import { createContactAction, decideBookingAction, decideCollegeChangesAction, decideContactAction, deleteCollegeAction, deleteDocumentAction, deleteNoticeAction, driveLinkAction, masterCalendarAction, postNoticeAction, replyMessageAction, resetContactPasswordAction, runAsSeminarAction, saveCollegeAction, saveDriveAction, saveProgrammeAction, setBlockedDateAction, setCollegeBlockedAction, setDailyCapacityAction } from '@/app/campus-actions'
import { ExportButton } from '@/components/export-button'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import { ACTIVITY, DOC_LABEL, SLOT, STATUS, statusTone } from '@/components/campus-labels'
import { BookingTrack } from '@/components/campus-track'
import { EmptyState } from '@/components/campus-ui'
import type { BookingStatus, DocKind, SlotTime } from '@/lib/db/schema/campus'
import type { BookingRow, CampusReports, CollegeRow, ContactRow, DocumentRow, DriveRow, FeedbackRow, MessageRow, NoticeRow, ProgrammeRow } from '@/modules/campus/service'

export type Opt = { id: string; name: string }
export type College = Omit<CollegeRow, 'createdAt' | 'updatedAt'> & { createdAt: string; updatedAt: string }
type Drive = Omit<DriveRow, 'createdAt'> & { createdAt: string }
type Programme = Omit<ProgrammeRow, 'createdAt'> & { createdAt: string }
type Calendar = { bookings: BookingRow[]; closed: { day: string; reason: string }[]; capacity: number; seminars: { id: string; title: string; kind: string; day: string; at: string; college: string | null; joined: number }[] }
export type Can = { staff: boolean; approve: boolean; assign: boolean; complete: boolean; update: boolean; create: boolean; plan: boolean; export: boolean; event: boolean; eventOpen: boolean; del: boolean }
type Props = { tab: string; link: string; qr: string; counts: { bookings: number; accounts: number; profiles: number; messages: number }; status: string; staff: Opt[]; branches: Opt[]; colleges: College[]; bookings: BookingRow[]; calendar: Calendar | null; contacts: ContactRow[]; drives: Drive[]; programmes: Programme[]; documents: DocumentRow[]; messages: MessageRow[]; feedback: FeedbackRow[]; notices: NoticeRow[]; reports: CampusReports | null; can: Can }

/** A day, as the date it says: a full time is shown as its day in India. */
export const fmtDay = (d: string | null | undefined) => (!d ? '—' : (d.length > 10 ? new Date(d) : new Date(`${d}T00:00:00+05:30`)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }))
export const fmtWhen = (s: string) => new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
export const Badge = ({ s }: { s: BookingStatus }) => <span className={`status-badge status-${statusTone(s)}`}><span className="status-dot" />{STATUS[s]}</span>
const Empty = ({ cols, text }: { cols: number; text: string }) => <tr><td colSpan={cols}><EmptyState text={text} /></td></tr>

export function CampusConnectPanel(p: Props) {
  const notify = useNotify()
  const c = p.counts
  const TABS: [string, string, number?][] = [['requests', 'Requests', c.accounts], ['bookings', 'Bookings', c.bookings], ['calendar', 'Calendar'], ['accounts', 'Accounts'], ['colleges', 'Colleges', c.profiles], ['placement', 'Placement'], ['catalogue', 'Catalogue'], ['documents', 'Documents'], ['inbox', 'Feedback & messages', c.messages], ['notices', 'Notices'], ['reports', 'Reports']]
  const copy = async () => { try { await navigator.clipboard.writeText(p.link); notify('Link copied') } catch { notify(`Copy the link by hand: ${p.link}`) } }
  return (
    <section className="page-container table-page">
      <div className="page-heading"><div>
        <p className="eyebrow">Events / Campus Connect</p><h1>Campus Connect</h1>
        <p className="subheading">Colleges ask to join on the open link. Approve them here, then open a college to see its bookings, seminars and everything else.</p>
      </div><div className="row-actions cx-tools">
        <button type="button" className="button secondary" onClick={copy}><Copy size={14} /> Copy sign-up link</button>
        <a className="button secondary" href="/guides/campus-connect-staff-guide.pdf" target="_blank" rel="noreferrer noopener"><FileText size={14} /> Staff guide</a>
        <a className="button secondary" href="/guides/campus-connect-college-guide.pdf" target="_blank" rel="noreferrer noopener"><FileText size={14} /> College guide</a>
      </div></div>
      {p.tab === 'accounts' && <div className="panel cc-share">
        <div className="cc-share-qr" dangerouslySetInnerHTML={{ __html: p.qr }} role="img" aria-label="QR code of the open sign-up link" />
        <div><strong>Open sign-up link for TPOs, college staff and others</strong><code>{p.link}</code><div className="row-actions" style={{ flexWrap: 'wrap' }}><button type="button" className="button secondary" onClick={copy}><Copy size={14} /> Copy link</button><a className="button secondary" href={p.link} target="_blank" rel="noreferrer noopener"><ExternalLink size={14} /> Open the page</a></div></div>
      </div>}
      <div className="cc-tabs" role="tablist">
        {TABS.map(([k, label, n]) => <Link key={k} href={k === 'requests' ? '/campus-connect' : `/campus-connect?tab=${k}`} role="tab" aria-selected={p.tab === k} className={p.tab === k ? 'on' : ''}>{label}{n ? <b>{n}</b> : null}</Link>)}
      </div>
      {p.tab === 'requests' && <Requests {...p} />}
      {p.tab === 'bookings' && <Bookings {...p} />}
      {p.tab === 'calendar' && p.calendar && <MasterCalendar initial={p.calendar} can={p.can} />}
      {p.tab === 'accounts' && <Accounts {...p} />}
      {p.tab === 'colleges' && <Colleges {...p} />}
      {p.tab === 'placement' && <Placement {...p} />}
      {p.tab === 'catalogue' && <Catalogue {...p} />}
      {p.tab === 'documents' && <Documents {...p} />}
      {p.tab === 'inbox' && <Inbox {...p} />}
      {p.tab === 'notices' && <Notices {...p} />}
      {p.tab === 'reports' && p.reports && <Reports r={p.reports} />}
    </section>
  )
}

// ---- requests: only the colleges waiting, then the approved ones; Approve or View opens the college's own page ----------------
function Requests(p: Props) {
  const router = useNavRouter()
  const [turnDown, setTurnDown] = useState<ContactRow | null>(null)
  const [del, setDel] = useState<College | null>(null)
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const open = (id: string) => `/campus-connect/college/${id}`
  const waiting = p.contacts.filter((c) => c.status === 'pending')
  const asked = new Set(waiting.map((c) => c.collegeId))
  const text = q.trim().toLowerCase()
  const colleges = p.colleges.filter((c) => !asked.has(c.id) && (!text || [c.name, c.city, c.siteHost].some((x) => x?.toLowerCase().includes(text)))).sort((a, b) => b.waiting - a.waiting)
  return <>
    <div className="panel table-panel cx-requests">
      <div className="panel-header" style={{ padding: 16 }}><div><h2>College requests</h2><span>{waiting.length ? `${waiting.length} waiting. Approve one, or press View to see everything about the college first.` : 'Nothing is waiting right now.'}</span></div></div>
      <Err msg={err} />
      <div className="table-scroll"><table className="cc-tbl">
        <thead><tr><th>College</th><th>Asked by</th><th>Role</th><th>Asked on</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
        <tbody>{waiting.map((c) => <tr key={c.id}>
          <td><strong>{c.college}</strong>{c.site && <small><Globe size={11} /> {c.site}</small>}</td>
          <td>{c.name}<small>{c.phone} · {c.email}</small></td>
          <td>{c.typeLabel}<small>{[c.designation, c.department].filter(Boolean).join(' · ')}</small></td>
          <td>{fmtDay(c.createdAt)}</td>
          <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
            {p.can.staff && <button type="button" className="button primary cx-approve" disabled={pending} onClick={() => start(async () => { const r = await decideContactAction(c.id, 'approve'); if (!r.ok) return setErr(r.error); setErr(''); router.push(`${open(c.collegeId)}?mail=${r.data!.mail ?? ''}`) })}><Check size={14} /> {pending ? 'Approving…' : 'Approve'}</button>}
            {p.can.staff && <button type="button" className="filter-button" disabled={pending} onClick={() => setTurnDown(c)}><X size={13} /> Turn down</button>}
            <Link className="filter-button" href={open(c.collegeId)}>View</Link>
          </div></td>
        </tr>)}{!waiting.length && <Empty cols={5} text="No requests waiting. New ones appear here, and on the college icon at the top." />}</tbody>
      </table></div>
    </div>
    <div className="panel table-panel">
      <div className="table-toolbar"><div><strong>Colleges</strong></div><div className="toolbar-controls"><input className="toolbar-select cx-search" type="search" value={q} placeholder="Search a college" aria-label="Search a college" onChange={(e) => setQ(e.target.value)} /></div></div>
      <div className="table-scroll"><table className="cc-tbl">
        <thead><tr><th>College</th><th>People</th><th>Activities</th><th>Bookings waiting</th><th>Leads</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
        <tbody>{colleges.map((c) => <tr key={c.id}>
          <td><Link href={open(c.id)} className="cx-name">{c.name}</Link><small>{[c.city, c.state].filter(Boolean).join(', ') || c.siteHost || ''}</small></td>
          <td>{c.contacts}</td><td>{c.completed} done<small>{c.upcoming} coming</small></td>
          <td>{c.waiting ? <span className="status-badge status-amber"><span className="status-dot" />{c.waiting} waiting</span> : '—'}</td><td>{c.leads}</td>
          <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}><Link className="filter-button" href={open(c.id)}>View</Link>{p.can.del && <button type="button" className="filter-button icon-only wl-danger" aria-label={`Delete ${c.name}`} title="Delete college" onClick={() => setDel(c)}><Trash2 size={14} /></button>}</div></td>
        </tr>)}{!colleges.length && <Empty cols={6} text={text ? 'No college matches.' : 'No colleges yet. They appear when someone signs up.'} />}</tbody>
      </table></div>
    </div>
    {turnDown && <TurnDown c={turnDown} onClose={() => setTurnDown(null)} />}
    {del && <DeleteCollege c={del} onClose={() => setDel(null)} onDone={() => { setDel(null); router.refresh() }} />}
  </>
}

/** Asks first, says what goes and what stays, and shows why when a college cannot be deleted. */
export function DeleteCollege({ c, onClose, onDone }: { c: { id: string; name: string }; onClose: () => void; onDone: () => void }) {
  const notify = useNotify()
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return <Modal title={`Delete ${c.name}?`} onClose={onClose}>
    <p className="section-hint">This cannot be undone. Use it for a test, a mistake or spam.</p>
    <dl className="wl-facts">
      <div><dt>Goes with it</dt><dd>Logins that were never approved, cancelled bookings, its notices, messages and documents, and leads from its sign-ups that never reached a branch.</dd></div>
      <div><dt>Stays</dt><dd>Leads already in a branch and leads from seminars, under the college’s name.</dd></div>
    </dl>
    <Err msg={err} />
    <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Keep it</button><button type="button" className="button primary wl-danger-fill" disabled={pending} onClick={() => start(async () => { const r = await deleteCollegeAction(c.id); if (!r.ok) return setErr(r.error); notify(`${c.name} is deleted`); onDone() })}><Trash2 size={14} aria-hidden /> {pending ? 'Deleting…' : 'Delete college'}</button></div>
  </Modal>
}

// ---- bookings -------------------------------------------------------------------------------------------------------
function Bookings(p: Props) {
  const router = useNavRouter()
  const [open, setOpen] = useState<BookingRow | null>(null)
  return <div className="panel table-panel">
    <div className="table-toolbar"><div className="toolbar-controls">
      <select className={`toolbar-select${p.status ? ' is-set' : ''}`} value={p.status} aria-label="Status" onChange={(e) => router.push(`/campus-connect?tab=bookings${e.target.value ? `&status=${e.target.value}` : ''}`)}><option value="">Every status</option>{(Object.keys(STATUS) as BookingStatus[]).filter((s) => s !== 'draft').map((s) => <option key={s} value={s}>{STATUS[s]}</option>)}</select>
      {p.can.export && <ExportButton list="campus-bookings" query={{ f: { status: p.status } }} />}
    </div></div>
    <div className="table-scroll"><table className="cc-tbl">
      <thead><tr><th>Booking</th><th>College</th><th>Activity</th><th>Date</th><th>Students</th><th>Team</th><th>Status</th><th /></tr></thead>
      <tbody>{p.bookings.map((b) => <tr key={b.id}>
        <td><span className="id-text">{b.bookingNo}</span><small>{fmtDay(b.createdAt)}</small></td>
        <td><Link href={`/campus-connect/college/${b.collegeId}`} className="cx-name">{b.college}</Link><small>{b.contact ?? ''}{b.contactPhone ? ` · ${b.contactPhone}` : ''}</small></td>
        <td>{ACTIVITY[b.activity].label}<small>{b.topic ?? b.programme ?? ''}</small></td>
        <td>{fmtDay(b.confirmedDate ?? b.preferredDate)}<small>{SLOT[b.confirmedTime ?? b.preferredTime]}{!b.confirmedDate && b.alternateDate ? ` · or ${fmtDay(b.alternateDate)}` : ''}</small>{b.rescheduleDate && <small className="text-amber">Asks for {fmtDay(b.rescheduleDate)}</small>}</td>
        <td>{b.studentsAttended ?? b.expectedStrength ?? '—'}<small>{b.studentsAttended != null ? 'attended' : b.expectedStrength != null ? 'expected' : ''}</small></td>
        <td>{b.assigned ?? '—'}<small>{b.branch ?? ''}</small></td>
        <td><Badge s={b.status} /></td>
        <td><button type="button" className="filter-button" onClick={() => setOpen(b)}>Open</button></td>
      </tr>)}{!p.bookings.length && <Empty cols={8} text="No bookings here yet." />}</tbody>
    </table></div>
    {open && <BookingModal b={open} {...p} onClose={() => setOpen(null)} />}
  </div>
}

export function BookingModal({ b, can, branches, staff, onClose }: Pick<Props, 'can' | 'branches' | 'staff'> & { b: BookingRow; onClose: () => void }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [f, setF] = useState({ date: b.rescheduleDate ?? b.confirmedDate ?? b.preferredDate, time: (b.confirmedTime ?? b.preferredTime) as SlotTime, branchId: b.branchId ?? '', assignedTo: b.assignedTo ?? '', note: '', attended: b.studentsAttended == null ? '' : String(b.studentsAttended) })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const act = (action: Parameters<typeof decideBookingAction>[1]['action'], done: string) => start(async () => {
    const r = await decideBookingAction(b.id, { action, date: f.date, time: f.time, branchId: f.branchId, assignedTo: f.assignedTo, note: f.note, attended: f.attended })
    if (!r.ok) return setErr(r.error)
    notify(done); router.refresh(); onClose()
  })
  const toEvent = () => start(async () => {
    if (can.assign && (f.branchId !== (b.branchId ?? '') || f.assignedTo !== (b.assignedTo ?? ''))) {
      const saved = await decideBookingAction(b.id, { action: 'assign', branchId: f.branchId, assignedTo: f.assignedTo })
      if (!saved.ok) return setErr(saved.error)
    }
    const r = await runAsSeminarAction(b.id)
    if (!r.ok) return setErr(r.error)
    notify('Seminar made: add its quiz and certificate design'); router.push(`/events/${r.data}/edit`)
  })
  const is = (...s: BookingStatus[]) => s.includes(b.status)
  const facts: [string, React.ReactNode][] = [['College', b.college], ['Contact', `${b.contact ?? '—'}${b.contactPhone ? ` · ${b.contactPhone}` : ''}`], ['E-mail', b.contactEmail ?? '—'], ['Activity', ACTIVITY[b.activity].label], ['Programme', b.programme ?? '—'], ['Topic', b.topic ?? '—'], ['Preferred', `${fmtDay(b.preferredDate)} · ${SLOT[b.preferredTime]}`], ['Alternate', fmtDay(b.alternateDate)], ['Department', b.department ?? '—'], ['Target students', b.targetStudents ?? '—'], ['Expected strength', b.expectedStrength ?? '—'], ['Semester / year', b.semester ?? '—'], ['Venue', b.venue ?? '—'], ['Status', STATUS[b.status]]]
  const held = b.confirmedDate ?? b.preferredDate
  const nextStep = is('submitted', 'under_review') ? 'Check the date, choose the branch and trainer, then Confirm. Approve holds the slot while you are still arranging the team.'
    : is('reschedule_requested') ? 'They are asking for a new date: accept it, or keep the old one.'
    : is('approved') ? 'The slot is held. Confirm when the team is settled: the college is told each time.'
    : is('confirmed') && held > today() ? (b.eventId ? 'All set. Mark it completed after the day.' : 'All set. Run it as a seminar for a QR sign-up, quiz and certificates. Mark it completed after the day.')
    : is('confirmed') ? 'The day has come: enter how many attended and mark it completed, so the college can give feedback.' : ''
  return <Modal title={`Booking ${b.bookingNo}`} onClose={onClose}>
    <BookingTrack status={b.status} />
    {nextStep && <p className="cc-next">{nextStep}</p>}
    <dl className="wl-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {b.requirements && <div className="wl-message"><strong>Special requirements</strong><p>{b.requirements}</p></div>}
    {b.rescheduleReason && <div className="wl-message"><strong>They ask to move it to {fmtDay(b.rescheduleDate)}</strong><p>{b.rescheduleReason}</p></div>}
    {b.eventId && <div className="wl-message"><strong>Seminar: {b.eventTitle}</strong><p>{b.joined} signed up · {b.certified} certificates. {can.eventOpen && <Link href={`/events/${b.eventId}`}>Open it (QR, quiz, certificates)</Link>}</p></div>}
    {is('submitted', 'under_review', 'approved', 'confirmed', 'reschedule_requested') && <div className="wl-form" style={{ marginTop: 12 }}>
      {can.approve && <><label>Date<input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
        <label>Time<select value={f.time} onChange={(e) => setF({ ...f, time: e.target.value as SlotTime })}><option value="morning">Morning</option><option value="afternoon">Afternoon</option><option value="full_day">Full day</option></select></label></>}
      {can.assign && <><label>Branch<select value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })}><option value="">Not chosen</option>{branches.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>Trainer / coordinator<select value={f.assignedTo} onChange={(e) => setF({ ...f, assignedTo: e.target.value })}><option value="">Not chosen</option>{staff.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label></>}
      {can.approve && <label className="wide">Note to the college<textarea rows={2} maxLength={1000} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Needed when rejecting" /></label>}
      {can.complete && is('approved', 'confirmed') && held <= today() && <label>Students attended<input type="number" min={0} value={f.attended} onChange={(e) => setF({ ...f, attended: e.target.value })} /></label>}
    </div>}
    <Err msg={err} />
    <div className="modal-actions" style={{ flexWrap: 'wrap' }}>
      {can.approve && is('submitted') && <button type="button" className="button secondary" disabled={pending} onClick={() => act('review', 'Marked under review')}>Under review</button>}
      {can.approve && is('submitted', 'under_review') && <button type="button" className="button secondary" disabled={pending} onClick={() => act('approve', 'Approved: the slot is held')}>Approve</button>}
      {can.approve && is('submitted', 'under_review', 'approved') && <button type="button" className="button primary" disabled={pending} onClick={() => act('confirm', 'Confirmed: the college is told')}><Check size={14} /> Confirm</button>}
      {can.approve && is('reschedule_requested', 'approved', 'confirmed') && <button type="button" className="button secondary" disabled={pending} onClick={() => act('reschedule', 'Moved to the new date')}>{b.status === 'reschedule_requested' ? 'Accept new date' : 'Move to this date'}</button>}
      {can.approve && is('reschedule_requested') && <button type="button" className="button secondary" disabled={pending} onClick={() => act('reopen', 'It keeps its date')}>Keep old date</button>}
      {can.assign && !can.approve && is('submitted', 'under_review', 'approved', 'confirmed', 'reschedule_requested') && <button type="button" className="button secondary" disabled={pending} onClick={() => act('assign', 'Team saved')}>Save team</button>}
      {can.approve && can.assign && is('approved', 'confirmed') && <button type="button" className="button secondary" disabled={pending} onClick={() => act('assign', 'Team saved')}>Save team</button>}
      {can.approve && can.event && is('approved', 'confirmed') && !b.eventId && <button type="button" className="button secondary" disabled={pending} onClick={toEvent}><Radio size={14} /> Run as seminar</button>}
      {can.complete && is('approved', 'confirmed') && held <= today() && <button type="button" className="button primary" disabled={pending} onClick={() => act('complete', 'Marked completed: the college can give feedback')}>Mark completed</button>}
      {can.approve && is('submitted', 'under_review', 'approved', 'reschedule_requested') && <button type="button" className="button secondary wl-danger" disabled={pending} onClick={() => act('reject', 'Rejected: the college is told')}><X size={14} /> Reject</button>}
      {can.approve && is('confirmed') && <button type="button" className="button secondary wl-danger" disabled={pending} onClick={() => act('cancel', 'Cancelled: the college is told')}>Cancel it</button>}
      <button type="button" className="button secondary" onClick={onClose}>Close</button>
    </div>
  </Modal>
}

/** What the colours on a calendar mean: a seminar always looks different from a booking. */
export function CalendarLegend({ closed = false }: { closed?: boolean }) {
  return <div className="cc-legend cx-legend">
    <span><i className="chip sem cx-dot"><Radio size={9} aria-hidden /></i>Seminar or workshop</span>
    <span><i className="chip amber cx-dot" />Booking: waiting for an answer</span>
    <span><i className="chip blue cx-dot" />Booking: approved</span>
    <span><i className="chip green cx-dot" />Booking: confirmed</span>
    {closed && <span><i className="cx-dot cx-closed" />Closed date</span>}
  </div>
}

// ---- calendar ---------------------------------------------------------------------------------------------------------
function MasterCalendar({ initial, can }: { initial: Calendar; can: Can }) {
  const notify = useNotify()
  const [month, setMonth] = useState(today().slice(0, 7))
  const [d, setD] = useState(initial)
  const [cap, setCap] = useState(String(initial.capacity))
  const [closing, setClosing] = useState<string | null>(null)
  const [show, setShow] = useState<'all' | 'seminars' | 'bookings'>('all')
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const load = (m: string) => start(async () => { const r = await masterCalendarAction(m); if (r.ok) { setD(r.data as Calendar); setErr('') } else setErr(r.error) })
  const shift = (by: number) => { const [y, mm] = month.split('-').map(Number); const next = new Date(Date.UTC(y, mm - 1 + by, 1)).toISOString().slice(0, 7); setMonth(next); load(next) }
  const [y, m] = month.split('-').map(Number)
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), total = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const seminarIds = new Set(d.seminars.map((s) => s.id))
  return <div className="panel" style={{ padding: 18 }}>
    <div className="cc-cal-head"><button type="button" className="filter-button icon-only" aria-label="Previous month" disabled={pending} onClick={() => shift(-1)}><ChevronLeft size={16} /></button><h2>{new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h2><button type="button" className="filter-button icon-only" aria-label="Next month" disabled={pending} onClick={() => shift(1)}><ChevronRight size={16} /></button></div>
    {can.plan && <form className="row-actions" style={{ justifyContent: 'center', marginBottom: 12 }} onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await setDailyCapacityAction(Number(cap)); if (!r.ok) return setErr(r.error); setErr(''); notify('Saved') }) }}><label className="cc-cap">Activities a day<input type="number" min={1} max={50} value={cap} onChange={(e) => setCap(e.target.value)} /></label><button className="filter-button" disabled={pending}>Save</button></form>}
    <Err msg={err} />
    <div className="seg cx-seg" role="group" aria-label="What to show">{([['all', 'Everything'], ['seminars', 'Seminars only'], ['bookings', 'College bookings only']] as const).map(([k, label]) => <button key={k} type="button" className={show === k ? 'on' : ''} aria-pressed={show === k} onClick={() => setShow(k)}>{label}</button>)}</div>
    <div className="cc-master" aria-busy={pending}>
      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x) => <b key={x}>{x}</b>)}
      {Array.from({ length: lead }, (_, i) => <span key={`x${i}`} />)}
      {Array.from({ length: total }, (_, i) => {
        const date = `${month}-${String(i + 1).padStart(2, '0')}`
        const closed = d.closed.find((c) => c.day === date)
        const list = d.bookings.filter((b) => (b.confirmedDate ?? b.preferredDate) === date)
        return <div key={date} className={`cc-mday${closed ? ' closed' : ''}`}>
          <span>{i + 1}{can.plan && (closed
            ? <button type="button" className="cc-mclose" disabled={pending} onClick={() => start(async () => { const r = await setBlockedDateAction(date, null); if (!r.ok) return setErr(r.error); load(month) })}>Open</button>
            : <button type="button" className="cc-mclose" onClick={() => { setClosing(date); setReason('') }}>Close</button>)}</span>
          {closed && <small>{closed.reason}</small>}
          {show !== 'bookings' && d.seminars.filter((s) => s.day === date).map((s) => {
            const label = `${s.at} · ${s.title}${s.college ? ` (${s.college})` : ''}: ${s.joined} signed up`
            return can.eventOpen ? <Link key={s.id} href={`/events/${s.id}`} className="chip sem" title={label}><Radio size={11} aria-hidden /><span>{s.title}</span></Link> : <span key={s.id} className="chip sem" title={label}><Radio size={11} aria-hidden /><span>{s.title}</span></span>
          })}
          {show !== 'seminars' && list.filter((b) => !(b.eventId && seminarIds.has(b.eventId))).map((b) => <Link key={b.id} href={`/campus-connect/college/${b.collegeId}`} className={`chip ${statusTone(b.status)}`} title={`${b.college}: ${ACTIVITY[b.activity].label} (${STATUS[b.status]})`}>{b.college}</Link>)}
        </div>
      })}
    </div>
    <CalendarLegend closed />
    {closing && <Modal title={`Close ${fmtDay(closing)}`} onClose={() => setClosing(null)}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await setBlockedDateAction(closing, reason); if (!r.ok) return setErr(r.error); setErr(''); setClosing(null); load(month) }) }}>
        <p className="section-hint">Colleges see this date as not available. They do not see why.</p>
        <div className="wl-form"><label className="wide">Why<span className="required-mark">*</span><input required maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Holiday, internal meeting, trainers away…" /></label></div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setClosing(null)}>Cancel</button><button className="button primary" disabled={pending}>Close the date</button></div>
      </form>
    </Modal>}
  </div>
}

// ---- accounts -----------------------------------------------------------------------------------------------------------
const CONTACT_STATUS: Record<string, [string, string]> = { pending: ['Waiting to be verified', 'amber'], active: ['Active', 'green'], rejected: ['Turned down', 'red'], blocked: ['Blocked', 'red'] }
function Accounts(p: Props) {
  const router = useNavRouter()
  const notify = useNotify()
  const [adding, setAdding] = useState(false)
  const [turnDown, setTurnDown] = useState<ContactRow | null>(null)
  const [shown, setShown] = useState<{ email: string; password: string } | null>(null)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const act = (id: string, a: 'approve' | 'block', msg: string) => start(async () => {
    const r = await decideContactAction(id, a)
    if (!r.ok) return setErr(r.error)
    const mail = r.data?.mail
    if (mail === 'sent') { setErr(''); notify(`${msg}: the success e-mail and guide have gone to ${r.data!.email}`) }
    else if (mail) setErr(`${msg}, but the e-mail ${mail === 'off' ? 'is not set up (Settings → E-mail)' : 'could not be sent'}: please tell them yourself at ${r.data!.email}.`)
    else { setErr(''); notify(msg) }
    router.refresh()
  })
  return <div className="panel table-panel">
    <div className="panel-header" style={{ padding: 16 }}><div><h2>TPO &amp; college staff accounts</h2><span>People who signed up on the open link stay switched off until verified.</span></div>{p.can.staff && <button type="button" className="button primary" onClick={() => setAdding(true)}><Plus size={15} /> Make an account</button>}</div>
    <Err msg={err} />
    <div className="table-scroll"><table className="cc-tbl">
      <thead><tr><th>Person</th><th>Signed up as</th><th>College</th><th>Status</th>{p.can.staff && <th style={{ textAlign: 'right' }}>Actions</th>}</tr></thead>
      <tbody>{p.contacts.map((c) => { const [label, tone] = CONTACT_STATUS[c.status]; return <tr key={c.id}>
        <td><strong>{c.name}</strong><small>{c.phone} · {c.email}</small></td>
        <td>{c.typeLabel}<small>{[c.designation, c.department].filter(Boolean).join(' · ')}</small></td>
        <td>{c.college}{c.site && <small><Globe size={11} /> {c.site}</small>}</td>
        <td><span className={`status-badge status-${tone}`}><span className="status-dot" />{label}</span>{c.statusReason && <small>{c.statusReason}</small>}<small>{c.selfSignup ? 'Open link' : 'Made by staff'} · {fmtDay(c.createdAt)}</small><small>Last sign-in: {c.lastLoginAt ? fmtWhen(c.lastLoginAt) : 'never'}</small></td>
        {p.can.staff && <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
          {c.status !== 'active' && <button type="button" className="filter-button" disabled={pending} onClick={() => act(c.id, 'approve', `${c.name} can sign in now`)}><Check size={13} /> {c.status === 'pending' ? 'Verify' : 'Switch on'}</button>}
          {c.status === 'pending' && <button type="button" className="filter-button" disabled={pending} onClick={() => setTurnDown(c)}><X size={13} /> Turn down</button>}
          {c.status === 'active' && <><button type="button" className="filter-button" disabled={pending} onClick={() => start(async () => { const r = await resetContactPasswordAction(c.id); if (!r.ok) return setErr(r.error); setErr(''); setShown(r.data!) })}><KeyRound size={13} /> New password</button><button type="button" className="filter-button" disabled={pending} onClick={() => act(c.id, 'block', `${c.name} is blocked`)}>Block</button></>}
        </div></td>}
      </tr> })}{!p.contacts.length && <Empty cols={p.can.staff ? 5 : 4} text="No accounts yet: share the open link above." />}</tbody>
    </table></div>
    {adding && <NewContact colleges={p.colleges} onClose={() => setAdding(false)} onMade={(x) => { setAdding(false); setShown(x); router.refresh() }} />}
    {turnDown && <TurnDown c={turnDown} onClose={() => setTurnDown(null)} />}
    {shown && <Modal title="The login" onClose={() => setShown(null)}><p className="section-hint">Give these to them now: the password is not shown again. They choose their own at the first sign-in.</p><dl className="wl-facts"><div><dt>E-mail</dt><dd>{shown.email}</dd></div><div><dt>Password</dt><dd><code>{shown.password}</code></dd></div></dl><div className="modal-actions"><button type="button" className="button primary" onClick={() => setShown(null)}>Done</button></div></Modal>}
  </div>
}
export function TurnDown({ c, onClose }: { c: ContactRow; onClose: () => void }) {
  const router = useNavRouter()
  const [why, setWhy] = useState('')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return <Modal title={`Turn down ${c.name}?`} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await decideContactAction(c.id, 'reject', why); if (!r.ok) return setErr(r.error); router.refresh(); onClose() }) }}>
    <div className="wl-form"><label className="wide">Why (they are told by e-mail)<span className="required-mark">*</span><textarea required rows={2} maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} /></label></div><Err msg={err} />
    <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Keep waiting</button><button className="button primary wl-danger-fill" disabled={pending}>Turn down</button></div>
  </form></Modal>
}
function NewContact({ colleges, onClose, onMade }: { colleges: College[]; onClose: () => void; onMade: (x: { email: string; password: string }) => void }) {
  const [f, setF] = useState({ collegeId: '', type: 'tpo' as ContactRow['type'], otherType: '', name: '', designation: '', department: '', phone: '', email: '' })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const field = (k: keyof typeof f, label: string, required = false) => <label>{label}{required && <span className="required-mark">*</span>}<input required={required} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  return <Modal title="Make a college login" onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await createContactAction(f); if (!r.ok) return setErr(r.error); onMade(r.data!) }) }}>
    <div className="wl-form">
      <label className="wide">College<span className="required-mark">*</span><select required value={f.collegeId} onChange={(e) => setF({ ...f, collegeId: e.target.value })}><option value="">Choose (add new ones under Colleges)</option>{colleges.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>They are<select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as ContactRow['type'] })}><option value="tpo">TPO</option><option value="staff">College staff / faculty</option><option value="hod">Head of Department</option><option value="principal">Principal / Director</option><option value="coordinator">Placement coordinator</option><option value="other">Other</option></select></label>
      {f.type === 'other' && field('otherType', 'Their role', true)}{field('name', 'Name', true)}{field('designation', 'Designation')}{field('department', 'Department')}{field('phone', 'Mobile', true)}{field('email', 'E-mail (their login)', true)}
    </div><Err msg={err} />
    <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Making…' : 'Make the login'}</button></div>
  </form></Modal>
}

// ---- colleges -----------------------------------------------------------------------------------------------------------
function Colleges(p: Props) {
  const router = useNavRouter()
  const [edit, setEdit] = useState<College | 'new' | null>(null)
  const [del, setDel] = useState<College | null>(null)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return <div className="panel table-panel">
    <div className="panel-header" style={{ padding: 16 }}><div><h2>Colleges</h2><span>Each with its site, branch, relationship manager and Campus Partnership Score.</span></div><div className="row-actions">{p.can.export && <ExportButton list="campus-colleges" query={{}} />}{p.can.update && <button type="button" className="button primary" onClick={() => setEdit('new')}><Plus size={15} /> Add college</button>}</div></div>
    <Err msg={err} />
    <div className="table-scroll"><table className="cc-tbl">
      <thead><tr><th>College</th><th>Branch &amp; manager</th><th>Contacts</th><th>Activities</th><th>Students</th><th>Rating</th><th>Leads</th><th>Score</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
      <tbody>{p.colleges.map((c) => <tr key={c.id}>
        <td><Link href={`/campus-connect/college/${c.id}`} className="cx-name">{c.name}</Link>{c.siteHost && <small><Globe size={11} /> {c.siteHost}</small>}<small>{[c.city, c.state].filter(Boolean).join(', ')}</small>{c.status === 'pending' && <span className="status-badge status-amber"><span className="status-dot" />Not verified</span>}{c.status === 'blocked' && <span className="status-badge status-red"><span className="status-dot" />Blocked</span>}{c.pendingChanges && <span className="status-badge status-blue"><span className="status-dot" />Profile changes waiting</span>}</td>
        <td>{c.branch ?? '—'}<small>{c.manager ?? 'No manager yet'}</small></td><td>{c.contacts}</td><td>{c.completed} done<small>{c.upcoming} coming · {c.bookings} in all</small></td><td>{c.students}</td><td>{c.rating ?? '—'}</td><td>{c.leads}</td><td><b>{c.score}</b><small>{c.tier}</small></td>
        <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
          {p.can.update && c.pendingChanges && <><button type="button" className="filter-button" disabled={pending} onClick={() => start(async () => { const r = await decideCollegeChangesAction(c.id, true); if (!r.ok) return setErr(r.error); setErr(''); router.refresh() })} title={JSON.stringify(c.pendingChanges)}><Check size={13} /> Apply changes</button><button type="button" className="filter-button" disabled={pending} onClick={() => start(async () => { const r = await decideCollegeChangesAction(c.id, false); if (!r.ok) return setErr(r.error); setErr(''); router.refresh() })}><X size={13} /> Set aside</button></>}
          {p.can.update && <button type="button" className="filter-button icon-only" aria-label={`Edit ${c.name}`} onClick={() => setEdit(c)}><Pencil size={14} /></button>}
          {p.can.del && <button type="button" className="filter-button icon-only wl-danger" aria-label={`Delete ${c.name}`} title="Delete college" onClick={() => setDel(c)}><Trash2 size={14} /></button>}
          {p.can.update && <button type="button" className="filter-button" disabled={pending} onClick={() => start(async () => { const r = await setCollegeBlockedAction(c.id, c.status !== 'blocked'); if (!r.ok) return setErr(r.error); setErr(''); router.refresh() })}>{c.status === 'blocked' ? 'Unblock' : 'Block'}</button>}
        </div></td>
      </tr>)}{!p.colleges.length && <Empty cols={9} text="No colleges yet. They appear when someone signs up, or add one." />}</tbody>
    </table></div>
    {edit && <CollegeModal c={edit === 'new' ? null : edit} branches={p.branches} staff={p.staff} onClose={() => setEdit(null)} />}
    {del && <DeleteCollege c={del} onClose={() => setDel(null)} onDone={() => { setDel(null); router.refresh() }} />}
  </div>
}
export function CollegeModal({ c, branches, staff, onClose }: { c: College | null; branches: Opt[]; staff: Opt[]; onClose: () => void }) {
  const router = useNavRouter()
  const [f, setF] = useState({ name: c?.name ?? '', website: c?.website ?? '', address: c?.address ?? '', city: c?.city ?? '', state: c?.state ?? '', pincode: c?.pincode ?? '', university: c?.university ?? '', accreditation: c?.accreditation ?? '', departments: c?.departments ?? '', coursesOffered: c?.coursesOffered ?? '', studentStrength: c?.studentStrength == null ? '' : String(c.studentStrength), placementCoordinator: c?.placementCoordinator ?? '', otherContacts: c?.otherContacts ?? '', branchId: c?.branchId ?? '', managerId: c?.managerId ?? '' })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const field = (k: keyof typeof f, label: string, wide = false) => <label className={wide ? 'wide' : ''}>{label}<input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  return <Modal title={c ? `Edit — ${c.name}` : 'Add a college'} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveCollegeAction(c?.id ?? null, f); if (!r.ok) return setErr(r.error); router.refresh(); onClose() }) }}>
    <div className="wl-form">
      {field('name', 'College / university name', true)}{field('website', 'Website (its site)')}{field('university', 'University affiliation')}{field('accreditation', 'NAAC / NBA')}{field('studentStrength', 'Student strength')}
      {field('address', 'Address', true)}{field('city', 'City')}{field('state', 'State')}{field('pincode', 'Pincode')}{field('placementCoordinator', 'Placement coordinator')}
      {field('departments', 'Departments', true)}{field('coursesOffered', 'Courses offered', true)}{field('otherContacts', 'Additional contacts', true)}
      <label>Branch for its leads<select value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })}><option value="">None</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>Relationship manager<select value={f.managerId} onChange={(e) => setF({ ...f, managerId: e.target.value })}><option value="">None yet</option>{staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
    </div><Err msg={err} />
    <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button></div>
  </form></Modal>
}

// ---- placement ------------------------------------------------------------------------------------------------------------
function Placement(p: Props) {
  const router = useNavRouter()
  const [edit, setEdit] = useState<Drive | 'new' | null>(null)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return <div className="panel table-panel">
    <div className="panel-header" style={{ padding: 16 }}><div><h2>Placement drives</h2><span>Published to one college or all, with a student registration link.</span></div>{p.can.create && <button type="button" className="button primary" onClick={() => setEdit('new')}><Plus size={15} /> New drive</button>}</div>
    <Err msg={err} />
    <div className="table-scroll"><table className="cc-tbl">
      <thead><tr><th>Company &amp; role</th><th>For</th><th>Package</th><th>Register by</th><th>Registered</th><th>Status</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
      <tbody>{p.drives.map((d) => <tr key={d.id}>
        <td><strong>{d.company}</strong><small>{d.jobRole}</small></td><td>{d.college ?? 'Every college'}</td><td>{d.ctc ?? '—'}</td><td>{fmtDay(d.deadline)}</td><td>{d.registered}</td>
        <td>{d.isPublished ? <span className="status-badge status-green"><span className="status-dot" />Published</span> : <span className="status-badge status-slate"><span className="status-dot" />Hidden</span>}</td>
        <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
          {d.token ? <a className="filter-button" href={`/e/${d.token}`} target="_blank" rel="noreferrer noopener"><ExternalLink size={13} /> Registration page</a> : p.can.create && p.can.event && <button type="button" className="filter-button" disabled={pending} onClick={() => start(async () => { const r = await driveLinkAction(d.id); if (!r.ok) return setErr(r.error); setErr(''); router.refresh() })}><Radio size={13} /> Make registration link</button>}
          {p.can.create && <button type="button" className="filter-button icon-only" aria-label={`Edit ${d.company}`} onClick={() => setEdit(d)}><Pencil size={14} /></button>}
        </div></td>
      </tr>)}{!p.drives.length && <Empty cols={7} text="No placement drives yet." />}</tbody>
    </table></div>
    {edit && <DriveModal d={edit === 'new' ? null : edit} colleges={p.colleges} onClose={() => setEdit(null)} />}
  </div>
}
function DriveModal({ d, colleges, onClose }: { d: Drive | null; colleges: College[]; onClose: () => void }) {
  const router = useNavRouter()
  const [f, setF] = useState({ collegeId: d?.collegeId ?? '', company: d?.company ?? '', jobRole: d?.jobRole ?? '', qualification: d?.qualification ?? '', eligibleBranches: d?.eligibleBranches ?? '', batch: d?.batch ?? '', minScore: d?.minScore ?? '', ctc: d?.ctc ?? '', location: d?.location ?? '', selectionProcess: d?.selectionProcess ?? '', description: d?.description ?? '', deadline: d?.deadline ?? '', driveDate: d?.driveDate ?? '', interviewSchedule: d?.interviewSchedule ?? '', results: d?.results ?? '', isPublished: d?.isPublished ?? true })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const field = (k: Exclude<keyof typeof f, 'isPublished'>, label: string, required = false, type = 'text') => <label>{label}{required && <span className="required-mark">*</span>}<input type={type} required={required} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  const area = (k: Exclude<keyof typeof f, 'isPublished'>, label: string) => <label className="wide">{label}<textarea rows={2} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  return <Modal title={d ? `Edit — ${d.company}` : 'New placement drive'} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveDriveAction(d?.id ?? null, f); if (!r.ok) return setErr(r.error); router.refresh(); onClose() }) }}>
    <div className="wl-form">
      {field('company', 'Company', true)}{field('jobRole', 'Job role', true)}
      <label className="wide">For<select value={f.collegeId} onChange={(e) => setF({ ...f, collegeId: e.target.value })}><option value="">Every college</option>{colleges.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      {field('qualification', 'Required qualification')}{field('eligibleBranches', 'Eligible branches')}{field('batch', 'Passing-out batch')}{field('minScore', 'Minimum % / CGPA')}{field('ctc', 'Package (CTC)')}{field('location', 'Job location')}{field('deadline', 'Registration deadline', false, 'date')}{field('driveDate', 'Drive date', false, 'date')}
      {area('selectionProcess', 'Selection process')}{area('description', 'Job description')}{area('interviewSchedule', 'Interview schedule')}{area('results', 'Selection results')}
      <label className="wide" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={f.isPublished} onChange={(e) => setF({ ...f, isPublished: e.target.checked })} style={{ width: 'auto' }} /> Show to colleges</label>
    </div><Err msg={err} />
    <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button></div>
  </form></Modal>
}

// ---- catalogue ------------------------------------------------------------------------------------------------------------
function Catalogue(p: Props) {
  const [edit, setEdit] = useState<Programme | 'new' | null>(null)
  return <div className="panel table-panel">
    <div className="panel-header" style={{ padding: 16 }}><div><h2>Training &amp; technology catalogue</h2><span>What colleges can ask for. The starting list has titles only: add each one’s description, duration and outcomes.</span></div>{p.can.create && <button type="button" className="button primary" onClick={() => setEdit('new')}><Plus size={15} /> Add programme</button>}</div>
    <div className="table-scroll"><table className="cc-tbl">
      <thead><tr><th>Domain</th><th>Programme</th><th>Duration</th><th>Mode</th><th>Certificate</th><th>Shown</th>{p.can.create && <th />}</tr></thead>
      <tbody>{p.programmes.map((x) => <tr key={x.id}><td>{x.domain}</td><td><strong>{x.title}</strong><small>{x.description ?? ''}</small></td><td>{x.duration ?? '—'}</td><td>{x.mode === 'both' ? 'Online or offline' : x.mode === 'online' ? 'Online' : 'Offline'}</td><td>{x.certificate ? 'Yes' : 'No'}</td><td>{x.isActive ? 'Yes' : 'Hidden'}</td>{p.can.create && <td><button type="button" className="filter-button icon-only" aria-label={`Edit ${x.title}`} onClick={() => setEdit(x)}><Pencil size={14} /></button></td>}</tr>)}</tbody>
    </table></div>
    {edit && <ProgrammeModal x={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
  </div>
}
function ProgrammeModal({ x, onClose }: { x: Programme | null; onClose: () => void }) {
  const router = useNavRouter()
  const [f, setF] = useState({ domain: x?.domain ?? '', title: x?.title ?? '', description: x?.description ?? '', outcomes: x?.outcomes ?? '', duration: x?.duration ?? '', audience: x?.audience ?? '', prerequisites: x?.prerequisites ?? '', mode: x?.mode ?? 'both' as 'online' | 'offline' | 'both', certificate: x?.certificate ?? true, isActive: x?.isActive ?? true })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const field = (k: 'domain' | 'title' | 'duration' | 'audience' | 'prerequisites', label: string, required = false) => <label>{label}{required && <span className="required-mark">*</span>}<input required={required} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  const area = (k: 'description' | 'outcomes', label: string) => <label className="wide">{label}<textarea rows={2} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  return <Modal title={x ? `Edit — ${x.title}` : 'Add a programme'} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveProgrammeAction(x?.id ?? null, f); if (!r.ok) return setErr(r.error); router.refresh(); onClose() }) }}>
    <div className="wl-form">{field('domain', 'Domain', true)}{field('title', 'Programme', true)}{area('description', 'Description')}{area('outcomes', 'Learning outcomes')}{field('duration', 'Duration')}{field('audience', 'Target audience')}{field('prerequisites', 'Prerequisites')}
      <label>Mode<select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value as typeof f.mode })}><option value="both">Online or offline</option><option value="online">Online</option><option value="offline">Offline</option></select></label>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" style={{ width: 'auto' }} checked={f.certificate} onChange={(e) => setF({ ...f, certificate: e.target.checked })} /> Gives a certificate</label>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" style={{ width: 'auto' }} checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> Show to colleges</label>
    </div><Err msg={err} />
    <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button></div>
  </form></Modal>
}

// ---- documents --------------------------------------------------------------------------------------------------------------
function Documents(p: Props) {
  const router = useNavRouter()
  const [adding, setAdding] = useState(false)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return <div className="panel table-panel">
    <div className="panel-header" style={{ padding: 16 }}><div><h2>Documents</h2><span>Reports, photographs, certificates and brochures, for one college or for all.</span></div>{p.can.create && <button type="button" className="button primary" onClick={() => setAdding(true)}><FileUp size={15} /> Add document</button>}</div>
    <Err msg={err} />
    <div className="table-scroll"><table className="cc-tbl"><thead><tr><th>Document</th><th>Type</th><th>For</th><th>Added</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
      <tbody>{p.documents.map((d) => <tr key={d.id}><td><strong>{d.title}</strong><small>{d.fileName}</small></td><td>{DOC_LABEL[d.kind]}</td><td>{d.college ?? 'Every college'}<small>{d.bookingNo ?? ''}</small></td><td>{fmtDay(d.createdAt)}</td><td><div className="row-actions" style={{ justifyContent: 'flex-end' }}><a className="filter-button" href={`/campus-files/${d.id}`} target="_blank" rel="noreferrer noopener"><Download size={13} /> Open</a>{p.can.create && <button type="button" className="filter-button icon-only" aria-label={`Remove ${d.title}`} disabled={pending} onClick={() => start(async () => { const r = await deleteDocumentAction(d.id); if (!r.ok) return setErr(r.error); setErr(''); router.refresh() })}><Trash2 size={14} /></button>}</div></td></tr>)}{!p.documents.length && <Empty cols={5} text="No documents yet." />}</tbody>
    </table></div>
    {adding && <DocModal colleges={p.colleges} onClose={() => setAdding(false)} />}
  </div>
}
function DocModal({ colleges, onClose }: { colleges: College[]; onClose: () => void }) {
  const router = useNavRouter()
  const [f, setF] = useState({ title: '', kind: 'report' as DocKind, collegeId: '' })
  const [file, setFile] = useState<File | null>(null)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return <Modal title="Add a document" onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); if (!file) return setErr('Choose the file'); start(async () => {
    const fd = new FormData(); fd.set('title', f.title); fd.set('kind', f.kind); fd.set('collegeId', f.collegeId); fd.set('file', file)
    const r = await fetch('/api/campus/document', { method: 'POST', body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: 'Upload failed: check the connection' }))
    if (!r.ok) return setErr(r.error)
    router.refresh(); onClose()
  }) }}>
    <div className="wl-form">
      <label className="wide">What it is<span className="required-mark">*</span><input required maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
      <label>Type<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as DocKind })}>{(Object.keys(DOC_LABEL) as DocKind[]).map((k) => <option key={k} value={k}>{DOC_LABEL[k]}</option>)}</select></label>
      <label>For<select value={f.collegeId} onChange={(e) => setF({ ...f, collegeId: e.target.value })}><option value="">Every college</option>{colleges.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="wide">File (picture or PDF, up to 8 MB)<span className="required-mark">*</span><input type="file" required accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
    </div><Err msg={err} />
    <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Uploading…' : 'Add'}</button></div>
  </form></Modal>
}

// ---- feedback & messages --------------------------------------------------------------------------------------------------
function Inbox(p: Props) {
  const [reply, setReply] = useState<MessageRow | null>(null)
  return <>
    <div className="panel table-panel"><div className="panel-header" style={{ padding: 16 }}><div><h2>Messages</h2><span>Suggestions and help requests from colleges.</span></div></div><div className="table-scroll"><table className="cc-tbl"><thead><tr><th>From</th><th>Message</th><th>Answer</th><th /></tr></thead>
      <tbody>{p.messages.map((m) => <tr key={m.id}><td><strong>{m.college}</strong><small>{m.contact ?? ''} · {fmtWhen(m.createdAt)}</small></td><td><strong>{m.subject}</strong><small style={{ whiteSpace: 'pre-wrap' }}>{m.kind === 'support' ? 'Help' : 'Suggestion'}: {m.body}</small></td><td>{m.reply ?? <span className="status-badge status-amber"><span className="status-dot" />Waiting</span>}</td><td>{p.can.update && <button type="button" className="filter-button" onClick={() => setReply(m)}>{m.reply ? 'Change' : 'Answer'}</button>}</td></tr>)}{!p.messages.length && <Empty cols={4} text="No messages yet." />}</tbody></table></div></div>
    <div className="panel table-panel"><div className="panel-header" style={{ padding: 16 }}><div><h2>Activity feedback</h2><span>Ratings out of 5, after each completed activity.</span></div></div><div className="table-scroll"><table className="cc-tbl"><thead><tr><th>College</th><th>Activity</th><th>Overall</th><th>Content</th><th>Speaker</th><th>Interactive</th><th>Again?</th><th>Suggestions</th></tr></thead>
      <tbody>{p.feedback.map((f) => <tr key={f.id}><td><strong>{f.college}</strong><small>{f.bookingNo}</small></td><td>{ACTIVITY[f.activity].label}</td><td>{f.overall}</td><td>{f.content}</td><td>{f.speaker}</td><td>{f.interactive}</td><td>{f.wouldRepeat ? 'Yes' : 'No'}</td><td>{f.suggestions ?? '—'}</td></tr>)}{!p.feedback.length && <Empty cols={8} text="No feedback yet." />}</tbody></table></div></div>
    {reply && <ReplyModal m={reply} onClose={() => setReply(null)} />}
  </>
}
function ReplyModal({ m, onClose }: { m: MessageRow; onClose: () => void }) {
  const router = useNavRouter()
  const [text, setText] = useState(m.reply ?? '')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return <Modal title={`Answer ${m.college}`} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await replyMessageAction(m.id, text); if (!r.ok) return setErr(r.error); router.refresh(); onClose() }) }}>
    <div className="wl-message"><strong>{m.subject}</strong><p>{m.body}</p></div>
    <div className="wl-form"><label className="wide">Your answer (shown in the portal and e-mailed)<span className="required-mark">*</span><textarea required rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} /></label></div><Err msg={err} />
    <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Sending…' : 'Send'}</button></div>
  </form></Modal>
}

// ---- notices ----------------------------------------------------------------------------------------------------------------
function Notices(p: Props) {
  const router = useNavRouter()
  const notify = useNotify()
  const [f, setF] = useState({ collegeId: '', title: '', body: '', mail: false })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return <>
    {p.can.create && <form className="panel" style={{ padding: 18, marginBottom: 16 }} onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await postNoticeAction(f); if (!r.ok) return setErr(r.error); setErr(''); setF({ collegeId: '', title: '', body: '', mail: false }); notify('Posted'); router.refresh() }) }}>
      <div className="panel-header"><div><h2>Post an announcement</h2><span>It shows in Notifications &amp; Announcements on the portal.</span></div></div>
      <div className="wl-form">
        <label>Title<span className="required-mark">*</span><input required maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
        <label>For<select value={f.collegeId} onChange={(e) => setF({ ...f, collegeId: e.target.value })}><option value="">Every college</option>{p.colleges.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="wide">Details<textarea rows={2} maxLength={2000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
        <label className="wide" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" style={{ width: 'auto' }} checked={f.mail} onChange={(e) => setF({ ...f, mail: e.target.checked })} /> Also e-mail their contacts</label>
      </div><Err msg={err} />
      <div className="modal-actions"><button className="button primary" disabled={pending}>{pending ? 'Posting…' : 'Post'}</button></div>
    </form>}
    <div className="panel table-panel"><div className="table-scroll"><table className="cc-tbl"><thead><tr><th>Notice</th><th>For</th><th>When</th>{p.can.create && <th />}</tr></thead>
      <tbody>{p.notices.map((n) => <tr key={n.id}><td><strong>{n.title}</strong><small style={{ whiteSpace: 'pre-wrap' }}>{n.body ?? ''}</small></td><td>{n.college ?? 'Every college'}</td><td>{fmtWhen(n.createdAt)}</td>{p.can.create && <td><button type="button" className="filter-button icon-only" aria-label={`Remove ${n.title}`} disabled={pending} onClick={() => start(async () => { const r = await deleteNoticeAction(n.id); if (!r.ok) return setErr(r.error); router.refresh() })}><Trash2 size={14} /></button></td>}</tr>)}{!p.notices.length && <Empty cols={p.can.create ? 4 : 3} text="No notices yet." />}</tbody></table></div></div>
  </>
}

// ---- reports ------------------------------------------------------------------------------------------------------------------
function Reports({ r }: { r: CampusReports }) {
  const tbl = (title: string, hint: string, head: string[], rows: (string | number | null)[][]) => <div className="panel table-panel" style={{ marginBottom: 16 }}><div className="panel-header" style={{ padding: 16 }}><div><h2>{title}</h2><span>{hint}</span></div></div><div className="table-scroll"><table className="cc-tbl"><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((x, i) => <tr key={i}>{x.map((c, j) => <td key={j}>{c ?? '—'}</td>)}</tr>)}{!rows.length && <Empty cols={head.length} text="Nothing yet." />}</tbody></table></div></div>
  const f = r.feedback, l = r.leads
  return <>
    <div className="pp-cards" style={{ marginBottom: 16 }}>
      <div className="pp-card"><span>College leads</span><strong>{l.total}</strong><small>{l.placed} made a Lead · {l.waiting} waiting</small></div>
      <div className="pp-card"><span>Took a quiz</span><strong>{l.quiz}</strong><small>{l.passed} passed</small></div>
      <div className="pp-card"><span>Overall rating</span><strong>{f.overall ?? '—'}</strong><small>{f.total} feedback · {f.repeat} would repeat</small></div>
      <div className="pp-card"><span>Content · Speaker · Interactive</span><strong style={{ fontSize: 20 }}>{f.content ?? '—'} · {f.speaker ?? '—'} · {f.interactive ?? '—'}</strong></div>
    </div>
    <div className="cc-report-grid">
    {tbl('Month by month', 'Activities and students reached each month.', ['Month', 'Completed', 'Upcoming', 'Waiting', 'Students'], r.monthly.map((x) => [new Date(`${x.month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }), x.completed, x.upcoming, x.waiting, x.students]))}
    {tbl('By activity', '', ['Activity', 'Booked', 'Completed', 'Students'], r.activity.map((x) => [ACTIVITY[x.activity as keyof typeof ACTIVITY]?.label ?? x.activity, x.total, x.completed, x.students]))}
    {tbl('By branch', 'How each centre is doing.', ['Branch', 'Booked', 'Completed', 'Students', 'Rating'], r.location.map((x) => [x.branch, x.total, x.completed, x.students, x.rating]))}
    {tbl('By department', 'Which departments engage.', ['Department', 'Booked', 'Students'], r.department.map((x) => [x.department, x.total, x.students]))}
    {tbl('By contact', 'Who books.', ['Name', 'College', 'Booked', 'Completed'], r.contact.map((x) => [x.name, x.college, x.total, x.completed]))}
    </div>
    <p className="section-hint"><CalendarDays size={13} /> Download the colleges and bookings from their own tabs.</p>
  </>
}
