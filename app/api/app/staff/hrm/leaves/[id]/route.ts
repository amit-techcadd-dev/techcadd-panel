import { decideLeaveAction } from '@/app/hr-leave-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Leaves → approve or turn down an application: { approve: boolean, note? } (decideLeaveAction: "Approve
// leaves", never one's own, the leave chain must have allowed it; turning down needs a reason).
export const POST = staffRoute<{ id: string }>('Leaves', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await decideLeaveAction(params.id, b.approve === true, typeof b.note === 'string' ? b.note : null)) ?? null
})
