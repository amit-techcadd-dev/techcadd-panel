// Tasks given from one person to another, and the task chart that says who may give tasks to whom (migration 0131).
// Everyone sees the tasks given to them and by them; "See every task" (task:read) shows the branch's. Giving follows the
// chart (task_givers), or anyone with "Give tasks to anyone" (task:assign), or an employee marked as a manager (their own
// branch, 0144). Nobody gives a task to themselves.
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { taskComments, taskGivers, tasks, users } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const
export const STATUSES = ['open', 'in_progress', 'done', 'cancelled'] as const
export type TaskStatus = (typeof STATUSES)[number]
export type TaskPriority = (typeof PRIORITIES)[number]

/** branch: the branch's name, shown beside the person in "Give to" */
export type Person = { id: string; name: string; branchId: string | null; branch: string | null; roles: string[] }
export type TaskRow = {
  id: string; title: string; details: string | null; dueOn: string | null; priority: TaskPriority; status: TaskStatus
  assignedBy: string; assignedByName: string; assignedTo: string; assignedToName: string; branchId: string
  createdAt: string; updatedAt: string; doneAt: string | null; comments: number; overdue: boolean
}
export type TaskComment = { id: string; userId: string; name: string; body: string; createdAt: string }
export type TaskView = 'mine' | 'given' | 'all'

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

/**
 * The active staff logins of a branch (or of every branch, branchId null): no students, partners or college contacts,
 * and a head-office login (no branch) never receives tasks, since a task lives in the receiver's branch.
 */
async function staffOf(tx: Tx, branchId: string | null): Promise<Person[]> {
  const res = await tx.execute<{ id: string; name: string; branch_id: string | null; branch: string | null; roles: string[] }>(sql`
    select u.id, u.name, u.branch_id, (select b.name from branches b where b.id = u.branch_id) as branch,
      coalesce(array_agg(ur.role::text order by ur.role) filter (where ur.role is not null), '{}') as roles
    from users u join user_roles ur on ur.user_id = u.id join roles r on r.key = ur.role
    where u.deleted_at is null and u.is_active and u.branch_id is not null ${branchId ? sql`and u.branch_id = ${branchId}` : sql``}
    group by u.id, u.name, u.branch_id
    having bool_and(r.kind = 'staff')
    order by u.name`)
  return res.rows.map((r) => ({ id: r.id, name: r.name, branchId: r.branch_id, branch: r.branch, roles: r.roles }))
}

/** Marked as a manager (HR → Employees, 0144): gives tasks to everyone of their own branch. */
export async function isManager(tx: Tx, actor: Actor) {
  if (!actor.branchId) return false
  const r = await tx.execute<{ m: boolean }>(sql`select is_manager as m from hr_employees where user_id = ${actor.userId} and is_active and branch_id = ${actor.branchId}`)
  return !!r.rows[0]?.m
}

/**
 * Whom this person may give a task to: everyone of the branch with "Give tasks to anyone" or when marked as a manager,
 * else whom the chart allows.
 */
export async function receiversFor(tx: Tx, actor: Actor): Promise<Person[]> {
  if (can(actor, 'assign', 'task') || (await isManager(tx, actor))) {
    const all = await staffOf(tx, actor.role === 'super_admin' ? null : actor.branchId)
    return all.filter((p) => p.id !== actor.userId)
  }
  const res = await tx.execute<{ id: string; name: string; branch_id: string | null; branch: string | null }>(sql`
    select u.id, u.name, u.branch_id, (select b.name from branches b where b.id = u.branch_id) as branch from task_givers g join users u on u.id = g.receiver_id
    where g.giver_id = ${actor.userId} and u.deleted_at is null and u.is_active and u.branch_id is not null and u.id <> ${actor.userId}
    order by u.name`)
  return res.rows.map((r) => ({ id: r.id, name: r.name, branchId: r.branch_id, branch: r.branch, roles: [] }))
}

async function assertMayGive(tx: Tx, actor: Actor, receiverId: string): Promise<Person> {
  if (receiverId === actor.userId) throw new Error('You cannot give a task to yourself')
  const p = (await receiversFor(tx, actor)).find((x) => x.id === receiverId)
  if (!p) throw new Error('You may not give tasks to this person (ask HR to tick them for you on the task chart)')
  return p
}

const taskInput = z.object({
  title: z.string().trim().min(2, 'Write what the task is (at least 2 letters)').max(200),
  details: z.string().trim().max(4000).optional().nullable(),
  dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('')),
  priority: z.enum(PRIORITIES).default('normal'),
})
export type TaskInput = z.input<typeof taskInput>

export async function createTask(tx: Tx, actor: Actor, raw: TaskInput & { assignedTo: string }) {
  const input = taskInput.parse(raw)
  const to = await assertMayGive(tx, actor, String(raw.assignedTo))
  const [t] = await tx.insert(tasks).values({
    branchId: to.branchId!, title: input.title, details: input.details || null, dueOn: input.dueOn || null, priority: input.priority,
    assignedBy: actor.userId, assignedTo: to.id,
  }).returning()
  await audit(tx, actor, { action: 'create', entity: 'task', entityId: t.id, after: { title: t.title, assignedTo: to.id, dueOn: t.dueOn, priority: t.priority } })
  return { id: t.id }
}

async function loadTask(tx: Tx, id: string) {
  const [t] = await tx.select().from(tasks).where(eq(tasks.id, id))
  if (!t) throw new Error('Task not found')
  return t
}
/** The giver, or someone who may give tasks to anyone in the task's branch (head office: anywhere). */
const mayManage = (actor: Actor, t: { assignedBy: string; branchId: string }) =>
  t.assignedBy === actor.userId || actor.role === 'super_admin' || (can(actor, 'assign', 'task') && t.branchId === actor.branchId)

export async function updateTask(tx: Tx, actor: Actor, id: string, raw: TaskInput) {
  const t = await loadTask(tx, id)
  if (!mayManage(actor, t)) throw new Error('Only the person who gave this task can change it')
  const input = taskInput.parse(raw)
  await tx.update(tasks).set({ title: input.title, details: input.details || null, dueOn: input.dueOn || null, priority: input.priority, updatedAt: new Date() }).where(eq(tasks.id, id))
  await audit(tx, actor, { action: 'update', entity: 'task', entityId: id, before: { title: t.title, dueOn: t.dueOn, priority: t.priority }, after: input })
}

/**
 * Moves a task on. The receiver works it: open -> in progress -> done (and back while not cancelled). The giver (or a
 * manager who may give to anyone) may also cancel it and reopen it.
 */
export async function setTaskStatus(tx: Tx, actor: Actor, id: string, status: TaskStatus) {
  if (!STATUSES.includes(status)) throw new Error('Unknown status')
  const t = await loadTask(tx, id)
  const receiver = t.assignedTo === actor.userId
  const manager = mayManage(actor, t)
  if (!receiver && !manager) throw new Error('Only the person given the task, or who gave it, can change its status')
  if (t.status === status) return
  if (status === 'cancelled' && !manager) throw new Error('Only the person who gave this task can cancel it')
  if (t.status === 'cancelled' && !manager) throw new Error('This task was cancelled; only the person who gave it can reopen it')
  await tx.update(tasks).set({ status, updatedAt: new Date(), doneAt: status === 'done' ? new Date() : null }).where(eq(tasks.id, id))
  await audit(tx, actor, { action: 'status', entity: 'task', entityId: id, before: { status: t.status }, after: { status } })
}

export async function addTaskComment(tx: Tx, actor: Actor, id: string, body: string) {
  const text = String(body ?? '').trim()
  if (!text) throw new Error('Write a comment first')
  if (text.length > 4000) throw new Error('The comment is too long (at most 4000 letters)')
  const t = await loadTask(tx, id) // RLS: only someone who can see the task finds it
  await tx.insert(taskComments).values({ taskId: t.id, userId: actor.userId, body: text })
  await tx.update(tasks).set({ updatedAt: new Date() }).where(eq(tasks.id, id))
}

export async function listTaskComments(tx: Tx, id: string): Promise<TaskComment[]> {
  await loadTask(tx, id)
  const rows = await tx.select({ id: taskComments.id, userId: taskComments.userId, name: users.name, body: taskComments.body, createdAt: taskComments.createdAt })
    .from(taskComments).innerJoin(users, eq(users.id, taskComments.userId)).where(eq(taskComments.taskId, id)).orderBy(taskComments.createdAt)
  return rows.map((r) => ({ ...r, createdAt: iso(r.createdAt)! }))
}

/** Tasks given to me, given by me, or (with "See every task") all of the branch; open ones first, then the newest. */
export async function listTasks(tx: Tx, actor: Actor, view: TaskView, opts: { status?: 'active' | 'closed' | 'all'; limit?: number } = {}): Promise<TaskRow[]> {
  if (view === 'all') assertCan(actor, 'read', 'task')
  const who = view === 'mine' ? sql`t.assigned_to = ${actor.userId}` : view === 'given' ? sql`t.assigned_by = ${actor.userId}`
    : actor.branchId ? sql`t.branch_id = ${actor.branchId}` : sql`true`
  const st = opts.status === 'closed' ? sql`t.status in ('done', 'cancelled')` : opts.status === 'all' ? sql`true` : sql`t.status in ('open', 'in_progress')`
  const today = todayIST()
  const res = await tx.execute<{ id: string; title: string; details: string | null; due_on: string | null; priority: TaskPriority; status: TaskStatus; assigned_by: string; by_name: string; assigned_to: string; to_name: string; branch_id: string; created_at: string; updated_at: string; done_at: string | null; comments: number }>(sql`
    select t.id, t.title, t.details, t.due_on::text as due_on, t.priority, t.status, t.assigned_by, ub.name as by_name, t.assigned_to, ut.name as to_name, t.branch_id,
      t.created_at, t.updated_at, t.done_at, (select count(*)::int from task_comments c where c.task_id = t.id) as comments
    from tasks t join users ub on ub.id = t.assigned_by join users ut on ut.id = t.assigned_to
    where ${who} and ${st}
    order by case t.status when 'in_progress' then 0 when 'open' then 1 when 'done' then 2 else 3 end,
      case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, t.due_on nulls last, t.created_at desc
    limit ${Math.min(Math.max(opts.limit ?? 300, 1), 1000)}`)
  return res.rows.map((r) => ({
    id: r.id, title: r.title, details: r.details, dueOn: r.due_on, priority: r.priority, status: r.status,
    assignedBy: r.assigned_by, assignedByName: r.by_name, assignedTo: r.assigned_to, assignedToName: r.to_name, branchId: r.branch_id,
    createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at)!, doneAt: iso(r.done_at), comments: Number(r.comments),
    overdue: !!r.due_on && r.due_on < today && (r.status === 'open' || r.status === 'in_progress'),
  }))
}

/** For the bell / dashboard: how many open tasks I have, and how many of them are overdue. */
export async function myTaskCounts(tx: Tx, actor: Actor): Promise<{ open: number; overdue: number }> {
  const res = await tx.execute<{ open: number; overdue: number }>(sql`
    select count(*)::int as open, count(*) filter (where due_on < ${todayIST()})::int as overdue
    from tasks where assigned_to = ${actor.userId} and status in ('open', 'in_progress')`)
  return { open: Number(res.rows[0]?.open ?? 0), overdue: Number(res.rows[0]?.overdue ?? 0) }
}

// ---- the task chart --------------------------------------------------------------------------------------------------

export type TaskChart = { branchId: string; people: Person[]; edges: [string, string][] }

/** The branch's staff and who may give tasks to whom (head office: the branch they are working in). */
export async function getTaskChart(tx: Tx, actor: Actor): Promise<TaskChart> {
  assertCan(actor, 'plan', 'task')
  if (!actor.branchId) throw new Error('Pick a branch at the top first: the task chart is kept per branch')
  const people = await staffOf(tx, actor.branchId)
  const rows = await tx.select({ g: taskGivers.giverId, r: taskGivers.receiverId }).from(taskGivers).where(eq(taskGivers.branchId, actor.branchId))
  return { branchId: actor.branchId, people, edges: rows.map((x) => [x.g, x.r] as [string, string]) }
}

const pair = z.tuple([z.string().uuid(), z.string().uuid()])
const chartDiff = z.object({ add: z.array(pair).max(5000).default([]), remove: z.array(pair).max(5000).default([]) })

/** Saves the ticks changed on the chart (added and removed pairs). Both people must be staff of the branch. */
export async function saveTaskChart(tx: Tx, actor: Actor, raw: z.input<typeof chartDiff>) {
  assertCan(actor, 'plan', 'task')
  if (!actor.branchId) throw new Error('Pick a branch at the top first: the task chart is kept per branch')
  const { add, remove } = chartDiff.parse(raw)
  const ids = new Set((await staffOf(tx, actor.branchId)).map((p) => p.id))
  for (const [g, r] of add) {
    if (g === r) throw new Error('Nobody gives tasks to themselves')
    if (!ids.has(g) || !ids.has(r)) throw new Error('Both people must be active staff of this branch')
  }
  if (add.length) await tx.insert(taskGivers).values(add.map(([g, r]) => ({ giverId: g, receiverId: r, branchId: actor.branchId!, createdBy: actor.userId }))).onConflictDoNothing()
  for (const [g, r] of remove) await tx.delete(taskGivers).where(and(eq(taskGivers.giverId, g), eq(taskGivers.receiverId, r), eq(taskGivers.branchId, actor.branchId)))
  if (add.length || remove.length) await audit(tx, actor, { action: 'update', entity: 'task_chart', entityId: actor.branchId, after: { added: add.length, removed: remove.length } })
  return { added: add.length, removed: remove.length }
}
