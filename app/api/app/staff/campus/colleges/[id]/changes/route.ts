import { decideCollegeChangesAction } from '@/app/campus-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Colleges → the profile changes a college asked for: { apply: true } applies them, false sets them aside
// (decideCollegeChangesAction).
export const POST = staffRoute<{ id: string }>('Campus Connect', async ({ req, params }) => {
  const b = await body(req)
  unwrap(await decideCollegeChangesAction(params.id, b.apply === true))
  return null
})
