// Leaves: applying (oneself, or HR for someone of the branch), cancelling one's own while it waits, approving /
// turning down (staff:approve, never one's own), the list, and each employee's balance per leave type for a leave
// year (April to March, 0144). The days a leave counts are working days only: weekly off days and holidays are not.
// Per employee (0144): their own days a year of each type, the days already used this leave year before they were
// added, paid leaves earned monthly (carried month to month, back to zero after 31 March), and special leaves HR gives
// (days, or some hours on one day).
// Leave types (migration 0135): Casual, Sick, Earned (carried forward), Unpaid… every branch's plus a branch's own.
// Casual Leave's days a year are the employee's own number, else the branch's "paid leaves a year" (as before types).
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { hrEmployeeLeaveDays, hrEmployees, hrLeaveRecommendations, hrLeaves, hrLeaveTypes, roles, users } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { branchRules, holidaysBetween, type HrRules, shortLeaveLeft } from './core'
import { daysBetween, leaveDays, leaveYearLabel, leaveYearOf, leaveYearRange, monthsEarned } from './days'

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
  /** a special leave of some hours (days 0) */
  hours?: number | null
  typeId: string; typeName: string
  reason: string; status: LeaveStatus; appliedAt: string; appliedBy: string | null; appliedBySelf: boolean
  decidedBy: string | null; decidedAt: string | null; decisionNote: string | null
  /** the leave chain (only for those who see the branch's leaves; never for the one on leave): each role's word */
  chain: ChainStep[]
  /** under head office: head office alone decides */
  headOffice: boolean
}
export type ChainStep = { role: string; roleName: string; decision: 'allow' | 'deny' | null; by: string | null; note: string | null; at: string | null }
/**
 * One leave type's balance: allowance null = no limit (e.g. Unpaid Leave). carried = brought from last year. monthly:
 * paid leaves earned each month (Casual Leave of an employee on monthly leaves): allowance is what is earned so far.
 * usedBefore: days used this leave year before they were added (counted in used).
 */
export type TypeBalance = { typeId: string; key: string; name: string; paid: boolean; allowance: number | null; carried: number; used: number; pending: number; left: number | null
  monthly?: number | null; usedBefore?: number }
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

/** Leaves starting in a leave year (April to March). */
const inYear = (year: number) => { const r = leaveYearRange(year); return sql`${hrLeaves.fromDay} BETWEEN ${r.from} AND ${r.to}` }

/** Days used (approved) and waiting per person per type in a leave year. key = `${userId}|${typeId}` */
/** Leaves the branch's reset (Settings -> Reset HR data) has not wiped: those ending on or after its leaves_from. */
const afterReset = sql`not exists (select 1 from hr_settings rs where rs.branch_id = ${hrLeaves.branchId} and rs.leaves_from is not null and ${hrLeaves.toDay} < rs.leaves_from)`

async function usage(tx: Tx, userIds: string[], year: number) {
  const out = new Map<string, { used: number; pending: number }>()
  if (!userIds.length) return out
  const rows = await tx.select({ userId: hrLeaves.userId, typeId: hrLeaves.leaveTypeId, status: hrLeaves.status, days: sql<number>`sum(${hrLeaves.days})::float` }).from(hrLeaves)
    .where(and(inArray(hrLeaves.status, ['approved', 'pending']), inArray(hrLeaves.userId, userIds), inYear(year), afterReset))
    .groupBy(hrLeaves.userId, hrLeaves.leaveTypeId, hrLeaves.status)
  for (const r of rows) {
    const k = `${r.userId}|${r.typeId}`
    const v = out.get(k) ?? { used: 0, pending: 0 }
    if (r.status === 'approved') v.used += Number(r.days); else v.pending += Number(r.days)
    out.set(k, v)
  }
  return out
}

/** Paid-leave days (every paid type) approved and waiting per person in a leave year. */
export async function paidUsed(tx: Tx, userIds: string[], year: number): Promise<Map<string, { used: number; pending: number }>> {
  const out = new Map<string, { used: number; pending: number }>()
  if (!userIds.length) return out
  const rows = await tx.select({ userId: hrLeaves.userId, status: hrLeaves.status, days: sql<number>`sum(${hrLeaves.days})::float` }).from(hrLeaves)
    .where(and(eq(hrLeaves.kind, 'paid'), inArray(hrLeaves.status, ['approved', 'pending']), inArray(hrLeaves.userId, userIds), inYear(year), afterReset))
    .groupBy(hrLeaves.userId, hrLeaves.status)
  for (const r of rows) {
    const v = out.get(r.userId) ?? { used: 0, pending: 0 }
    if (r.status === 'approved') v.used += Number(r.days); else v.pending += Number(r.days)
    out.set(r.userId, v)
  }
  return out
}

export type LeaveEmp = { userId: string; branchId: string; paidLeavesYear: number | null; monthlyPaidLeaves?: number | null; joiningDate?: string | null }

/** The day a leave year's balance is worked out on: today in this year; its last day for a past one; its first for a future one. */
function asOfIn(year: number, day?: string | null) {
  const r = leaveYearRange(year), t = day ?? todayIST()
  return t < r.from ? r.from : t > r.to ? r.to : t
}

/** Each employee's own days of each type, and the days used before they were added: `${userId}|${typeId}`. */
async function ownDays(tx: Tx, userIds: string[]) {
  if (!userIds.length) return new Map<string, typeof hrEmployeeLeaveDays.$inferSelect>()
  const rows = await tx.select().from(hrEmployeeLeaveDays).where(inArray(hrEmployeeLeaveDays.userId, userIds))
  return new Map(rows.map((r) => [`${r.userId}|${r.leaveTypeId}`, r]))
}

/**
 * Every type's balance for these employees in a leave year (asOf: the day monthly leaves are counted up to). Days a
 * year: the employee's own number of the type, else the type's (Casual: their own, else "paid leaves a year" of
 * the employee, else the branch's). Monthly paid leaves replace Casual Leave's yearly number: earned each month from
 * April (or the joining month), unused carried on, nothing carried past March. Carry forward from last year's unused,
 * up to the type's max.
 */
async function balancesOf(tx: Tx, emps: LeaveEmp[], year: number, asOf?: string | null) {
  const out = new Map<string, TypeBalance[]>()
  if (!emps.length) return out
  const ids = emps.map((e) => e.userId)
  const [now, before, own] = [await usage(tx, ids, year), await usage(tx, ids, year - 1), await ownDays(tx, ids)]
  // a carry forward needs a last year: only employees whose HR profile existed before this year started carry anything
  const since = new Map((await tx.select({ userId: hrEmployees.userId, createdAt: hrEmployees.createdAt }).from(hrEmployees).where(inArray(hrEmployees.userId, ids)))
    .map((r) => [r.userId, r.createdAt]))
  const yearStart = new Date(`${leaveYearRange(year).from}T00:00:00+05:30`)
  const day = asOfIn(year, asOf)
  const rulesBy = new Map<string, HrRules>(), typesBy = new Map<string, LeaveType[]>()
  for (const e of emps) {
    if (!rulesBy.has(e.branchId)) { rulesBy.set(e.branchId, await branchRules(tx, e.branchId)); typesBy.set(e.branchId, await typesFor(tx, e.branchId)) }
    const rules = rulesBy.get(e.branchId)!
    out.set(e.userId, typesBy.get(e.branchId)!.filter((t) => t.key !== 'short').map((t) => {
      const mine = own.get(`${e.userId}|${t.id}`)
      const ownYear = mine?.daysAYear == null ? null : Number(mine.daysAYear)
      const monthly = t.key === 'casual' && e.monthlyPaidLeaves != null ? Number(e.monthlyPaidLeaves) : null
      const base = monthly !== null ? n1(monthly * monthsEarned(year, day, e.joiningDate)) : ownYear ?? (t.key === 'casual' ? Number(e.paidLeavesYear ?? rules.paidLeavesYear) : t.daysAYear)
      // the opening "already used" counts are wiped too when the branch reset its leaves within this leave year
      const wiped = !!rules.leavesFrom && rules.leavesFrom >= leaveYearRange(year).from
      const usedBefore = !wiped && mine && mine.usedBeforeYear === year ? Number(mine.usedBefore) : 0
      const u = now.get(`${e.userId}|${t.id}`) ?? { used: 0, pending: 0 }
      let carried = 0
      const hadLastYear = (since.get(e.userId) ?? new Date()) < yearStart
      if (t.carryForward && monthly === null && base !== null && hadLastYear) {
        const p = before.get(`${e.userId}|${t.id}`) ?? { used: 0, pending: 0 }
        carried = Math.max(0, Math.min(t.carryMax ?? base, base - p.used))
      }
      const allowance = base === null ? null : n1(base + carried)
      const used = n1(u.used + usedBefore)
      return { typeId: t.id, key: t.key, name: t.name, paid: t.paid, allowance, carried: n1(carried), used, pending: n1(u.pending), left: allowance === null ? null : n1(allowance - used - u.pending), monthly, usedBefore }
    }))
  }
  return out
}

/** May see and decide the branch's leaves (not only one's own). */
export const seesAll = (actor: Actor) => can(actor, 'read', 'staff') || can(actor, 'approve', 'staff')

/** The HR profile a leave is for: must exist, be switched on, and (RLS) be visible to the one asking. */
async function profileOf(tx: Tx, userId: string) {
  const [e] = await tx.select({ userId: hrEmployees.userId, branchId: hrEmployees.branchId, isActive: hrEmployees.isActive, paidLeavesYear: hrEmployees.paidLeavesYear,
    monthlyPaidLeaves: hrEmployees.monthlyPaidLeaves, joiningDate: hrEmployees.joiningDate, headOffice: hrEmployees.headOffice, name: users.name })
    .from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId)).where(eq(hrEmployees.userId, userId))
  return e ? { ...e, paidLeavesYear: e.paidLeavesYear === null ? null : Number(e.paidLeavesYear), monthlyPaidLeaves: e.monthlyPaidLeaves === null ? null : Number(e.monthlyPaidLeaves), joiningDate: e.joiningDate ? String(e.joiningDate) : null } : e
}

/** What is left of one type for one person on a leave's first day, optionally leaving one leave out (re-checked on approval). */
async function typeLeft(tx: Tx, emp: LeaveEmp, typeId: string, day: string, skip?: { id: string; days: number } | null) {
  const b = (await balancesOf(tx, [emp], leaveYearOf(day), day)).get(emp.userId)?.find((t) => t.typeId === typeId)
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
  if (type.key === 'special') throw new Error('A special leave is given by HR (Employees → the employee → Leaves)')
  if (type.key === 'short') throw new Error('A short leave is taken at the branch tablet: your ID, your face, then 1 or 2 hours')
  const { fromDay, toDay, reason } = input
  const halfDay = !!input.halfDay
  if (toDay < fromDay) throw new Error('The last day cannot be before the first day')
  if (halfDay && fromDay !== toDay) throw new Error('A half-day leave is for one day only')
  if (leaveYearOf(fromDay) !== leaveYearOf(toDay)) throw new Error('A leave cannot run past 31 March (the leave year ends then): apply it as two leaves, one in each leave year')
  const span = (new Date(`${toDay}T00:00:00Z`).getTime() - new Date(`${fromDay}T00:00:00Z`).getTime()) / 86_400_000 + 1
  if (span > 92) throw new Error('A leave can be at most 3 months long: apply it in parts')

  const rules = await branchRules(tx, emp.branchId)
  const hol = await holidaysBetween(tx, emp.branchId, fromDay, toDay)
  const days = leaveDays(fromDay, toDay, halfDay, rules.weeklyOff, new Set(hol.keys()))
  if (!days) throw new Error('These days are all weekly off or holidays: no leave is needed')

  const [clash] = await tx.select({ fromDay: hrLeaves.fromDay, toDay: hrLeaves.toDay, status: hrLeaves.status }).from(hrLeaves)
    .where(sql`${hrLeaves.userId} = ${userId} AND ${hrLeaves.status} IN ('pending', 'approved') AND ${hrLeaves.days} > 0 AND ${hrLeaves.fromDay} <= ${toDay} AND ${hrLeaves.toDay} >= ${fromDay}`).limit(1)
  if (clash) throw new Error(`${forSelf ? 'You already have' : `${emp.name} already has`} a ${clash.status === 'pending' ? 'waiting' : 'approved'} leave on these days (${clash.fromDay}${clash.toDay !== clash.fromDay ? ` to ${clash.toDay}` : ''})`)

  const b = await typeLeft(tx, emp, type.id, fromDay)
  if (b && days > b.left) throw new Error(`Only ${Math.max(0, b.left)} day${b.left === 1 ? '' : 's'} of ${type.name} left in ${leaveYearLabel(leaveYearOf(fromDay))} (of ${b.allowance}); this leave needs ${days}. Apply it as unpaid (Unpaid Leave), pick another kind, or split it.`)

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
  if (head && actor.role !== 'super_admin') throw new Error('This is a core employee (under head office): head office decides their leaves')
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
      const b = await typeLeft(tx, emp, l.leaveTypeId, String(l.fromDay), { id: l.id, days: Number(l.days) })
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
  if (f.year) { const r = leaveYearRange(f.year); conds.push(sql`l.from_day BETWEEN ${r.from} AND ${r.to}`) }
  const res = await tx.execute<{
    id: string; user_id: string; name: string; emp_code: string | null; from_day: string; to_day: string; half_day: boolean; kind: 'paid' | 'unpaid'; days: string; hours: string | null
    type_id: string; type_name: string
    reason: string; status: LeaveStatus; applied_at: string; applied_by_name: string | null; applied_by: string | null; decided_by_name: string | null; decided_at: string | null; decision_note: string | null
    head_office: boolean | null; recommend_roles: string[]
  }>(sql`
    select l.id, l.user_id, u.name, e.emp_code, l.from_day::text, l.to_day::text, l.half_day, l.kind, l.days::text, l.hours::text, l.reason, l.status,
      t.id as type_id, t.name as type_name,
      to_json(l.applied_at) #>> '{}' as applied_at, l.applied_by, ab.name as applied_by_name, db.name as decided_by_name, to_json(l.decided_at) #>> '{}' as decided_at, l.decision_note, e.head_office, l.recommend_roles
    from hr_leaves l join users u on u.id = l.user_id left join hr_employees e on e.user_id = l.user_id join hr_leave_types t on t.id = l.leave_type_id
      left join users ab on ab.id = l.applied_by left join users db on db.id = l.decided_by
    where ${sql.join(conds, sql` AND `)}
    order by (l.status = 'pending') desc, l.from_day desc, l.applied_at desc
    limit 500`)
  const rows: LeaveRow[] = res.rows.map((r) => ({
    id: r.id, userId: r.user_id, name: r.name, empCode: r.emp_code, fromDay: r.from_day, toDay: r.to_day, halfDay: r.half_day, kind: r.kind, days: Number(r.days), hours: r.hours === null ? null : Number(r.hours),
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

/** Balances of a leave year (April to March) per leave type: the branch's switched-on employees for HR, otherwise oneself. */
export async function leaveBalances(tx: Tx, actor: Actor, year: number = leaveYearOf(todayIST())): Promise<Balance[]> {
  const all = seesAll(actor)
  const conds = [sql`e.is_active`, sql`u.deleted_at IS NULL`]
  if (!all) conds.push(sql`e.user_id = ${actor.userId}`)
  else if (actor.role !== 'super_admin' || actor.branchId) conds.push(sql`e.branch_id = ${actor.branchId}`)
  const emps = (await tx.execute<{ user_id: string; name: string; emp_code: string; branch_id: string; paid_leaves_year: string | null; monthly_paid_leaves: string | null; joining_date: string | null }>(sql`
    select e.user_id, u.name, e.emp_code, e.branch_id, e.paid_leaves_year::text, e.monthly_paid_leaves::text, e.joining_date::text from hr_employees e join users u on u.id = e.user_id
    where ${sql.join(conds, sql` AND `)} order by u.name`)).rows
  const bal = await balancesOf(tx, emps.map((e) => ({ userId: e.user_id, branchId: e.branch_id, paidLeavesYear: e.paid_leaves_year === null ? null : Number(e.paid_leaves_year),
    monthlyPaidLeaves: e.monthly_paid_leaves === null ? null : Number(e.monthly_paid_leaves), joiningDate: e.joining_date })), year)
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

// ---- an employee's own leave setup, and special leaves (0144) -----------------------------------------------------

export type LeaveSetup = {
  year: number; yearLabel: string; monthlyPaidLeaves: number | null; paidLeavesYear: number | null
  /** short leave hours a month: their own (null = the branch's), the branch's, and this month's used / left (0152) */
  shortLeaveHours: number | null; branchShortLeaveHours: number; shortUsed: number; shortLeft: number
  types: { typeId: string; key: string; name: string; paid: boolean; defaultDays: number | null; daysAYear: number | null; usedBefore: number }[]
  special: { id: string; fromDay: string; toDay: string; days: number; hours: number | null; reason: string; status: LeaveStatus }[]
}

/** The leave setup of one employee for this leave year (staff:leave or staff:approve). */
export async function employeeLeaveSetup(tx: Tx, actor: Actor, userId: string): Promise<LeaveSetup> {
  if (!can(actor, 'leave', 'staff') && !can(actor, 'approve', 'staff')) throw new Error('Forbidden: leave staff')
  if (!UUID.test(userId)) throw new Error('Employee not found')
  const emp = await profileOf(tx, userId)
  if (!emp || (actor.role !== 'super_admin' && emp.branchId !== actor.branchId)) throw new Error('Employee not found')
  const year = leaveYearOf(todayIST())
  const [types, own, rules] = [await typesFor(tx, emp.branchId), await ownDays(tx, [userId]), await branchRules(tx, emp.branchId)]
  const r = leaveYearRange(year)
  const special = await tx.select({ id: hrLeaves.id, fromDay: hrLeaves.fromDay, toDay: hrLeaves.toDay, days: hrLeaves.days, hours: hrLeaves.hours, reason: hrLeaves.reason, status: hrLeaves.status })
    .from(hrLeaves).innerJoin(hrLeaveTypes, eq(hrLeaveTypes.id, hrLeaves.leaveTypeId))
    .where(sql`${hrLeaves.userId} = ${userId} AND ${hrLeaveTypes.key} = 'special' AND ${hrLeaves.fromDay} BETWEEN ${r.from} AND ${r.to}`).orderBy(hrLeaves.fromDay)
  const [own2] = await tx.select({ h: hrEmployees.shortLeaveHours }).from(hrEmployees).where(eq(hrEmployees.userId, userId))
  const sl = await shortLeaveLeft(tx, { userId, branchId: emp.branchId }, todayIST())
  return {
    year, yearLabel: leaveYearLabel(year), monthlyPaidLeaves: emp.monthlyPaidLeaves, paidLeavesYear: emp.paidLeavesYear,
    shortLeaveHours: own2?.h == null ? null : Number(own2.h), branchShortLeaveHours: rules.shortLeaveHours, shortUsed: sl.used, shortLeft: sl.left,
    types: types.filter((t) => t.paid && t.key !== 'special' && t.key !== 'short').map((t) => {
      const m = own.get(`${userId}|${t.id}`)
      return { typeId: t.id, key: t.key, name: t.name, paid: t.paid, defaultDays: t.key === 'casual' ? rules.paidLeavesYear : t.daysAYear,
        daysAYear: t.key === 'casual' ? (m?.daysAYear != null ? Number(m.daysAYear) : emp.paidLeavesYear) : m?.daysAYear == null ? null : Number(m.daysAYear),
        usedBefore: m && m.usedBeforeYear === year ? Number(m.usedBefore) : 0 }
    }),
    special: special.map((x) => ({ id: x.id, fromDay: String(x.fromDay), toDay: String(x.toDay), days: Number(x.days), hours: x.hours === null ? null : Number(x.hours), reason: x.reason, status: x.status as LeaveStatus })),
  }
}

const halves = (label: string, max: number) => z.union([z.number(), z.string(), z.null()]).optional().transform((v) => (v === '' || v === null || v === undefined ? null : Number(v)))
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= max && Math.round(v * 2) === v * 2), `${label}: 0 to ${max} (halves allowed)`)
const setupInput = z.object({
  monthlyPaidLeaves: halves('Paid leaves a month', 10),
  /** short leave hours a month; empty = the branch's */
  shortLeaveHours: halves('Short leave hours a month', 24).optional(),
  types: z.array(z.object({ typeId: z.string().regex(UUID), daysAYear: halves('Days a year', 365), usedBefore: halves('Already used', 365) })).max(30),
})
export type LeaveSetupInput = z.input<typeof setupInput>

/**
 * Saves an employee's own leave setup (staff:leave): paid leaves a month (empty = yearly), each type's days a year
 * (empty = the type's / branch's) and the days already used this leave year before they were added.
 */
export async function saveEmployeeLeaveSetup(tx: Tx, actor: Actor, userId: string, raw: LeaveSetupInput) {
  assertCan(actor, 'leave', 'staff')
  const v = setupInput.parse(raw)
  const emp = await profileOf(tx, userId)
  if (!emp || (actor.role !== 'super_admin' && emp.branchId !== actor.branchId)) throw new Error('Employee not found')
  const year = leaveYearOf(todayIST())
  const types = await typesFor(tx, emp.branchId)
  const before = await employeeLeaveSetup(tx, actor, userId)
  for (const t of v.types) {
    const type = types.find((x) => x.id === t.typeId)
    if (!type || !type.paid || type.key === 'special' || type.key === 'short') throw new Error('Leave type not found')
    const used = t.usedBefore ?? 0
    if (type.key === 'casual') {
      // Casual Leave's own days a year stay on the employee (as before); only "already used" goes in the table
      await tx.update(hrEmployees).set({ paidLeavesYear: t.daysAYear, updatedBy: actor.userId, updatedAt: new Date() }).where(eq(hrEmployees.userId, userId))
    }
    const days = type.key === 'casual' ? null : t.daysAYear
    if (days === null && !used) { await tx.delete(hrEmployeeLeaveDays).where(and(eq(hrEmployeeLeaveDays.userId, userId), eq(hrEmployeeLeaveDays.leaveTypeId, type.id))); continue }
    const set = { daysAYear: days, usedBefore: used, usedBeforeYear: used ? year : null, branchId: emp.branchId, updatedBy: actor.userId, updatedAt: new Date() }
    await tx.insert(hrEmployeeLeaveDays).values({ userId, leaveTypeId: type.id, ...set }).onConflictDoUpdate({ target: [hrEmployeeLeaveDays.userId, hrEmployeeLeaveDays.leaveTypeId], set })
  }
  await tx.update(hrEmployees).set({ monthlyPaidLeaves: v.monthlyPaidLeaves, ...(v.shortLeaveHours !== undefined ? { shortLeaveHours: v.shortLeaveHours } : {}), updatedBy: actor.userId, updatedAt: new Date() }).where(eq(hrEmployees.userId, userId))
  await audit(tx, actor, { action: 'update', entity: 'hr_leave_setup', entityId: userId, before: { monthly: before.monthlyPaidLeaves, types: before.types }, after: v })
}

const specialInput = z.object({
  userId: z.string().regex(UUID, 'Pick the employee'),
  fromDay: z.string().refine(isDay, 'Pick the day'),
  toDay: z.string().optional().nullable(),
  /** some hours on one day (e.g. 2): set = an hours leave; empty = whole days */
  hours: z.union([z.number(), z.string(), z.null()]).optional().transform((v) => (v === '' || v === null || v === undefined ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0.5 && v <= 12 && Math.round(v * 2) === v * 2), 'Hours: 0.5 to 12 (halves allowed)'),
  reason: z.string().trim().min(3, 'Write the reason (at least 3 letters)').max(500),
})
export type SpecialLeaveInput = z.input<typeof specialInput>

/**
 * HR gives one employee a special leave, approved at once (staff:approve, never oneself): whole days (paid, counted
 * against nothing), or some hours on one day, which excuse that much of a late check-in or early leaving that day.
 */
export async function giveSpecialLeave(tx: Tx, actor: Actor, raw: SpecialLeaveInput) {
  assertCan(actor, 'approve', 'staff')
  const v = specialInput.parse(raw)
  if (v.userId === actor.userId) throw new Error('Nobody gives themselves a special leave: someone else in HR or head office does')
  const emp = await profileOf(tx, v.userId)
  if (!emp || !emp.isActive || (actor.role !== 'super_admin' && emp.branchId !== actor.branchId)) throw new Error('Employee not found')
  if (emp.headOffice && actor.role !== 'super_admin') throw new Error('This is a core employee (under head office): head office gives their leaves')
  const toDay = v.hours !== null ? v.fromDay : v.toDay || v.fromDay
  if (!isDay(toDay)) throw new Error('Pick the last day')
  if (toDay < v.fromDay) throw new Error('The last day cannot be before the first day')
  if (leaveYearOf(v.fromDay) !== leaveYearOf(toDay)) throw new Error('A leave cannot run past 31 March: give it as two leaves')
  if (daysBetween(v.fromDay, toDay).length > 92) throw new Error('A leave can be at most 3 months long')
  const type = (await typesFor(tx, emp.branchId)).find((t) => t.key === 'special')
  if (!type) throw new Error('The Special Leave type is switched off (Leaves → Leave types)')
  let days = 0
  if (v.hours === null) {
    const rules = await branchRules(tx, emp.branchId)
    days = leaveDays(v.fromDay, toDay, false, rules.weeklyOff, new Set((await holidaysBetween(tx, emp.branchId, v.fromDay, toDay)).keys()))
    if (!days) throw new Error('These days are all weekly off or holidays: no leave is needed')
    const [clash] = await tx.select({ fromDay: hrLeaves.fromDay }).from(hrLeaves)
      .where(sql`${hrLeaves.userId} = ${v.userId} AND ${hrLeaves.status} IN ('pending', 'approved') AND ${hrLeaves.days} > 0 AND ${hrLeaves.fromDay} <= ${toDay} AND ${hrLeaves.toDay} >= ${v.fromDay}`).limit(1)
    if (clash) throw new Error(`${emp.name} already has a leave on these days (from ${clash.fromDay})`)
  }
  const [row] = await tx.insert(hrLeaves).values({ userId: v.userId, branchId: emp.branchId, fromDay: v.fromDay, toDay, halfDay: false, kind: 'paid', leaveTypeId: type.id, days, hours: v.hours,
    reason: v.reason, status: 'approved', appliedBy: actor.userId, decidedBy: actor.userId, decidedAt: new Date() }).returning({ id: hrLeaves.id })
  await audit(tx, actor, { action: 'create', entity: 'hr_leave', entityId: row.id, after: { userId: v.userId, fromDay: v.fromDay, toDay, days, hours: v.hours, type: 'special', status: 'approved' } })
  return { id: row.id, days, hours: v.hours }
}

/** Takes back a special leave HR gave (staff:approve). */
export async function cancelSpecialLeave(tx: Tx, actor: Actor, id: string) {
  assertCan(actor, 'approve', 'staff')
  const l = await loadLeave(tx, id)
  const [t] = await tx.select({ key: hrLeaveTypes.key }).from(hrLeaveTypes).where(eq(hrLeaveTypes.id, l.leaveTypeId))
  if (t?.key !== 'special') throw new Error('Only a special leave is taken back here')
  if (l.userId === actor.userId) throw new Error('Someone else takes back your special leave')
  await tx.update(hrLeaves).set({ status: 'cancelled', decidedBy: actor.userId, decidedAt: new Date() }).where(eq(hrLeaves.id, id))
  await audit(tx, actor, { action: 'cancel', entity: 'hr_leave', entityId: id, before: { status: l.status }, after: { status: 'cancelled' } })
}
