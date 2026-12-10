import { updateTaskAction } from '@/app/hr-task-actions'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { listTaskComments, listTaskDays, listTaskFiles, listTasks, type TaskInput, type TaskRow } from '@/modules/hr/tasks'

export const dynamic = 'force-dynamic'

// One task as the Tasks page opens it: the row (given to me, by me, or, with "See every task", of the branch), its
// comments, daily updates and files, and what this person may do with it (as modules/hr/tasks.ts decides).
export const GET = staffRoute<{ id: string }>('Tasks', async ({ ctx: { actor, ok }, params }) => {
  const d = await withTenant(actor, async (tx) => {
    let task: TaskRow | undefined
    for (const view of ['mine', 'given', ...(ok('read', 'task') ? ['all' as const] : [])] as const) {
      task = (await listTasks(tx, actor, view, { status: 'all', limit: 5000 })).find((t) => t.id === params.id)
      if (task) break
    }
    if (!task) throw new AppError(404, 'Task not found', 'not_found')
    return { task, comments: await listTaskComments(tx, task.id), days: await listTaskDays(tx, task.id), files: await listTaskFiles(tx, task.id) }
  })
  const t = d.task
  const work = t.assignedTo === actor.userId || t.members.some((m) => m.id === actor.userId)
  // the giver, head office, or "Give tasks to anyone" in the task's branch (mayManage)
  const manage = t.assignedBy === actor.userId || actor.role === 'super_admin' || (ok('assign', 'task') && t.branchId === actor.branchId)
  return plain({ ...d, today: todayIST(), me: actor.userId, can: { work, manage } })
})

// The giver edits it: { title, details?, dueOn?, priority?, kind?, untilOn?, link? } (updateTaskAction).
export const PATCH = staffRoute<{ id: string }>('Tasks', async ({ req, params }) => {
  unwrap(await updateTaskAction(params.id, (await body(req)) as TaskInput))
})
