'use client'
// New registration as its own page (/registrations/new, or /registrations/new?enquiry=<id> to start from a lead or
// visited enquiry). Picking an enquiry shows everything known about it and fills the form; the student's photo is
// taken with the camera (or uploaded) and saved with the registration.
import { useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Camera, ImageUp, RefreshCw, Trash2, UserRound } from 'lucide-react'
import { enquiryForRegistrationAction, findEnquiriesToRegisterAction, findStudentsAction, registerStudentAction } from '@/app/actions'
import { DateInput } from '@/components/date-input'
import { Err } from '@/components/modal'
import { Picker } from '@/components/picker'
import type { Catalogs } from '@/modules/catalog/service'
import type { EnquiryForRegistration } from '@/modules/registrations/service'

const inr = (paise: number | null) => (paise ? `₹${(paise / 100).toLocaleString('en-IN')}` : '—')
const fmtDay = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const STATUS: Record<string, string> = { new: 'New', contacted: 'Contacted', follow_up: 'Follow-up', demo: 'Demo', joined: 'Joined', not_joined: 'Not joined', dead: 'Dead' }
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }

type F = {
  firstName: string; lastName: string; phone: string; altPhone: string; email: string; dob: string; gender: string; address: string
  fatherName: string; motherName: string; guardianPhone: string
  deptId: string; courseId: string; classModeId: string; enrollmentDate: string; totalFee: string
}
const EMPTY: F = { firstName: '', lastName: '', phone: '', altPhone: '', email: '', dob: '', gender: '', address: '', fatherName: '', motherName: '', guardianPhone: '', deptId: '', courseId: '', classModeId: '', enrollmentDate: '', totalFee: '' }
const fromEnquiry = (e: EnquiryForRegistration, keep: F): F => ({
  ...keep,
  firstName: e.firstName, lastName: e.lastName ?? '', phone: e.phone, altPhone: e.altPhone ?? '', email: e.email ?? '', dob: e.dob ?? '', gender: e.gender ?? '', address: e.address ?? '',
  fatherName: e.fatherName ?? '', motherName: e.motherName ?? '', guardianPhone: e.guardianPhone ?? '',
  deptId: e.departmentId ?? '', courseId: e.courseId ?? '', classModeId: e.classModeId ?? '',
  totalFee: e.proposedFee ?? e.courseFee ? String((e.proposedFee ?? e.courseFee)! / 100) : '',
})

export function RegistrationNew({ catalogs, enquiry, notify }: { catalogs: Catalogs; enquiry: EnquiryForRegistration | null; notify: (m: string) => void }) {
  const router = useRouter()
  const [enq, setEnq] = useState<EnquiryForRegistration | null>(enquiry)
  const [f, setF] = useState<F>(() => (enquiry ? fromEnquiry(enquiry, { ...EMPTY, enrollmentDate: today() }) : { ...EMPTY, enrollmentDate: today() }))
  const [kind, setKind] = useState<'new' | 'upgrade'>('new')
  const [previousId, setPreviousId] = useState('')
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const set = (patch: Partial<F>) => setF((cur) => ({ ...cur, ...patch }))
  const courses = catalogs.courses.filter((c) => !f.deptId || c.departmentId === f.deptId)

  const pick = (id: string) => {
    if (!id) { setEnq(null); return }
    start(async () => {
      const r = await enquiryForRegistrationAction(id)
      if (!r.ok || !r.data) return setError(r.ok ? 'This enquiry is not available' : r.error)
      setError(''); setEnq(r.data); setF((cur) => fromEnquiry(r.data!, cur))
    })
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    start(async () => {
      const res = await registerStudentAction({
        enquiryId: enq?.id ?? null,
        person: enq ? undefined : { firstName: f.firstName, lastName: f.lastName || null, phone: f.phone },
        profile: {
          fatherName: f.fatherName || null, motherName: f.motherName || null, guardianPhone: f.guardianPhone || null, dob: f.dob || null,
          gender: (f.gender || null) as 'male' | 'female' | 'other' | null, altPhone: f.altPhone || null, email: f.email || null, address: f.address || null,
        },
        departmentId: f.deptId || null, courseId: f.courseId || null, classModeId: f.classModeId || null,
        enrollmentDate: f.enrollmentDate || today(), totalFee: f.totalFee ? Math.round(Number(f.totalFee) * 100) : null,
        kind, previousRegistrationId: kind === 'upgrade' ? previousId || null : null,
      })
      if (!res.ok || !res.data) return setError(res.ok ? 'Could not register' : res.error)
      let note = `Registered as ${res.data.regNo}`
      if (photo) {
        // The photo is saved as the registration's "Photo" document.
        const fd = new FormData()
        fd.set('registrationId', res.data.id); fd.set('kind', 'photo'); fd.set('file', new File([photo], `photo-${res.data.regNo}.jpg`, { type: photo.type || 'image/jpeg' }))
        const up = await fetch('/api/documents', { method: 'POST', body: fd }).then((r) => r.json()).catch(() => ({ ok: false, error: 'Upload failed' }))
        if (!up.ok) note += ` — but the photo was not saved (${up.error}). Add it from Documents.`
      }
      notify(note)
      router.push('/registrations')
    })
  }

  return (
    <section className="page-container reg-new">
      <div className="page-heading">
        <div><p className="eyebrow">Admissions / Registration</p><h1>New registration</h1><p className="subheading">Search a lead or visited enquiry to bring in everything already known, or fill the form for a direct admission.</p></div>
        <div className="heading-actions"><Link className="button secondary" href="/registrations" prefetch={false}><ArrowLeft size={16} /> Back to registrations</Link></div>
      </div>

      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-header"><div><h2>From a lead or enquiry</h2><span>Search by name, phone or enquiry no. Leave empty for a direct registration.</span></div></div>
        <Picker
          ariaLabel="From enquiry" placeholder="Search enquiries…" emptyLabel="— none (direct registration) —"
          search={async (q) => (await findEnquiriesToRegisterAction(q)).map((e) => ({ id: e.id, label: `${e.enquiryNo} · ${e.name} · ${e.phone} · ${e.fee != null ? inr(e.fee) : 'no fee yet'}` }))}
          onPick={pick}
        />
        {enq && (
          <div className="reg-enq">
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
        )}
      </div>

      <form onSubmit={submit} className="reg-grid">
        <div className="reg-main">
          <div className="panel">
            <div className="panel-header"><div><h2>Student details</h2><span>{enq ? 'Name and contact number come from the enquiry. Fill in what is missing.' : 'As on the student’s ID proof.'}</span></div></div>
            <div className="form-grid">
              <label>First name<span className="required-mark">*</span><input name="firstName" required value={f.firstName} disabled={!!enq} onChange={(e) => set({ firstName: e.target.value })} /></label>
              <label>Last name<input name="lastName" value={f.lastName} disabled={!!enq} onChange={(e) => set({ lastName: e.target.value })} /></label>
              <label>Contact no.<span className="required-mark">*</span><input name="phone" type="tel" required value={f.phone} disabled={!!enq} placeholder="10-digit mobile" onChange={(e) => set({ phone: e.target.value })} /></label>
              <label>Alternate no.<input name="altPhone" type="tel" value={f.altPhone} onChange={(e) => set({ altPhone: e.target.value })} /></label>
              <label>Email ID<input name="email" type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} /></label>
              <label>Date of birth<DateInput name="dob" type="date" value={f.dob} max={today()} onChange={(e) => set({ dob: e.target.value })} /></label>
              <label>Gender<select name="gender" value={f.gender} onChange={(e) => set({ gender: e.target.value })}><option value="">—</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select></label>
            </div>
            <label className="full-label">Contact address<textarea name="address" value={f.address} onChange={(e) => set({ address: e.target.value })} placeholder="House no., street, area, city, PIN code" /></label>
          </div>

          <div className="panel">
            <div className="panel-header"><div><h2>Parent / guardian details</h2><span>Who to contact about the student.</span></div></div>
            <div className="form-grid">
              <label>Father name<input name="fatherName" value={f.fatherName} onChange={(e) => set({ fatherName: e.target.value })} /></label>
              <label>Mother name<input name="motherName" value={f.motherName} onChange={(e) => set({ motherName: e.target.value })} /></label>
              <label>Parent / guardian mobile no.<input name="guardianPhone" type="tel" value={f.guardianPhone} placeholder="10-digit mobile" onChange={(e) => set({ guardianPhone: e.target.value })} /></label>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header"><div><h2>Course and fee</h2><span>{enq ? 'Taken from the enquiry; change it if the student decided otherwise.' : 'What the student is joining.'}</span></div></div>
            <div className="form-grid">
              <label>Department<span className="required-mark">*</span>
                <select value={f.deptId} required onChange={(e) => set({ deptId: e.target.value, courseId: '' })}><option value="" disabled>Select department</option>{catalogs.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
              </label>
              <label>Course<select name="courseId" value={f.courseId} onChange={(e) => { const c = courses.find((x) => x.id === e.target.value); set({ courseId: e.target.value, ...(c?.baseFee && !f.totalFee ? { totalFee: String(c.baseFee / 100) } : {}) }) }}><option value="">{courses.length ? '—' : 'No courses defined yet'}</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
              <label>Mode of classes<select name="classModeId" value={f.classModeId} onChange={(e) => set({ classModeId: e.target.value })}><option value="">—</option>{catalogs.classModes.map((m) => <option key={m.id} value={m.id}>{m.value}</option>)}</select></label>
              <label>Enrollment date<span className="required-mark">*</span><DateInput name="enrollmentDate" type="date" required value={f.enrollmentDate} onChange={(e) => set({ enrollmentDate: e.target.value })} /></label>
              <label>Total fees (₹)<span className="required-mark">*</span><input name="totalFee" type="number" min="1" step="1" required value={f.totalFee} onChange={(e) => set({ totalFee: e.target.value })} />
                {enq && (enq.courseFee || enq.proposedFee) ? <small style={{ color: 'var(--muted)', fontWeight: 400 }}>Enquiry: actual {inr(enq.courseFee)} · proposed {inr(enq.proposedFee)}</small> : null}
              </label>
              <label>Registration type
                <select value={kind} onChange={(e) => setKind(e.target.value as 'new' | 'upgrade')}><option value="new">New registration</option><option value="upgrade">Upgrade</option></select>
              </label>
              {kind === 'upgrade' && <div style={{ gridColumn: '1 / -1' }}><span className="ld-label" style={{ display: 'block', margin: '0 0 8px' }}>Upgrading from *</span><Picker ariaLabel="Upgrading from" placeholder="Search student…" search={findStudentsAction} onPick={(id) => setPreviousId(id)} /></div>}
            </div>
          </div>
        </div>

        <aside className="reg-side">
          <PhotoCard photo={photo} setPhoto={setPhoto} />
          <div className="panel">
            <Err msg={error} />
            <button className="button primary" style={{ width: '100%', justifyContent: 'center' }} disabled={pending}>{pending ? 'Saving…' : 'Register student'}</button>
            <p className="section-hint" style={{ margin: '10px 0 0' }}>{photo ? 'The photo is saved with the registration.' : 'No photo yet. You can still register and add it later from Documents.'}</p>
          </div>
        </aside>
      </form>
    </section>
  )
}

/** The student's photo: taken with the device camera, or picked from a file. Kept as a square JPEG. */
function PhotoCard({ photo, setPhoto }: { photo: Blob | null; setPhoto: (b: Blob | null) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const [live, setLive] = useState(false)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!photo) { setUrl(''); return }
    const u = URL.createObjectURL(photo)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [photo])
  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setLive(false) }
  useEffect(() => stop, [])

  async function openCamera() {
    setError('')
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 960 } }, audio: false })
      stream.current = s
      setLive(true)
      // the <video> exists only after this render
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = s; void video.current.play() } })
    } catch {
      setError('The camera could not be opened. Allow camera access in the browser, or upload a photo instead.')
    }
  }
  /** Centre-crops the picture to a square and stores it as a JPEG. */
  function toSquare(src: CanvasImageSource, w: number, h: number) {
    const side = Math.min(w, h), out = 600
    const c = document.createElement('canvas')
    c.width = out; c.height = out
    c.getContext('2d')!.drawImage(src, (w - side) / 2, (h - side) / 2, side, side, 0, 0, out, out)
    c.toBlob((b) => { if (b) setPhoto(b) }, 'image/jpeg', 0.88)
  }
  function snap() {
    const v = video.current
    if (!v || !v.videoWidth) return
    toSquare(v, v.videoWidth, v.videoHeight)
    stop()
  }
  function fromFile(file: File | undefined) {
    if (!file) return
    setError('')
    const img = new Image()
    const u = URL.createObjectURL(file)
    img.onload = () => { toSquare(img, img.naturalWidth, img.naturalHeight); URL.revokeObjectURL(u) }
    img.onerror = () => { setError('That file is not a picture. Choose a JPG or PNG.'); URL.revokeObjectURL(u) }
    img.src = u
  }

  return (
    <div className="panel">
      <div className="panel-header"><div><h2>Student photo</h2><span>Take it now with the camera, or upload one.</span></div></div>
      <div className="reg-photo">
        {live ? <video ref={video} playsInline muted /> : url ? <img src={url} alt="Student" /> : <div className="reg-photo-empty"><UserRound size={54} /><span>No photo</span></div>}
      </div>
      <Err msg={error} />
      <div className="reg-photo-actions">
        {live ? (
          <>
            <button type="button" className="button primary" onClick={snap}><Camera size={15} /> Take photo</button>
            <button type="button" className="button secondary" onClick={stop}>Cancel</button>
          </>
        ) : (
          <>
            <button type="button" className="button primary" onClick={openCamera}>{photo ? <><RefreshCw size={15} /> Retake</> : <><Camera size={15} /> Open camera</>}</button>
            <label className="button secondary" style={{ cursor: 'pointer' }}><ImageUp size={15} /> Upload<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { fromFile(e.target.files?.[0]); e.target.value = '' }} /></label>
            {photo && <button type="button" className="filter-button icon-only danger" title="Remove photo" aria-label="Remove photo" onClick={() => setPhoto(null)}><Trash2 size={15} /></button>}
          </>
        )}
      </div>
    </div>
  )
}
