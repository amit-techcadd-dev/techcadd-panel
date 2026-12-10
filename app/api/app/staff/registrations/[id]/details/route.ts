import { updateStudentDetailsAction } from '@/app/student-details-actions'
import type { StudentDetailsInput } from '@/modules/registrations/details'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Edit student details (Registrations → Edit details: "Edit student details"): name, date of birth, gender,
// mobile, e-mail and, with "See personal details", parents' names, address and the other numbers; note = why.
export const POST = staffRoute<{ id: string }>('Registration', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await updateStudentDetailsAction(params.id, b as unknown as StudentDetailsInput))
})
