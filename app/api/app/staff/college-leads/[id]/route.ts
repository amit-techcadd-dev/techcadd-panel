import { deleteCollegeLeadAction, editCollegeLeadAction } from '@/app/campus-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const str = (v: unknown) => (typeof v === 'string' ? v : '')

// Staff app → College Leads → Edit (as it arrived): name, phone, email, course, department, yearOfStudy, location
// (editCollegeLeadAction; one already a Lead keeps its Lead as it is). Returns { isLead }.
export const PATCH = staffRoute<{ id: string }>('College Leads', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await editCollegeLeadAction({ id: params.id, name: str(b.name), phone: str(b.phone), email: str(b.email), course: str(b.course), department: str(b.department), yearOfStudy: str(b.yearOfStudy), location: str(b.location) })) ?? null
})

// Staff app → College Leads → Delete (spam or a duplicate, only while it is not a Lead: deleteCollegeLeadAction).
export const DELETE = staffRoute<{ id: string }>('College Leads', async ({ params }) => {
  unwrap(await deleteCollegeLeadAction(params.id))
  return null
})
