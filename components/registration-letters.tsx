'use client'
// Edit registration (after registering): project certificate, mode of classes, class time (start, hours a day, days a
// week), and the internship letters the
// student needs with their templates. Letters not issued yet follow the change; issued ones keep their wording.
// Dates have their own window (with a reason), as do status and fees.
import { useEffect, useState, useTransition } from 'react'
import { changeRegistrationCourseAction, registrationLettersAction, saveRegistrationEditAction } from '@/app/actions'
import { courseChangeFees, type CourseFeeNow } from '@/modules/fees/course-change'
import { Err, Modal } from '@/components/modal'
import { classWindowText } from '@/lib/class-time'
import type { TemplateRef } from '@/modules/letters/service'
import { companyTemplateOptions, letterCompaniesOf } from '@/lib/letters/options'

type CourseInfo = { courseId: string | null; departmentId: string; title: string | null; transferred: boolean; now: CourseFeeNow; courses: { id: string; title: string; baseFee: number; departmentId: string; department: string | null }[] }
const inr = (p: number) => '₹' + (p / 100).toLocaleString('en-IN')

type Edit = { projectCertificate: boolean; classModeId: string | null; classStartTime: string | null; classMinutesPerDay: number | null; classDaysPerWeek: number | null; offer: boolean; completion: boolean; offerTemplateId: string | null; completionTemplateId: string | null; companyId: string | null }

function YesNo({ label, value, set, note }: { label: string; value: boolean; set: (v: boolean) => void; note?: string }) {
  return (
    <div className="reg-field wide">
      <span className="reg-field-label">{label}</span>
      <div className="reg-seg" role="radiogroup" aria-label={label}>
        <button type="button" role="radio" aria-checked={!value} className={!value ? 'on' : ''} onClick={() => set(false)}>No</button>
        <button type="button" role="radio" aria-checked={value} className={value ? 'on' : ''} onClick={() => set(true)}>Yes</button>
      </div>
      {note && <small className="reg-note">{note}</small>}
    </div>
  )
}

export function RegistrationEditModal({ registrationId, title, classModes, onClose, onSaved }: {
  registrationId: string; title: string; classModes: { id: string; value: string }[]; onClose: () => void; onSaved: () => void
}) {
  const [v, setV] = useState<Edit | null>(null)
  const [templates, setTemplates] = useState<TemplateRef[]>([])
  const [course, setCourse] = useState<CourseInfo | null>(null)
  const [newCourse, setNewCourse] = useState('')
  const [dept, setDept] = useState('') // the department whose courses are listed ('' = the registration's own)
  const [why, setWhy] = useState('')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => {
    registrationLettersAction(registrationId).then((r) => {
      if (!r.ok) return setErr(r.error)
      const { letters, options } = r.data!
      setTemplates(r.data!.templates)
      setCourse(r.data!.course ?? null)
      setV({
        projectCertificate: options?.projectCertificate ?? false, classModeId: options?.classModeId ?? null,
        classStartTime: options?.classStartTime ?? null, classMinutesPerDay: options?.classMinutesPerDay ?? null, classDaysPerWeek: options?.classDaysPerWeek ?? null,
        offer: letters?.offer ?? false, completion: letters?.completion ?? false, offerTemplateId: letters?.offerTemplateId ?? null, completionTemplateId: letters?.completionTemplateId ?? null,
        companyId: letters?.companyId ?? null,
      })
    })
  }, [registrationId])
  const deptId = dept || course?.departmentId || ''
  const depts = course ? [...new Map(course.courses.map((c) => [c.departmentId, c.department ?? 'Other'])).entries()] : []
  if (course && !depts.some(([id]) => id === course.departmentId)) depts.unshift([course.departmentId, 'Current department'])
  const deptCourses = course ? course.courses.filter((c) => c.departmentId === deptId) : []
  const picked = course && newCourse ? course.courses.find((c) => c.id === newCourse) ?? null : null
  const calc = course && picked ? courseChangeFees(course.now, picked.baseFee) : null
  const tplSelect = (kind: TemplateRef['kind'], key: 'offerTemplateId' | 'completionTemplateId', label: string) => (
    <select className="reg-tpl" value={v![key] ?? ''} onChange={(e) => setV({ ...v!, [key]: e.target.value || null })} aria-label={`${label} template`}>
      {companyTemplateOptions(templates, kind, v!.companyId).map((o) => <option key={o.value || 'std'} value={o.value}>{o.label}</option>)}
    </select>
  )
  return (
    <Modal title={`Edit registration — ${title}`} onClose={onClose}>
      {!v ? <p className="section-hint">{err || 'Loading…'}</p> : (
        <form onSubmit={(e) => { e.preventDefault(); start(async () => {
          if (picked && course) {
            if (why.trim().length < 3) return setErr('Write why the course is being changed')
            if (calc?.paidTooMuch) return setErr('The student has already paid more than the new course’s fees')
            const c = await changeRegistrationCourseAction(registrationId, picked.id, why.trim()); if (!c.ok) return setErr(c.error)
          }
          const r = await saveRegistrationEditAction(registrationId, v); if (!r.ok) return setErr(r.error); onSaved() }) }}>
          <p className="section-hint">Change what was chosen at registration. Dates, status and fees have their own buttons in the row.</p>
          {course && !course.transferred && <div className="course-change">
            <label className="full-label" style={{ marginTop: 0 }}>Department
              <select value={deptId} onChange={(e) => { const d = e.target.value; setDept(d === course.departmentId ? '' : d); setNewCourse('') }}>
                {depts.map(([id, name]) => <option key={id} value={id}>{name}{id === course.departmentId ? ' (now)' : ''}</option>)}
              </select>
            </label>
            <label className="full-label">Course
              <select value={newCourse || (deptId === course.departmentId ? course.courseId ?? '' : '')} onChange={(e) => setNewCourse(e.target.value === course.courseId ? '' : e.target.value)}>
                {deptId === course.departmentId
                  ? !course.courseId && <option value="">{course.title ?? 'Custom course'} (now)</option>
                  : <option value="">Choose the course</option>}
                {deptCourses.map((c) => <option key={c.id} value={c.id}>{c.title} — {inr(c.baseFee)}{c.id === course.courseId ? ' (now)' : ''}</option>)}
              </select>
              {deptId !== course.departmentId && !newCourse && <small className="reg-note">Pick a course of this department; the department changes with it.</small>}
            </label>
            {picked && calc && <>
              <table className="course-change-fees"><thead><tr><th /><th>Now</th><th>After the change</th></tr></thead><tbody>
                <tr><td>Course fee{calc.rate ? ` (with ${Math.round(calc.rate * 100)}% GST)` : ''}</td><td>{inr(course.now.listFee ?? course.now.totalFee)}</td><td>{inr(calc.newList)}</td></tr>
                <tr><td>Discount{calc.discountCut ? ' (cut to what was paid)' : ' (kept the same)'}</td><td>{calc.oldDiscount ? `− ${inr(calc.oldDiscount)}` : 'None'}</td><td>{calc.discount ? `− ${inr(calc.discount)}` : 'None'}</td></tr>
                <tr><td><strong>Total fees</strong></td><td>{inr(course.now.totalFee)}</td><td><strong>{inr(calc.newTotal)}</strong></td></tr>
                <tr><td>Already paid</td><td>{inr(calc.paid)}</td><td>{inr(calc.paid)}</td></tr>
                <tr><td><strong>Balance</strong></td><td>{inr(course.now.totalFee - calc.paid)}</td><td><strong className={calc.paidTooMuch ? 'text-red' : 'text-amber'}>{calc.paidTooMuch ? `${inr(-calc.newBalance)} paid too much` : inr(calc.newBalance)}</strong></td></tr>
              </tbody></table>
              <small className="reg-note">{calc.paidTooMuch ? 'The student has paid more than this course’s full fee: it cannot be changed to this course.'
                : calc.discountCut ? `The student has already paid ${inr(calc.paid)}, so the discount is cut by ${inr(calc.discountCut)}: the new total equals what was paid${calc.newBalance ? '' : ' and nothing more is due'}.`
                : calc.newTotal > course.now.totalFee ? `${inr(calc.newTotal - course.now.totalFee)} more is added to the coming installments.` : calc.newTotal < course.now.totalFee ? `${inr(course.now.totalFee - calc.newTotal)} less: it comes off the coming installments.` : 'The fees stay the same.'}</small>
              <small className="reg-note">The course end date follows the new course: its length from the joining date, at the student&apos;s class hours (a 1 month course ends the same day next month; 4 months at 4 hours a day ends in 2 months).</small>
              <label className="full-label">Why is the course being changed?<span className="required-mark">*</span><textarea value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} placeholder="e.g. student asked to move to the advanced course" /></label>
            </>}
          </div>}
          <div className="wl-form">
            <label className="wide">Mode of classes<select value={v.classModeId ?? ''} onChange={(e) => setV({ ...v, classModeId: e.target.value || null })}><option value="">—</option>{classModes.map((m) => <option key={m.id} value={m.id}>{m.value}</option>)}</select></label>
            <label>Class starts at<input type="time" value={v.classStartTime ?? ''} onChange={(e) => setV({ ...v, classStartTime: e.target.value || null })} /></label>
            <label>Class hours a day<select value={v.classMinutesPerDay ?? ''} onChange={(e) => setV({ ...v, classMinutesPerDay: e.target.value ? Number(e.target.value) : null })}>
              <option value="">—</option>{[...new Set([60, 90, 120, 150, 180, 240, 300, 360, ...(v.classMinutesPerDay ? [v.classMinutesPerDay] : [])])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m / 60} hour{m === 60 ? '' : 's'}</option>)}
            </select></label>
            <label>Class days a week<select value={v.classDaysPerWeek ?? ''} onChange={(e) => setV({ ...v, classDaysPerWeek: e.target.value ? Number(e.target.value) : null })}><option value="">—</option>{[1, 2, 3, 4, 5, 6, 7].map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
            {v.classStartTime && v.classMinutesPerDay && <small className="reg-note wide">Class {classWindowText(v.classStartTime, v.classMinutesPerDay)}. The student fits a batch whose hours lie inside this time (or that holds it); a longer class can sit in two batches. A new length moves the finish date.</small>}
            <YesNo label="Project certificate included" value={v.projectCertificate} set={(x) => setV({ ...v, projectCertificate: x })} note="Yes: a project certificate comes with the course certificate (signed by the category head)." />
            {(v.offer || v.completion) && <label className="wide">Company the letters come from<select value={v.companyId ?? letterCompaniesOf(templates)[0]?.id ?? ''} onChange={(e) => setV({ ...v, companyId: e.target.value, offerTemplateId: null, completionTemplateId: null })}>{letterCompaniesOf(templates).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select><small className="reg-note">Its templates, letterhead and stamp make the letters (Letter Templates â†’ Companies).</small></label>}
            <YesNo label="Internship selection letter" value={v.offer} set={(x) => setV({ ...v, offer: x })} />
            {v.offer && <div className="wide" style={{ marginTop: -6 }}>{tplSelect('internship_offer', 'offerTemplateId', 'Selection letter')}</div>}
            <YesNo label="Internship completion letter" value={v.completion} set={(x) => setV({ ...v, completion: x })} note={v.offer || v.completion ? 'The letters are set up in Documents â†’ Internship Requests (From registrations), where the role, stipend and hours are added.' : undefined} />
            {v.completion && <div className="wide" style={{ marginTop: -6 }}>{tplSelect('internship_completion', 'completionTemplateId', 'Completion letter')}</div>}
          </div>
          <Err msg={err} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button></div>
        </form>
      )}
    </Modal>
  )
}
