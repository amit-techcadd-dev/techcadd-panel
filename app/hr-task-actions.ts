'use server'
// Tasks and the task chart (modules/hr/tasks.ts): thin server actions, as in app/expense-actions.ts.
import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import {
  addTaskComment, addTaskDay, askTaskHelp, createTask, listTaskComments, listTaskDays, listTaskFiles, saveTaskChart, setTaskStatus, taskWorkOf, updateTask, type TaskInput, type TaskStatus,
} from '@/modules/hr/tasks'

type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}
const fresh = () => { revalidatePath('/tasks'); revalidatePath('/my-hr'); revalidatePath('/dashboard') }

export async function createTaskAction(input: TaskInput & { assignedTo?: string; assignees?: string[]; mode?: 'each' | 'team' }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => createTask(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

export async function updateTaskAction(id: string, input: TaskInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => updateTask(tx, actor, id, input)))
  if (r.ok) fresh()
  return r
}

export async function setTaskStatusAction(id: string, status: TaskStatus) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => setTaskStatus(tx, actor, id, status)))
  if (r.ok) fresh()
  return r
}

export async function addTaskCommentAction(id: string, body: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, async (tx) => { await addTaskComment(tx, actor, id, body); return listTaskComments(tx, id) }))
  if (r.ok) revalidatePath('/tasks')
  return r
}

export async function taskCommentsAction(id: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => listTaskComments(tx, id)))
}

export async function saveTaskChartAction(diff: { add: [string, string][]; remove: [string, string][] }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveTaskChart(tx, actor, diff)))
  if (r.ok) revalidatePath('/tasks')
  return r
}

/** A daily task: today's update; and the updates so far. */
export async function addTaskDayAction(id: string, note: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, async (tx) => { await addTaskDay(tx, actor, id, note); return listTaskDays(tx, id) }))
  if (r.ok) fresh()
  return r
}

/** The task's daily updates and files (when it is opened). */
export async function taskExtrasAction(id: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, async (tx) => ({ days: await listTaskDays(tx, id), files: await listTaskFiles(tx, id) })))
}

/** "Need help" (note), or the giver marks it helped (null). */
export async function askTaskHelpAction(id: string, note: string | null) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => askTaskHelp(tx, actor, id, note)))
  if (r.ok) fresh()
  return r
}

/** The task report: one person's daily updates in the period. */
export async function taskWorkAction(userId: string, from: string, to: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => taskWorkOf(tx, userId, from, to)))
}
