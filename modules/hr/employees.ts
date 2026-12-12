// HR → Employees: the HR profile of each employee (every one a panel login), their special-day shifts, cards tapped
// that belong to nobody yet, and the ESP32 card readers (approved per branch). The readers' own API (no login) is at
// the bottom: it runs as the system (withSystem) and only ever touches readers, unknown cards and attendance.
import { auditLogs } from '@/lib/db/schema'
import { todayIST } from '@/lib/ist'
import { createHash, randomBytes } from 'crypto'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { hashPassword } from '@/lib/auth/password'
import { assertEmailFree } from '@/lib/email-taken'
import { branches, hrEmployees, hrReaders, hrShiftDays, hrUnknownCards, roles as rolesTable, userRoles, users } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { recordTap } from './core'
import { breakError, daysBetween, normalizeCard, validShiftTime } from './days'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const opt = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null))

export const profileInput = z.object({
  // blank = keep the code the employee already has (every staff login gets one automatically, e.g. TST-004)
  empCode: z.string().trim().optional().nullable().transform((v) => v || '').refine((v) => v === '' || /^[A-Za-z0-9][A-Za-z0-9_/-]{0,29}$/.test(v), 'Employee code: letters, numbers, - _ / (up to 30)'),
  cardUid: z.string().optional().nullable().transform((v) => normalizeCard(v) || null).refine((v) => v === null || (v.length >= 4 && v.length <= 32), 'Card number: 4 to 32 hex characters (0-9, A-F)'),
  designation: opt(80),
  department: opt(80),
  joiningDate: z.string().optional().nullable().transform((v) => v || null).refine((v) => v === null || ISO.test(v), 'Joining date: pick a date'),
  probationEnd: z.string().optional().nullable().transform((v) => v || null).refine((v) => v === null || ISO.test(v), 'Probation ends: pick a date'),
  confirmedOn: z.string().optional().nullable().transform((v) => v || null).refine((v) => v === null || ISO.test(v), 'Confirmed on: pick a date'),
  exitDate: z.string().optional().nullable().transform((v) => v || null).refine((v) => v === null || ISO.test(v), 'Last working day: pick a date'),
  exitReason: opt(500),
  shiftStart: z.string().refine(validShiftTime, 'Shift start: pick a time'),
  shiftEnd: z.string().refine(validShiftTime, 'Shift end: pick a time'),
  /** free time inside the shift (0180), e.g. 16:00-18:00 in 09:00-20:00; blank = none; left out = keep as it is */
  breakStart: z.string().nullable().optional().transform((v) => (v === undefined ? undefined : v || null)),
  breakEnd: z.string().nullable().optional().transform((v) => (v === undefined ? undefined : v || null)),
  paidLeavesYear: z.union([z.number(), z.string(), z.null()]).optional().transform((v) => (v === '' || v === null || v === undefined ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 365 && Math.round(v * 2) === v * 2), 'Paid leaves a year: 0 to 365 (halves allowed)'),
  /** how they mark attendance (0144): a card tap or a face check of the other way is refused */
  attendanceMode: z.enum(['card', 'face', 'both'], { error: 'Attendance by: card, face or both' }).optional().default('both'),
  /** marked as a manager: gives tasks to the staff of every branch (0149) */
  isManager: z.boolean().optional().default(false),
}).refine((p) => p.shiftStart !== p.shiftEnd, { message: 'The shift cannot start and end at the same time', path: ['shiftEnd'] })
  .superRefine((p, ctx) => {
    if (p.breakStart === undefined && p.breakEnd === undefined) return
    const err = breakError(p.shiftStart, p.shiftEnd, p.breakStart, p.breakEnd)
    if (err) ctx.addIssue({ code: 'custom', message: err, path: ['breakStart'] })
  })
  .refine((p) => !p.exitDate || !p.joiningDate || p.exitDate >= p.joiningDate, { message: 'The last working day cannot be before the joining date', path: ['exitDate'] })
export type ProfileInput = z.input<typeof profileInput>

const newLoginInput = z.object({
  name: z.string().trim().min(2, 'Name: at least 2 letters').max(100),
  email: z.string().trim().toLowerCase().email('Enter a valid e-mail'),
  phone: z.string().trim().optional().nullable().transform((v) => (v ?? '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, ''))
    .refine((v) => v === '' || /^[6-9]\d{9}$/.test(v), 'Enter a 10-digit mobile number'),
})
export type NewLoginInput = z.input<typeof newLoginInput>

export type EmployeeRow = {
  userId: string; name: string; email: string; phone: string | null; loginActive: boolean; branchId: string; branchName: string
  empCode: string; cardUid: string | null; designation: string | null; department: string | null; joiningDate: string | null
  shiftStart: string; shiftEnd: string; breakStart: string | null; breakEnd: string | null; paidLeavesYear: number | null; isActive: boolean; roles: string[]
  probationEnd: string | null; confirmedOn: string | null; exitDate: string | null; exitReason: string | null
  /** under head office: leaves, corrections and pay decided by head office only */
  headOffice: boolean
  attendanceMode: 'card' | 'face' | 'both'; isManager: boolean; monthlyPaidLeaves: number | null
}

/** The branch an employee change happens in: a branch's staff their own; head office the one picked (or acting in). */
function branchFor(actor: Actor, picked?: string | null): string {
  if (actor.role !== 'super_admin') { if (!actor.branchId) throw new Error('No branch'); return actor.branchId }
  const b = picked || actor.branchId
  if (!b) throw new Error('Choose the branch first')
  return b
}

export async function listEmployees(tx: Tx, actor: Actor, opts: { branchId?: string | null } = {}): Promise<EmployeeRow[]> {
  assertCan(actor, 'read', 'staff')
  return employeesIn(tx, actor, opts)
}

/** The names and codes of the branch's employees, for a page that picks people (Late Rules: whoever may set payroll
 *  rules, without "See staff"). */
export async function employeeNames(tx: Tx, actor: Actor, opts: { branchId?: string | null } = {}) {
  if (!can(actor, 'read', 'staff') && !can(actor, 'update', 'payroll')) assertCan(actor, 'read', 'staff')
  return (await employeesIn(tx, actor, opts)).filter((e) => e.isActive).map((e) => ({ userId: e.userId, name: e.name, empCode: e.empCode }))
}

async function employeesIn(tx: Tx, actor: Actor, opts: { branchId?: string | null }): Promise<EmployeeRow[]> {
  const branch = actor.role === 'super_admin' ? opts.branchId || null : actor.branchId
  const res = await tx.execute<Record<string, unknown>>(sql`
    select e.user_id, u.name, u.email, u.phone, u.is_active as login_active, e.branch_id, b.name as branch_name, e.emp_code, e.card_uid,
      e.designation, e.department, e.joining_date::text as joining_date, e.probation_end::text as probation_end, e.confirmed_on::text as confirmed_on, e.exit_date::text as exit_date, e.exit_reason, e.shift_start, e.shift_end, e.break_start, e.break_end, e.paid_leaves_year::float as paid_leaves_year, e.is_active, e.head_office, e.attendance_mode, e.is_manager, e.monthly_paid_leaves::float as monthly_paid_leaves,
      coalesce((select array_agg(ur.role::text order by ur.role) from user_roles ur where ur.user_id = u.id), '{}') as roles
    from hr_employees e join users u on u.id = e.user_id join branches b on b.id = e.branch_id
    where u.deleted_at is null ${branch ? sql`and e.branch_id = ${branch}` : sql``}
    order by (e.is_active and u.is_active) desc, lower(u.name)`)
  return res.rows.map((r) => ({
    userId: String(r.user_id), name: String(r.name), email: String(r.email), phone: (r.phone as string) ?? null, loginActive: !!r.login_active,
    branchId: String(r.branch_id), branchName: String(r.branch_name), empCode: String(r.emp_code), cardUid: (r.card_uid as string) ?? null,
    designation: (r.designation as string) ?? null, department: (r.department as string) ?? null, joiningDate: (r.joining_date as string) ?? null,
    shiftStart: String(r.shift_start), shiftEnd: String(r.shift_end), breakStart: r.break_start ? String(r.break_start) : null, breakEnd: r.break_end ? String(r.break_end) : null, paidLeavesYear: r.paid_leaves_year === null ? null : Number(r.paid_leaves_year),
    isActive: !!r.is_active && !!r.login_active, roles: (r.roles as string[]) ?? [],
    probationEnd: (r.probation_end as string) ?? null, confirmedOn: (r.confirmed_on as string) ?? null, exitDate: (r.exit_date as string) ?? null, exitReason: (r.exit_reason as string) ?? null,
    headOffice: !!r.head_office,
    attendanceMode: (r.attendance_mode as EmployeeRow['attendanceMode']) ?? 'both', isManager: !!r.is_manager, monthlyPaidLeaves: r.monthly_paid_leaves === null ? null : Number(r.monthly_paid_leaves),
  }))
}

async function assertFree(tx: Tx, p: { empCode: string; cardUid: string | null }, exceptUser?: string) {
  // the unique indexes cover every branch; ask the system so a clash with another branch is explained, not a crash
  const clash = await tx.execute<{ user_id: string; emp_code: string; card_uid: string | null; same: boolean }>(sql`
    select user_id, emp_code, card_uid, true as same from hr_employees
    where (lower(emp_code) = lower(${p.empCode}) or (${p.cardUid}::text is not null and card_uid = ${p.cardUid}))
      ${exceptUser ? sql`and user_id <> ${exceptUser}` : sql``}`)
  for (const c of clash.rows) {
    if (c.emp_code.toLowerCase() === p.empCode.toLowerCase()) throw new Error(`Employee code ${p.empCode} is already used by another employee`)
    if (p.cardUid && c.card_uid === p.cardUid) throw new Error(`Card ${p.cardUid} already belongs to another employee`)
  }
}

/** A clash the actor cannot see (another branch) still surfaces as a plain message. */
function friendly(e: unknown): never {
  const msg = String(e) + String((e as { cause?: unknown }).cause ?? '')
  if (/hr_employees_code_uq/.test(msg)) throw new Error('That employee code is already used (perhaps in another branch)')
  if (/hr_employees_card_uq/.test(msg)) throw new Error('That card already belongs to an employee (perhaps in another branch)')
  throw e
}

export type CreatedEmployee = { userId: string; branchId: string; login: { name: string; email: string; password: string; roles: string[] } | null }

/**
 * HR without "Add staff" adding a person (Users & Staff → Add staff): a login with the Employee role, or, with "Any role
 * for new employees" (staff:roles), any staff role (counselor, trainer, accountant, branch manager…), never Super Admin,
 * a student or a partner. The database gives every staff login its HR profile (migration 0133); this then fills in the
 * details from the form.
 */
export async function createEmployee(tx: Tx, actor: Actor, input: { newLogin: NewLoginInput; branchId?: string | null; profile: ProfileInput; roles?: string[] | null }): Promise<CreatedEmployee> {
  assertCan(actor, 'create', 'staff')
  const branchId = branchFor(actor, input.branchId)
  const n = newLoginInput.parse(input.newLogin)
  const keys = await employeeRoles(tx, actor, input.roles)
  await assertEmailFree(tx, n.email)
  const password = randomBytes(9).toString('base64url')
  const [u] = await tx.insert(users).values({ name: n.name, email: n.email, phone: n.phone || null, branchId, passwordHash: await hashPassword(password), mustChangePassword: true, branchMade: actor.role !== 'super_admin' }).returning({ id: users.id })
  await tx.insert(userRoles).values(keys.map((role) => ({ userId: u.id, role })))
  await audit(tx, actor, { action: 'create', entity: 'user', entityId: u.id, after: { email: n.email, roles: keys, branchId, by: 'hr' } })
  await saveProfile(tx, actor, u.id, input.profile)
  return { userId: u.id, branchId, login: { name: n.name, email: n.email, password, roles: keys } }
}

/** The roles HR gives a new employee: Employee by default; others need "Any role for new employees" and must be staff roles. */
async function employeeRoles(tx: Tx, actor: Actor, picked?: string[] | null): Promise<string[]> {
  const keys = [...new Set((picked ?? []).map((k) => k.trim()).filter(Boolean))]
  if (!keys.length || (keys.length === 1 && keys[0] === 'employee')) return ['employee']
  if (!can(actor, 'roles', 'staff')) throw new Error('Giving a new employee a role other than Employee needs “Any role for new employees” (HR)')
  const rows = await tx.select({ key: rolesTable.key, name: rolesTable.name, kind: rolesTable.kind }).from(rolesTable).where(inArray(rolesTable.key, keys))
  const missing = keys.filter((k) => !rows.some((r) => r.key === k))
  if (missing.length) throw new Error(`Unknown role: ${missing.join(', ')}`)
  const notStaff = rows.filter((r) => r.kind !== 'staff')
  if (notStaff.length) throw new Error(`HR cannot give the role ${notStaff.map((r) => r.name).join(', ')}${notStaff.some((r) => r.kind === 'super') ? ' (only head office makes a super admin)' : ''}`)
  return keys
}

/** The HR details given with a new login (Add staff): its profile already exists (the database made it). */
export async function saveProfile(tx: Tx, actor: Actor, userId: string, raw: ProfileInput) {
  const [e] = await tx.select({ userId: hrEmployees.userId }).from(hrEmployees).where(eq(hrEmployees.userId, userId))
  if (!e) return false // not an employee (e.g. only the kiosk's login, or no branch)
  await updateEmployee(tx, actor, userId, raw, { creating: true })
  return true
}

async function profileOf(tx: Tx, userId: string) {
  const [e] = await tx.select().from(hrEmployees).where(eq(hrEmployees.userId, userId))
  if (!e) throw new Error('Employee not found')
  return e
}

export async function updateEmployee(tx: Tx, actor: Actor, userId: string, raw: ProfileInput, opts: { creating?: boolean } = {}) {
  const before = await profileOf(tx, userId)
  const profile = profileInput.parse(raw)
  if (!profile.empCode) profile.empCode = before.empCode
  const leaveChanged = (profile.paidLeavesYear ?? null) !== (before.paidLeavesYear === null ? null : Number(before.paidLeavesYear))
  const rest = { ...profile, paidLeavesYear: undefined } as Record<string, unknown>
  delete rest.paidLeavesYear
  for (const k of Object.keys(rest)) if (rest[k] === undefined) delete rest[k] // left out: kept as it is
  const restChanged = Object.entries(rest).some(([k, v]) => (v ?? null) !== ((before as Record<string, unknown>)[k] ?? null))
  if (restChanged) assertCan(actor, opts.creating ? 'create' : 'update', 'staff')
  if (leaveChanged) assertCan(actor, 'leave', 'staff')
  if (!restChanged && !leaveChanged) return
  await assertFree(tx, profile, userId)
  try {
    await tx.update(hrEmployees).set({ ...(restChanged ? rest : {}), ...(leaveChanged ? { paidLeavesYear: profile.paidLeavesYear } : {}), updatedBy: actor.userId, updatedAt: new Date() }).where(eq(hrEmployees.userId, userId))
  } catch (e) { friendly(e) }
  if (profile.cardUid) await tx.delete(hrUnknownCards).where(eq(hrUnknownCards.cardUid, profile.cardUid))
  await audit(tx, actor, { action: 'update', entity: 'hr_employee', entityId: userId, before, after: profile })
}

/**
 * Takes an employee under head office, or gives them back to the branch (head office only; a trigger refuses anyone
 * else). Under head office: head office alone approves their leaves and corrections and marks them present, and their
 * salary and payslips are head office's (a payroll of their own); HR still sees their attendance and leaves.
 */
export async function setHeadOffice(tx: Tx, actor: Actor, userId: string, on: boolean) {
  if (actor.role !== 'super_admin') throw new Error('Only head office takes an employee under itself')
  const before = await profileOf(tx, userId)
  if (before.headOffice === on) return
  await tx.update(hrEmployees).set({ headOffice: on, updatedBy: actor.userId, updatedAt: new Date() }).where(eq(hrEmployees.userId, userId))
  await audit(tx, actor, { action: 'update', entity: 'hr_employee', entityId: userId, before: { headOffice: before.headOffice }, after: { headOffice: on } })
}

/** Gives a tapped (or typed) card to an employee; their old card stops working. */
export async function assignCard(tx: Tx, actor: Actor, userId: string, rawCard: string) {
  assertCan(actor, 'update', 'staff')
  const card = normalizeCard(rawCard)
  if (card.length < 4 || card.length > 32) throw new Error('Card number: 4 to 32 hex characters (0-9, A-F)')
  const before = await profileOf(tx, userId)
  await assertFree(tx, { empCode: before.empCode, cardUid: card }, userId)
  try {
    await tx.update(hrEmployees).set({ cardUid: card, updatedBy: actor.userId, updatedAt: new Date() }).where(eq(hrEmployees.userId, userId))
  } catch (e) { friendly(e) }
  await tx.delete(hrUnknownCards).where(eq(hrUnknownCards.cardUid, card))
  await audit(tx, actor, { action: 'assign_card', entity: 'hr_employee', entityId: userId, before: { cardUid: before.cardUid }, after: { cardUid: card } })
}

/** Switched off: the card stops working, they drop out of attendance; history stays. The login is Users & Staff's. */
export async function setEmployeeActive(tx: Tx, actor: Actor, userId: string, active: boolean) {
  assertCan(actor, 'delete', 'staff')
  await profileOf(tx, userId)
  await tx.update(hrEmployees).set({ isActive: active, updatedBy: actor.userId, updatedAt: new Date() }).where(eq(hrEmployees.userId, userId))
  await audit(tx, actor, { action: active ? 'activate' : 'deactivate', entity: 'hr_employee', entityId: userId })
}

// ---- special-day shifts ------------------------------------------------------------------------------------------

export async function listShiftDays(tx: Tx, actor: Actor, userId: string, from: string) {
  assertCan(actor, 'read', 'staff')
  const rows = await tx.select().from(hrShiftDays).where(and(eq(hrShiftDays.userId, userId), sql`${hrShiftDays.day} >= ${from}`)).orderBy(hrShiftDays.day).limit(120)
  return rows.map((r) => ({ day: String(r.day), shiftStart: r.shiftStart, shiftEnd: r.shiftEnd, breakStart: r.breakStart ?? null, breakEnd: r.breakEnd ?? null }))
}

/** Sets (or, reset, removes) a special shift on every day from..to (at most a year). */
export async function setShiftDays(tx: Tx, actor: Actor, input: { userId: string; from: string; to: string; start?: string; end?: string; breakStart?: string | null; breakEnd?: string | null; reset?: boolean }) {
  assertCan(actor, 'update', 'staff')
  if (!ISO.test(input.from) || !ISO.test(input.to) || input.to < input.from) throw new Error('Pick the days: “To” on or after “From”')
  const days = daysBetween(input.from, input.to, 367)
  if (days.length > 366) throw new Error('At most a year at a time')
  const e = await profileOf(tx, input.userId)
  if (input.reset) {
    await tx.delete(hrShiftDays).where(and(eq(hrShiftDays.userId, input.userId), sql`${hrShiftDays.day} BETWEEN ${input.from} AND ${input.to}`))
  } else {
    if (!validShiftTime(input.start) || !validShiftTime(input.end) || input.start === input.end) throw new Error('Enter a valid start and end time')
    const bs = input.breakStart || null, be = input.breakEnd || null
    const err = breakError(input.start!, input.end!, bs, be)
    if (err) throw new Error(err)
    for (const day of days) {
      await tx.insert(hrShiftDays).values({ userId: input.userId, branchId: e.branchId, day, shiftStart: input.start!, shiftEnd: input.end!, breakStart: bs, breakEnd: be })
        .onConflictDoUpdate({ target: [hrShiftDays.userId, hrShiftDays.day], set: { shiftStart: input.start!, shiftEnd: input.end!, breakStart: bs, breakEnd: be } })
    }
  }
  await audit(tx, actor, { action: input.reset ? 'reset_shift' : 'set_shift', entity: 'hr_employee', entityId: input.userId, after: { from: input.from, to: input.to, start: input.start, end: input.end, breakStart: input.breakStart || null, breakEnd: input.breakEnd || null } })
  return days.length
}

// ---- unknown cards -----------------------------------------------------------------------------------------------

export async function listUnknownCards(tx: Tx, actor: Actor) {
  if (!can(actor, 'read', 'staff') && !can(actor, 'update', 'staff')) throw new Error('Forbidden: read staff')
  const rows = await tx.select().from(hrUnknownCards).orderBy(sql`${hrUnknownCards.lastSeenAt} desc`).limit(200)
  return rows.map((r) => ({ cardUid: r.cardUid, readerName: r.readerName, lastSeenAt: r.lastSeenAt.toISOString(), branchId: r.branchId }))
}

export async function dismissUnknownCard(tx: Tx, actor: Actor, card: string) {
  assertCan(actor, 'update', 'staff')
  await tx.delete(hrUnknownCards).where(eq(hrUnknownCards.cardUid, normalizeCard(card)))
  await audit(tx, actor, { action: 'dismiss', entity: 'hr_unknown_card', entityId: normalizeCard(card) })
}

// ---- readers (staff side) ----------------------------------------------------------------------------------------

export type ReaderRow = { id: string; name: string; status: string; branchId: string | null; branchName: string | null; requestedAt: string; approvedAt: string | null; lastSeenAt: string | null; lastIp: string | null }

export async function listReaders(tx: Tx, actor: Actor): Promise<ReaderRow[]> {
  assertCan(actor, 'assign', 'staff')
  const rows = await tx.select({ r: hrReaders, branchName: branches.name }).from(hrReaders).leftJoin(branches, eq(branches.id, hrReaders.branchId)).orderBy(sql`${hrReaders.requestedAt} desc`)
  return rows.map(({ r, branchName }) => ({
    id: r.id, name: r.name, status: r.status, branchId: r.branchId, branchName: branchName ?? null, requestedAt: r.requestedAt.toISOString(),
    approvedAt: r.approvedAt?.toISOString() ?? null, lastSeenAt: r.lastSeenAt?.toISOString() ?? null, lastIp: r.lastIp,
  }))
}

async function readerOf(tx: Tx, id: string) {
  const [r] = await tx.select().from(hrReaders).where(eq(hrReaders.id, id))
  if (!r) throw new Error('Reader not found')
  return r
}

/** Approves a reader for a branch (a branch's staff: their own; head office: the branch picked or acted in). */
export async function approveReader(tx: Tx, actor: Actor, id: string, branchId?: string | null) {
  assertCan(actor, 'assign', 'staff')
  const r = await readerOf(tx, id)
  const branch = branchFor(actor, branchId ?? r.branchId)
  await tx.update(hrReaders).set({ status: 'approved', branchId: branch, approvedBy: actor.userId, approvedAt: new Date() }).where(eq(hrReaders.id, id))
  await audit(tx, actor, { action: 'approve', entity: 'hr_reader', entityId: id, before: { status: r.status }, after: { branchId: branch } })
}

export async function renameReader(tx: Tx, actor: Actor, id: string, name: string) {
  assertCan(actor, 'assign', 'staff')
  const n = String(name ?? '').trim()
  if (n.length < 1 || n.length > 40) throw new Error('Reader name: 1 to 40 characters')
  await readerOf(tx, id)
  await tx.update(hrReaders).set({ name: n }).where(eq(hrReaders.id, id))
  await audit(tx, actor, { action: 'rename', entity: 'hr_reader', entityId: id, after: { name: n } })
}

export async function revokeReader(tx: Tx, actor: Actor, id: string) {
  assertCan(actor, 'assign', 'staff')
  await readerOf(tx, id)
  await tx.update(hrReaders).set({ status: 'revoked' }).where(eq(hrReaders.id, id))
  await audit(tx, actor, { action: 'revoke', entity: 'hr_reader', entityId: id })
}

/** Removes a reader: its secret stops working; if it is still switched on it signs up again as Pending. */
export async function removeReader(tx: Tx, actor: Actor, id: string) {
  assertCan(actor, 'assign', 'staff')
  const r = await readerOf(tx, id)
  await tx.delete(hrReaders).where(eq(hrReaders.id, id))
  await audit(tx, actor, { action: 'delete', entity: 'hr_reader', entityId: id, before: { name: r.name, status: r.status, branchId: r.branchId } })
}

// ---- the readers' own API (runs as the system) --------------------------------------------------------------------

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export const MAX_PENDING_READERS = 20
export const cleanReaderName = (v: unknown) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) || 'Card reader'

/** A reader signs up: Pending until staff approve it. The secret is shown to it once and kept only as a hash. */
export async function registerReader(sys: Tx, rawName: unknown, ip: string | null): Promise<{ id: string; secret: string } | 'too_many'> {
  const [{ n }] = (await sys.execute<{ n: number }>(sql`select count(*)::int as n from hr_readers where status = 'pending'`)).rows
  if (n >= MAX_PENDING_READERS) return 'too_many'
  const secret = randomBytes(32).toString('hex')
  const [r] = await sys.insert(hrReaders).values({ name: cleanReaderName(rawName), tokenHash: sha(secret), lastIp: ip, lastSeenAt: new Date() }).returning({ id: hrReaders.id })
  return { id: r.id, secret }
}

const SECRET = /^[a-f0-9]{64}$/
async function readerBySecret(sys: Tx, secret: string | null, ip: string | null) {
  if (!secret || !SECRET.test(secret)) return null
  const [r] = await sys.select().from(hrReaders).where(eq(hrReaders.tokenHash, sha(secret)))
  if (r) await sys.update(hrReaders).set({ lastSeenAt: new Date(), lastIp: ip }).where(eq(hrReaders.id, r.id))
  return r ?? null
}

export type ReaderReply = { status: number; body: { result: string; name?: string; time?: string; register?: boolean } }
/** The reply to a secret the server does not know (removed reader, or never registered): sign up again. */
const UNKNOWN_READER: ReaderReply = { status: 401, body: { result: 'NOT_APPROVED', register: true } }

export async function readerPing(sys: Tx, secret: string | null, ip: string | null): Promise<ReaderReply> {
  const r = await readerBySecret(sys, secret, ip)
  if (!r) return UNKNOWN_READER
  return { status: 200, body: { result: r.status === 'approved' ? 'APPROVED' : 'NOT_APPROVED' } }
}

/** A card tapped on a reader: check-in / check-out for an employee of the reader's branch, else an unknown card. */
export async function readerTap(sys: Tx, secret: string | null, rawCard: unknown, ip: string | null): Promise<ReaderReply> {
  const r = await readerBySecret(sys, secret, ip)
  if (!r) return UNKNOWN_READER
  if (r.status !== 'approved' || !r.branchId) return { status: 403, body: { result: 'NOT_APPROVED' } }
  const card = normalizeCard(typeof rawCard === 'string' ? rawCard.slice(0, 64) : '')
  if (card.length < 4 || card.length > 32) return { status: 400, body: { result: 'BAD_CARD' } }
  const [emp] = (await sys.execute<{ user_id: string; name: string; active: boolean; attendance_mode: string }>(sql`
    select e.user_id, u.name, (e.is_active and u.is_active and u.deleted_at is null) as active, e.attendance_mode
    from hr_employees e join users u on u.id = e.user_id where e.card_uid = ${card} and e.branch_id = ${r.branchId}`)).rows
  if (!emp) {
    await sys.insert(hrUnknownCards).values({ cardUid: card, branchId: r.branchId, readerId: r.id, readerName: r.name, lastSeenAt: new Date() })
      .onConflictDoUpdate({ target: hrUnknownCards.cardUid, set: { branchId: r.branchId, readerId: r.id, readerName: r.name, lastSeenAt: new Date() } })
    return { status: 200, body: { result: 'UNKNOWN' } }
  }
  const first = emp.name.split(/\s+/)[0].slice(0, 20)
  if (!emp.active) return { status: 200, body: { result: 'INACTIVE', name: first } }
  if (emp.attendance_mode === 'face') return { status: 200, body: { result: 'FACE_ONLY', name: first } } // marks by face only (0144)
  const t = await recordTap(sys, { userId: emp.user_id, branchId: r.branchId, source: 'reader', readerId: r.id, card: true })
  // the reader's screen knows IN / OUT: out for the free time shows as OUT, back from it as IN (0180)
  const shown = t.result === 'BREAK_OUT' ? 'OUT' : t.result === 'BREAK_IN' ? 'IN' : t.result
  return { status: 200, body: { result: shown, name: first, time: t.time, ...(shown !== t.result ? { freeTime: true } : {}) } }
}

/**
 * Employees whose last working day has passed (India time) lose their login: it is switched off, exactly as "Switch
 * off" in Users & Staff would (they can no longer sign in; their history stays). Runs as the system: the daily
 * "Switch off leavers" job, and at once when HR saves a last working day that is already past. One person or everyone.
 */
export async function switchOffLeavers(sys: Tx, opts: { userId?: string } = {}) {
  const today = todayIST()
  const res = await sys.execute<{ id: string; email: string; exit_date: string }>(sql`
    update users u set is_active = false
    from hr_employees e
    where e.user_id = u.id and e.exit_date is not null and e.exit_date < ${today}::date and u.is_active and u.deleted_at is null
      ${opts.userId ? sql`and u.id = ${opts.userId}` : sql``}
    returning u.id, u.email, e.exit_date::text as exit_date`)
  for (const r of res.rows) {
    await sys.insert(auditLogs).values({ userId: null, branchId: null, action: 'deactivate', entity: 'user', entityId: r.id, after: { reason: `Last working day ${r.exit_date} has passed`, by: 'hr_leavers' } as never })
  }
  return { switchedOff: res.rows.length }
}
