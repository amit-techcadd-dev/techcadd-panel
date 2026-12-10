import { addTaskDayAction } from '@/app/hr-task-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// { note }: a daily task's update for today (written again = replaced). Returns the updates, newest first.
export const POST = staffRoute<{ id: string }>('Tasks', async ({ req, params }) =>
  unwrap(await addTaskDayAction(params.id, String((await body(req)).note ?? ''))))
