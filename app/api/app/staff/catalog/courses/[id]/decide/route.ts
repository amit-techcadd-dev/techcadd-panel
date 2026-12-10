import { decideCourseAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Courses → a course a branch added: head office approves it (it can then be picked in forms) or turns it
// down with a reason the branch sees (decideCourseAction, “Approve” on Courses & lists). { approve: boolean, reason }.
export const POST = staffRoute<{ id: string }>('Courses', async ({ req, params }) => {
  const b = await body(req)
  const reason = typeof b.reason === 'string' ? b.reason.trim() : undefined
  return unwrap(await decideCourseAction(params.id, b.approve === true, reason || undefined)) ?? null
})
