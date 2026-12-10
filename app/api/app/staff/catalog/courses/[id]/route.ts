import { deleteCourseAction, updateCourseDetailsAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN)

// Staff app → Courses → Edit course: the panel's Edit window (updateCourseDetailsAction, “Edit” on Courses & lists).
// { title, departmentId, baseFee (rupees), durationValue, durationUnit, skills ("A, B, C") }. A new name or fee is used
// from now on: registrations already made keep the fee agreed with the student.
export const PATCH = staffRoute<{ id: string }>('Courses', async ({ req, params }) => {
  const b = await body(req)
  const fee = num(b.baseFee), len = num(b.durationValue)
  const value = Number.isFinite(len) && len > 0 ? Math.round(len) : null
  return unwrap(await updateCourseDetailsAction(params.id, {
    title: text(b.title), departmentId: text(b.departmentId), baseFee: Number.isFinite(fee) ? Math.round(fee * 100) : -1,
    durationValue: value, durationUnit: value ? text(b.durationUnit) || 'months' : null, skills: text(b.skills),
  })) ?? null
})

// Staff app → Courses → remove a course (deleteCourseAction, “Delete” on Courses & lists): it goes to the Recycle Bin,
// as in the panel.
export const DELETE = staffRoute<{ id: string }>('Courses', async ({ params }) => unwrap(await deleteCourseAction(params.id)) ?? null)
