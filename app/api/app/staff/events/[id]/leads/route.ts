import { collegeLeadsFromEventAction } from '@/app/campus-actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → an event's "Add … who signed up" (College leads card): everyone who signed up before becomes a College
// Lead, and its next sign-ups too (collegeLeadsFromEventAction; needs College Leads → Add). Returns { added }.
export const POST = staffRoute<{ id: string }>('Seminars & Workshops', async ({ params }) => {
  return unwrap(await collegeLeadsFromEventAction(params.id)) ?? null
})
