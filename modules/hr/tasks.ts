// Tasks given from one person to another, and the task chart that says who may give tasks to whom (migration 0131).
// Everyone sees the tasks given to them and by them; "See every task" (task:read) shows the branch's. Giving follows the
// chart (task_givers), or anyone with "Give tasks to anyone" (task:assign), or an employee marked as a manager (their own
// branch, 0144). Nobody gives a task to themselves.
import { and, desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { taskComments, taskDays, taskFiles, taskGivers, taskMembers, tasks, users } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { sniffMime } from '@/modules/documents/service'
import { branchRules, holidaysBetween } from './core'

const UUID_RE = /^[0-9a-f-]{36}$/i

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const
export const STATUSES = ['open', 'in_progress', 'done', 'cancelled'] as const
export type TaskStatus = (typeof STATUSES)[number]
export type TaskPriority = (typeof PRIORITIES)[number]

/** branch: the branch's name, shown beside the person in "Give to" */
export type Person = { id: string; name: string; branchId: string | null; branch: string | null; roles: string[] }
export type TaskKind = 'once' | 'daily'
export type TaskRow = {
  id: string; title: string; details: string | null; dueOn: string | null; priority: TaskPriority; status: TaskStatus
  assignedBy: string; assignedByName: string; assignedTo: string; assignedToName: string; branchId: string
  createdAt: string; updatedAt: string; doneAt: string | null; comments: number; overdue: boolean
  /** 0148: once / daily (until untilOn); a link; files; the team (the others doing it together); "Need help" */
  kind: TaskKind; untilOn: string | null; link: string | null; files: number; team: boolean; members: { id: string; name: string }[]
  helpAt: string | null; helpNote: string | null; helpByName: string | null
  /** a daily task: today's update written (by me, or by anyone of the team), and the working days missed since it began (last 30) */
  todayDone: boolean; missedDays: number
}
export type TaskDay = { userId: string; name: string; day: string; note: string; updatedAt: string }
/** voiceSecs: a voice note's length (0159); a file is a voice note when its mime starts with audio/ */
export type TaskFile = { id: string; fileName: string; mime: string; sizeBytes: number; createdAt: string; by: string; voiceSecs: number | null }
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

/** Marked as a manager (HR → Employees, 0144): gives tasks to the staff of every branch (0149). */
export async function isManager(tx: Tx, actor: Actor) {
  if (!actor.branchId) return false
  const r = await tx.execute<{ m: boolean }>(sql`select is_manager as m from hr_employees where user_id = ${actor.userId} and is_active and branch_id = ${actor.branchId}`)
  return !!r.rows[0]?.m
}

/**
 * Whom this person may give a task to: the staff of every branch when marked as a manager, everyone of the branch with "Give tasks to anyone",
 * else whom the chart allows.
 */
export async function receiversFor(tx: Tx, actor: Actor): Promise<Person[]> {
  const manager = await isManager(tx, actor)
  if (can(actor, 'assign', 'task') || manager) {
    // a manager gives tasks to the staff of every branch; "Give tasks to anyone" to their own branch's
    const all = manager && actor.role !== 'super_admin'
      // every branch's staff (names, branch, roles only), read through app_task_staff(): the users table shows a branch its own
      ? (await tx.execute<{ id: string; name: string; branch_id: string | null; branch: string | null; roles: string[] }>(sql`select * from app_task_staff()`)).rows
          .map((r) => ({ id: r.id, name: r.name, branchId: r.branch_id, branch: r.branch, roles: r.roles }))
      : await staffOf(tx, actor.role === 'super_admin' ? null : actor.branchId)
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

const DAY = /^\d{4}-\d{2}-\d{2}$/
const taskInput = z.object({
  title: z.string().trim().min(2, 'Write what the task is (at least 2 letters)').max(200),
  details: z.string().trim().max(8000).optional().nullable(),
  dueOn: z.string().regex(DAY).optional().nullable().or(z.literal('')),
  priority: z.enum(PRIORITIES).default('normal'),
  kind: z.enum(['once', 'daily']).default('once'),
  untilOn: z.string().regex(DAY).optional().nullable().or(z.literal('')),
  link: z.string().trim().max(1000).optional().nullable().or(z.literal(''))
    .refine((v) => !v || /^https?:\/\/[^\s]+$/i.test(v), 'The link must start with http:// or https://'),
})
export type TaskInput = z.input<typeof taskInput>
const fields = (input: z.output<typeof taskInput>) => ({
  title: input.title, details: input.details || null, priority: input.priority, kind: input.kind, link: input.link || null,
  // a daily task has no due day (each day is due), only its last day
  dueOn: input.kind === 'daily' ? null : input.dueOn || null, untilOn: input.kind === 'daily' ? input.untilOn || null : null,
})

/**
 * Gives a task. To one person; or to several: "each" = everyone their own copy (they share a group), "team" = one task
 * done together (the first is the owner, the others team members, all see and work it).
 */
export async function createTask(tx: Tx, actor: Actor, raw: TaskInput & { assignedTo?: string; assignees?: string[]; mode?: 'each' | 'team' }) {
  const input = taskInput.parse(raw)
  const ids = [...new Set((raw.assignees?.length ? raw.assignees : raw.assignedTo ? [raw.assignedTo] : []).map(String))]
  if (!ids.length) throw new Error('Pick whom to give it to')
  if (ids.length > 200) throw new Error('At most 200 people at once')
  const people: Person[] = []
  for (const id of ids) people.push(await assertMayGive(tx, actor, id))
  const v = fields(input)
  if (raw.mode === 'team' && people.length > 1) {
    const [lead, ...rest] = people
    const [t] = await tx.insert(tasks).values({ ...v, branchId: lead.branchId!, assignedBy: actor.userId, assignedTo: lead.id, team: true }).returning()
    await tx.insert(taskMembers).values(rest.map((p) => ({ taskId: t.id, userId: p.id })))
    await audit(tx, actor, { action: 'create', entity: 'task', entityId: t.id, after: { title: t.title, team: people.map((p) => p.id), kind: v.kind } })
    return { id: t.id, ids: [t.id] }
  }
  const groupId = people.length > 1 ? (await tx.execute<{ id: string }>(sql`select gen_random_uuid() as id`)).rows[0].id : null
  const made: string[] = []
  for (const to of people) {
    const [t] = await tx.insert(tasks).values({ ...v, branchId: to.branchId!, assignedBy: actor.userId, assignedTo: to.id, groupId }).returning()
    made.push(t.id)
    await audit(tx, actor, { action: 'create', entity: 'task', entityId: t.id, after: { title: t.title, assignedTo: to.id, dueOn: t.dueOn, priority: t.priority, kind: v.kind, groupId } })
  }
  return { id: made[0], ids: made }
}

async function isMember(tx: Tx, taskId: string, userId: string) {
  return (await tx.select({ u: taskMembers.userId }).from(taskMembers).where(and(eq(taskMembers.taskId, taskId), eq(taskMembers.userId, userId)))).length > 0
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
  await tx.update(tasks).set({ ...fields(input), updatedAt: new Date() }).where(eq(tasks.id, id))
  await audit(tx, actor, { action: 'update', entity: 'task', entityId: id, before: { title: t.title, dueOn: t.dueOn, priority: t.priority }, after: input })
}

/**
 * Moves a task on. The receiver works it: open -> in progress -> done (and back while not cancelled). The giver (or a
 * manager who may give to anyone) may also cancel it and reopen it.
 */
export async function setTaskStatus(tx: Tx, actor: Actor, id: string, status: TaskStatus) {
  if (!STATUSES.includes(status)) throw new Error('Unknown status')
  const t = await loadTask(tx, id)
  const receiver = t.assignedTo === actor.userId || (await isMember(tx, id, actor.userId))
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
  const rows = await tx.select({ id: taskComments.id, userId: taskComments.userId, name: sql<string>`coalesce(app_task_name(${taskComments.userId}), '?')`, body: taskComments.body, createdAt: taskComments.createdAt })
    .from(taskComments).where(eq(taskComments.taskId, id)).orderBy(taskComments.createdAt)
  return rows.map((r) => ({ ...r, createdAt: iso(r.createdAt)! }))
}

/** Tasks given to me (or my team's), given by me, or (with "See every task") all of the branch; open ones first. */
export async function listTasks(tx: Tx, actor: Actor, view: TaskView, opts: { status?: 'active' | 'closed' | 'all'; limit?: number; from?: string; to?: string; of?: string } = {}): Promise<TaskRow[]> {
  if (view === 'all') assertCan(actor, 'read', 'task')
  // of: one person's tasks (given to them or their team), with "See every task" (a staff member's page)
  if (opts.of && (view !== 'all' || !UUID_RE.test(opts.of))) throw new Error('Pick a person')
  const who = opts.of ? sql`(t.assigned_to = ${opts.of} or exists (select 1 from task_members m where m.task_id = t.id and m.user_id = ${opts.of}))`
    : view === 'mine' ? sql`(t.assigned_to = ${actor.userId} or exists (select 1 from task_members m where m.task_id = t.id and m.user_id = ${actor.userId}))`
    : view === 'given' ? sql`t.assigned_by = ${actor.userId}`
    : actor.branchId ? sql`t.branch_id = ${actor.branchId}` : sql`true`
  const st = opts.status === 'closed' ? sql`t.status in ('done', 'cancelled')` : opts.status === 'all' ? sql`true` : sql`t.status in ('open', 'in_progress')`
  // given between (the report): the day the task was given, in India time
  const given = sql`${opts.from && DAY.test(opts.from) ? sql`and (t.created_at at time zone 'Asia/Kolkata')::date >= ${opts.from}::date` : sql``}
    ${opts.to && DAY.test(opts.to) ? sql`and (t.created_at at time zone 'Asia/Kolkata')::date <= ${opts.to}::date` : sql``}`
  const today = todayIST()
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 10)
  type Raw = { id: string; title: string; details: string | null; due_on: string | null; priority: TaskPriority; status: TaskStatus; assigned_by: string; by_name: string; assigned_to: string; to_name: string; branch_id: string
    created_at: string; updated_at: string; done_at: string | null; comments: number; kind: TaskKind; until_on: string | null; link: string | null; files: number; team: boolean
    members: { id: string; name: string }[] | null; help_at: string | null; help_note: string | null; help_name: string | null; done_days: string[] | null; start_day: string }
  const res = await tx.execute<Raw>(sql`
    select t.id, t.title, t.details, t.due_on::text as due_on, t.priority, t.status, t.assigned_by, app_task_name(t.assigned_by) as by_name, t.assigned_to, app_task_name(t.assigned_to) as to_name, t.branch_id,
      t.created_at, t.updated_at, t.done_at, (select count(*)::int from task_comments c where c.task_id = t.id) as comments,
      t.kind, t.until_on::text as until_on, t.link, (select count(*)::int from task_files f where f.task_id = t.id) as files, t.team,
      (select json_agg(json_build_object('id', m.user_id, 'name', app_task_name(m.user_id)) order by app_task_name(m.user_id)) from task_members m where m.task_id = t.id) as members,
      t.help_at, t.help_note, app_task_name(t.help_by) as help_name,
      (select array_agg(distinct d.day::text) from task_days d where d.task_id = t.id and d.day >= ${since}::date
        and (t.team or d.user_id = t.assigned_to)) as done_days,
      (t.created_at at time zone 'Asia/Kolkata')::date::text as start_day
    from tasks t
    where ${who} and ${st} ${given}
    order by case t.status when 'in_progress' then 0 when 'open' then 1 when 'done' then 2 else 3 end,
      case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, t.due_on nulls last, t.created_at desc
    limit ${Math.min(Math.max(opts.limit ?? 300, 1), 5000)}`)
  // a daily task's working days: the branch's weekly off and holidays are not due
  const offOf = new Map<string, { off: number[]; hol: Set<string> }>()
  for (const b of [...new Set(res.rows.filter((r) => r.kind === 'daily').map((r) => r.branch_id))]) {
    const rules = await branchRules(tx, b)
    offOf.set(b, { off: rules.weeklyOff, hol: new Set((await holidaysBetween(tx, b, since, today)).keys()) })
  }
  return res.rows.map((r) => {
    const live = r.status === 'open' || r.status === 'in_progress'
    let todayDone = false, missedDays = 0, overdue = !!r.due_on && r.due_on < today && live
    if (r.kind === 'daily') {
      const done = new Set(r.done_days ?? [])
      const o = offOf.get(r.branch_id) ?? { off: [0], hol: new Set<string>() }
      const working = (d: string) => !o.off.includes(new Date(`${d}T00:00:00Z`).getUTCDay()) && !o.hol.has(d)
      todayDone = done.has(today)
      const from = r.start_day > since ? r.start_day : since
      const last = r.until_on && r.until_on < today ? r.until_on : today
      for (let d = from; d < last; d = new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) if (working(d) && !done.has(d)) missedDays++
      // no update today (a working day, while the task runs): overdue
      overdue = live && (!r.until_on || r.until_on >= today) && working(today) && !todayDone
    }
    return {
      id: r.id, title: r.title, details: r.details, dueOn: r.due_on, priority: r.priority, status: r.status,
      assignedBy: r.assigned_by, assignedByName: r.by_name, assignedTo: r.assigned_to, assignedToName: r.to_name, branchId: r.branch_id,
      createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at)!, doneAt: iso(r.done_at), comments: Number(r.comments), overdue,
      kind: r.kind, untilOn: r.until_on, link: r.link, files: Number(r.files), team: r.team, members: r.members ?? [],
      helpAt: iso(r.help_at), helpNote: r.help_note, helpByName: r.help_name, todayDone, missedDays,
    }
  })
}

/**
 * The task report: tasks given in the period (all of the branch with "See every task", else those given to me or by
 * me), newest first, and the period's daily updates written on them.
 */
export async function taskReport(tx: Tx, actor: Actor, from: string, to: string): Promise<TaskRow[]> {
  if (can(actor, 'read', 'task')) return listTasks(tx, actor, 'all', { status: 'all', from, to, limit: 5000 })
  const seen = new Map<string, TaskRow>()
  for (const v of ['mine', 'given'] as const) for (const t of await listTasks(tx, actor, v, { status: 'all', from, to, limit: 5000 })) seen.set(t.id, t)
  return [...seen.values()]
}

export type TaskWork = { taskId: string; title: string; day: string; note: string }
/** One person's daily updates (what they wrote they did) between two days, on the tasks the viewer can see (RLS). */
export async function taskWorkOf(tx: Tx, userId: string, from: string, to: string): Promise<TaskWork[]> {
  if (!UUID_RE.test(userId) || !DAY.test(from) || !DAY.test(to)) throw new Error('Pick a person and a period')
  const res = await tx.execute<{ task_id: string; title: string; day: string; note: string }>(sql`
    select d.task_id, t.title, d.day::text as day, d.note from task_days d join tasks t on t.id = d.task_id
    where d.user_id = ${userId} and d.day between ${from}::date and ${to}::date
    order by d.day desc, t.title limit 1000`)
  return res.rows.map((r) => ({ taskId: r.task_id, title: r.title, day: r.day, note: r.note }))
}

// ---- a daily task's updates, files, "Need help" -------------------------------------------------------------------

/** Today's update of a daily task (the person, or anyone of the team): e.g. "added two pages". Written again = replaced. */
export async function addTaskDay(tx: Tx, actor: Actor, id: string, raw: string) {
  const note = String(raw ?? '').trim()
  if (!note) throw new Error('Write what you did today')
  if (note.length > 2000) throw new Error('At most 2000 letters')
  const t = await loadTask(tx, id)
  if (t.kind !== 'daily') throw new Error('This is not a daily task')
  if (t.assignedTo !== actor.userId && !(await isMember(tx, id, actor.userId))) throw new Error('Only the person given the task writes its daily update')
  if (t.status === 'done' || t.status === 'cancelled') throw new Error('This task is closed')
  const day = todayIST()
  await tx.insert(taskDays).values({ taskId: id, userId: actor.userId, day, note }).onConflictDoUpdate({ target: [taskDays.taskId, taskDays.userId, taskDays.day], set: { note, updatedAt: new Date() } })
  await tx.update(tasks).set({ updatedAt: new Date(), status: t.status === 'open' ? 'in_progress' : t.status }).where(eq(tasks.id, id))
}

/** The last 60 days' updates of a daily task. */
export async function listTaskDays(tx: Tx, id: string): Promise<TaskDay[]> {
  await loadTask(tx, id)
  const rows = await tx.select({ userId: taskDays.userId, name: sql<string>`coalesce(app_task_name(${taskDays.userId}), '?')`, day: taskDays.day, note: taskDays.note, updatedAt: taskDays.updatedAt })
    .from(taskDays).where(eq(taskDays.taskId, id)).orderBy(desc(taskDays.day)).limit(120)
  return rows.map((r) => ({ ...r, day: String(r.day), updatedAt: iso(r.updatedAt)! }))
}

export const MAX_TASK_FILE_BYTES = 5 * 1024 * 1024
export const TASK_FILE_MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg'] as const

/** What a file really is, from its first bytes: a PDF or picture (sniffMime), or a voice note / audio file (0159). */
export function sniffTaskFile(b: Buffer): string | null {
  const m = sniffMime(b)
  if (m) return m
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm' // the browser's recorder (Chrome, Android)
  if (b.length >= 4 && b.subarray(0, 4).toString('latin1') === 'OggS') return 'audio/ogg' // Firefox
  if (b.length >= 12 && b.subarray(4, 8).toString('latin1') === 'ftyp') return 'audio/mp4' // iPhone / Safari, .m4a
  if (b.length >= 3 && (b.subarray(0, 3).toString('latin1') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0))) return 'audio/mpeg' // .mp3
  return null
}

/** A file for a task (PDF, picture or voice note, 5 MB at most): by anyone who sees the task. */
export async function addTaskFile(tx: Tx, actor: Actor, p: { taskId: string; fileName: string; bytes: Buffer; voiceSecs?: number | null }) {
  if (!UUID_RE.test(p.taskId)) throw new Error('Task not found')
  const t = await loadTask(tx, p.taskId)
  if (p.bytes.length > MAX_TASK_FILE_BYTES) throw new Error('Files must be 5 MB or smaller')
  const mime = sniffTaskFile(p.bytes)
  if (!mime || !(TASK_FILE_MIMES as readonly string[]).includes(mime)) throw new Error('Attach a PDF, a picture (JPG, PNG, WebP) or a voice note')
  const secs = p.voiceSecs == null || !Number.isFinite(Number(p.voiceSecs)) ? null : Math.min(3600, Math.max(0, Math.round(Number(p.voiceSecs))))
  const n = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from task_files where task_id = ${t.id}`)).rows[0]?.n ?? 0
  if (n >= 20) throw new Error('At most 20 files on a task')
  const name = (p.fileName || 'file').replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 120)
  const [f] = await tx.insert(taskFiles).values({ taskId: t.id, userId: actor.userId, fileName: name, mime, sizeBytes: p.bytes.length, data: p.bytes, voiceSecs: mime.startsWith('audio/') ? secs : null }).returning({ id: taskFiles.id })
  await tx.update(tasks).set({ updatedAt: new Date() }).where(eq(tasks.id, t.id))
  await audit(tx, actor, { action: 'create', entity: 'task_file', entityId: f.id, after: { taskId: t.id, fileName: name, mime, sizeBytes: p.bytes.length } })
  return f
}
export async function listTaskFiles(tx: Tx, id: string): Promise<TaskFile[]> {
  await loadTask(tx, id)
  const rows = await tx.select({ id: taskFiles.id, fileName: taskFiles.fileName, mime: taskFiles.mime, sizeBytes: taskFiles.sizeBytes, createdAt: taskFiles.createdAt, voiceSecs: taskFiles.voiceSecs, by: sql<string>`coalesce(app_task_name(${taskFiles.userId}), '?')` })
    .from(taskFiles).where(eq(taskFiles.taskId, id)).orderBy(taskFiles.createdAt)
  return rows.map((r) => ({ ...r, createdAt: iso(r.createdAt)! }))
}
/** One file's bytes (RLS: only someone who sees the task). */
export async function getTaskFile(tx: Tx, id: string) {
  if (!UUID_RE.test(id)) return null
  const [f] = await tx.select().from(taskFiles).where(eq(taskFiles.id, id))
  return f ?? null
}

/** "Need help": the person (or a team member) asks the giver, with what they need; the giver marks it helped (clear). */
export async function askTaskHelp(tx: Tx, actor: Actor, id: string, raw: string | null) {
  const t = await loadTask(tx, id)
  if (raw === null) {
    if (!mayManage(actor, t) && t.helpBy !== actor.userId) throw new Error('Only the person who gave the task marks it helped')
    await tx.update(tasks).set({ helpAt: null, helpNote: null, helpBy: null, updatedAt: new Date() }).where(eq(tasks.id, id))
    await tx.insert(taskComments).values({ taskId: id, userId: actor.userId, body: 'Help given (marked helped).' })
    return
  }
  const note = String(raw ?? '').trim()
  if (note.length < 3) throw new Error('Write what help you need')
  if (note.length > 1000) throw new Error('At most 1000 letters')
  if (t.assignedTo !== actor.userId && !(await isMember(tx, id, actor.userId))) throw new Error('Only the person given the task asks for help')
  await tx.update(tasks).set({ helpAt: new Date(), helpNote: note, helpBy: actor.userId, updatedAt: new Date() }).where(eq(tasks.id, id))
  await tx.insert(taskComments).values({ taskId: id, userId: actor.userId, body: `Asked for help: ${note}` })
  await audit(tx, actor, { action: 'help', entity: 'task', entityId: id, after: { note } })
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
