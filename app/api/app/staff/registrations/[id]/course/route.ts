import { changeRegistrationCourseAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Edit registration → Change course (changeRegistrationCourseAction: "Change course"; the fees follow the
// new course with the same discount). Body: { courseId, reason }
export const POST = staffRoute<{ id: string }>('Registration', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await changeRegistrationCourseAction(params.id, String(b.courseId ?? ''), String(b.reason ?? '')))
})
