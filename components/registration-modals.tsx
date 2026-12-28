'use client'
// The pop-ups of the registrations table: the student's full details, back-dating, and a fee-change request to accounts.
import { Modal } from '@/components/modal'
import { useEffect, useState, useTransition } from 'react'
import { IdCard, IndianRupee, UserRound, X } from 'lucide-react'
import { registrationDetailsAction, registrationSourceAction, setRegistrationSourceAction, updateRegistrationDatesAction } from '@/app/actions'
import { updateStudentDetailsAction } from '@/app/student-details-actions'
import type { StudentDetailsInput } from '@/modules/registrations/details'
import { BranchMatches } from '@/components/branch-matches'
import { DateInput } from '@/components/date-input'
import { MIN_FIRST_PAYMENT, planLabel } from '@/modules/fees/plan'
import { formatAadhaar } from '@/modules/people/aadhaar'
import type { RegistrationDetails, RegSource } from '@/modules/registrations/service'
import type { RegOrigin } from '@/modules/registrations/validators'
import { REG_STATUS_LABEL, type RegistrationStatus } from '@/modules/registrations/status'
import type { RegistrationRow } from '@/components/registrations-panel'
import { courseEndDate, finishDate, registrationRunDays } from '@/modules/registrations/course-days'
import { PhoneInput } from '@/components/phone-input'

const inr = (paise: number | null) => (paise == null ? '—' : '₹' + (paise / 100).toLocaleString('en-IN'))
const fmt = (d: string | null) => (d ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const clock = (hhmm: string, plusMin = 0) => { const [h, m] = hhmm.split(':').map(Number); const t = (h * 60 + m + plusMin) % 1440; const hh = Math.floor(t / 60); return `${hh % 12 || 12}${t % 60 ? `:${String(t % 60).padStart(2, '0')}` : ''} ${hh < 12 ? 'AM' : 'PM'}` }
const hours = (min: number) => (min % 60 ? `${min / 60} hours` : `${min / 60} hour${min === 60 ? '' : 's'}`)

export { Modal } from '@/components/modal'
const Err = ({ msg }: { msg: string }) => (msg ? <p role="alert" className="form-problem">{msg}</p> : null)
const Section = ({ title, rows }: { title: string; rows: [string, React.ReactNode][] }) => (
  <section className="reg-view-block"><h3>{title}</h3><dl className="detail-list">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}</dl></section>
)

/** Everything on record about the student and this registration. */
const STATUS_TONE: Record<string, string> = { active: 'status-green', on_hold: 'status-amber', discontinued: 'status-red', completed: 'status-blue', transferred: 'status-slate' }
const fmtAt = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

export function DetailsModal({ row, onClose, actions }: { row: Pick<RegistrationRow, 'id' | 'regNo' | 'name'>; onClose: () => void; actions?: React.ReactNode }) {
  const [d, setD] = useState<RegistrationDetails | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { registrationDetailsAction(row.id).then((r) => (r.ok && r.data ? setD(r.data) : setError(r.ok ? 'Not found' : r.error))) }, [row.id])
  return (
    <Modal wide title={`${row.regNo} · ${row.name}`} onClose={onClose}>
      <Err msg={error} />
      {!d && !error && <p className="section-hint">Loading…</p>}
      {d && (
        <div className="reg-view">
          <div className="reg-view-top">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <div className="reg-view-photo">{d.photoId ? <img src={`/documents/${d.photoId}`} alt={d.name} /> : <UserRound size={40} />}</div>
            <div>
              <strong>{d.name}</strong>
              <span>{d.course ?? d.department ?? '—'} · {d.branch}</span>
              <div className="reg-view-badges">
                <span className={`status-badge ${d.status !== 'active' ? 'status-slate' : d.active ? 'status-green' : 'status-slate'}`}><span className="status-dot" />{d.status === 'active' && !d.active ? 'Inactive (no fee yet)' : REG_STATUS_LABEL[d.status as RegistrationStatus] ?? d.status}</span>
                {d.kind === 'upgrade' && <span className="status-badge status-blue">Upgrade{d.upgradedFrom ? ` from ${d.upgradedFrom}` : ''}</span>}
                {d.enquiryNo && <span className="status-badge status-slate">From {d.enquiryNo}</span>}
              </div>
              {(() => { const last = d.statusHistory.find((h) => h.to === d.status && h.from !== h.to && h.note); return (d.status === 'on_hold' || d.status === 'discontinued') && last
                ? <p className={`reg-status-note ${d.status}`}><strong>{d.status === 'on_hold' ? 'On hold' : 'Discontinued'}:</strong> {last.note}<small>{fmtAt(last.at)}{last.by ? ` · by ${last.by}` : ''}</small></p> : null })()}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {actions ?? <>
                  <a className="button secondary" href={`/registrations/${d.id}/id-card`} target="_blank" rel="noreferrer"><IdCard size={15} /> ID card</a>
                  {d.sees.money && <a className="button secondary" href={`/fees/${d.id}`}><IndianRupee size={15} /> Fees page</a>}
                </>}
              </div>
            </div>
          </div>
          {/* the same student in other branches (or a second record here): by mobile, e-mail, date of birth */}
          <BranchMatches phone={d.phone} email={d.email} dob={d.dob} firstName={d.firstName} excludePersonId={d.personId} />
          <Section title="Student" rows={[
            ['Father\'s name', d.fatherName], ['Mother\'s name', d.motherName], ['Date of birth', fmt(d.dob)], ['Gender', d.gender ? d.gender[0].toUpperCase() + d.gender.slice(1) : null],
            ['Aadhaar no.', d.aadhaarNo ? formatAadhaar(d.aadhaarNo) : null], ['Email ID', d.email], ['Currently', d.occupation], ['Qualification', d.qualification], ['Workplace / college', d.schoolOrCollege], ['Address', d.address],
          ]} />
          <Section title="Contact" rows={[['Mobile no.', d.phone], ['WhatsApp / alternate no.', d.altPhone], ['Parent / guardian no.', d.guardianPhone]]} />
          <Section title="Course and classes" rows={[
            ['Department', d.department], ['Course', d.course], ...(d.customModules.length ? [['Modules', d.customModules.join(', ')] as [string, React.ReactNode]] : []), ['Mode of classes', d.classMode],
            ['Registered on', fmt(d.enrollmentDate)], ['Joining date', fmt(d.joiningDate)], ['Expected to finish', fmt(d.expectedEndDate)],
            ['Class time', d.classMinutesPerDay ? `${hours(d.classMinutesPerDay)} a day, ${d.classDaysPerWeek ?? '—'} days a week${d.classStartTime ? ` (${clock(d.classStartTime)} to ${clock(d.classStartTime, d.classMinutesPerDay)})` : ''}` : null],
            ['Course hours', d.courseHours ? `${d.courseHours} hours` : null], ['Registered by', d.createdBy],
          ]} />
          {d.sees.money && d.totalFee != null && <Section title="Fees" rows={[
            ['Total fees (before offer)', inr(d.listFee)], ['Discount', d.listFee != null && d.listFee > d.totalFee ? inr(d.listFee - d.totalFee) : 'None'], ['Fees to pay', inr(d.totalFee)],
            ['of which GST', d.gstAmount != null ? inr(d.gstAmount) : null], ['Paid', inr(d.paid)], ['Balance', (d.balance ?? 0) > 0 ? inr(d.balance) : 'Cleared'], ['Payment plan', planLabel(d.feePlan)],
          ]} />}
          {d.installments.length > 0 && (
            <section className="reg-view-block"><h3>Installments</h3>
              <ol className="plan-lines">{d.installments.map((i, k) => <li className="plan-line" key={k}><i>{k + 1}</i><span>{i.status === 'paid' ? 'Paid' : 'To pay'}</span><span>{fmt(i.dueDate)}</span><strong>{inr(i.amount)}</strong></li>)}</ol>
            </section>
          )}
          <section className="reg-view-block"><h3>Certificates and internship letters</h3>
            <dl className="detail-list">
              <div><dt>Course certificate</dt><dd>{d.letters.certificate ? <>{d.letters.certificate.revoked ? 'Revoked' : 'Issued'} {fmt(d.letters.certificate.issuedAt.slice(0, 10))} · <a href={`/verify/${d.letters.certificate.hash}/certificate`} target="_blank" rel="noreferrer">{d.letters.certificate.certNo}</a></> : 'Not issued yet'}</dd></div>
              <div><dt>Project certificate</dt><dd>{d.projectCertificate ? (d.letters.certificate ? <a href={`/verify/${d.letters.certificate.hash}/certificate?kind=project`} target="_blank" rel="noreferrer">Included — open</a> : 'Included (with the course certificate)') : 'Not included'}</dd></div>
              <div><dt>Internship selection letter</dt><dd>{!d.letters.offer && !(d.letters.intern?.wantsOffer) ? 'Not needed' : !d.letters.intern ? `Needed (${d.letters.offerTemplate}) — not set up yet` : d.letters.intern.offerIssuedAt ? <>Issued {fmt(d.letters.intern.offerIssuedAt.slice(0, 10))} · <a href={`/letters/${d.letters.intern.id}/internship_offer`} target="_blank" rel="noreferrer">Open letter</a></> : <>Waiting to be issued · <a href={`/letters/${d.letters.intern.id}/internship_offer`} target="_blank" rel="noreferrer">See draft</a></>}</dd></div>
              <div><dt>Internship completion letter</dt><dd>{!d.letters.completion && !d.letters.intern ? 'Not needed' : !d.letters.intern ? `Needed (${d.letters.completionTemplate}) — not set up yet` : d.letters.intern.completedAt ? <>Issued {fmt(d.letters.intern.completedAt.slice(0, 10))} · <a href={`/letters/${d.letters.intern.id}/internship_completion`} target="_blank" rel="noreferrer">Open letter</a></> : d.letters.intern.status === 'completion_requested' ? <>Requested, waiting to be issued · <a href={`/letters/${d.letters.intern.id}/internship_completion`} target="_blank" rel="noreferrer">See draft</a></> : 'After the internship ends'}</dd></div>
              {d.letters.intern && <div><dt>Internship</dt><dd>{d.letters.intern.designation} · {d.letters.intern.refNo}</dd></div>}
            </dl>
            {(d.letters.offer || d.letters.completion) && !d.letters.intern && <p className="section-hint" style={{ margin: '8px 0 0' }}>Set up the letters in Documents → Internship Requests → From registrations.</p>}
          </section>
          {d.statusHistory.some((h) => h.from !== h.to) && (
            <section className="reg-view-block"><h3>Status history</h3>
              <ol className="reg-status-history">{d.statusHistory.filter((h) => h.from !== h.to).map((h, k) => (
                <li key={k}><span className={`status-badge ${STATUS_TONE[h.to] ?? 'status-slate'}`}><span className="status-dot" />{h.from ? `${REG_STATUS_LABEL[h.from as RegistrationStatus] ?? h.from} → ` : ''}{REG_STATUS_LABEL[h.to as RegistrationStatus] ?? h.to}</span>
                  <p>{h.note || <em>No remark</em>}</p><small>{fmtAt(h.at)}{h.by ? ` · ${h.by}` : ''}</small></li>
              ))}</ol>
            </section>
          )}
          {d.status === 'active' && !d.active && <p className="section-hint" style={{ margin: 0 }}>This student becomes active once at least {inr(MIN_FIRST_PAYMENT)} of the fee is received.</p>}
        </div>
      )}
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Close</button></div>
    </Modal>
  )
}

/** Back-dating: correct the registration, joining and finish dates (e.g. so the certificate can be made earlier). */
export function DatesForm({ row, onClose, onDone }: { row: RegistrationRow; onClose: () => void; onDone: (m: string) => void }) {
  const [d, setD] = useState({ enrollmentDate: row.enrollmentDate.slice(0, 10), joiningDate: row.joiningDate ?? '', expectedEndDate: row.expectedEndDate ?? '', note: '' })
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  // The finish date is not typed: it is the joining date (or, without one, the registration date) plus the course's
  // length, moved off a Saturday or Sunday to the Monday after. The server works it out the same way.
  // A course set in months: the same day of the month, that many months on (at the student's class time).
  const span = registrationRunDays(row)
  const len = { value: row.courseDurationValue, unit: row.courseDurationUnit }
  const withStart = (cur: typeof d, next: Partial<typeof d>) => {
    const x = { ...cur, ...next }
    const start = x.joiningDate || x.enrollmentDate
    const byMonths = len.unit === 'months' && len.value ? courseEndDate(start, len, row.courseHours, row.classMinutesPerDay, row.classDaysPerWeek) : ''
    return byMonths ? { ...x, expectedEndDate: byMonths } : span ? { ...x, expectedEndDate: finishDate(start, span) } : x
  }
  const setEnrollment = (enrollmentDate: string) => setD((cur) => withStart(cur, { enrollmentDate, ...(enrollmentDate && (!cur.joiningDate || cur.joiningDate === cur.enrollmentDate || cur.joiningDate < enrollmentDate) ? { joiningDate: enrollmentDate } : {}) }))
  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!d.enrollmentDate) return setError('Choose the registration date.')
    if (d.note.trim().length < 3) return setError('Say why the dates are changed.')
    start(async () => {
      const res = await updateRegistrationDatesAction({ registrationId: row.id, enrollmentDate: d.enrollmentDate, joiningDate: d.joiningDate || null, expectedEndDate: d.expectedEndDate || null, note: d.note })
      if (!res.ok) return setError(res.error)
      onDone(`Dates of ${row.regNo} updated`)
    })
  }
  return (
    <Modal title={`Edit dates · ${row.regNo}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 14px' }}>{row.name}. Only the dates can be changed here; they may be set in the past (back-dated), for example to make the certificate earlier. The change and its reason are kept in the history.</p>
      <form onSubmit={submit} noValidate>
        <div className="form-grid">
          <label>Registration date<span className="required-mark">*</span><DateInput type="date" value={d.enrollmentDate} onChange={(e) => setEnrollment(e.target.value)} /></label>
          <label>Joining date<DateInput type="date" min={d.enrollmentDate} value={d.joiningDate} onChange={(e) => setD((cur) => withStart(cur, { joiningDate: e.target.value }))} /></label>
          <label>Expected finish date<DateInput type="date" min={d.joiningDate || d.enrollmentDate} value={d.expectedEndDate} disabled={!!span} onChange={(e) => setD({ ...d, expectedEndDate: e.target.value })} />
            {span ? <small className="reg-note">Set by itself: the joining date + {span} days of course, never on a Saturday or Sunday (moves to Monday).</small> : <small className="reg-note">This registration has no course length saved, so choose the finish date.</small>}</label>
        </div>
        <label className="full-label">Reason<span className="required-mark">*</span><textarea value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} placeholder="Why the dates are being changed" /></label>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save dates'}</button></div>
      </form>
    </Modal>
  )
}

/** Edit details: correct the student's name and other details. Certificates already issued show the corrected name. */
export function StudentDetailsForm({ row, onClose, onDone }: { row: Pick<RegistrationRow, 'id' | 'regNo' | 'name'>; onClose: () => void; onDone: (m: string) => void }) {
  const [d, setD] = useState<RegistrationDetails | null>(null)
  const [f, setF] = useState<Record<string, string>>({})
  const [start0, setStart0] = useState<Record<string, string>>({}) // the details as loaded: Save sends them only when changed
  const [src, setSrc] = useState<RegSource | null>(null) // the enquiry source: set here when the student has none
  const [srcId, setSrcId] = useState('')
  const [came, setCame] = useState<RegOrigin | ''>('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => {
    registrationSourceAction(row.id).then((r) => { if (r.ok && r.data) setSrc(r.data) })
    registrationDetailsAction(row.id).then((r) => {
      if (!r.ok || !r.data) return setError(r.ok ? 'Not found' : r.error)
      const x = r.data
      setD(x)
      const init = { firstName: x.firstName ?? '', lastName: x.lastName ?? '', gender: x.gender ?? '', dob: x.dob ?? '', phone: x.phone ?? '', email: x.email ?? '',
        fatherName: x.fatherName ?? '', motherName: x.motherName ?? '', altPhone: x.altPhone ?? '', guardianPhone: x.guardianPhone ?? '', address: x.address ?? '', note: '' }
      setF(init); setStart0(init)
    })
  }, [row.id])
  const set = (k: string) => (e: { target: { value: string } }) => setF((c) => ({ ...c, [k]: e.target.value }))
  const pii = !!d?.sees.pii
  const cert = d?.letters.certificate && !d.letters.certificate.revoked ? d.letters.certificate : null
  const nameEdited = !!d && (f.firstName !== (d.firstName ?? '') || f.lastName !== (d.lastName ?? ''))
  function submit(e: React.FormEvent) {
    e.preventDefault()
    start(async () => {
      setError('')
      const detailsChanged = Object.keys(f).some((k) => k !== 'note' && f[k] !== start0[k])
      let srcNote = ''
      if (src && !src.sourceId && srcId) {
        if (!src.enquiryNo && !came) return setError('Choose how the student came, to set the enquiry source.')
        const s = await setRegistrationSourceAction(row.id, { sourceId: srcId, kind: src.enquiryNo ? null : came || null })
        if (!s.ok) return setError(s.error)
        srcNote = `Enquiry source set: ${s.data?.source ?? ''}`
        setSrc({ ...src, sourceId: srcId, source: s.data?.source ?? null })
        if (!detailsChanged) return onDone(`${srcNote} for ${row.name}`)
      }
      if (!detailsChanged && !srcNote) return setError('Nothing was changed')
      const res = await updateStudentDetailsAction(row.id, pii ? { ...f, firstName: f.firstName ?? '', phone: f.phone ?? '', gender: (f.gender || null) as StudentDetailsInput['gender'] } : { firstName: f.firstName, lastName: f.lastName, gender: (f.gender || null) as StudentDetailsInput['gender'], dob: f.dob, phone: f.phone, email: f.email, note: f.note })
      if (!res.ok) return setError(res.error)
      const r = res.data
      const extra = [r.loginEmail && `The portal login is now ${r.loginEmail}: the old e-mail does not sign in any more, and both addresses get an e-mail about it`, srcNote].filter(Boolean).join('. ')
      if (extra) return onDone(`Details of ${r.name} saved. ${extra}`)
      onDone(r.nameChanged && r.certificate ? `Details of ${r.name} saved. Certificate ${r.certificate} now shows the new name (same number and QR) - print it again if a paper copy was given.` : `Details of ${r.name} saved`)
    })
  }
  return (
    <Modal title={`Edit details · ${row.regNo}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 14px' }}>Correct the student’s details. Every registration and enquiry of this student shows the change, and the change is kept in the history.</p>
      {!d && !error && <p className="section-hint">Loading…</p>}
      {d && (
        <form onSubmit={submit} noValidate>
          <div className="form-grid">
            <label>First name<span className="required-mark">*</span><input value={f.firstName} required maxLength={80} onChange={set('firstName')} /></label>
            <label>Last name<input value={f.lastName} maxLength={80} onChange={set('lastName')} /></label>
            {pii && <label>Father’s name<input value={f.fatherName} maxLength={80} onChange={set('fatherName')} /></label>}
            {pii && <label>Mother’s name<input value={f.motherName} maxLength={80} onChange={set('motherName')} /></label>}
            <label>Date of birth<DateInput type="date" value={f.dob} onChange={set('dob')} /></label>
            <label>Gender<select value={f.gender} onChange={set('gender')}><option value="">—</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select></label>
            <label>Mobile no.<span className="required-mark">*</span><PhoneInput value={f.phone} required onChange={(v) => set('phone')({ target: { value: v } })} /></label>
            <label>Email ID<input value={f.email} type="email" onChange={set('email')} /></label>
            {pii && <label>WhatsApp / alternate no.<PhoneInput value={f.altPhone} onChange={(v) => set('altPhone')({ target: { value: v } })} placeholder="Optional" /></label>}
            {pii && <label>Parent / guardian no.<PhoneInput value={f.guardianPhone} onChange={(v) => set('guardianPhone')({ target: { value: v } })} placeholder="Optional" /></label>}
          </div>
          {src && (
            <div className="reg-origin" style={{ margin: '14px 0 4px', padding: '12px 14px', border: '1px solid #dbe3ee', borderRadius: 10, background: '#f8fafc' }}>
              <strong style={{ display: 'block', marginBottom: 6 }}>Enquiry source</strong>
              {src.sourceId ? <p className="section-hint" style={{ margin: 0 }}>{src.source}{src.enquiryNo ? ` · lead ${src.enquiryNo}` : ''}</p> : (
                <>
                  {!src.enquiryNo && (
                    <div className="reg-seg reg-filter" role="radiogroup" aria-label="How did the student come" style={{ marginBottom: 10 }}>
                      {([['link', 'Registration link'], ['call', 'Random call'], ['lead', 'Lead'], ['walkin', 'Walk-in']] as [RegOrigin, string][]).map(([v, l]) =>
                        <button key={v} type="button" role="radio" aria-checked={came === v} className={came === v ? 'on' : ''} onClick={() => setCame(came === v ? '' : v)}>{l}</button>)}
                    </div>
                  )}
                  <label style={{ display: 'block', maxWidth: 360 }}>Source<select value={srcId} onChange={(e) => setSrcId(e.target.value)}>
                    <option value="">Not set</option>
                    {src.options.map((o) => <option key={o.id} value={o.id}>{o.value}</option>)}
                  </select></label>
                  <p className="section-hint" style={{ margin: '8px 0 0' }}>{src.enquiryNo
                    ? `Not set yet. Pick one: lead ${src.enquiryNo} gets it and the student counts in the source reports.`
                    : 'Registered directly with no lead. Pick how they came and the source: a lead (and a random call, for one) is made, dated on the registration day and marked Joined.'}</p>
                </>
              )}
            </div>
          )}
          {pii && <label className="full-label">Address<textarea value={f.address} maxLength={400} onChange={set('address')} /></label>}
          <label className="full-label">Why (optional)<input value={f.note} maxLength={300} placeholder="e.g. Spelling of the name as on the Aadhaar" onChange={set('note')} /></label>
          {cert && nameEdited && <p className="section-hint" style={{ margin: '10px 0 0', color: '#1d4ed8' }}>Certificate {cert.certNo} is already issued: it will show the new name at once - same certificate number, same link and QR. Print it again if a paper copy was given.</p>}
          {!!start0.email && f.email.trim().toLowerCase() !== start0.email.toLowerCase() && <p className="section-hint" style={{ margin: '10px 0 0', color: '#1d4ed8' }}>If the student has a portal login, it moves to the new e-mail: the old one stops signing in, and the student is told by e-mail.</p>}
          {!pii && <p className="section-hint" style={{ margin: '10px 0 0' }}>Parents’ names, address and other numbers need “See personal details”.</p>}
          <Err msg={error} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save details'}</button></div>
        </form>
      )}
      {!d && <Err msg={error} />}
    </Modal>
  )
}
