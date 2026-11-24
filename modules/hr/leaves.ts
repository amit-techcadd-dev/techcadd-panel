// Leaves: applying (oneself, or HR for someone of the branch), cancelling one's own while it waits, approving /
// turning down (staff:approve, never one's own), the list, and each employee's balance per leave type for a calendar
// year. The days a leave counts are working days only: the branch's weekly off days and holidays are not counted.
// Leave types (migration 0135): Casual, Sick, Earned (carried forward), Unpaid… every branch's plus a branch's own.
// Casual Leave's days a year are the employee's own number, else the branch's "paid leaves a year" (as before types).
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { hrEmployees, hrLeaveRecommendations, hrLeaves, hrLeaveTypes, roles, users } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { branchRules, holidaysBetween, type HrRules } from './core'
import { daysBetween, leaveDays } from './days'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f-]{36}$/i
const isDay = (v: string) => ISO.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v

export const leaveInput = z.object({
  userId: z.string().uuid().optional().nullable(), // someone else (HR); none = oneself
  fromDay: z.string().refine(isDay, 'Pick the first day of the leave'),
  toDay: z.string().refine(isDay, 'Pick the last day of the leave'),
  halfDay: z.boolean().optional().default(false),
  leaveTypeId: z.string().uuid().optional().nullable(),
  /** before leave types: paid = Casual Leave, unpaid = Unpaid Leave */
  kind: z.enum(['paid', 'unpaid']).optional(),
  reason: z.string().trim().min(3, 'Write the reason (at least 3 letters)').max(1000),
})
export type LeaveInput = z.input<typeof leaveInput>

export type LeaveType = { id: string; branchId: string | null; key: string; name: string; paid: boolean; daysAYear: number | null; carryForward: boolean; carryMax: number | null; sortOrder: number; isActive: boolean }
export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'
export type LeaveRow = {
  id: string; userId: string; name: string; empCode: string | null; fromDay: string; toDay: string; halfDay: boolean; kind: 'paid' | 'unpaid'; days: number
  typeId: string; typeName: string
  reason: string; status: LeaveStatus; appliedAt: string; appliedBy: string | null; appliedBySelf: boolean
  decidedBy: string | null; decidedAt: string | null; decisionNote: string | null
  /** the leave chain (only for those who see the branch's leaves; never for the one on leave): each role's word */
  chain: ChainStep[]
  /** under head office: head office alone decides */
  headOffice: boolean
}
export type ChainStep = { role: string; roleName: string; decision: 'allow' | 'deny' | null; by: string | null; note: string | null; at: string | null }
/** One leave type's balance: allowance null = no limit (e.g. Unpaid Leave). carried = brought from last year. */
export type TypeBalance = { typeId: string; key: string; name: string; paid: boolean; allowance: number | null; carried: number; used: number; pending: number; left: number | null }
/** allowance / used / pending / left: Casual Leave's (the paid leave everyone had before types). types: every type. */
export type Balance = { userId: string; name: string; empCode: string; allowance: number; used: number; pending: number; left: number; types: TypeBalance[] }

const n1 = (v: number) => Math.round(v * 10) / 10
const typeOf = (r: typeof hrLeaveTypes.$inferSelect): LeaveType => ({
  id: r.id, branchId: r.branchId, key: r.key, name: r.name, paid: r.paid, daysAYear: r.daysAYear === null ? null : Number(r.daysAYear),
  carryForward: r.carryForward, carryMax: r.carryMax === null ? null : Number(r.carryMax), sortOrder: r.sortOrder, isActive: r.isActive,
})

/** The leave types of a branch: every branch's and its own (a branch's own key replaces every branch's one). */
export async function typesFor(tx: Tx, branchId: string | null, opts: { all?: boolean } = {}): Promise<LeaveType[]> {
  const rows = await tx.select().from(hrLeaveTypes)
    .where(and(branchId ? sql`(${hrLeaveTypes.branchId} IS NULL OR ${hrLeaveTypes.branchId} = ${branchId})` : sql`${hrLeaveTypes.branchId} IS NULL`, opts.all ? undefined : eq(hrLeaveTypes.isActive, true)))
    .orderBy(asc(hrLeaveTypes.sortOrder), asc(hrLeaveTypes.name))
  const byKey = new Map<string, LeaveType>()
  for (const r of rows.map(typeOf)) { const had = byKey.get(r.key); if (!had || (had.branchId === null && r.branchId)) byKey.set(r.key, r) }
  return [...byKey.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
}

/** The leave types the actor works with (their branch's; head office: the branch it acts in, else every branch's). */
export async function listLeaveTypes(tx: Tx, actor: Actor, opts: { all?: boolean } = {}) {
  return typesFor(tx, actor.branchId, opts)
}

const typeInput = z.object({
  id: z.string().uuid().optional().nullable(),
  name: z.string().trim().min(2, 'Name the leave type').max(60),
  paid: z.boolean(),
  daysAYear: z.union([z.number(), z.string(), z.null()]).optional().transform((v) => (v === '' || v === null || v === undefined ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 365 && Math.round(v * 2) === v * 2), 'Days a year: 0 to 365 (halves allowed), or empty for no limit'),
  carryForward: z.boolean().optional().default(false),
  carryMax: z.union([z.number(), z.string(), z.null()]).optional().transform((v) => (v === '' || v === null || v === undefined ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 365), 'Carry forward at most: 0 to 365'),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.number().int().min(0).max(99).optional().default(5),
  everyBranch: z.boolean().optional().default(false),
})
export type LeaveTypeInput = z.input<typeof typeInput>

/** Adds or changes a leave type (staff:leave). A branch keeps its own; head office every branch's (or a branch's). */
export async function saveLeaveType(tx: Tx, actor: Actor, raw: LeaveTypeInput) {
  assertCan(actor, 'leave', 'staff')
  const t = typeInput.parse(raw)
  if (!t.paid && t.carryForward) throw new Error('Only a paid leave can be carried forward')
  const v = { name: t.name, paid: t.paid, daysAYear: t.paid ? t.daysAYear : null, carryForward: t.carryForward, carryMax: t.carryForward ? t.carryMax : null, isActive: t.isActive, sortOrder: t.sortOrder, updatedBy: actor.userId, updatedAt: new Date() }
  if (t.id) {
    const [cur] = await tx.select().from(hrLeaveTypes).where(eq(hrLeaveTypes.id, t.id))
    if (!cur) throw new Error('Leave type not found')
    if (cur.branchId === null && actor.role !== 'super_admin') throw new Error('Every branch’s leave types are changed by head office')
    if (cur.paid !== t.paid && (await tx.select({ n: sql<number>`count(*)::int` }).from(hrLeaves).where(eq(hrLeaves.leaveTypeId, cur.id)))[0].n > 0) throw new Error('This type already has leaves: it cannot change between paid and unpaid')
    const [u] = await tx.update(hrLeaveTypes).set(v).where(eq(hrLeaveTypes.id, t.id)).returning()
    if (!u) throw new Error('You cannot change this leave type')
    await audit(tx, actor, { action: 'update', entity: 'hr_leave_type', entityId: t.id, before: typeOf(cur), after: v })
    return typeOf(u)
  }
  const branchId = actor.role === 'super_admin' ? (t.everyBranch ? null : actor.branchId) : actor.branchId
  if (actor.role !== 'super_admin' && !branchId) throw new Error('No branch')
  const key = t.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 't$1').slice(0, 30) || 'leave'
  const clash = (await typesFor(tx, branchId, { all: true })).find((x) => x.key === key || x.name.toLowerCase() === t.name.toLowerCase())
  if (clash) throw new Error(`There is already a leave type “${clash.name}”`)
  const [row] = await tx.insert(hrLeaveTypes).values({ branchId, key: /^[a-z]/.test(key) && key.length >= 2 ? key : `t_${key}`.slice(0, 30), ...v }).returning()
  await audit(tx, actor, { action: 'create', entity: 'hr_leave_type', entityId: row.id, after: { ...v, branchId } })
  return typeOf(row)
}

/** Days used (approved) and waiting per person per type in a calendar year. key = `${userId}|${typeId}` */
async function usage(tx: Tx, userIds: string[], year: number) {
  const out = new Map<string, { used: number; pending: number }>()
  if (!userIds.length) return out
  const rows = await tx.select({ userId: hrLeaves.userId, typeId: hrLeaves.leaveTypeId, status: hrLeaves.status, days: sql<number>`sum(${hrLeaves.days})::float` }).from(hrLeaves)
    .where(and(inArray(hrLeaves.status, ['approved', 'pending']), inArray(hrLeaves.userId, userIds), sql`extract(year FROM ${hrLeaves.fromDay}) = ${year}`))
    .groupBy(hrLeaves.userId, hrLeaves.leaveTypeId, hrLeaves.status)
  for (const r of rows) {
    const k = `${r.userId}|${r.typeId}`
    const v = out.get(k) ?? { used: 0, pending: 0 }
    if (r.status === 'approved') v.used += Number(r.days); else v.pending += Number(r.days)
    out.set(k, v)
  }
  return out
}

/** Paid-leave days (every paid type) approved and waiting per person in a calendar year. */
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

/** The yearly days of a type for one employee (no carry): Casual = their own number, else the branch's; others: the type's. */
const yearly = (t: LeaveType, emp: { paidLeavesYear: number | null }, rules: HrRules) => (t.key === 'casual' ? Number(emp.paidLeavesYear ?? rules.paidLeavesYear) : t.daysAYear)

/** Every type's balance for the employees of one branch in a year (carry forward from last year's unused, up to the max). */
async function balancesOf(tx: Tx, emps: { userId: string; branchId: string; paidLeavesYear: number | null }[], year: number) {
  const out = new Map<string, TypeBalance[]>()
  if (!emps.length) return out
  const ids = emps.map((e) => e.userId)
  const [now, before] = [await usage(tx, ids, year), await usage(tx, ids, year - 1)]
  // a carry forward needs a last year: only employees whose HR profile existed before this year started carry anything
  const since = new Map((await tx.select({ userId: hrEmployees.userId, createdAt: hrEmployees.createdAt }).from(hrEmployees).where(inArray(hrEmployees.userId, ids)))
    .map((r) => [r.userId, r.createdAt]))
  const yearStart = new Date(`${year}-01-01T00:00:00+05:30`)
  const rulesBy = new Map<string, HrRules>(), typesBy = new Map<string, LeaveType[]>()
  for (const e of emps) {
    if (!rulesBy.has(e.branchId)) { rulesBy.set(e.branchId, await branchRules(tx, e.branchId)); typesBy.set(e.branchId, await typesFor(tx, e.branchId)) }
    const rules = rulesBy.get(e.branchId)!
    out.set(e.userId, typesBy.get(e.branchId)!.map((t) => {
      const base = yearly(t, e, rules)
      const u = now.get(`${e.userId}|${t.id}`) ?? { used: 0, pending: 0 }
      let carried = 0
      const hadLastYear = (since.get(e.userId) ?? new Date()) < yearStart
      if (t.carryForward && base !== null && hadLastYear) {
        const p = before.get(`${e.userId}|${t.id}`) ?? { used: 0, pending: 0 }
        carried = Math.max(0, Math.min(t.carryMax ?? base, base - p.used))
      }
      const allowance = base === null ? null : n1(base + carried)
      return { typeId: t.id, key: t.key, name: t.name, paid: t.paid, allowance, carried: n1(carried), used: n1(u.used), pending: n1(u.pending), left: allowance === null ? null : n1(allowance - u.used - u.pending) }
    }))
  }
  return out
}

/** May see and decide the branch's leaves (not only one's own). */
export const seesAll = (actor: Actor) => can(actor, 'read', 'staff') || can(actor, 'approve', 'staff')

/** The HR profile a leave is for: must exist, be switched on, and (RLS) be visible to the one asking. */
async function profileOf(tx: Tx, userId: string) {
  const [e] = await tx.select({ userId: hrEmployees.userId, branchId: hrEmployees.branchId, isActive: hrEmployees.isActive, paidLeavesYear: hrEmployees.paidLeavesYear, name: users.name })
    .from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId)).where(eq(hrEmployees.userId, userId))
  return e ? { ...e, paidLeavesYear: e.paidLeavesYear === null ? null : Number(e.paidLeavesYear) } : e
}

/** What is left of one type for one person in a year, optionally leaving one leave out (re-checked on approval). */
async function typeLeft(tx: Tx, emp: { userId: string; branchId: string; paidLeavesYear: number | null }, typeId: string, year: number, skip?: { id: string; days: number } | null) {
  const b = (await balancesOf(tx, [emp], year)).get(emp.userId)?.find((t) => t.typeId === typeId)
  if (!b || b.left === null) return null
  return { allowance: b.allowance!, name: b.name, left: n1(b.left + (skip ? skip.days : 0)) }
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

  const types = await typesFor(tx, emp.branchId)
  const type = input.leaveTypeId ? types.find((t) => t.id === input.leaveTypeId) : types.find((t) => t.key === (input.kind === 'unpaid' ? 'unpaid' : 'casual'))
  if (!type) throw new Error('Pick the kind of leave')
  const { fromDay, toDay, reason } = input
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

  const b = await typeLeft(tx, emp, type.id, Number(fromDay.slice(0, 4)))
  if (b && days > b.left) throw new Error(`Only ${Math.max(0, b.left)} day${b.left === 1 ? '' : 's'} of ${type.name} left in ${fromDay.slice(0, 4)} (of ${b.allowance}); this leave needs ${days}. Apply it as unpaid (Unpaid Leave), pick another kind, or split it.`)

  const kind = type.paid ? 'paid' : 'unpaid'
  // the leave chain: the roles whose word it needs, as the branch has them today (a role with nobody else is left out)
  const chain = (await tx.execute<{ r: string[] }>(sql`select hr_recommend_roles(${emp.branchId}::uuid, ${userId}::uuid) as r`)).rows[0]?.r ?? []
  const [row] = await tx.insert(hrLeaves).values({ userId, branchId: emp.branchId, fromDay, toDay, halfDay, kind, leaveTypeId: type.id, days, reason, appliedBy: actor.userId, recommendRoles: chain }).returning({ id: hrLeaves.id })
  await audit(tx, actor, { action: 'create', entity: 'hr_leave', entityId: row.id, after: { userId, fromDay, toDay, halfDay, type: type.name, kind, days, chain } })
  return { id: row.id, days }
}

async function loadLeave(tx: Tx, id: string) {
  if (!UUID.test(id)) throw new Error('Leave not found')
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
  const head = (await tx.execute<{ h: boolean }>(sql`select hr_is_head(${l.userId}::uuid) as h`)).rows[0]?.h
  if (head && actor.role !== 'super_admin') throw new Error('This employee is under head office: head office decides their leaves')
  if (approve && actor.role !== 'super_admin' && l.recommendRoles.length) {
    // HR approves once everyone in the chain has allowed (head office may decide regardless)
    const words = await tx.select({ role: hrLeaveRecommendations.roleKey, decision: hrLeaveRecommendations.decision }).from(hrLeaveRecommendations).where(eq(hrLeaveRecommendations.leaveId, l.id))
    const names = await roleNames(tx)
    const no = l.recommendRoles.find((r) => words.find((w) => w.role === r)?.decision === 'deny')
    if (no) throw new Error(`${names.get(no) ?? no} has not allowed this leave: turn it down, or ask them to change their word`)
    const waiting = l.recommendRoles.filter((r) => !words.some((w) => w.role === r && w.decision === 'allow'))
    if (waiting.length) throw new Error(`Waiting for ${waiting.map((r) => names.get(r) ?? r).join(' and ')} to allow it first`)
  }
  if (approve) {
    const emp = await profileOf(tx, l.userId)
    if (emp) {
      // the allowance may have changed since it was applied: approved + this one must still fit
      const b = await typeLeft(tx, emp, l.leaveTypeId, Number(String(l.fromDay).slice(0, 4)), { id: l.id, days: Number(l.days) })
      if (b && Number(l.days) > b.left) throw new Error(`Not enough ${b.name} left (${Math.max(0, b.left)} of ${b.allowance}): turn it down, or ask them to apply another kind`)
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
    type_id: string; type_name: string
    reason: string; status: LeaveStatus; applied_at: string; applied_by_name: string | null; applied_by: string | null; decided_by_name: string | null; decided_at: string | null; decision_note: string | null
    head_office: boolean | null; recommend_roles: string[]
  }>(sql`
    select l.id, l.user_id, u.name, e.emp_code, l.from_day::text, l.to_day::text, l.half_day, l.kind, l.days::text, l.reason, l.status,
      t.id as type_id, t.name as type_name,
      to_json(l.applied_at) #>> '{}' as applied_at, l.applied_by, ab.name as applied_by_name, db.name as decided_by_name, to_json(l.decided_at) #>> '{}' as decided_at, l.decision_note, e.head_office, l.recommend_roles
    from hr_leaves l join users u on u.id = l.user_id left join hr_employees e on e.user_id = l.user_id join hr_leave_types t on t.id = l.leave_type_id
      left join users ab on ab.id = l.applied_by left join users db on db.id = l.decided_by
    where ${sql.join(conds, sql` AND `)}
    order by (l.status = 'pending') desc, l.from_day desc, l.applied_at desc
    limit 500`)
  const rows: LeaveRow[] = res.rows.map((r) => ({
    id: r.id, userId: r.user_id, name: r.name, empCode: r.emp_code, fromDay: r.from_day, toDay: r.to_day, halfDay: r.half_day, kind: r.kind, days: Number(r.days),
    typeId: r.type_id, typeName: r.type_name,
    reason: r.reason, status: r.status, appliedAt: new Date(r.applied_at).toISOString(), appliedBy: r.applied_by_name, appliedBySelf: r.applied_by === r.user_id,
    decidedBy: r.decided_by_name, decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null, decisionNote: r.decision_note,
    chain: [] as ChainStep[], headOffice: !!r.head_office,
  }))
  // the chain's words: only for those who see the branch's leaves, never on one's own (RLS hides those rows too)
  if (all && rows.length) {
    const names = await roleNames(tx)
    const roleOf = new Map(res.rows.map((r) => [r.id, r.recommend_roles ?? []]))
    const words = await tx.execute<{ leave_id: string; role_key: string; decision: 'allow' | 'deny'; note: string | null; decided_at: string; by_name: string }>(sql`
      select r.leave_id, r.role_key, r.decision, r.note, to_json(r.decided_at) #>> '{}' as decided_at, u.name as by_name
      from hr_leave_recommendations r join users u on u.id = r.user_id where r.leave_id in (${sql.join(rows.map((x) => sql`${x.id}::uuid`), sql`, `)})`)
    for (const x of rows) {
      if (x.userId === actor.userId) continue
      x.chain = (roleOf.get(x.id) ?? []).map((role) => {
        const w = words.rows.find((y) => y.leave_id === x.id && y.role_key === role)
        return { role, roleName: names.get(role) ?? role, decision: w?.decision ?? null, by: w?.by_name ?? null, note: w?.note ?? null, at: w ? new Date(w.decided_at).toISOString() : null }
      })
    }
  }
  return rows
}

async function roleNames(tx: Tx) {
  return new Map((await tx.select({ key: roles.key, name: roles.name }).from(roles)).map((r) => [r.key, r.name]))
}

export type ToRecommend = { leaveId: string; userId: string; name: string; empCode: string | null; designation: string | null; fromDay: string; toDay: string; halfDay: boolean
  days: number; typeName: string; reason: string; appliedAt: string; role: string; roleName: string; myDecision: 'allow' | 'deny' | null; myNote: string | null }

/** The leaves of one's branch waiting for one's word (as Counselor, Academic Manager... - the roles in the chain). */
export async function leavesToRecommend(tx: Tx): Promise<ToRecommend[]> {
  const res = await tx.execute<{ leave_id: string; user_id: string; name: string; emp_code: string | null; designation: string | null; from_day: string; to_day: string; half_day: boolean
    days: string; type_name: string; reason: string; applied_at: string; role_key: string; my_decision: 'allow' | 'deny' | null; my_note: string | null }>(sql`
    select leave_id, user_id, name, emp_code, designation, from_day::text, to_day::text, half_day, days::text, type_name, reason, to_json(applied_at) #>> '{}' as applied_at, role_key, my_decision, my_note
    from hr_leaves_to_recommend()`)
  const names = await roleNames(tx)
  return res.rows.map((r) => ({ leaveId: r.leave_id, userId: r.user_id, name: r.name, empCode: r.emp_code, designation: r.designation, fromDay: r.from_day, toDay: r.to_day, halfDay: r.half_day,
    days: Number(r.days), typeName: r.type_name, reason: r.reason, appliedAt: new Date(r.applied_at).toISOString(), role: r.role_key, roleName: names.get(r.role_key) ?? r.role_key,
    myDecision: r.my_decision, myNote: r.my_note }))
}

/** One's word on a leave as one of the chain's roles: allow, or not allow (with a reason). Can be changed while it waits. */
export async function recommendLeave(tx: Tx, actor: Actor, p: { leaveId: string; role: string; allow: boolean; note?: string | null }) {
  if (!UUID.test(p.leaveId)) throw new Error('Leave not found')
  const note = String(p.note ?? '').trim().slice(0, 500) || null
  if (!p.allow && (!note || note.length < 3)) throw new Error('Write why you do not allow it (HR sees it)')
  const mine = (await leavesToRecommend(tx)).find((x) => x.leaveId === p.leaveId && x.role === p.role)
  if (!mine) throw new Error('This leave is not waiting for your word (decided already, or not your role)')
  if (!actor.branchId) throw new Error('No branch')
  const decision = p.allow ? 'allow' : 'deny'
  // the leave row itself may be hidden from a recommender (RLS); the database re-checks everything (hr_can_recommend)
  await tx.insert(hrLeaveRecommendations).values({ leaveId: p.leaveId, branchId: actor.branchId, leaveUserId: mine.userId, roleKey: p.role, userId: actor.userId, decision, note })
    .onConflictDoUpdate({ target: [hrLeaveRecommendations.leaveId, hrLeaveRecommendations.roleKey], set: { decision, note, userId: actor.userId, decidedAt: new Date() } })
  await audit(tx, actor, { action: 'recommend', entity: 'hr_leave', entityId: p.leaveId, after: { role: p.role, decision, note } })
}

/** Balances of a calendar year per leave type: the branch's switched-on employees for HR, otherwise oneself. */
export async function leaveBalances(tx: Tx, actor: Actor, year: number = Number(todayIST().slice(0, 4))): Promise<Balance[]> {
  const all = seesAll(actor)
  const conds = [sql`e.is_active`, sql`u.deleted_at IS NULL`]
  if (!all) conds.push(sql`e.user_id = ${actor.userId}`)
  else if (actor.role !== 'super_admin' || actor.branchId) conds.push(sql`e.branch_id = ${actor.branchId}`)
  const emps = (await tx.execute<{ user_id: string; name: string; emp_code: string; branch_id: string; paid_leaves_year: string | null }>(sql`
    select e.user_id, u.name, e.emp_code, e.branch_id, e.paid_leaves_year::text from hr_employees e join users u on u.id = e.user_id
    where ${sql.join(conds, sql` AND `)} order by u.name`)).rows
  const bal = await balancesOf(tx, emps.map((e) => ({ userId: e.user_id, branchId: e.branch_id, paidLeavesYear: e.paid_leaves_year === null ? null : Number(e.paid_leaves_year) })), year)
  return emps.map((e) => {
    const types = bal.get(e.user_id) ?? []
    const casual = types.find((t) => t.key === 'casual')
    return {
      userId: e.user_id, name: e.name, empCode: e.emp_code, types,
      allowance: casual?.allowance ?? 0, used: casual?.used ?? 0, pending: casual?.pending ?? 0, left: casual?.left ?? 0,
    }
  })
}

/** The employees HR may apply a leave for (the branch's switched-on ones). */
export async function leaveEmployees(tx: Tx, actor: Actor): Promise<{ userId: string; name: string; empCode: string }[]> {
  if (!can(actor, 'approve', 'staff')) return []
  const rows = await tx.select({ userId: hrEmployees.userId, name: users.name, empCode: hrEmployees.empCode }).from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId))
    .where(and(eq(hrEmployees.isActive, true), sql`${users.deletedAt} IS NULL`, actor.role === 'super_admin' && !actor.branchId ? sql`true` : eq(hrEmployees.branchId, actor.branchId!)))
    .orderBy(users.name)
  return rows
}

export type OffDay = { day: string; people: { userId: string; name: string; typeName: string; halfDay: boolean }[] }

/** Who is off in a month (approved leaves): the branch's for HR (head office: the one it acts in, or all), else one's own. */
export async function whoIsOff(tx: Tx, actor: Actor, ym: string): Promise<OffDay[]> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) throw new Error('Pick a month')
  const [y, m] = ym.split('-').map(Number)
  const from = `${ym}-01`, to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  const all = seesAll(actor)
  const res = await tx.execute<{ user_id: string; name: string; from_day: string; to_day: string; half_day: boolean; type_name: string; branch_id: string }>(sql`
    select l.user_id, u.name, l.from_day::text, l.to_day::text, l.half_day, t.name as type_name, l.branch_id
    from hr_leaves l join users u on u.id = l.user_id join hr_leave_types t on t.id = l.leave_type_id
    where l.status = 'approved' and l.from_day <= ${to} and l.to_day >= ${from}
      ${!all ? sql`and l.user_id = ${actor.userId}` : actor.role !== 'super_admin' || actor.branchId ? sql`and l.branch_id = ${actor.branchId}` : sql``}`)
  const rulesBy = new Map<string, HrRules>(), holBy = new Map<string, Set<string>>()
  const out = new Map<string, OffDay['people']>()
  for (const l of res.rows) {
    if (!rulesBy.has(l.branch_id)) { rulesBy.set(l.branch_id, await branchRules(tx, l.branch_id)); holBy.set(l.branch_id, new Set((await holidaysBetween(tx, l.branch_id, from, to)).keys())) }
    const off = rulesBy.get(l.branch_id)!.weeklyOff, hol = holBy.get(l.branch_id)!
    for (const d of daysBetween(l.from_day < from ? from : l.from_day, l.to_day > to ? to : l.to_day)) {
      if (off.includes(new Date(`${d}T00:00:00Z`).getUTCDay()) || hol.has(d)) continue
      const list = out.get(d) ?? []
      list.push({ userId: l.user_id, name: l.name, typeName: l.type_name, halfDay: l.half_day })
      out.set(d, list)
    }
  }
  return daysBetween(from, to).map((day) => ({ day, people: (out.get(day) ?? []).sort((a, b) => a.name.localeCompare(b.name)) }))
}
