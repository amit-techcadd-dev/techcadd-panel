import { createCourseAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { canAddCourse, cachedCatalogs, listCourses, type CreateCourseInput } from '@/modules/catalog/service'
import { canEditSyllabus, listSyllabusChanges } from '@/modules/teaching/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN)

// Staff app → Courses (as app/(panel)/courses): the course list every enquiry, registration and batch picks from, with
// each course's category, base fee, duration, skills, syllabus (topics and file) and approval state (a course a branch
// adds waits for head office); the syllabus changes branches sent, for head office to review; the approved categories
// a course can be put in; and what this person may do (add, edit, remove, approve, merge, set the syllabus).
export const GET = staffRoute('Courses', async ({ ctx: { actor, ok, isSuper } }) => {
  const d = await withTenant(actor, async (tx) => ({ courses: await listCourses(tx, actor), catalogs: await cachedCatalogs(tx), changes: await listSyllabusChanges(tx, actor) }))
  return plain({
    rows: d.courses, departments: d.catalogs.departments, syllabusChanges: d.changes, isSuper,
    can: {
      create: canAddCourse(actor), edit: ok('update', 'catalog'), delete: ok('delete', 'catalog'), syllabus: canEditSyllabus(actor),
      // the panel shows Approve / Turn down and Merge to head office; the actions check “Approve” (Courses & lists) too
      approve: isSuper, merge: isSuper,
    },
  })
})

// Staff app → Add course: the panel's own add step (createCourseAction). { departmentId, title, baseFee (rupees),
// durationValue, durationUnit (months/weeks/days/hours), skills ("A, B, C") }. A branch admin's course waits for head
// office ({ pending: true }); head office's is approved at once. Returns { id, pending }.
export const POST = staffRoute('Courses', async ({ req }) => {
  const b = await body(req)
  const fee = num(b.baseFee), len = num(b.durationValue)
  const value = Number.isFinite(len) && len > 0 ? Math.round(len) : null
  return unwrap(await createCourseAction({
    departmentId: text(b.departmentId), title: text(b.title), baseFee: Number.isFinite(fee) ? Math.round(fee * 100) : -1,
    durationValue: value, durationUnit: value ? ((text(b.durationUnit) || 'months') as CreateCourseInput['durationUnit']) : null, skills: text(b.skills),
  }))
})
