import { setCollegeBlockedAction } from '@/app/campus-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Colleges → Block / Unblock: { blocked: boolean } (setCollegeBlockedAction).
export const POST = staffRoute<{ id: string }>('Campus Connect', async ({ req, params }) => {
  const b = await body(req)
  unwrap(await setCollegeBlockedAction(params.id, b.blocked === true))
  return null
})
