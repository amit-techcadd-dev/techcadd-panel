import { cancelLeaveAction } from '@/app/hr-leave-actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → My HR → Cancel a leave application of one's own that is still waiting (cancelLeaveAction).
export const DELETE = staffRoute<{ id: string }>('My HR', async ({ params }) => unwrap(await cancelLeaveAction(params.id)) ?? null)
