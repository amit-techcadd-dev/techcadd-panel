'use client'

import { useEffect, useState, useTransition } from 'react'

import { BadgeCheck, CalendarCheck, Eye, HandHelping, KeyRound, PauseCircle, Power } from 'lucide-react'
import { StudentStatus, StudentStatusModal } from '@/components/student-status'
import { AttendanceCalendar } from '@/components/attendance-calendar'
import { completionStatusAction, createStudentLoginAction, markCompletedAction, queryStudentsAction, resetUserPasswordAction, setUserActiveAction, studentHelpAction } from '@/app/actions'
import type { Completion } from '@/modules/registrations/completion'
import { DetailsModal, Modal as WideModal } from '@/components/registration-modals'
import { ListToolbar, opts, SortTh } from '@/components/list-toolbar'
import { Pager } from '@/components/pager'
import { usePagedList } from '@/components/use-paged-list'
import { cardCounts, Stat } from '@/components/summary-cards'
import type { Summaries } from '@/modules/reports/service'
import { Err, Modal } from '@/components/modal'
import type { CertOverviewRow } from '@/modules/certificates/service'
import type { StudentHelpRow } from '@/modules/teaching/service'
import { useNavRouter } from '@/components/nav-progress'
import { dateFormat } from '@/lib/date-format'

const fmtDMY = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' })

const inr = (paise: number) => '₹' + Math.round(paise / 100).toLocaleString('en-IN')
const day = (d: string | null) => (d ? fmtDMY(new Date(`${d.slice(0, 10)}T00:00:00`)) : '—')

/** One chip per document: green when issued, orange while still to be made (amber when it is asked for and waiting). */
function Documents({ r }: { r: CertOverviewRow }) {
  const certIssued = !!r.certificateId && !r.revoked
  const chips: { label: string; state: 'done' | 'todo' | 'waiting' | 'off'; note: string }[] = [
    { label: 'Course certificate', state: r.revoked ? 'off' : certIssued ? 'done' : r.requestStatus === 'pending' ? 'waiting' : 'todo', note: r.revoked ? 'Revoked' : certIssued ? `Issued · ${r.certNo}` : r.requestStatus === 'pending' ? 'Requested, waiting to be issued' : 'Not issued yet' },
  ]
  if (r.projectCertificate) chips.push({ label: 'Project certificate', state: r.revoked ? 'off' : certIssued ? 'done' : 'todo', note: certIssued ? 'Issued with the course certificate' : 'Comes with the course certificate' })
  if (r.internship.offer) chips.push({ label: 'Internship selection', state: r.internship.offerIssued ? 'done' : 'todo', note: r.internship.offerIssued ? 'Issued' : 'Not made yet' })
  if (r.internship.completion) chips.push({ label: 'Internship completion', state: r.internship.completionIssued ? 'done' : r.internship.completionRequested ? 'waiting' : 'todo', note: r.internship.completionIssued ? 'Issued' : r.internship.completionRequested ? 'Requested, waiting to be issued' : 'Not made yet' })
  return (
    <div className="doc-chips">
      {chips.map((c) => <span key={c.label} className={`doc-chip ${c.state}`} title={`${c.label}: ${c.note}`}><span className="status-dot" />{c.label}</span>)}
    </div>
  )
}

/** The batches the student is in, each with its trainer (two batches: two trainers), or "Not in a batch". */
function BatchList({ r }: { r: CertOverviewRow }) {
  if (!r.batches.length) return r.status === 'active' || r.status === 'on_hold' ? <span className="status-badge status-amber"><span className="status-dot" />Not in a batch</span> : <span>—</span>
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      {r.batches.map((b) => (
        <div key={b.name}>
          <strong>{b.name}</strong>{b.online && <span className="bb-tag" style={{ marginLeft: 6 }}>Online</span>}
          <small style={{ display: 'block' }} className={b.hasTrainer ? undefined : 'text-amber'}>{b.hasTrainer ? `Trainer: ${b.trainer ?? '—'}` : 'No trainer yet'}{b.time ? ` · ${b.time}` : ''}</small>
        </div>
      ))}
    </div>
  )
}

type ListProps = { rows: CertOverviewRow[]; total: number; summary: Summaries['students']; departments: { id: string; name: string }[]; trainers?: { id: string; name: string }[]; canCreateLogin: boolean; canResetLogin?: boolean; canToggleLogin?: boolean; canSeeAttendance: boolean; /** Admissions → Mark completed */ canComplete?: boolean
  /** Admissions → status: on hold / discontinued / back to active (with a reason); canReactivate: a discontinued one back */
  canStatus?: boolean; canReactivate?: boolean }

/** Students: the list only, with their details, fees and documents. Batches (and who is in them) are on the Batches page. */
export function StudentsPanel({ list, notify }: { list: ListProps; notify: (m: string) => void }) {
  return <StudentsList {...list} notify={notify} />
}

function StudentsList({ rows, total, summary, departments, trainers = [], canCreateLogin, canResetLogin, canToggleLogin, canSeeAttendance, canComplete, canStatus, canReactivate, notify }: ListProps & { notify?: (m: string) => void }) {
  const list = usePagedList({ rows, total }, queryStudentsAction)
  const cards = cardCounts(summary, list.summary) // the cards recount for the search and filters, with the original under them
  const [loginFor, setLoginFor] = useState<CertOverviewRow | null>(null)
  // a student's portal login: reset its password, or turn it off / on (looked after here, not under Users & Staff)
  const [manage, setManage] = useState<{ row: CertOverviewRow; mode: 'reset' | 'toggle' } | null>(null)
  const [completing, setCompleting] = useState<CertOverviewRow | null>(null)
  const refresher = useNavRouter()
  const [statusFor, setStatusFor] = useState<CertOverviewRow | null>(null)
  const [viewing, setViewing] = useState<CertOverviewRow | null>(null)
  const [attendanceFor, setAttendanceFor] = useState<CertOverviewRow | null>(null)
  const [helpFor, setHelpFor] = useState<CertOverviewRow | null>(null)
  const showFee = list.rows.some((r) => r.fee)
  const cols = 7 + (showFee ? 1 : 0)

  return (
    <section className="page-container table-page">
      <div className="page-heading"><div><p className="eyebrow">Management / Students</p><h1>Students</h1><p className="subheading">A certificate needs zero fee balance, the attendance minimum and an approved capstone. Blockers are shown exactly.</p></div></div>
      <div className="table-summary">
        <Stat {...cards('total')} label="Registrations" />
        <Stat {...cards('eligible')} tone="text-green" label="Eligible now" />
        <Stat {...cards('awaiting')} tone="text-amber" label="Awaiting approval" />
        <Stat {...cards('issued')} tone="text-blue" label="Issued" />
      </div>
      <div className="panel table-panel">
        <ListToolbar list={list} exportList={'students'} placeholder="Search name, phone, registration ID, batch, trainer or certificate no.…" dateLabel="Enrolled"
          filters={[
            { key: 'cert', label: 'Certificate', options: [{ value: 'eligible', label: 'Eligible now' }, { value: 'blocked', label: 'Not yet eligible' }, { value: 'pending', label: 'Awaiting approval' }, { value: 'issued', label: 'Issued' }, { value: 'revoked', label: 'Revoked' }] },
            { key: 'status', label: 'Registration', options: [{ value: 'active', label: 'Active' }, { value: 'on_hold', label: 'On hold' }, { value: 'discontinued', label: 'Discontinued' }, { value: 'completed', label: 'Completed' }, { value: 'transferred', label: 'Transferred' }] },
            { key: 'dept', label: 'Department', options: opts(departments, (d) => d.id, (d) => d.name) },
            { key: 'batch', label: 'Batch', options: [{ value: 'in', label: 'In a batch' }, { value: 'none', label: 'Not in a batch yet' }] },
            ...(trainers.length ? [{ key: 'trainer', label: 'Trainer', options: opts(trainers, (t) => t.id, (t) => t.name) }] : []),
          ]}
          sorts={[
            { key: 'name', label: 'Name A–Z', dir: 'asc' }, { key: 'reg', label: 'Registration ID', dir: 'asc' },
            { key: 'attendance', label: 'Attendance, highest', dir: 'desc' }, { key: 'attendance', label: 'Attendance, lowest', dir: 'asc' },
            { key: 'enrolled', label: 'Enrolled, latest', dir: 'desc' }, { key: 'balance', label: 'Fee balance, highest', dir: 'desc' },
          ]} />
        <div className="table-scroll">
          <table>
            <thead><tr><SortTh list={list} k="name">Student</SortTh><th>Course</th><th>Batch &amp; trainer</th><SortTh list={list} k="enrolled" first="desc">Joined</SortTh><th>Ends</th>{showFee && <SortTh list={list} k="balance" first="desc">Fees</SortTh>}<th>Documents</th><th /></tr></thead>
            <tbody>
              {list.rows.map((r) => (
                <tr key={r.registrationId}>
                  <td><div><strong>{r.name}</strong><span style={{ display: 'block' }}>{r.regNo}</span>{(r.status === 'on_hold' || r.status === 'discontinued') && <StudentStatus status={r.status} note={r.statusNote} />}</div></td>
                  <td>{r.course}{r.phone && <small style={{ display: 'block' }}>{r.phone}</small>}{r.branch && <small style={{ display: 'block' }}>{r.branch}</small>}</td>
                  <td><BatchList r={r} /></td>
                  <td>{day(r.joined)}</td>
                  <td>{day(r.ends)}</td>
                  {showFee && <td>{r.fee ? <div title={`Total ${inr(r.fee.total)} · paid ${inr(r.fee.paid)} · balance ${inr(r.fee.balance)}`}><strong className={r.fee.balance > 0 ? 'text-red' : 'text-green'}>{r.fee.balance > 0 ? `${inr(r.fee.balance)} due` : 'Paid'}</strong><small style={{ display: 'block' }}>{inr(r.fee.paid)} of {inr(r.fee.total)}</small></div> : '—'}</td>}
                  <td><Documents r={r} /></td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'center' }}>
                      {r.hasLogin
                        ? <>
                            <span className={`status-badge ${r.login && !r.login.active ? 'status-red' : 'status-slate'}`}><span className="status-dot" />{r.login && !r.login.active ? 'Login off' : 'Has login'}</span>
                            {r.login && canResetLogin && <button type="button" className="filter-button icon-only" title="Reset the portal password" aria-label={`Reset the portal password of ${r.name}`} onClick={() => setManage({ row: r, mode: 'reset' })}><KeyRound size={15} /></button>}
                            {r.login && canToggleLogin && <button type="button" className="filter-button icon-only" title={r.login.active ? 'Turn the portal login off' : 'Turn the portal login back on'} aria-label={`${r.login.active ? 'Turn off' : 'Turn on'} the portal login of ${r.name}`} onClick={() => setManage({ row: r, mode: 'toggle' })}><Power size={15} /></button>}
                          </>
                        : canCreateLogin && <button className="filter-button" onClick={() => setLoginFor(r)}>Portal login</button>}
                      {r.status === 'completed'
                        ? <span className="status-badge status-blue" title="The course is completed"><span className="status-dot" />Completed</span>
                        : canComplete && (r.status === 'active' || r.status === 'on_hold') && <button type="button" className="filter-button" title="Mark the course completed" onClick={() => setCompleting(r)}><BadgeCheck size={14} /> Mark completed</button>}
                      {canStatus && (r.status === 'active' || r.status === 'on_hold' || ((r.status === 'discontinued' || r.status === 'completed') && canReactivate)) && <button type="button" className="filter-button icon-only" title="Status: put on hold, discontinue or bring back (with the reason)" aria-label={`Status of ${r.name}`} onClick={() => setStatusFor(r)}><PauseCircle size={15} /></button>}
                      {canSeeAttendance && <button type="button" className="filter-button icon-only" title="Attendance: the calendar marked by the trainer" aria-label={`Attendance of ${r.name}`} onClick={() => setAttendanceFor(r)}><CalendarCheck size={15} /></button>}
                      <button type="button" className="filter-button icon-only" title="Project help: what the student asked and the trainer who helped" aria-label={`Help requests of ${r.name}`} onClick={() => setHelpFor(r)}><HandHelping size={15} /></button>
                      <button type="button" className="filter-button icon-only" title="View the full profile" aria-label={`View ${r.name}`} onClick={() => setViewing(r)}><Eye size={15} /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {!list.rows.length && !list.loading && <tr><td colSpan={cols} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{list.filtered ? 'No students match these filters.' : 'No students registered yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager size={list.size} setSize={list.setSize} page={list.page} pages={list.pages} total={list.total} shown={list.rows.length} loading={list.loading} setPage={list.setPage} noun="students" />
      </div>
      {loginFor && <LoginModal row={loginFor} onClose={() => setLoginFor(null)} onDone={(m) => { setLoginFor(null); notify?.(m) }} />}
      {manage && <ManageLoginModal row={manage.row} mode={manage.mode} onClose={() => setManage(null)} onDone={(m) => { setManage(null); notify?.(m) }} />}
      {attendanceFor && <AttendanceCalendar registrationId={attendanceFor.registrationId} title={`${attendanceFor.name} (${attendanceFor.regNo})`} onClose={() => setAttendanceFor(null)} />}
      {helpFor && <HelpModal row={helpFor} onClose={() => setHelpFor(null)} />}
      {statusFor && <StudentStatusModal row={statusFor} canReactivate={!!canReactivate} onClose={() => setStatusFor(null)} onDone={(m) => { setStatusFor(null); notify?.(m); refresher.refresh() }} />}
      {completing && <CompleteForm row={completing} onClose={() => setCompleting(null)} onDone={(m) => { setCompleting(null); notify?.(m); refresher.refresh() }} />}
      {viewing && <DetailsModal row={{ id: viewing.registrationId, regNo: viewing.regNo, name: viewing.name }} onClose={() => setViewing(null)} />}
    </section>
  )
}

/** A student's portal login: a new one-time password (shown once; they choose their own at sign-in), or turned off / on. */
function ManageLoginModal({ row, mode, onClose, onDone }: { row: CertOverviewRow; mode: 'reset' | 'toggle'; onClose: () => void; onDone: (m: string) => void }) {
  const router = useNavRouter()
  const [error, setError] = useState('')
  const [shown, setShown] = useState<{ email: string; tempPassword: string } | null>(null)
  const [pending, start] = useTransition()
  const login = row.login!
  const go = () => start(async () => {
    setError('')
    if (mode === 'reset') {
      const r = await resetUserPasswordAction(login.userId)
      if (!r.ok || !r.data) return setError(r.ok ? 'Could not reset the password' : r.error)
      setShown(r.data)
    } else {
      const r = await setUserActiveAction(login.userId, !login.active)
      if (!r.ok) return setError(r.error)
      router.refresh()
      onDone(login.active ? `Portal login of ${row.name} turned off` : `Portal login of ${row.name} turned back on`)
    }
  })
  const title = mode === 'reset' ? 'Reset portal password' : login.active ? 'Turn off portal login' : 'Turn portal login back on'
  return (
    <Modal title={title} onClose={shown ? () => onDone(`New one-time password made for ${row.name}`) : onClose}>
      {shown ? (
        <>
          <p className="section-hint" style={{ margin: '-8px 0 12px' }}>Give this one-time password to <strong>{row.name}</strong> ({shown.email}). It is shown only once; they choose their own at sign-in.</p>
          <div className="review-card"><code style={{ fontSize: 14, userSelect: 'all' }}>{shown.tempPassword}</code></div>
          <div className="modal-actions"><button className="button primary" onClick={() => onDone(`New one-time password made for ${row.name}`)}>Done</button></div>
        </>
      ) : (
        <>
          <p className="section-hint" style={{ margin: '-8px 0 12px' }}>
            {mode === 'reset' ? <><strong>{row.name}</strong> ({row.regNo}) gets a new one-time password and is signed out of the portal everywhere.</>
              : login.active ? <><strong>{row.name}</strong> ({row.regNo}) is signed out at once and cannot sign in to the portal until it is turned back on.</>
              : <><strong>{row.name}</strong> ({row.regNo}) can sign in to the portal again with their password.</>}
          </p>
          <Err msg={error} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button type="button" className={`button ${mode === 'toggle' && login.active ? 'danger' : 'primary'}`} disabled={pending} onClick={go}>{pending ? 'Working…' : mode === 'reset' ? 'Reset password' : login.active ? 'Turn off' : 'Turn on'}</button></div>
        </>
      )}
    </Modal>
  )
}

/** One click: the login is made and its details e-mailed to the student, at the e-mail shown (it can be changed here). */
function LoginModal({ row, onClose, onDone }: { row: CertOverviewRow; onClose: () => void; onDone: (m: string) => void }) {
  const [email, setEmail] = useState(row.email ?? '')
  const [error, setError] = useState('')
  const [shown, setShown] = useState<{ email: string; tempPassword: string; error?: string } | null>(null)
  const [pending, start] = useTransition()
  function send(e: React.FormEvent) {
    e.preventDefault()
    start(async () => {
      const res = await createStudentLoginAction(row.registrationId, email)
      if (!res.ok) return setError(res.error)
      const d = res.data!
      if (d.emailed) return onDone(`Portal login sent to ${d.email}`)
      setShown({ email: d.email, tempPassword: d.tempPassword!, error: d.error })
    })
  }
  return (
    <Modal title="Send portal login" onClose={shown ? () => onDone('Portal login created') : onClose}>
      {shown ? (
        <>
          <p className="section-hint" style={{ margin: '-8px 0 12px' }}>The login was made but the e-mail could not be sent{shown.error ? ` (${shown.error})` : ''}. Give these to the student now; the password is shown only once.</p>
          <div className="review-card" style={{ flexDirection: 'column', alignItems: 'flex-start' }}><span>Email: <strong>{shown.email}</strong></span><span>One-time password: <code style={{ fontSize: 14, userSelect: 'all' }}>{shown.tempPassword}</code></span></div>
          <div className="modal-actions"><button className="button primary" onClick={() => onDone('Portal login created')}>Done</button></div>
        </>
      ) : (
        <form onSubmit={send}>
          <label className="full-label">{row.email ? <>Send <strong>{row.name}</strong>&apos;s portal login to</> : <>No e-mail is on record for <strong>{row.name}</strong>. Their e-mail</>}<span className="required-mark">*</span>
            <input type="email" required autoFocus={!row.email} value={email} onChange={(e) => { setEmail(e.target.value); setError('') }} /></label>
          <p className="section-hint" style={{ margin: '6px 0 0' }}>They get the sign-in link and a one-time password, and choose their own password on first sign-in. This e-mail becomes their login and the e-mail on their record; it must not be used by any other login.</p>
          <Err msg={error} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Sending…' : 'Send login'}</button></div>
        </form>
      )}
    </Modal>
  )
}

const STATUS: Record<StudentHelpRow['status'], [string, string]> = { open: ['Waiting for a trainer', 'amber'], assigned: ['Trainer helping', 'blue'], done: ['Solved', 'green'], cancelled: ['Cancelled', 'slate'] }

/** A student's project / study help requests and which trainer took each one. */
function HelpModal({ row, onClose }: { row: CertOverviewRow; onClose: () => void }) {
  const [list, setList] = useState<StudentHelpRow[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { studentHelpAction(row.registrationId).then((r) => { if (r.ok) setList(r.data ?? []); else { setError(r.error); setList([]) } }) }, [row.registrationId])
  return (
    <WideModal wide title={`Project help — ${row.name} (${row.regNo})`} onClose={onClose}>
      <Err msg={error} />
      {list === null ? <p className="section-hint">Loading…</p> : !list.length ? <p className="section-hint">This student has not asked trainers for help yet.</p> : (
        <div className="table-scroll"><table>
          <thead><tr><th>Request</th><th>Asked on</th><th>Status</th><th>Trainer who helped</th></tr></thead>
          <tbody>{list.map((h) => (
            <tr key={h.id}>
              <td style={{ whiteSpace: 'normal', maxWidth: 320 }}><strong>{h.title}</strong><small style={{ display: 'block' }}>{h.no} · {h.kind}</small><small style={{ display: 'block', color: '#64748b' }}>{h.details}</small></td>
              <td>{day(h.at)}</td>
              <td><span className={`status-badge status-${STATUS[h.status][1]}`}><span className="status-dot" />{STATUS[h.status][0]}</span></td>
              <td style={{ whiteSpace: 'normal' }}>{h.trainer
                ? <><strong>{h.trainer}</strong>{h.trainerBranch && <small style={{ display: 'block' }}>{h.trainerBranch}</small>}{h.trainerEmail && <small style={{ display: 'block' }}><a href={`mailto:${h.trainerEmail}`}>{h.trainerEmail}</a></small>}</>
                : h.offers.length ? <small>Offered: {h.offers.join(', ')} (student to choose)</small> : <small style={{ color: '#8b98aa' }}>—</small>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Close</button></div>
    </WideModal>
  )
}

/** Marks a course completed by hand (Admissions → Mark completed): what is done and still missing first, then a reason. */
function CompleteForm({ row, onClose, onDone }: { row: CertOverviewRow; onClose: () => void; onDone: (m: string) => void }) {
  const [check, setCheck] = useState<Completion | null>(null)
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => { void completionStatusAction(row.registrationId).then((r) => (r.ok ? setCheck(r.data ?? null) : setErr(r.error))) }, [row.registrationId])
  const tick = (ok: boolean, text: string) => <li className={ok ? 'text-green' : 'text-amber'}>{ok ? '✓' : '•'} {text}</li>
  return (
    <Modal title={`Mark ${row.name}’s course completed`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => {
        const r = await markCompletedAction({ registrationId: row.registrationId, note })
        if (!r.ok) return setErr(r.error)
        onDone(`${row.regNo} → Completed`)
      }) }}>
        <p className="section-hint" style={{ marginTop: 0 }}>{row.regNo} · {row.course}. A course also completes on its own once its end date has come and the certificate is issued; marking it by hand keeps what was still missing with the reason.</p>
        <div className="fee-note">
          {!check ? 'Checking the syllabus and certificates…' : (
            <ul style={{ margin: 0, paddingLeft: 4, listStyle: 'none', display: 'grid', gap: 4 }}>
              {tick(check.syllabus.done, check.syllabus.total ? `Syllabus: ${check.syllabus.covered} of ${check.syllabus.total} topics complete` : 'No syllabus for this course in the panel')}
              {tick(check.certificate.done, check.certificate.project ? 'Course and project certificate issued' : 'Course certificate issued')}
              {check.internship.needs !== 'none' && tick(check.internship.done, check.internship.needs === 'completion' ? 'Internship completion certificate issued' : 'Internship selection letter issued')}
            </ul>
          )}
          {check && (check.ready ? <p className="text-green" style={{ margin: '8px 0 0', fontWeight: 600 }}>Everything is done.</p> : <p style={{ margin: '8px 0 0' }}>It can be marked completed anyway, with a reason.</p>)}
        </div>
        <label className="full-label">Reason / note<span className="required-mark">*</span><textarea required minLength={3} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Course finished, certificate given on paper" /></label>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending || !check}><BadgeCheck size={15} /> {pending ? 'Saving…' : 'Mark completed'}</button></div>
      </form>
    </Modal>
  )
}
