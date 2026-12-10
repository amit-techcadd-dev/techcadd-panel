import { decideCategoryAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Course Categories → a category a branch asked for: head office approves it or rejects it with a reason
// the branch sees (decideCategoryAction). { approve: boolean, reason }.
export const POST = staffRoute<{ id: string }>('Course Categories', async ({ req, params }) => {
  const b = await body(req)
  const reason = typeof b.reason === 'string' && b.reason.trim() ? b.reason.trim() : undefined
  return unwrap(await decideCategoryAction(params.id, b.approve === true, reason)) ?? null
})
