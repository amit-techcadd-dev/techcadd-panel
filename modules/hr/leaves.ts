// Leaves: applying (oneself, or HR for someone of the branch), cancelling one's own while it waits, approving /
// turning down (staff:approve, never one's own), the list, and each employee's paid-leave balance for a calendar year.
// The days a leave counts are working days only: the branch's weekly off days and holidays are not counted.
import { and, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { hrEmployees, hrLeaves, users } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { allowanceOf, branchRules, holidaysBetween } from './core'
import { leaveDays } from './days'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const isDay = (v: string) => ISO.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v

export const leaveInput = z.object({
  userId: z.string().uuid().optional().nullable(), // someone else (HR); none = oneself
  fromDay: z.string().refine(isDay, 'Pick the first day of the leave'),
  toDay: z.string().refine(isDay, 'Pick the last day of the leave'),
  halfDay: z.boolean().optional().default(false),
  kind: z.enum(['paid', 'unpaid']),
  reason: z.string().trim().min(3, 'Write the reason (at least 3 letters)').max(1000),
})
export type LeaveInput = z.input<typeof leaveInput>

export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'
export type LeaveRow = {
  id: string; userId: string; name: string; empCode: string | null; fromDay: string; toDay: string; halfDay: boolean; kind: 'paid' | 'unpaid'; days: number
  reason: string; status: LeaveStatus; appliedAt: string; appliedBy: string | null; appliedBySelf: boolean
  decidedBy: string | null; decidedAt: string | null; decisionNote: string | null
}
export type Balance = { userId: string; name: string; empCode: string; allowance: number; used: number; pending: number; left: number }

const n1 = (v: number) => Math.round(v * 10) / 10
/** Paid-leave days approved and waiting per person in a calendar year. */
export async function paidUsed(tx: Tx, userIds: string[], year: number): Promise<Map<string, { used: number; pending: number }>> {
  const out = new Map<string, { used: number; pending: number }>()
  if (!userIds.length) return out
  const rows = await tx.select({ userId: hrLeaves.userId, status: hrLeaves.status, days: sql<number>`sum(${hrLeaves.days})::float` }).from(hrLeaves)
    .where(and(eq(hrLeaves.kind, 'paid'), inArray(hrLeaves.status, ['approved', 'pending']), inArray(hrLeaves.userId, userIds), sql`extract(year FROM ${hrLeaves.fromDay}) = ${year}`))
    .groupBy(hrLeaves.userId, hrLeaves.status)
  for (const r of rows) {
    const v = out.get(r.userId) ?? { used: 0, pending: 0 }
    if (r.status === 'approved') v.used += Number(r.days); else v.pending += Number(r.days)
    out.set(r.userId, v)
  }
  return out
}

/** May see and decide the branch's leaves (not only one's own). */
export const seesAll = (actor: Actor) => can(actor, 'read', 'staff') || can(actor, 'approve', 'staff')

/** The HR profile a leave is for: must exist, be switched on, and (RLS) be visible to the one asking. */
async function profileOf(tx: Tx, userId: string) {
  const [e] = await tx.select({ userId: hrEmployees.userId, branchId: hrEmployees.branchId, isActive: hrEmployees.isActive, paidLeavesYear: hrEmployees.paidLeavesYear, name: users.name })
    .from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId)).where(eq(hrEmployees.userId, userId))
  return e
}

/** Remaining paid leave of one person in a year (allowance - approved - pending), optionally leaving one leave out. */
async function paidLeft(tx: Tx, emp: { userId: string; branchId: string; paidLeavesYear: number | null }, year: number, skipLeaveId?: string) {
  const rules = await branchRules(tx, emp.branchId)
  const allowance = Number(allowanceOf(emp, rules))
  const u = (await paidUsed(tx, [emp.userId], year)).get(emp.userId) ?? { used: 0, pending: 0 }
  let taken = u.used + u.pending
  if (skipLeaveId) {
    const [l] = await tx.select({ days: hrLeaves.days, kind: hrLeaves.kind, status: hrLeaves.status }).from(hrLeaves).where(eq(hrLeaves.id, skipLeaveId))
    if (l && l.kind === 'paid' && (l.status === 'pending' || l.status === 'approved')) taken -= Number(l.days)
  }
  return { allowance, left: n1(allowance - taken) }
}

export async function applyLeave(tx: Tx, actor: Actor, raw: LeaveInput) {
  const input = leaveInput.parse(raw)
  const userId = input.userId || actor.userId
  const forSelf = userId === actor.userId
  if (!forSelf) assertCan(actor, 'approve', 'staff')
  const emp = await profileOf(tx, userId)
  if (!emp) throw new Error(forSelf ? 'You have no HR profile yet: ask HR to add you as an employee' : 'This person has no HR profile')
  if (!emp.isActive) throw new Error(forSelf ? 'Your HR profile is switched off: ask HR' : `${emp.name}’s HR profile is switched off`)
  if (!forSelf && actor.role !== 'super_admin' && emp.branchId !== actor.branchId) throw new Error('This person belongs to another branch')

  const { fromDay, toDay, kind, reason } = input
  const halfDay = !!input.halfDay
  if (toDay < fromDay) throw new Error('The last day cannot be before the first day')
  if (halfDay && fromDay !== toDay) throw new Error('A half-day leave is for one day only')
  if (fromDay.slice(0, 4) !== toDay.slice(0, 4)) throw new Error('A leave cannot run past 31 December: apply it as two leaves, one in each year')
  const span = (new Date(`${toDay}T00:00:00Z`).getTime() - new Date(`${fromDay}T00:00:00Z`).getTime()) / 86_400_000 + 1
  if (span > 92) throw new Error('A leave can be at most 3 months long: apply it in parts')

  const rules = await branchRules(tx, emp.branchId)
  const hol = await holidaysBetween(tx, emp.branchId, fromDay, toDay)
  const days = leaveDays(fromDay, toDay, halfDay, rules.weeklyOff, new Set(hol.keys()))
  if (!days) throw new Error('These days are all weekly off or holidays: no leave is needed')

  const [clash] = await tx.select({ fromDay: hrLeaves.fromDay, toDay: hrLeaves.toDay, status: hrLeaves.status }).from(hrLeaves)
    .where(sql`${hrLeaves.userId} = ${userId} AND ${hrLeaves.status} IN ('pending', 'approved') AND ${hrLeaves.fromDay} <= ${toDay} AND ${hrLeaves.toDay} >= ${fromDay}`).limit(1)
  if (clash) throw new Error(`${forSelf ? 'You already have' : `${emp.name} already has`} a ${clash.status === 'pending' ? 'waiting' : 'approved'} leave on these days (${clash.fromDay}${clash.toDay !== clash.fromDay ? ` to ${clash.toDay}` : ''})`)

  if (kind === 'paid') {
    const b = await paidLeft(tx, emp, Number(fromDay.slice(0, 4)))
    if (days > b.left) throw new Error(`Only ${Math.max(0, b.left)} paid leave${b.left === 1 ? '' : 's'} left in ${fromDay.slice(0, 4)} (of ${b.allowance}); this leave needs ${days}. Apply it as unpaid, or split it.`)
  }

  const [row] = await tx.insert(hrLeaves).values({ userId, branchId: emp.branchId, fromDay, toDay, halfDay, kind, days, reason, appliedBy: actor.userId }).returning({ id: hrLeaves.id })
  await audit(tx, actor, { action: 'create', entity: 'hr_leave', entityId: row.id, after: { userId, fromDay, toDay, halfDay, kind, days } })
  return { id: row.id, days }
}

async function loadLeave(tx: Tx, id: string) {
  const [l] = await tx.select().from(hrLeaves).where(eq(hrLeaves.id, id))
  if (!l) throw new Error('Leave not found')
  return l
}

/** One's own leave, while it still waits. */
export async function cancelLeave(tx: Tx, actor: Actor, id: string) {
  const l = await loadLeave(tx, id)
  if (l.userId !== actor.userId) throw new Error('Only the person on leave can cancel it (HR turns it down instead)')
  if (l.status !== 'pending') throw new Error(`This leave is already ${l.status}; ask HR to change it`)
  await tx.update(hrLeaves).set({ status: 'cancelled', decidedAt: new Date() }).where(eq(hrLeaves.id, id))
  await audit(tx, actor, { action: 'cancel', entity: 'hr_leave', entityId: id, before: { status: l.status }, after: { status: 'cancelled' } })
}

/** Approve or turn down a waiting leave. A reason is needed to turn one down. */
export async function decideLeave(tx: Tx, actor: Actor, id: string, approve: boolean, note?: string | null) {
  assertCan(actor, 'approve', 'staff')
  const l = await loadLeave(tx, id)
  if (l.userId === actor.userId) throw new Error('Nobody approves their own leave: someone else in HR or head office decides it')
  if (l.status !== 'pending') throw new Error(`This leave is already ${l.status}`)
  const why = (note ?? '').trim()
  if (!approve && why.length < 3) throw new Error('Write why the leave is turned down')
  if (approve && l.kind === 'paid') {
    const [emp] = await tx.select({ userId: hrEmployees.userId, branchId: hrEmployees.branchId, paidLeavesYear: hrEmployees.paidLeavesYear }).from(hrEmployees).where(eq(hrEmployees.userId, l.userId))
    if (emp) {
      // the allowance may have changed since it was applied: approved + this one must still fit
      const b = await paidLeft(tx, emp, Number(String(l.fromDay).slice(0, 4)), l.id)
      if (Number(l.days) > b.left) throw new Error(`Not enough paid leave left (${Math.max(0, b.left)} of ${b.allowance}): turn it down, or ask them to apply it as unpaid`)
    }
  }
  const status = approve ? 'approved' : 'rejected'
  await tx.update(hrLeaves).set({ status, decidedBy: actor.userId, decidedAt: new Date(), decisionNote: why || null }).where(eq(hrLeaves.id, id))
  await audit(tx, actor, { action: approve ? 'approve' : 'reject', entity: 'hr_leave', entityId: id, before: { status: l.status }, after: { status, note: why || null } })
}

/** Leaves: the branch's for HR (head office: every branch, or the one it acts in), otherwise one's own. */
export async function listLeaves(tx: Tx, actor: Actor, f: { status?: LeaveStatus | '' ; userId?: string; year?: number } = {}): Promise<LeaveRow[]> {
  const all = seesAll(actor)
  const conds = [sql`true`]
  if (!all) conds.push(sql`l.user_id = ${actor.userId}`)
  else if (actor.role !== 'super_admin' || actor.branchId) conds.push(sql`l.branch_id = ${actor.branchId}`)
  if (f.status) conds.push(sql`l.status = ${f.status}`)
  if (f.userId) conds.push(sql`l.user_id = ${f.userId}`)
  if (f.year) conds.push(sql`extract(year FROM l.from_day) = ${f.year}`)
  const res = await tx.execute<{
    id: string; user_id: string; name: string; emp_code: string | null; from_day: string; to_day: string; half_day: boolean; kind: 'paid' | 'unpaid'; days: string
    reason: string; status: LeaveStatus; applied_at: string; applied_by_name: string | null; applied_by: string | null; decided_by_name: string | null; decided_at: string | null; decision_note: string | null
  }>(sql`
    select l.id, l.user_id, u.name, e.emp_code, l.from_day::text, l.to_day::text, l.half_day, l.kind, l.days::text, l.reason, l.status,
      to_json(l.applied_at) #>> '{}' as applied_at, l.applied_by, ab.name as applied_by_name, db.name as decided_by_name, to_json(l.decided_at) #>> '{}' as decided_at, l.decision_note
    from hr_leaves l join users u on u.id = l.user_id left join hr_employees e on e.user_id = l.user_id
      left join users ab on ab.id = l.applied_by left join users db on db.id = l.decided_by
    where ${sql.join(conds, sql` AND `)}
    order by (l.status = 'pending') desc, l.from_day desc, l.applied_at desc
    limit 500`)
  return res.rows.map((r) => ({
    id: r.id, userId: r.user_id, name: r.name, empCode: r.emp_code, fromDay: r.from_day, toDay: r.to_day, halfDay: r.half_day, kind: r.kind, days: Number(r.days),
    reason: r.reason, status: r.status, appliedAt: new Date(r.applied_at).toISOString(), appliedBy: r.applied_by_name, appliedBySelf: r.applied_by === r.user_id,
    decidedBy: r.decided_by_name, decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null, decisionNote: r.decision_note,
  }))
}

/** Paid-leave balance of a calendar year: the branch's switched-on employees for HR, otherwise oneself. */
export async function leaveBalances(tx: Tx, actor: Actor, year: number = Number(todayIST().slice(0, 4))): Promise<Balance[]> {
  const all = seesAll(actor)
  const conds = [sql`e.is_active`, sql`u.deleted_at IS NULL`]
  if (!all) conds.push(sql`e.user_id = ${actor.userId}`)
  else if (actor.role !== 'super_admin' || actor.branchId) conds.push(sql`e.branch_id = ${actor.branchId}`)
  const emps = (await tx.execute<{ user_id: string; name: string; emp_code: string; branch_id: string; paid_leaves_year: string | null }>(sql`
    select e.user_id, u.name, e.emp_code, e.branch_id, e.paid_leaves_year::text from hr_employees e join users u on u.id = e.user_id
    where ${sql.join(conds, sql` AND `)} order by u.name`)).rows
  const used = await paidUsed(tx, emps.map((e) => e.user_id), year)
  const rules = new Map<string, Awaited<ReturnType<typeof branchRules>>>()
  const out: Balance[] = []
  for (const e of emps) {
    if (!rules.has(e.branch_id)) rules.set(e.branch_id, await branchRules(tx, e.branch_id))
    const allowance = Number(allowanceOf({ paidLeavesYear: e.paid_leaves_year === null ? null : Number(e.paid_leaves_year) }, rules.get(e.branch_id)!))
    const u = used.get(e.user_id) ?? { used: 0, pending: 0 }
    out.push({ userId: e.user_id, name: e.name, empCode: e.emp_code, allowance, used: n1(u.used), pending: n1(u.pending), left: n1(allowance - u.used - u.pending) })
  }
  return out
}

/** The employees HR may apply a leave for (the branch's switched-on ones). */
export async function leaveEmployees(tx: Tx, actor: Actor): Promise<{ userId: string; name: string; empCode: string }[]> {
  if (!can(actor, 'approve', 'staff')) return []
  const rows = await tx.select({ userId: hrEmployees.userId, name: users.name, empCode: hrEmployees.empCode }).from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId))
    .where(and(eq(hrEmployees.isActive, true), sql`${users.deletedAt} IS NULL`, actor.role === 'super_admin' && !actor.branchId ? sql`true` : eq(hrEmployees.branchId, actor.branchId!)))
    .orderBy(users.name)
  return rows
}
