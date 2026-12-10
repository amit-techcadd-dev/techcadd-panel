import { closeCompleteAskAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Closes a course-complete request (with "complete a course": the registration is marked completed too).
export const POST = staffRoute<{ id: string }>('Trainer Requests', async ({ params }) => {
  unwrap(await closeCompleteAskAction(params.id))
})
