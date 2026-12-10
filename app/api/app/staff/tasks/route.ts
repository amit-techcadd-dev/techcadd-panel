import { createTaskAction } from '@/app/hr-task-actions'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { isManager, listTasks, receiversFor, type TaskInput, type TaskView } from '@/modules/hr/tasks'

export const dynamic = 'force-dynamic'

// Staff app, Tasks (as app/(panel)/tasks): ?view=mine|given|all ("all" with "See every task") and ?show=active|closed|all.
// Also whom this person may give a task to (the chart, "Give tasks to anyone", or a manager: every branch's staff).
export const GET = staffRoute('Tasks', async ({ ctx: { actor, ok }, url }) => {
  const can = { all: ok('read', 'task'), anyone: ok('assign', 'task') }
  const v = url.searchParams.get('view')
  const view: TaskView = v === 'given' || (v === 'all' && can.all) ? v : 'mine'
  const s = url.searchParams.get('show')
  const show = s === 'closed' || s === 'all' ? s : 'active'
  const d = await withTenant(actor, async (tx) => ({
    tasks: await listTasks(tx, actor, view, { status: show }),
    receivers: await receiversFor(tx, actor),
    manager: await isManager(tx, actor),
  }))
  return plain({
    view, show, today: todayIST(), me: actor.userId, can, manager: d.manager, tasks: d.tasks,
    receivers: d.receivers.map((p) => ({ id: p.id, name: p.name, branch: p.branch })),
  })
})

// { title, details?, dueOn?, priority?, kind?, untilOn?, link?, assignees: [userId], mode?: 'each' | 'team' }: gives a task
// (createTaskAction: only to the people receiversFor allows). Returns { id, ids }.
export const POST = staffRoute('Tasks', async ({ req }) => {
  const b = await body(req)
  return unwrap(await createTaskAction(b as TaskInput & { assignees?: string[]; mode?: 'each' | 'team' }))
})
