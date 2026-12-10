import { addTaskCommentAction } from '@/app/hr-task-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// { body }: a comment on the task (anyone who sees it). Returns the comments, oldest first.
export const POST = staffRoute<{ id: string }>('Tasks', async ({ req, params }) =>
  unwrap(await addTaskCommentAction(params.id, String((await body(req)).body ?? ''))))
