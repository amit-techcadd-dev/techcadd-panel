'use client'
// New registration as a page of its own, with no side menu, filled in one step at a time.
// (/registrations/new, or /registrations/new?enquiry=<id> to start from a lead or visited enquiry.)
// Step 1 is the office's: find the student's enquiry (their details are then fetched), the course and the fee. The
// tablet can then be handed to the student for their profile, contact numbers and photo; the last step is a check.
import { useEffect, useRef, useState, useTransition } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, Camera, Check, CheckCircle2, ImageUp, ListPlus, Plus, RefreshCw, ScanFace, Trash2, UserRound, X } from 'lucide-react'
import { enquiryForRegistrationAction, findEnquiriesToRegisterAction, findStudentsAction, registerStudentAction } from '@/app/actions'
import { DateInput } from '@/components/date-input'
import { EnquirySearch } from '@/components/enquiry-search'
import { Err } from '@/components/modal'
import { Picker } from '@/components/picker'
import { checkFace, loadFaceDetector, type FaceCheck } from '@/lib/face-check'
import type { Catalogs } from '@/modules/catalog/service'
import { formatAadhaar, isValidAadhaar } from '@/modules/people/aadhaar'
import type { EnquiryForRegistration } from '@/modules/registrations/service'

const money = (paise: number) => (paise ? `₹${(paise / 100).toLocaleString('en-IN')}` : '₹0')
const inr = (paise: number | null) => (paise ? `₹${(paise / 100).toLocaleString('en-IN')}` : '—')
const fmtDay = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const STATUS: Record<string, string> = { new: 'New', contacted: 'Contacted', follow_up: 'Follow-up', demo: 'Demo', joined: 'Joined', not_joined: 'Not joined', dead: 'Dead' }
const GST_RATES = ['0', '5', '12', '18']
const MOBILE = '(\\+?91[\\s\\-]?)?[6-9][0-9]{9}' // a 10-digit Indian mobile, with or without +91
/** "24 weeks (about 6 months)" */
const duration = (weeks: number | null | undefined) => (weeks ? `${weeks} week${weeks === 1 ? '' : 's'}${weeks >= 8 ? ` (about ${Math.round(weeks / 4.345)} months)` : ''}` : 'Not set for this course')
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }

type F = {
  firstName: string; lastName: string; phone: string; altPhone: string; email: string; dob: string; gender: string; address: string
  fatherName: string; motherName: string; guardianPhone: string
  aadhaar: string; occTypeId: string; qualification: string; college: string
  deptId: string; courseId: string; classModeId: string; enrollmentDate: string
  courseFee: string; gstPct: string // the course's fee in rupees before GST, and the GST rate: together the total fees
  offerFee: string // the fee offered to this student, GST included; empty = the total fees (no discount)
}
/** A customized course: the student's own choice of modules instead of a course from the list. */
type Custom = { on: boolean; title: string; weeks: string; feeMode: 'modules' | 'total'; modules: { name: string; fee: string }[] }
const NO_CUSTOM: Custom = { on: false, title: '', weeks: '', feeMode: 'modules', modules: [{ name: '', fee: '' }] }
const EMPTY: F = { firstName: '', lastName: '', phone: '', altPhone: '', email: '', dob: '', gender: '', address: '', fatherName: '', motherName: '', guardianPhone: '', aadhaar: '', occTypeId: '', qualification: '', college: '', deptId: '', courseId: '', classModeId: '', enrollmentDate: '', courseFee: '', gstPct: '0', offerFee: '' }
const fromEnquiry = (e: EnquiryForRegistration, keep: F): F => ({
  ...keep,
  firstName: e.firstName, lastName: e.lastName ?? '', phone: e.phone, altPhone: e.altPhone ?? '', email: e.email ?? '', dob: e.dob ?? '', gender: e.gender ?? '', address: e.address ?? '',
  fatherName: e.fatherName ?? '', motherName: e.motherName ?? '', guardianPhone: e.guardianPhone ?? '',
  aadhaar: e.aadhaarNo ? formatAadhaar(e.aadhaarNo) : '', occTypeId: e.occupationTypeId ?? '', qualification: e.qualification ?? '', college: e.schoolOrCollege ?? '',
  deptId: e.departmentId ?? '', courseId: e.courseId ?? '', classModeId: e.classModeId ?? '',
  // The enquiry's actual fee is the course fee; its discounted / proposed fee is the offer.
  courseFee: e.courseFee ?? e.proposedFee ? String((e.courseFee ?? e.proposedFee)! / 100) : '',
  offerFee: e.courseFee && e.proposedFee && e.proposedFee < e.courseFee ? String(e.proposedFee / 100) : '',
})

const STEPS = [
  { title: 'Office details', hint: 'Filled by the institute' },
  { title: 'Student profile', hint: 'As on the ID proof' },
  { title: 'Contact details', hint: 'Student and parents' },
  { title: 'Photo', hint: 'For the ID card' },
  { title: 'Check & register', hint: 'Confirm everything' },
] as const

export function RegistrationNew({ catalogs, enquiry, regNo, branchName }: { catalogs: Catalogs; enquiry: EnquiryForRegistration | null; regNo: string | null; branchName: string | null }) {
  const router = useRouter()
  const [done, setDone] = useState<{ regNo: string; name: string; note: string } | null>(null)
  const [enq, setEnq] = useState<EnquiryForRegistration | null>(enquiry)
  const [f, setF] = useState<F>(() => (enquiry ? fromEnquiry(enquiry, { ...EMPTY, enrollmentDate: today() }) : { ...EMPTY, enrollmentDate: today() }))
  const [kind, setKind] = useState<'new' | 'upgrade'>('new')
  const [previous, setPrevious] = useState({ id: '', label: '' })
  const [custom, setCustom] = useState<Custom>(NO_CUSTOM)
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [photoUrl, setPhotoUrl] = useState('')
  const [idCard, setIdCard] = useState<File | null>(null) // a picture or PDF of the Aadhaar card (optional)
  const [step, setStep] = useState(0)
  const [reached, setReached] = useState(0)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const set = (patch: Partial<F>) => setF((cur) => ({ ...cur, ...patch }))
  const courses = catalogs.courses.filter((c) => !f.deptId || c.departmentId === f.deptId)
  const last = STEPS.length - 1
  const course = catalogs.courses.find((c) => c.id === f.courseId)
  // Money is kept in paise. Course fee + GST = total fees; the offer fee (the total unless a lower one is typed) is
  // what the student pays, and the difference is the discount. The offer includes GST, so it is split back into its parts.
  // A customized course priced by module: its course fee is the sum of the module fees.
  const byModule = custom.on && custom.feeMode === 'modules'
  const rupees = (v: string) => (v ? Math.round(Number(v) * 100) : 0)
  const feePaise = byModule ? custom.modules.reduce((n, m) => n + rupees(m.fee), 0) : rupees(f.courseFee)
  const setModule = (i: number, patch: Partial<Custom['modules'][number]>) => setCustom((c) => ({ ...c, modules: c.modules.map((m, k) => (k === i ? { ...m, ...patch } : m)) }))
  const courseName = custom.on ? `${custom.title || '—'} (customized)` : course?.title ?? '—'
  const courseTime = custom.on ? (custom.weeks ? duration(Number(custom.weeks)) : '—') : course ? duration(course.durationWeeks) : '—'
  const totalPaise = feePaise + Math.round(feePaise * Number(f.gstPct) / 100)
  const payPaise = f.offerFee ? Math.round(Number(f.offerFee) * 100) : totalPaise
  const offerTooHigh = totalPaise > 0 && payPaise > totalPaise
  const discountPaise = totalPaise - payPaise
  const payBase = Math.round(payPaise * 100 / (100 + Number(f.gstPct)))
  const payGst = payPaise - payBase

  useEffect(() => {
    if (!photo) { setPhotoUrl(''); return }
    const u = URL.createObjectURL(photo)
    setPhotoUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [photo])

  const go = (n: number) => { setError(''); setStep(n); setReached((r) => Math.max(r, n)); window.scrollTo({ top: 0 }) }
  const pick = (id: string) => {
    if (!id) { setEnq(null); return }
    start(async () => {
      const r = await enquiryForRegistrationAction(id)
      if (!r.ok || !r.data) return setError(r.ok ? 'This enquiry is not available' : r.error)
      setError(''); setEnq(r.data); setF((cur) => fromEnquiry(r.data!, cur))
    })
  }

  /** What still stops this step from being left; '' when it is complete. (Required fields are checked by the browser.) */
  function blocked() {
    if (step === 0 && kind === 'upgrade' && !previous.id) return 'Choose the registration this student is upgrading from.'
    if (step === 0 && custom.on && !custom.modules.some((m) => m.name.trim())) return 'Add at least one module to the customized course.'
    if (step === 0 && byModule && custom.modules.some((m) => rupees(m.fee) <= 0)) return 'Enter the fee of every module, or switch to one fee for the whole course.'
    if (step === 0 && feePaise <= 0) return 'Enter the course fee.'
    if (step === 0 && payPaise <= 0) return 'Enter the offer fee, or leave it empty when there is no discount.'
    if (step === 0 && payPaise > totalPaise) return `The offer fee cannot be more than the total fees (${inr(totalPaise)}).`
    if (step === 1 && !isValidAadhaar(f.aadhaar)) return 'The Aadhaar number is not valid. Check the 12 digits on the card.'
    return ''
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const why = blocked()
    if (why) return setError(why)
    if (step < last) return go(step + 1)
    start(async () => {
      // The occupation is history (a new row each time), so it is sent only when it was entered or changed here.
      const occChanged = f.occTypeId && (f.occTypeId !== (enq?.occupationTypeId ?? '') || f.qualification !== (enq?.qualification ?? '') || f.college !== (enq?.schoolOrCollege ?? ''))
      const res = await registerStudentAction({
        enquiryId: enq?.id ?? null,
        person: enq ? undefined : { firstName: f.firstName, lastName: f.lastName || null, phone: f.phone },
        profile: {
          fatherName: f.fatherName || null, motherName: f.motherName || null, guardianPhone: f.guardianPhone || null, dob: f.dob || null,
          gender: (f.gender || null) as 'male' | 'female' | 'other' | null, altPhone: f.altPhone || null, email: f.email || null, address: f.address || null,
          aadhaarNo: f.aadhaar || null,
        },
        occupation: occChanged ? { typeId: f.occTypeId, qualification: f.qualification || null, schoolOrCollege: f.college || null } : undefined,
        departmentId: f.deptId || null, courseId: custom.on ? null : f.courseId || null, classModeId: f.classModeId || null,
        customCourse: custom.on ? { title: custom.title, durationWeeks: custom.weeks ? Number(custom.weeks) : null, feeMode: custom.feeMode, modules: custom.modules.filter((m) => m.name.trim()).map((m) => ({ name: m.name, fee: byModule ? rupees(m.fee) : null })) } : null,
        enrollmentDate: f.enrollmentDate || today(), totalFee: payPaise, listFee: totalPaise, courseFee: payBase, gstAmount: payGst,
        kind, previousRegistrationId: kind === 'upgrade' ? previous.id || null : null,
      })
      if (!res.ok || !res.data) return setError(res.ok ? 'Could not register' : res.error)
      let note = ''
      if (photo) {
        // The photo is saved as the registration's "Photo" document.
        const fd = new FormData()
        fd.set('registrationId', res.data.id); fd.set('kind', 'photo'); fd.set('file', new File([photo], `photo-${res.data.regNo}.jpg`, { type: photo.type || 'image/jpeg' }))
        const up = await fetch('/api/documents', { method: 'POST', body: fd }).then((r) => r.json()).catch(() => ({ ok: false, error: 'Upload failed' }))
        if (!up.ok) note = `The photo was not saved (${up.error}). The office can add it from Documents.`
      }
      if (idCard) {
        const fd = new FormData()
        fd.set('registrationId', res.data.id); fd.set('kind', 'id_proof'); fd.set('file', idCard)
        const up = await fetch('/api/documents', { method: 'POST', body: fd }).then((r) => r.json()).catch(() => ({ ok: false, error: 'Upload failed' }))
        if (!up.ok) note = `${note} The Aadhaar card file was not saved (${up.error}). The office can add it from Documents.`.trim()
      }
      setDone({ regNo: res.data.regNo, name: [f.firstName, f.lastName].filter(Boolean).join(' '), note })
      window.scrollTo({ top: 0 })
    })
  }

  const reset = () => { setDone(null); setEnq(null); setF({ ...EMPTY, enrollmentDate: today() }); setPhoto(null); setIdCard(null); setCustom(NO_CUSTOM); setKind('new'); setPrevious({ id: '', label: '' }); setError(''); setStep(0); setReached(0); router.refresh() /* the next registration no. */ }
  const bar = (
    <header className="kiosk-bar">
      <Image src="/tce.webp" alt="techcadd" width={940} height={270} priority />
      <div><strong>Student registration</strong><span>{branchName ?? 'Admission form'}</span></div>
      <Link className="button secondary" href="/registrations" prefetch={false}><ArrowLeft size={16} /> Back to panel</Link>
    </header>
  )

  if (done) {
    return (
      <main className="kiosk reg-new">
        {bar}
        <div className="kiosk-body">
          <div className="panel kiosk-done">
            <CheckCircle2 size={56} />
            <h1>Registration complete</h1>
            <p>{done.name ? `${done.name} is registered.` : 'The student is registered.'} Registration no. <strong>{done.regNo}</strong></p>
            {done.note && <p className="section-hint" style={{ margin: 0 }}>{done.note}</p>}
            <p className="section-hint" style={{ margin: 0 }}>Please hand the device back to the office.</p>
            <div className="kiosk-done-actions">
              <button type="button" className="button secondary" onClick={reset}>Register another student</button>
              <Link className="button primary" href="/registrations" prefetch={false}>Back to panel</Link>
            </div>
          </div>
        </div>
      </main>
    )
  }

  const name = [f.firstName, f.lastName].filter(Boolean).join(' ')
  const lookup = (list: { id: string; value: string }[], id: string) => list.find((x) => x.id === id)?.value ?? '—'
  const head = (
    <div className="panel-header"><div><h2><i className="kiosk-step">{step + 1}</i> {STEPS[step].title}</h2><span>{[
      'Find the student first: if they enquired before, their details are fetched and filled in. Then set the course and the fee.',
      enq ? 'These details came from the enquiry. Check them and fill in what is missing.' : 'Fill in your details as on your ID proof.',
      'The numbers we can reach you and your parents on.',
      'Look straight at the camera. The photo is checked so that it is clear enough for the ID card.',
      'Check the details below. Go back to a step to change anything.',
    ][step]}</span></div></div>
  )

  return (
    <main className="kiosk reg-new">
      {bar}
      <form onSubmit={submit} className="kiosk-body reg-wizard">
        <ol className="reg-steps">
          {STEPS.map((s, i) => (
            <li key={s.title} className={i === step ? 'current' : i <= reached ? 'done' : ''}>
              <button type="button" disabled={i > reached || i === step} onClick={() => go(i)} aria-current={i === step ? 'step' : undefined}>
                <i>{i !== step && i <= reached ? <Check size={14} /> : i + 1}</i>
                <span><strong>{s.title}</strong><small>{s.hint}</small></span>
              </button>
            </li>
          ))}
        </ol>

        {step === 0 && (
          <div className="panel">
            {head}
            <span className="ld-label" style={{ display: 'block', margin: '0 0 8px' }}>{enq ? 'Student\'s lead or enquiry' : 'Search the student'}</span>
            {!enq && <EnquirySearch search={findEnquiriesToRegisterAction} onPick={pick} disabled={pending} />}
            {enq ? (
              <div className="reg-enq" style={{ marginTop: 0 }}>
                <div className="reg-enq-head"><strong>{enq.enquiryNo}</strong><span className="status-badge status-blue">{enq.visited ? 'Visited enquiry' : 'Lead (not visited yet)'}</span><span className="status-badge status-slate">{STATUS[enq.status] ?? enq.status}</span>
                  <button type="button" className="link-button" onClick={() => { setEnq(null); setF({ ...EMPTY, enrollmentDate: f.enrollmentDate }) }}>Remove</button></div>
                <dl className="detail-list">
                  <div><dt>Name</dt><dd>{[enq.firstName, enq.lastName].filter(Boolean).join(' ')}</dd></div>
                  <div><dt>Contact no.</dt><dd>{enq.phone}</dd></div>
                  <div><dt>Came from</dt><dd>{enq.source ?? '—'}</dd></div>
                  <div><dt>Department</dt><dd>{enq.department ?? '—'}</dd></div>
                  <div><dt>Course</dt><dd>{enq.course ?? '—'}</dd></div>
                  <div><dt>Mode of classes</dt><dd>{enq.classMode ?? '—'}</dd></div>
                  <div><dt>Actual fee</dt><dd>{inr(enq.courseFee)}</dd></div>
                  <div><dt>Discounted / proposed fee</dt><dd>{inr(enq.proposedFee)}</dd></div>
                  <div><dt>Lead category</dt><dd>{enq.category ?? '—'}</dd></div>
                  <div><dt>Enquiry date</dt><dd>{fmtDay(enq.createdAt)}</dd></div>
                  <div><dt>Visited on</dt><dd>{enq.visited ? fmtDay(enq.visitedAt) : 'Not visited yet'}</dd></div>
                  <div><dt>Handled by</dt><dd>{enq.assignedTo ?? '—'}</dd></div>
                </dl>
                {enq.callRemark && <div className="detail-note"><span>Last call remark</span>{enq.callRemark}</div>}
              </div>
            ) : <p className="section-hint" style={{ margin: '10px 0 0' }}>{pending ? 'Fetching the student\'s details…' : 'Start typing and pick the student from the list. Not in the list? Leave this empty: it is then a direct registration and the details are typed in the next steps.'}</p>}

            <h3 className="reg-sub">Official details</h3>
            <div className="form-grid">
              <label>Registration date<span className="required-mark">*</span><DateInput name="enrollmentDate" type="date" required value={f.enrollmentDate} onChange={(e) => set({ enrollmentDate: e.target.value })} /></label>
              <label>Registration no.<input className="reg-fixed" value={regNo ?? '—'} readOnly tabIndex={-1} aria-describedby="regno-note" /><small id="regno-note" className="reg-note">Given automatically. It cannot be changed.</small></label>
              <label>Branch<input value={branchName ?? '—'} disabled readOnly /></label>
              <label>Registration type
                <select value={kind} onChange={(e) => setKind(e.target.value as 'new' | 'upgrade')}><option value="new">New registration</option><option value="upgrade">Upgrade</option></select>
              </label>
              {kind === 'upgrade' && <div style={{ gridColumn: '1 / -1' }}><span className="ld-label" style={{ display: 'block', margin: '0 0 8px' }}>Upgrading from *{previous.label ? ` (chosen: ${previous.label})` : ''}</span><Picker ariaLabel="Upgrading from" placeholder="Search student…" search={findStudentsAction} onPick={(id, label) => setPrevious({ id, label })} /></div>}
            </div>

            <h3 className="reg-sub">Course and fees</h3>
            <div className="form-grid">
              <label>Department<span className="required-mark">*</span>
                <select value={f.deptId} required onChange={(e) => set({ deptId: e.target.value, courseId: '' })}><option value="" disabled>Select department</option>{catalogs.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
              </label>
              <label>Course<span className="required-mark">*</span>
                {/* Choosing a course brings its fee and its duration with it. */}
                {custom.on
                  ? <input name="customTitle" required minLength={2} maxLength={120} value={custom.title} placeholder="Name of the customized course" autoComplete="off" onChange={(e) => setCustom((c) => ({ ...c, title: e.target.value }))} />
                  : <select name="courseId" value={f.courseId} required onChange={(e) => { const c = courses.find((x) => x.id === e.target.value); set({ courseId: e.target.value, ...(c?.baseFee ? { courseFee: String(c.baseFee / 100), offerFee: '' } : {}) }) }}><option value="" disabled>{courses.length ? 'Select course' : 'No courses defined yet'}</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select>}
                <button type="button" className="link-button reg-custom-toggle" onClick={() => { setCustom((c) => ({ ...c, on: !c.on })); set({ courseId: '', offerFee: '', ...(custom.on ? {} : { courseFee: '' }) }) }}>
                  {custom.on ? <><X size={14} /> Choose from the course list instead</> : <><ListPlus size={14} /> Course not in the list? Make a customized course</>}
                </button>
              </label>
              <label>Mode of classes<span className="required-mark">*</span><select name="classModeId" value={f.classModeId} required onChange={(e) => set({ classModeId: e.target.value })}><option value="" disabled>Select mode</option>{catalogs.classModes.map((m) => <option key={m.id} value={m.id}>{m.value}</option>)}</select></label>
              {custom.on
                ? <label>Course duration (weeks)<input name="customWeeks" type="number" inputMode="numeric" min="1" max="520" step="1" value={custom.weeks} placeholder="e.g. 12" onChange={(e) => setCustom((c) => ({ ...c, weeks: e.target.value }))} /><small className="reg-note">{custom.weeks ? duration(Number(custom.weeks)) : 'How long the customized course runs.'}</small></label>
                : <label>Course duration<input className="reg-fixed" value={courseTime} readOnly tabIndex={-1} /><small className="reg-note">Comes from the course.</small></label>}
              {custom.on && (
                <div className="reg-modules">
                  <div className="reg-modules-head">
                    <strong>Modules of the customized course<span className="required-mark">*</span></strong>
                    <div className="reg-seg" role="radiogroup" aria-label="How the fee is set">
                      <button type="button" role="radio" aria-checked={custom.feeMode === 'modules'} className={custom.feeMode === 'modules' ? 'on' : ''} onClick={() => { setCustom((c) => ({ ...c, feeMode: 'modules' })); set({ offerFee: '' }) }}>Fee for each module</button>
                      <button type="button" role="radio" aria-checked={custom.feeMode === 'total'} className={custom.feeMode === 'total' ? 'on' : ''} onClick={() => { setCustom((c) => ({ ...c, feeMode: 'total' })); set({ offerFee: '' }) }}>One fee for the whole course</button>
                    </div>
                  </div>
                  <p className="reg-note" style={{ margin: '0 0 12px' }}>{byModule ? 'Type each module and its fee: the course fee is added up for you.' : 'List the modules, then type one course fee for all of them below.'}</p>
                  {custom.modules.map((m, i) => (
                    <div className="reg-module" key={i}>
                      <i>{i + 1}</i>
                      <input aria-label={`Module ${i + 1} name`} required maxLength={120} value={m.name} placeholder="Module name, e.g. Advanced Excel" autoComplete="off" onChange={(e) => setModule(i, { name: e.target.value })} />
                      {byModule && <input aria-label={`Module ${i + 1} fee`} type="number" inputMode="numeric" min="1" step="1" required value={m.fee} placeholder="Fee (₹)" onChange={(e) => { setModule(i, { fee: e.target.value }); set({ offerFee: '' }) }} />}
                      <button type="button" className="filter-button icon-only danger" title="Remove module" aria-label={`Remove module ${i + 1}`} disabled={custom.modules.length === 1} onClick={() => { setCustom((c) => ({ ...c, modules: c.modules.filter((_, k) => k !== i) })); set({ offerFee: '' }) }}><Trash2 size={15} /></button>
                    </div>
                  ))}
                  <div className="reg-modules-foot">
                    <button type="button" className="button secondary" disabled={custom.modules.length >= 40} onClick={() => setCustom((c) => ({ ...c, modules: [...c.modules, { name: '', fee: '' }] }))}><Plus size={15} /> Add module</button>
                    {byModule && <span>{custom.modules.length} module{custom.modules.length === 1 ? '' : 's'} · course fee <strong>{feePaise ? inr(feePaise) : '—'}</strong></span>}
                  </div>
                </div>
              )}
              {byModule
                ? <label>Course fee (₹)<input className="reg-fixed" value={feePaise ? (feePaise / 100).toLocaleString('en-IN') : '—'} readOnly tabIndex={-1} /><small className="reg-note">Added up from the module fees, before GST.</small></label>
                : <label>Course fee (₹)<span className="required-mark">*</span><input name="courseFee" type="number" inputMode="numeric" min="1" step="1" required value={f.courseFee} onChange={(e) => set({ courseFee: e.target.value })} />
                  <small className="reg-note">{custom.on ? 'One fee for all the modules, before GST' : course?.baseFee ? `Course's fee: ${inr(course.baseFee)}` : 'Before GST'}{enq && (enq.courseFee || enq.proposedFee) ? ` · Enquiry: actual ${inr(enq.courseFee)}, proposed ${inr(enq.proposedFee)}` : ''}</small>
                </label>}
              <label>GST<span className="required-mark">*</span><select name="gstPct" value={f.gstPct} required onChange={(e) => set({ gstPct: e.target.value })}>{GST_RATES.map((r) => <option key={r} value={r}>{r === '0' ? 'No GST (0%)' : `${r}%`}</option>)}</select></label>
            </div>
            <dl className="reg-total">
              <div><dt>Course fee</dt><dd>{feePaise ? inr(feePaise) : '—'}</dd></div>
              <div><dt>GST ({f.gstPct}%)</dt><dd>{feePaise ? money(totalPaise - feePaise) : '—'}</dd></div>
              <div><dt>Total fees</dt><dd>{feePaise ? inr(totalPaise) : '—'}</dd></div>
            </dl>
            <div className="form-grid" style={{ marginTop: 18 }}>
              <label>Offer fee (₹)<input name="offerFee" type="number" inputMode="numeric" min="1" step="1" max={totalPaise ? totalPaise / 100 : undefined} aria-invalid={offerTooHigh} className={offerTooHigh ? 'reg-bad' : undefined} value={f.offerFee} placeholder={totalPaise ? String(totalPaise / 100) : 'Same as the total fees'} onChange={(e) => set({ offerFee: e.target.value })} />
                {offerTooHigh
                  ? <small className="reg-note bad" role="alert">This is more than the total fees ({inr(totalPaise)}). The offer fee can be the total or less; clear it when there is no discount.</small>
                  : <small className="reg-note">The fee offered to this student, GST included. Leave empty when there is no discount: it is then the same as the total fees.</small>}
              </label>
            </div>
            <dl className={`reg-total${offerTooHigh ? ' bad' : ''}`}>
              <div><dt>Total fees</dt><dd>{feePaise ? inr(totalPaise) : '—'}</dd></div>
              <div><dt>Discount{discountPaise > 0 && totalPaise ? ` (${Math.round(discountPaise * 1000 / totalPaise) / 10}%)` : ''}</dt><dd className={discountPaise > 0 ? 'off' : ''}>{!feePaise || offerTooHigh ? '—' : discountPaise > 0 ? `− ${inr(discountPaise)}` : 'No discount'}</dd></div>
              <div className="sum"><dt>Fees to pay</dt><dd>{offerTooHigh ? 'Fix the offer fee' : feePaise && payPaise > 0 ? inr(payPaise) : '—'}</dd></div>
            </dl>
          </div>
        )}

        {step === 1 && (
          <div className="panel">
            {head}
            <div className="form-grid">
              <label>First name<span className="required-mark">*</span><input name="firstName" required value={f.firstName} disabled={!!enq} autoComplete="off" onChange={(e) => set({ firstName: e.target.value })} /></label>
              <label>Last name<input name="lastName" value={f.lastName} disabled={!!enq} autoComplete="off" onChange={(e) => set({ lastName: e.target.value })} /></label>
              <label>Father&apos;s name<span className="required-mark">*</span><input name="fatherName" required value={f.fatherName} autoComplete="off" onChange={(e) => set({ fatherName: e.target.value })} /></label>
              <label>Mother&apos;s name<input name="motherName" value={f.motherName} autoComplete="off" onChange={(e) => set({ motherName: e.target.value })} /></label>
              <label>Date of birth<span className="required-mark">*</span><DateInput name="dob" type="date" required value={f.dob} max={today()} onChange={(e) => set({ dob: e.target.value })} /></label>
              <label>Gender<span className="required-mark">*</span><select name="gender" value={f.gender} required onChange={(e) => set({ gender: e.target.value })}><option value="" disabled>Select</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select></label>
              <label>Email ID<span className="required-mark">*</span><input name="email" type="email" required value={f.email} autoComplete="off" onChange={(e) => set({ email: e.target.value })} /></label>
              <label>Aadhaar no.<span className="required-mark">*</span><input name="aadhaar" inputMode="numeric" required value={f.aadhaar} placeholder="12 digits, as on the Aadhaar card" autoComplete="off" maxLength={14} onChange={(e) => set({ aadhaar: formatAadhaar(e.target.value.replace(/\D/g, '').slice(0, 12)) })} /></label>
              <label>Aadhaar card (picture or PDF)<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setIdCard(e.target.files?.[0] ?? null)} /><small className="reg-note">{idCard ? `Chosen: ${idCard.name}` : 'Optional. Up to 5 MB; kept with the registration as ID proof.'}</small></label>
              <label>Currently<span className="required-mark">*</span><select name="occTypeId" value={f.occTypeId} required onChange={(e) => set({ occTypeId: e.target.value })}><option value="" disabled>Select</option>{catalogs.occupationTypes.map((o) => <option key={o.id} value={o.id}>{o.value}</option>)}</select></label>
              <label>Qualification<span className="required-mark">*</span><input name="qualification" required value={f.qualification} placeholder="e.g. 12th pass, pursuing B.Com" autoComplete="off" onChange={(e) => set({ qualification: e.target.value })} /></label>
              <label>Workplace / college<span className="required-mark">*</span><input name="college" required value={f.college} autoComplete="off" onChange={(e) => set({ college: e.target.value })} /></label>
            </div>
            <label className="full-label">Address<span className="required-mark">*</span><textarea name="address" required value={f.address} onChange={(e) => set({ address: e.target.value })} placeholder="House no., street, area, city, PIN code" /></label>
          </div>
        )}

        {step === 2 && (
          <div className="panel">
            {head}
            <div className="form-grid">
              <label>Mobile no.<span className="required-mark">*</span><input name="phone" type="tel" inputMode="numeric" required pattern={MOBILE} title="10-digit mobile number" value={f.phone} disabled={!!enq} placeholder="10-digit mobile" autoComplete="off" onChange={(e) => set({ phone: e.target.value })} /></label>
              <label>WhatsApp / alternate no.<input name="altPhone" type="tel" inputMode="numeric" pattern={MOBILE} title="10-digit mobile number" value={f.altPhone} placeholder="If different from the mobile no." autoComplete="off" onChange={(e) => set({ altPhone: e.target.value })} /></label>
              <label>Parent / guardian no.<span className="required-mark">*</span><input name="guardianPhone" type="tel" inputMode="numeric" required pattern={MOBILE} title="10-digit mobile number" value={f.guardianPhone} placeholder="10-digit mobile" autoComplete="off" onChange={(e) => set({ guardianPhone: e.target.value })} /></label>
            </div>
          </div>
        )}

        {step === 3 && <div className="panel">{head}<PhotoCapture photo={photo} url={photoUrl} setPhoto={setPhoto} /></div>}

        {step === last && (
          <div className="panel">
            {head}
            <div className="reg-review">
              <div className="reg-review-photo">{photoUrl ? <img src={photoUrl} alt="Student" /> : <div className="reg-photo-empty"><UserRound size={44} /><span>No photo</span></div>}</div>
              <div>
                <Review title="Office details" onEdit={() => go(0)} rows={[
                  ['Registration no.', regNo ?? '—'], ['From enquiry', enq ? enq.enquiryNo : 'Direct registration'], ['Registration date', fmtDay(f.enrollmentDate)], ['Branch', branchName ?? '—'],
                  ['Type', kind === 'upgrade' ? `Upgrade${previous.label ? ` from ${previous.label}` : ''}` : 'New registration'],
                  ['Department', catalogs.departments.find((d) => d.id === f.deptId)?.name ?? '—'], ['Course', courseName],
                  ...(custom.on ? [['Modules', custom.modules.filter((m) => m.name.trim()).map((m) => (byModule ? `${m.name} (${inr(rupees(m.fee))})` : m.name)).join(', ') || '—'] as [string, string]] : []),
                  ['Course duration', courseTime], ['Mode of classes', lookup(catalogs.classModes, f.classModeId)],
                  ['Course fee', inr(feePaise)], [`GST (${f.gstPct}%)`, money(totalPaise - feePaise)], ['Total fees', inr(totalPaise)],
                  ['Discount', discountPaise > 0 ? `${inr(discountPaise)} (${Math.round(discountPaise * 1000 / totalPaise) / 10}%)` : 'No discount'], ['Fees to pay', inr(payPaise)],
                ]} />
                <Review title="Student profile" onEdit={() => go(1)} rows={[
                  ['Name', name || '—'], ['Father\'s name', f.fatherName || '—'], ['Mother\'s name', f.motherName || '—'], ['Date of birth', fmtDay(f.dob || null)],
                  ['Gender', f.gender ? f.gender[0].toUpperCase() + f.gender.slice(1) : '—'], ['Email ID', f.email || '—'], ['Aadhaar no.', f.aadhaar || '—'], ['Aadhaar card', idCard ? idCard.name : 'Not attached'], ['Currently', lookup(catalogs.occupationTypes, f.occTypeId)],
                  ['Qualification', f.qualification || '—'], ['Workplace / college', f.college || '—'], ['Address', f.address || '—'],
                ]} />
                <Review title="Contact details" onEdit={() => go(2)} rows={[['Mobile no.', f.phone || '—'], ['WhatsApp / alternate no.', f.altPhone || '—'], ['Parent / guardian no.', f.guardianPhone || '—']]} />
              </div>
            </div>
            {!photo && <p className="section-hint" style={{ margin: '14px 0 0' }}>No photo taken. You can still register; the office can add it later from Documents.</p>}
          </div>
        )}

        <div className="kiosk-submit reg-nav">
          <Err msg={error} />
          {step > 0 && <button type="button" className="button secondary" onClick={() => go(step - 1)} disabled={pending}><ArrowLeft size={16} /> Back</button>}
          <button className="button primary" disabled={pending}>{step === last ? (pending ? 'Saving…' : 'Register student') : step === 3 && !photo ? <>Skip photo <ArrowRight size={16} /></> : <>Next: {STEPS[step + 1].title} <ArrowRight size={16} /></>}</button>
        </div>
      </form>
    </main>
  )
}

function Review({ title, rows, onEdit }: { title: string; rows: [string, string][]; onEdit: () => void }) {
  return (
    <section className="reg-review-block">
      <div className="reg-review-head"><h3>{title}</h3><button type="button" className="link-button" onClick={onEdit}>Change</button></div>
      <dl className="detail-list">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </section>
  )
}

const TIPS = ['Face the camera, eyes open', 'Remove cap, mask and dark glasses', 'Stand facing the light, plain background', 'Only you in the picture']

/**
 * The student's photo for the ID card: taken with the device camera, or picked from a file. Each picture is checked
 * on the device (one face, to the front, well lit, sharp) and cut to a square around the face, saved as a JPEG.
 */
function PhotoCapture({ photo, url, setPhoto }: { photo: Blob | null; url: string; setPhoto: (b: Blob | null) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const good = useRef(0)
  const [live, setLive] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // 'loading' until the face detector is ready; 'off' when this device cannot run it (photos are then taken unchecked).
  const [checker, setChecker] = useState<'loading' | 'on' | 'off'>('loading')
  const [status, setStatus] = useState<FaceCheck | null>(null)
  const [steady, setSteady] = useState(false)

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setLive(false); setStatus(null); setSteady(false); good.current = 0 }
  useEffect(() => stop, [])
  useEffect(() => { loadFaceDetector().then(() => setChecker('on'), () => setChecker('off')) }, [])

  // While the camera is open the frame is checked a few times a second; the photo can be taken once it has been good
  // for a moment (so a blurred frame in the middle of a movement is not caught).
  useEffect(() => {
    if (!live || checker !== 'on') return
    let on = true
    const t = setInterval(async () => {
      const v = video.current
      if (!on || !v || !v.videoWidth) return
      const r = checkFace(await loadFaceDetector(), v, v.videoWidth, v.videoHeight, true)
      if (!on) return
      good.current = r.ok ? good.current + 1 : 0
      setStatus(r); setSteady(good.current >= 3)
    }, 220)
    return () => { on = false; clearInterval(t) }
  }, [live, checker])

  async function openCamera() {
    setError('')
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false })
      stream.current = s
      setLive(true)
      // the <video> exists only after this render
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = s; void video.current.play() } })
    } catch {
      setError('The camera could not be opened. Allow camera access in the browser, or upload a photo instead.')
    }
  }
  /** Cuts the square out of the picture (around the face, or the centre when there was no check) and stores it as a JPEG. */
  function save(src: CanvasImageSource, w: number, h: number, crop: FaceCheck['crop']) {
    const side = crop?.side ?? Math.min(w, h), out = 600
    const c = document.createElement('canvas')
    c.width = out; c.height = out
    c.getContext('2d')!.drawImage(src, crop?.x ?? (w - side) / 2, crop?.y ?? (h - side) / 2, side, side, 0, 0, out, out)
    c.toBlob((b) => { if (b) setPhoto(b) }, 'image/jpeg', 0.9)
  }
  async function snap() {
    const v = video.current
    if (!v || !v.videoWidth) return
    // The very frame that is kept is checked once more.
    const r = checker === 'on' ? checkFace(await loadFaceDetector(), v, v.videoWidth, v.videoHeight, true) : null
    if (r && !r.ok) { good.current = 0; setSteady(false); setStatus(r); return }
    save(v, v.videoWidth, v.videoHeight, r?.crop ?? null)
    stop()
  }
  function fromFile(file: File | undefined) {
    if (!file) return
    setError(''); setBusy(true)
    const img = new window.Image()
    const u = URL.createObjectURL(file)
    img.onload = async () => {
      try {
        const r = checker === 'off' ? null : await loadFaceDetector().then((d) => checkFace(d, img, img.naturalWidth, img.naturalHeight, false), () => null)
        if (r && !r.ok) setError(`This picture cannot be used for the ID card: ${r.message}`)
        else save(img, img.naturalWidth, img.naturalHeight, r?.crop ?? null)
      } finally { URL.revokeObjectURL(u); setBusy(false) }
    }
    img.onerror = () => { setError('That file is not a picture. Choose a JPG or PNG.'); URL.revokeObjectURL(u); setBusy(false) }
    img.src = u
  }

  const state = !live ? '' : checker !== 'on' ? 'plain' : steady ? 'good' : 'bad'
  return (
    <div className="reg-capture">
      <div>
        <div className={`reg-photo ${state}`}>
          {live ? <><video ref={video} playsInline muted /><span className="reg-photo-guide" aria-hidden /></> : url ? <img src={url} alt="Student" /> : <div className="reg-photo-empty"><UserRound size={54} /><span>No photo</span></div>}
        </div>
        {live && (
          <p className={`reg-photo-status ${state}`} role="status">
            <ScanFace size={16} />
            {checker === 'loading' ? 'Starting the face check…' : checker === 'off' ? 'The automatic check is not available on this device. Make sure the face is clear and to the front.' : !status ? 'Looking for your face…' : status.ok && !steady ? 'Good. Hold still…' : status.message}
          </p>
        )}
        {!live && photo && <p className="reg-photo-status good" role="status"><CheckCircle2 size={16} /> Photo saved. It will be stored with the registration.</p>}
      </div>
      <div>
        <ul className="reg-tips">{TIPS.map((t) => <li key={t}><Check size={14} /> {t}</li>)}</ul>
        <Err msg={error} />
        <div className="reg-photo-actions">
          {live ? (
            <>
              <button type="button" className="button primary" onClick={snap} disabled={checker === 'loading' || (checker === 'on' && !steady)}><Camera size={15} /> Take photo</button>
              <button type="button" className="button secondary" onClick={stop}>Cancel</button>
            </>
          ) : (
            <>
              <button type="button" className="button primary" onClick={openCamera}>{photo ? <><RefreshCw size={15} /> Retake</> : <><Camera size={15} /> Open camera</>}</button>
              <label className="button secondary" style={{ cursor: 'pointer' }}><ImageUp size={15} /> {busy ? 'Checking…' : 'Upload'}<input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={busy} onChange={(e) => { fromFile(e.target.files?.[0]); e.target.value = '' }} /></label>
              {photo && <button type="button" className="filter-button icon-only danger" title="Remove photo" aria-label="Remove photo" onClick={() => setPhoto(null)}><Trash2 size={15} /></button>}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
