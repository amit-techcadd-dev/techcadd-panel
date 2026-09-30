'use client'

import { useState, useTransition } from 'react'
import { Plus } from 'lucide-react'
import { createCourseAction } from '@/app/actions'
import { Err, Modal } from '@/components/modal'
import type { Catalogs } from '@/modules/catalog/service'

export type CourseRow = { id: string; title: string; department: string; baseFee: number; durationWeeks: number | null }

export function CoursesPanel({ rows, catalogs, canCreate, notify }: { rows: CourseRow[]; catalogs: Catalogs; canCreate: boolean; notify: (m: string) => void }) {
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const fee = Number(fd.get('fee') ?? 0), weeks = String(fd.get('weeks') ?? '')
    start(async () => {
      const res = await createCourseAction({ departmentId: String(fd.get('dept') ?? ''), title: String(fd.get('title') ?? ''), baseFee: Math.round(fee * 100), durationWeeks: weeks ? Number(weeks) : null })
      if (!res.ok) return setError(res.error)
      setAdding(false); notify('Course added')
    })
  }
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Management / Courses</p><h1>Course catalogue</h1><p className="subheading">The single list every enquiry, registration and batch picks from.</p></div>
        <div className="heading-actions">{canCreate && <button className="button primary" onClick={() => setAdding(true)}><Plus size={17} /> Add course</button>}</div>
      </div>
      <div className="panel table-panel">
        <div className="table-scroll">
          <table>
            <thead><tr><th>Course</th><th>Department</th><th>Base fee</th><th>Duration</th></tr></thead>
            <tbody>
              {rows.map((c) => <tr key={c.id}><td><strong>{c.title}</strong></td><td>{c.department}</td><td>₹{(c.baseFee / 100).toLocaleString('en-IN')}</td><td>{c.durationWeeks ? `${c.durationWeeks} weeks` : '—'}</td></tr>)}
              {!rows.length && <tr><td colSpan={4} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>No courses yet — a super admin can add them here.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {adding && (
        <Modal title="Add course" onClose={() => setAdding(false)}>
          <form onSubmit={submit}>
            <div className="form-grid">
              <label>Department<span className="required-mark">*</span><select name="dept" required defaultValue=""><option value="" disabled>Select department</option>{catalogs.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
              <label>Course title<span className="required-mark">*</span><input name="title" required /></label>
              <label>Base fee (₹)<span className="required-mark">*</span><input name="fee" type="number" min="0" step="1" required /></label>
              <label>Duration (weeks)<input name="weeks" type="number" min="1" /></label>
            </div>
            <Err msg={error} />
            <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setAdding(false)}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Add course'}</button></div>
          </form>
        </Modal>
      )}
    </section>
  )
}
