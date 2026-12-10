import { setTaskStatusAction } from '@/app/hr-task-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import type { TaskStatus } from '@/modules/hr/tasks'

export const dynamic = 'force-dynamic'

// { status: open | in_progress | done | cancelled }: the receiver works it; the giver may also cancel and reopen it.
export const POST = staffRoute<{ id: string }>('Tasks', async ({ req, params }) => {
  unwrap(await setTaskStatusAction(params.id, String((await body(req)).status ?? '') as TaskStatus))
})
