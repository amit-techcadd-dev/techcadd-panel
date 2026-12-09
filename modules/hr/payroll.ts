// Payroll (migration 0137): each employee's salary, the branch's payroll rules, and a month's payroll made from staff
// attendance - absent days, unpaid leave, half / short days and (if the branch wants) late days cost pay - with a bonus
// or a deduction per payslip, then locked. Locking releases the payslips: every employee sees their own in My HR.
// Money is paise. The database (RLS) has the last word: salaries and payslips are read by the person themself (a
// payslip only once released) or with "See payroll".
import { and, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { assertCan, can } from '@/lib/auth/permissions'
import { audit } from '@/lib/audit'
import { branches, hrCorrections, hrEmployees, hrLateRules, hrLeaves, hrPayrollRuns, hrPayrollSettings, hrPayslips, hrSalaries, users } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { buildRows, type AttRow, type HrEmployeeLite } from './attendance'
import { branchRules } from './core'
import { shiftLength, weekday } from './days'

const UUID = /^[0-9a-f-]{36}$/i
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

export type PayDays = 'calendar' | 'fixed30'
/** branch: the branch's staff; head: the employees under head office (head office alone sees and runs it) */
export type PayScope = 'branch' | 'head'
const scopeOf = (actor: Actor, raw?: string | null): PayScope => {
  if (raw !== 'head') return 'branch'
  if (actor.role !== 'super_admin') throw new Error('The payroll of the core employees (under head office) is head office’s')
  return 'head'
}
/** A late deduction rule (0145): minutes late (after the grace) from..to (null = and more) and what it costs. */
export type LateCut = 'half_day' | 'full_day' | 'minutes' | 'late_minutes'
export type LateRule = { id?: string; fromMins: number; toMins: number | null; deduct: boolean; cut: LateCut; cutMinutes: number | null; userIds: string[] }
/** lateRules: the branch's own late rules; when there are any they replace latesPerHalfDay. */
export type PayrollRules = { payDays: PayDays; latesPerHalfDay: number; lateRules: LateRule[] }
export const DEFAULT_PAYROLL_RULES: PayrollRules = { payDays: 'calendar', latesPerHalfDay: 0, lateRules: [] }

/** The rule for being this many minutes late, for one employee: one made for them wins over an everyone rule. */
export function lateRuleFor(rules: readonly LateRule[], userId: string, lateMins: number): LateRule | null {
  const fits = (r: LateRule) => lateMins >= r.fromMins && (r.toMins === null || lateMins <= r.toMins)
  return rules.find((r) => r.userIds.includes(userId) && fits(r)) ?? rules.find((r) => !r.userIds.length && fits(r)) ?? null
}
/** What one late day costs, in days of pay (a cut of minutes: that part of the shift). */
export function lateCutDays(r: LateRule | null, lateMins: number, shiftMins: number): number {
  if (!r || !r.deduct) return 0
  if (r.cut === 'half_day') return 0.5
  if (r.cut === 'full_day') return 1
  const m = r.cut === 'minutes' ? r.cutMinutes ?? 0 : lateMins
  return shiftMins > 0 ? Math.min(1, m / shiftMins) : 0
}
const r2 = (v: number) => Math.round(v * 100) / 100

/** Salary, paise. Earnings are paid for the days worked; the fixed deductions come off every month with pay. */
export type Salary = { basic: number; hra: number; conveyance: number; fuel: number; allowances: number; pf: number; esi: number; profTax: number; tds: number }
/** How the salary is paid: "Mode" on the slip. */
export type PayMode = 'cash' | 'bank' | 'upi' | 'cheque'
export const PAY_MODES: Record<PayMode, string> = { cash: 'Cash', bank: 'Bank transfer', upi: 'UPI', cheque: 'Cheque' }
type EarnParts = Pick<Salary, 'basic' | 'hra' | 'allowances'> & { conveyance?: number | null; fuel?: number | null }
export const grossOf = (s: EarnParts) => s.basic + s.hra + (s.conveyance ?? 0) + (s.fuel ?? 0) + s.allowances
const fixedOf = (s: Pick<Salary, 'pf' | 'esi' | 'profTax' | 'tds'>) => s.pf + s.esi + s.profTax + s.tds

export const monthBounds = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${month}-01`, to: `${month}-${String(days).padStart(2, '0')}`, days }
}

const branchOf = (actor: Actor, picked?: string | null) => {
  const b = actor.role === 'super_admin' ? (picked && UUID.test(picked) ? picked : actor.branchId) : actor.branchId
  if (!b) throw new Error('Pick a branch first')
  return b
}

// ---- the days ------------------------------------------------------------------------------------------------------

export type DayCount = {
  monthDays: number; paidDays: number; lopDays: number
  presentDays: number; absentDays: number; unpaidLeaveDays: number; paidLeaveDays: number
  halfDays: number; shortDays: number; lateDays: number; lateLopDays: number; notEmployedDays: number; noCheckoutDays: number
}

/**
 * The days of one employee's month, for pay. Each working day earns a share: a Full Day (or one not over yet, or with
 * no check-out - fix it with a correction), Marked Present, a weekly off and a holiday: all of it; a Half Day: half; a
 * Short Day (under half the shift): nothing; a paid leave adds its part (a half-day leave half), an unpaid one nothing.
 * Days before joining or after the last working day are not paid. Late days: the branch's late rules (each late day
 * costs what its rule says), or without rules every `latesPerHalfDay` late days cost half a day.
 * Days still to come in the month are counted as paid (a preview). Pay days: the month's own days, or a fixed 30.
 */
export function countDays(rows: AttRow[], p: { month: string; today: string; weeklyOff: readonly number[]; rules: PayrollRules; since: string; exitDate: string | null; userId?: string; trackedFrom?: string | null }): DayCount {
  const { from, to, days } = monthBounds(p.month)
  const c: DayCount = { monthDays: p.rules.payDays === 'fixed30' ? 30 : days, paidDays: 0, lopDays: 0, presentDays: 0, absentDays: 0, unpaidLeaveDays: 0, paidLeaveDays: 0,
    halfDays: 0, shortDays: 0, lateDays: 0, lateLopDays: 0, notEmployedDays: 0, noCheckoutDays: 0 }
  let lop = 0, ruleCut = 0
  for (const r of rows) {
    if (r.day < from || r.day > to) continue
    if (p.trackedFrom && r.day < p.trackedFrom && r.day >= p.since) continue // before head office's attendance reset: not counted, paid
    if (r.day < p.since || (p.exitDate && r.day > p.exitDate)) { c.notEmployedDays++; lop += 1; continue }
    const t = r.info.type
    // still to come (today too, until they come in): paid, as a preview
    const came = !!r.checkIn && t !== 'Location Not Confirmed' // a card tap never confirmed from the phone does not count
    if (r.day > p.today || (r.day === p.today && !came && t !== 'Marked Present')) continue
    const off = !!r.holiday || p.weeklyOff.includes(weekday(r.day))
    let work = 0
    if (came) {
      c.presentDays += t === 'Half Day' ? 0.5 : t === 'Short Day' ? 0 : 1
      if (t === 'Half Day') { c.halfDays++; work = 0.5 } else if (t === 'Short Day') { c.shortDays++; work = 0 } else work = 1
      if (t === 'No Check-Out') c.noCheckoutDays++
      if (r.info.timing.lateMins > 0) {
        c.lateDays++
        ruleCut += lateCutDays(lateRuleFor(p.rules.lateRules, p.userId ?? r.userId, r.info.timing.lateMins), r.info.timing.lateMins, shiftLength(r.shift))
      }
    } else if (t === 'Marked Present') { c.presentDays++; work = 1 }
    if (off) continue // a weekly off or holiday is paid, worked or not
    const lv = r.leave?.hours ? null : r.leave // a special leave of some hours is not a day off (it excused late minutes)
    const leave = lv ? (lv.halfDay ? 0.5 : 1) : 0
    const paidLeave = lv?.kind === 'paid' ? Math.min(leave, 1 - work) : 0
    const unpaidLeave = lv?.kind === 'unpaid' ? Math.min(leave, 1 - work) : 0
    c.paidLeaveDays += paidLeave
    c.unpaidLeaveDays += unpaidLeave
    const missing = 1 - Math.min(1, work + paidLeave)
    if (!came && t !== 'Marked Present') c.absentDays += Math.max(0, missing - unpaidLeave)
    lop += missing
  }
  c.lateLopDays = p.rules.lateRules.length ? r2(ruleCut) : p.rules.latesPerHalfDay > 0 ? Math.floor(c.lateDays / p.rules.latesPerHalfDay) * 0.5 : 0
  lop += c.lateLopDays
  c.lopDays = r2(Math.min(c.monthDays, lop))
  c.paidDays = r2(Math.max(0, c.monthDays - c.lopDays))
  return c
}

export type Pay = { gross: number; earnedBasic: number; earnedHra: number; earnedConveyance: number; earnedFuel: number; earnedAllowances: number; earned: number; lopAmount: number
  bonus: number; pf: number; esi: number; profTax: number; tds: number; otherDeduction: number; netPay: number }

/** The money of a payslip: earnings for the paid days, plus the bonus, less the fixed deductions and any other one. */
export function payOf(s: EarnParts & Pick<Salary, 'pf' | 'esi' | 'profTax' | 'tds'>, d: Pick<DayCount, 'monthDays' | 'paidDays'>, adj: { bonus: number; otherDeduction: number }): Pay {
  const share = (x: number) => Math.round((x * d.paidDays) / d.monthDays)
  const earnedBasic = share(s.basic), earnedHra = share(s.hra), earnedConveyance = share(s.conveyance ?? 0), earnedFuel = share(s.fuel ?? 0), earnedAllowances = share(s.allowances)
  const earned = earnedBasic + earnedHra + earnedConveyance + earnedFuel + earnedAllowances
  // nothing earned: nothing is deducted either
  const fixed = d.paidDays > 0 ? { pf: s.pf, esi: s.esi, profTax: s.profTax, tds: s.tds } : { pf: 0, esi: 0, profTax: 0, tds: 0 }
  const net = earned + adj.bonus - fixedOf(fixed) - adj.otherDeduction
  return { gross: grossOf(s), earnedBasic, earnedHra, earnedConveyance, earnedFuel, earnedAllowances, earned, lopAmount: grossOf(s) - earned, bonus: adj.bonus, ...fixed, otherDeduction: adj.otherDeduction, netPay: net }
}

// ---- rules and salaries --------------------------------------------------------------------------------------------

export async function payrollRules(tx: Tx, branchId: string): Promise<PayrollRules> {
  const [r] = await tx.select().from(hrPayrollSettings).where(eq(hrPayrollSettings.branchId, branchId))
  const lateRules = await lateRulesOf(tx, branchId)
  return r ? { payDays: r.payDays === 'fixed30' ? 'fixed30' : 'calendar', latesPerHalfDay: Number(r.latesPerHalfDay), lateRules } : { ...DEFAULT_PAYROLL_RULES, lateRules }
}

/** A branch's late rules, in the order they were set. */
export async function lateRulesOf(tx: Tx, branchId: string): Promise<LateRule[]> {
  const rows = await tx.select().from(hrLateRules).where(eq(hrLateRules.branchId, branchId)).orderBy(hrLateRules.sortOrder, hrLateRules.fromMins)
  return rows.map((x) => ({ id: x.id, fromMins: x.fromMins, toMins: x.toMins, deduct: x.deduct, cut: x.cut as LateCut, cutMinutes: x.cutMinutes, userIds: x.userIds ?? [] }))
}

const lateRuleInput = z.object({
  fromMins: z.coerce.number().int('Minutes late: whole minutes').min(1, 'Minutes late start at 1').max(1440),
  toMins: z.union([z.number(), z.string(), z.null()]).optional().transform((v) => (v === '' || v === null || v === undefined ? null : Number(v)))
    .refine((v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 1440), 'Up to: whole minutes, or empty for "and more"'),
  deduct: z.boolean(),
  cut: z.enum(['half_day', 'full_day', 'minutes', 'late_minutes']).default('half_day'),
  cutMinutes: z.union([z.number(), z.string(), z.null()]).optional().transform((v) => (v === '' || v === null || v === undefined ? null : Number(v)))
    .refine((v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 1440), 'Minutes to cut: 1 to 1440'),
  userIds: z.array(z.string().regex(UUID)).max(500).default([]),
})
export type LateRuleInput = z.input<typeof lateRuleInput>

/**
 * Saves the branch's late rules, all at once (payroll:update): ranges of minutes late, whether they cost anything and
 * how much, and for whom (everyone, or the employees picked). Two rules for the same people may not cover the same minute.
 */
export async function saveLateRules(tx: Tx, actor: Actor, p: { branchId?: string | null; rules: LateRuleInput[] }) {
  assertCan(actor, 'update', 'payroll')
  const branchId = branchOf(actor, p.branchId)
  if (!Array.isArray(p.rules) || p.rules.length > 40) throw new Error('At most 40 late rules')
  const rules = p.rules.map((r) => lateRuleInput.parse(r))
  rules.forEach((r, i) => {
    const at = `Rule ${i + 1}`
    if (r.toMins !== null && r.toMins < r.fromMins) throw new Error(`${at}: “up to” cannot be less than “from”`)
    if (r.deduct && r.cut === 'minutes' && !r.cutMinutes) throw new Error(`${at}: how many minutes’ pay to cut`)
    if (!r.deduct || r.cut !== 'minutes') r.cutMinutes = null
    r.userIds = [...new Set(r.userIds)]
  })
  const ids = [...new Set(rules.flatMap((r) => r.userIds))]
  if (ids.length) {
    const mine = await tx.select({ id: hrEmployees.userId }).from(hrEmployees).where(and(eq(hrEmployees.branchId, branchId), inArray(hrEmployees.userId, ids)))
    if (mine.length !== ids.length) throw new Error('A rule names someone who is not an employee of this branch')
  }
  // the same people (everyone, or one employee) may not have two rules for the same minute
  const overlap = (a: LateRule | typeof rules[number], b: typeof a) => a.fromMins <= (b.toMins ?? 1440) && b.fromMins <= (a.toMins ?? 1440)
  for (let i = 0; i < rules.length; i++) for (let j = i + 1; j < rules.length; j++) {
    const a = rules[i], b = rules[j]
    const same = (!a.userIds.length && !b.userIds.length) || a.userIds.some((x) => b.userIds.includes(x))
    if (same && overlap(a, b)) throw new Error(`Rules ${i + 1} and ${j + 1} cover the same minutes late for the same people: make their minutes not overlap`)
  }
  const before = await lateRulesOf(tx, branchId)
  await tx.delete(hrLateRules).where(eq(hrLateRules.branchId, branchId))
  if (rules.length) await tx.insert(hrLateRules).values(rules.map((r, i) => ({ branchId, ...r, sortOrder: i, updatedBy: actor.userId })))
  await audit(tx, actor, { action: 'update', entity: 'hr_late_rules', entityId: branchId, before, after: rules })
  return lateRulesOf(tx, branchId)
}

export async function savePayrollRules(tx: Tx, actor: Actor, p: { branchId?: string | null; payDays: PayDays; latesPerHalfDay: number }) {
  assertCan(actor, 'update', 'payroll')
  const branchId = branchOf(actor, p.branchId)
  const payDays: PayDays = p.payDays === 'fixed30' ? 'fixed30' : 'calendar'
  const n = Number(p.latesPerHalfDay)
  if (!Number.isInteger(n) || n < 0 || n > 31) throw new Error('Late days for half a day’s pay: a whole number from 0 to 31 (0 = late days cost nothing)')
  const before = await payrollRules(tx, branchId)
  await tx.insert(hrPayrollSettings).values({ branchId, payDays, latesPerHalfDay: n, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: hrPayrollSettings.branchId, set: { payDays, latesPerHalfDay: n, updatedBy: actor.userId, updatedAt: new Date() } })
  await audit(tx, actor, { action: 'update', entity: 'hr_payroll_settings', entityId: branchId, before, after: { payDays, latesPerHalfDay: n } })
  return { payDays, latesPerHalfDay: n }
}

// ---- the slip's design: the letterhead it prints on and the stamp at its foot -----------------------------------------

export type PayslipDesign = { companyId: string | null; companies: { id: string; name: string; isDefault: boolean; hasLetterhead: boolean }[]; hasStamp: boolean; stampUrl: string | null }
const MAX_STAMP_BYTES = 2 * 1024 * 1024

/** The branch's payslip design (payroll:read): the letter company whose letterhead it uses, and whether it has its own stamp. */
export async function payslipDesign(tx: Tx, actor: Actor, p: { branchId?: string | null } = {}): Promise<PayslipDesign> {
  assertCan(actor, 'read', 'payroll')
  const branchId = branchOf(actor, p.branchId)
  const [r] = await tx.select({ companyId: hrPayrollSettings.companyId, has: sql<boolean>`${hrPayrollSettings.stamp} IS NOT NULL` }).from(hrPayrollSettings).where(eq(hrPayrollSettings.branchId, branchId))
  const companies = (await tx.execute<{ id: string; name: string; is_default: boolean; has_letterhead: boolean }>(sql`
    select id, name, is_default, letterhead is not null as has_letterhead from letter_companies where is_active order by is_default desc, sort_order, name`)).rows
  return { companyId: r?.companyId ?? null, companies: companies.map((c) => ({ id: c.id, name: c.name, isDefault: c.is_default, hasLetterhead: c.has_letterhead })),
    hasStamp: !!r?.has, stampUrl: r?.has ? `/payslips/stamp?branch=${branchId}` : null }
}

/** Which letter company's letterhead the branch's slips print on (null: the default company). */
export async function savePayslipCompany(tx: Tx, actor: Actor, p: { branchId?: string | null; companyId: string | null }) {
  assertCan(actor, 'update', 'payroll')
  const branchId = branchOf(actor, p.branchId)
  const companyId = p.companyId && UUID.test(p.companyId) ? p.companyId : null
  if (companyId && !(await tx.execute(sql`select 1 from letter_companies where id = ${companyId} and is_active`)).rows.length) throw new Error('Pick a company from the list')
  await tx.insert(hrPayrollSettings).values({ branchId, companyId, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: hrPayrollSettings.branchId, set: { companyId, updatedBy: actor.userId, updatedAt: new Date() } })
  await audit(tx, actor, { action: 'update', entity: 'hr_payroll_settings', entityId: branchId, after: { payslipCompany: companyId } })
}

/** The stamp (with signature) printed at the foot of the branch's slips: a PNG (best with a clear background) or JPG; null removes it. */
export async function setPayslipStamp(tx: Tx, actor: Actor, p: { branchId?: string | null; bytes: Buffer | null }) {
  assertCan(actor, 'update', 'payroll')
  const branchId = branchOf(actor, p.branchId)
  let mime: string | null = null
  if (p.bytes) {
    if (p.bytes.length > MAX_STAMP_BYTES) throw new Error('The stamp must be 2 MB or smaller')
    mime = p.bytes[0] === 0x89 && p.bytes[1] === 0x50 ? 'image/png' : p.bytes[0] === 0xff && p.bytes[1] === 0xd8 ? 'image/jpeg' : null
    if (!mime) throw new Error('Upload the stamp as a PNG or JPG picture')
  }
  await tx.insert(hrPayrollSettings).values({ branchId, stamp: p.bytes, stampMime: mime, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: hrPayrollSettings.branchId, set: { stamp: p.bytes, stampMime: mime, updatedBy: actor.userId, updatedAt: new Date() } })
  await audit(tx, actor, { action: p.bytes ? 'upload' : 'remove', entity: 'hr_payslip_stamp', entityId: branchId })
}

/** The branch's own stamp, for its preview (payroll:read). */
export async function payslipStamp(tx: Tx, actor: Actor, branchId: string) {
  assertCan(actor, 'read', 'payroll')
  const b = branchOf(actor, branchId)
  const [r] = await tx.select({ stamp: hrPayrollSettings.stamp, mime: hrPayrollSettings.stampMime }).from(hrPayrollSettings).where(eq(hrPayrollSettings.branchId, b))
  return r?.stamp && r.mime ? { bytes: r.stamp, mime: r.mime } : null
}

/**
 * What a slip prints on (server's own connection, after the reader's access to the slip was checked): the letterhead
 * of the branch's chosen company (else the default company) and the stamp (the branch's own, else that company's).
 */
export async function payslipArt(sys: Tx, branchId: string): Promise<{ letterhead: string | null; stamp: string | null; company: string; contact: string }> {
  const [st] = await sys.select({ companyId: hrPayrollSettings.companyId, stamp: hrPayrollSettings.stamp, mime: hrPayrollSettings.stampMime }).from(hrPayrollSettings).where(eq(hrPayrollSettings.branchId, branchId))
  const [c] = (await sys.execute<{ id: string; name: string; legal_name: string; contact_phone: string | null; contact_email: string | null; is_default: boolean; letterhead: Buffer | null; letterhead_mime: string | null; stamp: Buffer | null; stamp_mime: string | null }>(sql`
    select id, name, legal_name, contact_phone, contact_email, is_default, letterhead, letterhead_mime, stamp, stamp_mime from letter_companies
    where (id = ${st?.companyId ?? null}::uuid and is_active) or is_default order by (id = ${st?.companyId ?? null}::uuid) desc nulls last limit 1`)).rows
  const data = (mime: string | null | undefined, b: Buffer | null | undefined) => (mime && b ? `data:${mime};base64,${Buffer.from(b).toString('base64')}` : null)
  return {
    letterhead: data(c?.letterhead_mime, c?.letterhead) ?? (c?.is_default !== false ? '/letterhead.jpg' : null),
    stamp: data(st?.mime, st?.stamp) ?? data(c?.stamp_mime, c?.stamp) ?? (c?.is_default !== false ? '/letters/stamp-signature.png' : null),
    company: c?.legal_name || c?.name || 'techcadd', contact: [c?.contact_phone, c?.contact_email].filter(Boolean).join('   ·   '),
  }
}

const rupees = (label: string) => z.coerce.number({ error: `${label}: enter an amount` }).min(0, `${label} cannot be below 0`).max(10_000_000, `${label} is too large`)
  .transform((v) => Math.round(v * 100))
const salaryInput = z.object({
  userId: z.string().regex(UUID, 'Pick an employee'),
  basic: rupees('Basic'), hra: rupees('House rent allowance'), conveyance: rupees('Conveyance').default(0), fuel: rupees('Fuel allowance').default(0), allowances: rupees('Other allowances'),
  pf: rupees('Employee PF'), esi: rupees('ESI'), profTax: rupees('Professional tax'), tds: rupees('Income tax'),
  payMode: z.enum(['cash', 'bank', 'upi', 'cheque'], { error: 'Pick how the salary is paid' }).default('bank'),
})
/** Rupees, as typed in the form (the server turns them into paise). */
export type SalaryInput = z.input<typeof salaryInput>

export type SalaryRow = { userId: string; name: string; empCode: string; designation: string | null; department: string | null; joiningDate: string | null; exitDate: string | null; headOffice: boolean
  salary: (Salary & { payMode: PayMode; gross: number; net: number; updatedAt: string }) | null }

/** Every employee of the branch who works there now (or left this year) and their salary (null: none set). */
export async function listSalaries(tx: Tx, actor: Actor, p: { branchId?: string | null; scope?: PayScope | null } = {}): Promise<SalaryRow[]> {
  assertCan(actor, 'read', 'payroll')
  const branchId = branchOf(actor, p.branchId)
  const scope = scopeOf(actor, p.scope)
  const rows = await tx.select({ e: hrEmployees, name: users.name, s: hrSalaries }).from(hrEmployees)
    .innerJoin(users, eq(users.id, hrEmployees.userId)).leftJoin(hrSalaries, eq(hrSalaries.userId, hrEmployees.userId))
    .where(and(eq(hrEmployees.branchId, branchId), sql`${users.deletedAt} IS NULL`, eq(hrEmployees.headOffice, scope === 'head'),
      sql`(${hrEmployees.isActive} OR (${hrEmployees.exitDate} IS NOT NULL AND ${hrEmployees.exitDate} >= date_trunc('year', now() at time zone 'Asia/Kolkata')))`))
    .orderBy(users.name)
  return rows.map(({ e, name, s }) => ({
    userId: e.userId, name, empCode: e.empCode, designation: e.designation, department: e.department,
    joiningDate: e.joiningDate ? String(e.joiningDate) : null, exitDate: e.exitDate ? String(e.exitDate) : null, headOffice: e.headOffice,
    salary: s ? { basic: s.basic, hra: s.hra, conveyance: s.conveyance, fuel: s.fuel, allowances: s.allowances, pf: s.pf, esi: s.esi, profTax: s.profTax, tds: s.tds, payMode: s.payMode as PayMode, gross: grossOf(s), net: grossOf(s) - fixedOf(s), updatedAt: s.updatedAt.toISOString() } : null,
  }))
}

/** One employee's monthly salary (paise) and how it is paid; null when none is set yet. */
export async function salaryOf(tx: Tx, actor: Actor, userId: string): Promise<(Salary & { payMode: PayMode }) | null> {
  assertCan(actor, 'read', 'payroll')
  if (!UUID.test(userId)) throw new Error('Employee not found')
  const [s] = await tx.select().from(hrSalaries).where(eq(hrSalaries.userId, userId))
  return s ? { basic: s.basic, hra: s.hra, conveyance: s.conveyance, fuel: s.fuel, allowances: s.allowances, pf: s.pf, esi: s.esi, profTax: s.profTax, tds: s.tds, payMode: s.payMode as PayMode } : null
}

/**
 * The payslips, by themselves (the daily "Monthly payroll" job): once a month has ended, its draft payroll is worked
 * out for every active branch (its staff) and for the core employees under head office, from the salaries, attendance,
 * leaves and late rules - the same as "Work out" on Payroll. A month already worked out (draft or locked) is left as it
 * is: HR checks the draft, adds bonus / deductions and the accountant locks it.
 */
export async function autoPayroll(sys: Tx, now: string = todayIST(), only?: string[]): Promise<{ month: string; made: number; skipped: number; noSalary: number; errors: string[] }> {
  const [y, m] = now.slice(0, 7).split('-').map(Number)
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7)
  const branchesNow = (await sys.execute<{ id: string; name: string; head: boolean }>(sql`
    select b.id, b.name, exists (select 1 from hr_employees e where e.branch_id = b.id and e.head_office) as head
    from branches b where ${only ? sql`b.id in ${sql.raw(`(${only.filter((x) => UUID.test(x)).map((x) => `'${x}'`).join(',') || 'null'})`)}` : sql`b.status = 'active'`} order by b.name`)).rows
  const out = { month: prev, made: 0, skipped: 0, noSalary: 0, errors: [] as string[] }
  // the payroll rules (RLS) ask for "Work out payroll": the panel works it out as head office, in this transaction only
  const role = (await sys.execute<{ r: string }>(sql`select coalesce(current_setting('app.role', true), '') as r`)).rows[0]?.r ?? ''
  await sys.execute(sql`select set_config('app.role', 'super_admin', true)`)
  for (const b of branchesNow) {
    for (const scope of (b.head ? ['branch', 'head'] : ['branch']) as PayScope[]) {
      if (await getRun(sys, b.id, prev, scope)) { out.skipped++; continue }
      // the system works it out as head office would (no person: "made by the panel" in the log)
      const system = { userId: null as unknown as string, role: 'super_admin', roles: ['super_admin'], branchId: b.id } as Actor
      try {
        await sys.execute(sql`savepoint autopay`)
        await preparePayroll(sys, system, { month: prev, branchId: b.id, scope })
        await sys.execute(sql`release savepoint autopay`)
        out.made++
      } catch (e) {
        await sys.execute(sql`rollback to savepoint autopay`)
        const msg = e instanceof Error ? e.message : String(e)
        if (/Nobody has a salary/.test(msg)) out.noSalary++
        else out.errors.push(`${b.name}${scope === 'head' ? ' (core)' : ''}: ${msg}`)
      }
    }
  }
  await sys.execute(sql`select set_config('app.role', ${role}, true)`)
  return out
}

export async function saveSalary(tx: Tx, actor: Actor, raw: SalaryInput) {
  assertCan(actor, 'update', 'payroll')
  const v = salaryInput.parse(raw)
  const [e] = await tx.select({ branchId: hrEmployees.branchId }).from(hrEmployees).where(eq(hrEmployees.userId, v.userId))
  if (!e) throw new Error('Employee not found')
  if (actor.role !== 'super_admin' && e.branchId !== actor.branchId) throw new Error('Employee not found')
  if (fixedOf(v) > grossOf(v)) throw new Error('The deductions are more than the salary')
  const { userId, ...money } = v
  const [head] = await tx.select({ h: hrEmployees.headOffice }).from(hrEmployees).where(eq(hrEmployees.userId, userId))
  if (head?.h && actor.role !== 'super_admin') throw new Error('This is a core employee (under head office): head office keeps their salary')
  const [before] = await tx.select().from(hrSalaries).where(eq(hrSalaries.userId, userId))
  await tx.insert(hrSalaries).values({ userId, branchId: e.branchId, ...money, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: hrSalaries.userId, set: { ...money, branchId: e.branchId, updatedBy: actor.userId, updatedAt: new Date() } })
  await audit(tx, actor, { action: before ? 'update' : 'create', entity: 'hr_salary', entityId: userId, before: before ? { ...before, updatedAt: undefined } : undefined, after: money })
  return { gross: grossOf(v), net: grossOf(v) - fixedOf(v) }
}

// ---- the month -----------------------------------------------------------------------------------------------------

export type PayslipRow = typeof hrPayslips.$inferSelect
export type PayrollRun = { id: string; status: 'draft' | 'locked'; createdAt: string; updatedAt: string; createdBy: string | null; lockedBy: string | null; lockedAt: string | null }
export type PayrollMonth = {
  month: string; branchId: string; scope: PayScope; today: string; ended: boolean; rules: PayrollRules
  run: PayrollRun | null; slips: PayslipRow[]
  totals: { employees: number; gross: number; earned: number; lop: number; bonus: number; deductions: number; net: number }
  /** employees who work that month but have no salary yet: left out of the payroll */
  noSalary: { userId: string; name: string; empCode: string }[]
  /** things to settle before locking */
  waiting: { leaves: number; corrections: number; noCheckout: number }
}

/** The employees who worked in the branch during a month (joined by its end, not gone before its start). */
async function monthEmployees(tx: Tx, branchId: string, month: string, scope: PayScope): Promise<(HrEmployeeLite & { salary: (Salary & { payMode: string }) | null; location: string })[]> {
  const { from, to } = monthBounds(month)
  const rows = await tx.select({
    userId: hrEmployees.userId, branchId: hrEmployees.branchId, branch: branches.name, location: sql<string>`coalesce(nullif(trim(${branches.city}), ''), ${branches.name})`, name: users.name, empCode: hrEmployees.empCode,
    designation: hrEmployees.designation, department: hrEmployees.department, cardUid: hrEmployees.cardUid, joiningDate: hrEmployees.joiningDate, exitDate: hrEmployees.exitDate,
    shiftStart: hrEmployees.shiftStart, shiftEnd: hrEmployees.shiftEnd, breakStart: hrEmployees.breakStart, breakEnd: hrEmployees.breakEnd,
    since: sql<string>`coalesce(${hrEmployees.joiningDate}, (${hrEmployees.createdAt} at time zone 'Asia/Kolkata')::date)::text`,
    s: hrSalaries,
  }).from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId)).innerJoin(branches, eq(branches.id, hrEmployees.branchId))
    .leftJoin(hrSalaries, eq(hrSalaries.userId, hrEmployees.userId))
    .where(and(eq(hrEmployees.branchId, branchId), sql`${users.deletedAt} IS NULL`, eq(hrEmployees.headOffice, scope === 'head'),
      sql`coalesce(${hrEmployees.joiningDate}, (${hrEmployees.createdAt} at time zone 'Asia/Kolkata')::date) <= ${to}::date`,
      sql`(${hrEmployees.exitDate} IS NULL OR ${hrEmployees.exitDate} >= ${from}::date)`,
      sql`(${hrEmployees.isActive} OR ${hrEmployees.exitDate} IS NOT NULL)`))
    .orderBy(users.name)
  return rows.map(({ s, ...r }) => ({ ...r, joiningDate: r.joiningDate ? String(r.joiningDate) : null, exitDate: r.exitDate ? String(r.exitDate) : null,
    salary: s ? { basic: s.basic, hra: s.hra, conveyance: s.conveyance, fuel: s.fuel, allowances: s.allowances, pf: s.pf, esi: s.esi, profTax: s.profTax, tds: s.tds, payMode: s.payMode } : null }))
}

const runOf = (r: typeof hrPayrollRuns.$inferSelect, names: Map<string, string>): PayrollRun => ({
  id: r.id, status: r.status === 'locked' ? 'locked' : 'draft', createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
  createdBy: r.createdBy ? names.get(r.createdBy) ?? null : null, lockedBy: r.lockedBy ? names.get(r.lockedBy) ?? null : null, lockedAt: r.lockedAt ? r.lockedAt.toISOString() : null,
})

async function getRun(tx: Tx, branchId: string, month: string, scope: PayScope) {
  const [r] = await tx.select().from(hrPayrollRuns).where(and(eq(hrPayrollRuns.branchId, branchId), eq(hrPayrollRuns.month, month), eq(hrPayrollRuns.scope, scope)))
  return r ?? null
}

const cleanMonth = (month: string | null | undefined, today: string) => {
  const m = month && MONTH.test(month) ? month : today.slice(0, 7)
  if (m > today.slice(0, 7)) throw new Error('That month has not come yet')
  return m
}

/** A month's payroll of a branch (payroll:read): the run (if made), its payslips, who has no salary, what is waiting. */
export async function payrollMonth(tx: Tx, actor: Actor, p: { month?: string | null; branchId?: string | null; scope?: PayScope | null }): Promise<PayrollMonth> {
  assertCan(actor, 'read', 'payroll')
  const today = todayIST()
  const month = cleanMonth(p.month, today)
  const branchId = branchOf(actor, p.branchId)
  const scope = scopeOf(actor, p.scope)
  const { from, to } = monthBounds(month)
  const [rules, run, emps] = [await payrollRules(tx, branchId), await getRun(tx, branchId, month, scope), await monthEmployees(tx, branchId, month, scope)]
  const slips = run ? await tx.select().from(hrPayslips).where(eq(hrPayslips.runId, run.id)).orderBy(hrPayslips.name) : []
  const ids = emps.map((e) => e.userId)
  const [leaves] = ids.length ? await tx.select({ n: sql<number>`count(*)::int` }).from(hrLeaves)
    .where(and(inArray(hrLeaves.userId, ids), eq(hrLeaves.status, 'pending'), sql`${hrLeaves.fromDay} <= ${to}::date AND ${hrLeaves.toDay} >= ${from}::date`)) : [{ n: 0 }]
  const [fixes] = ids.length ? await tx.select({ n: sql<number>`count(*)::int` }).from(hrCorrections)
    .where(and(inArray(hrCorrections.userId, ids), eq(hrCorrections.status, 'pending'), sql`${hrCorrections.day} BETWEEN ${from}::date AND ${to}::date`)) : [{ n: 0 }]
  const people = [run?.createdBy, run?.lockedBy].filter((x): x is string => !!x)
  const names = new Map(people.length ? (await tx.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, people))).map((u) => [u.id, u.name]) : [])
  const sum = (k: keyof PayslipRow) => slips.reduce((n, s) => n + Number(s[k] ?? 0), 0)
  return {
    month, branchId, scope, today, ended: to < today, rules,
    run: run ? runOf(run, names) : null, slips,
    totals: { employees: slips.length, gross: sum('gross'), earned: sum('earned'), lop: sum('lopAmount'), bonus: sum('bonus'),
      deductions: sum('pf') + sum('esi') + sum('profTax') + sum('tds') + sum('otherDeduction'), net: sum('netPay') },
    noSalary: emps.filter((e) => !e.salary).map((e) => ({ userId: e.userId, name: e.name, empCode: e.empCode })),
    waiting: { leaves: Number(leaves?.n ?? 0), corrections: Number(fixes?.n ?? 0), noCheckout: slips.reduce((n, s) => n + s.noCheckoutDays, 0) },
  }
}

/**
 * Makes the month's draft payroll, or works it out again from today's attendance and salaries (payroll:create). A
 * payslip keeps the bonus, deduction and note given to it. A locked month is never touched.
 */
export async function preparePayroll(tx: Tx, actor: Actor, p: { month: string; branchId?: string | null; scope?: PayScope | null }) {
  assertCan(actor, 'create', 'payroll')
  const today = todayIST()
  const month = cleanMonth(p.month, today)
  const branchId = branchOf(actor, p.branchId)
  const scope = scopeOf(actor, p.scope)
  const { from, to } = monthBounds(month)
  let run = await getRun(tx, branchId, month, scope)
  if (run?.status === 'locked') throw new Error('This month’s payroll is locked. Unlock it first to work it out again.')
  const [rules, att, emps] = [await payrollRules(tx, branchId), await branchRules(tx, branchId), (await monthEmployees(tx, branchId, month, scope)).filter((e) => e.salary)]
  if (!emps.length) throw new Error('Nobody has a salary yet: set the salaries first (Salaries tab)')
  if (!run) [run] = await tx.insert(hrPayrollRuns).values({ branchId, month, scope, createdBy: actor.userId }).returning()
  else await tx.update(hrPayrollRuns).set({ updatedAt: new Date() }).where(eq(hrPayrollRuns.id, run.id))
  const old = new Map((await tx.select().from(hrPayslips).where(eq(hrPayslips.runId, run.id))).map((s) => [s.userId, s]))
  const rows = await buildRows(tx, emps, from, to, today)
  const byEmp = new Map<string, AttRow[]>()
  for (const r of rows) (byEmp.get(r.userId) ?? byEmp.set(r.userId, []).get(r.userId)!).push(r)
  const keep = new Set<string>()
  for (const e of emps) {
    const s = e.salary!
    const d = countDays(byEmp.get(e.userId) ?? [], { month, today, weeklyOff: att.weeklyOff, rules, since: e.since, exitDate: e.exitDate, userId: e.userId, trackedFrom: att.attendanceFrom })
    const prev = old.get(e.userId)
    let adj = { bonus: prev?.bonus ?? 0, otherDeduction: prev?.otherDeduction ?? 0 }
    let pay = payOf(s, d, adj)
    if (pay.netPay < 0) { adj = { ...adj, otherDeduction: Math.max(0, adj.otherDeduction + pay.netPay) }; pay = payOf(s, d, adj) }
    if (pay.netPay < 0) pay = { ...pay, pf: 0, esi: 0, profTax: 0, tds: 0, netPay: pay.earned + pay.bonus - pay.otherDeduction }
    const v = { runId: run.id, userId: e.userId, branchId, month, released: false, head: scope === 'head', empCode: e.empCode, name: e.name, designation: e.designation, department: e.department,
      ...d, basic: s.basic, hra: s.hra, conveyance: s.conveyance, fuel: s.fuel, allowances: s.allowances, ...pay, adjustNote: prev?.adjustNote ?? null,
      payMode: s.payMode, joiningDate: e.joiningDate, location: e.location, updatedAt: new Date() }
    if (prev) await tx.update(hrPayslips).set(v).where(eq(hrPayslips.id, prev.id))
    else await tx.insert(hrPayslips).values(v)
    keep.add(e.userId)
  }
  // anyone no longer in the month (salary removed, profile moved) drops out of the draft
  const gone = [...old.values()].filter((s) => !keep.has(s.userId)).map((s) => s.id)
  if (gone.length) await tx.delete(hrPayslips).where(inArray(hrPayslips.id, gone))
  await audit(tx, actor, { action: old.size ? 'update' : 'create', entity: 'hr_payroll', entityId: run.id, after: { month, branchId, scope, payslips: keep.size, dropped: gone.length } })
  return { runId: run.id, payslips: keep.size }
}

const adjustInput = z.object({
  id: z.string().regex(UUID, 'Payslip not found'),
  bonus: rupees('Bonus'), otherDeduction: rupees('Other deduction'),
  note: z.string().trim().max(300, 'The note is at most 300 letters').optional().nullable(),
})
export type AdjustInput = z.input<typeof adjustInput>

/** A bonus or another deduction (advance, fine) on one payslip of a draft, with a note saying why (payroll:create). */
export async function adjustPayslip(tx: Tx, actor: Actor, raw: AdjustInput) {
  assertCan(actor, 'create', 'payroll')
  const v = adjustInput.parse(raw)
  const [s] = await tx.select().from(hrPayslips).where(eq(hrPayslips.id, v.id))
  if (!s) throw new Error('Payslip not found')
  if (s.released) throw new Error('This month’s payroll is locked')
  if ((v.bonus || v.otherDeduction) && !v.note) throw new Error('Write a note saying what the bonus / deduction is for')
  const pay = payOf(s, { monthDays: s.monthDays, paidDays: Number(s.paidDays) }, { bonus: v.bonus, otherDeduction: v.otherDeduction })
  if (pay.netPay < 0) throw new Error('The deductions are more than the pay')
  const [u] = await tx.update(hrPayslips).set({ bonus: v.bonus, otherDeduction: v.otherDeduction, adjustNote: v.note || null, netPay: pay.netPay, updatedAt: new Date() })
    .where(and(eq(hrPayslips.id, v.id), eq(hrPayslips.released, false))).returning({ id: hrPayslips.id })
  if (!u) throw new Error('You cannot change this payslip')
  await audit(tx, actor, { action: 'update', entity: 'hr_payslip', entityId: s.id, before: { bonus: s.bonus, otherDeduction: s.otherDeduction, note: s.adjustNote }, after: { bonus: v.bonus, otherDeduction: v.otherDeduction, note: v.note ?? null } })
  return { netPay: pay.netPay }
}

async function runById(tx: Tx, id: string) {
  if (!UUID.test(id)) throw new Error('Payroll not found')
  const [r] = await tx.select().from(hrPayrollRuns).where(eq(hrPayrollRuns.id, id))
  if (!r) throw new Error('Payroll not found')
  return r
}

/** Locks a month (payroll:approve) once it is over: nothing changes any more; the payslips are released. */
export async function lockPayroll(tx: Tx, actor: Actor, id: string) {
  assertCan(actor, 'approve', 'payroll')
  const r = await runById(tx, id)
  if (r.status === 'locked') throw new Error('Already locked')
  if (monthBounds(r.month).to >= todayIST()) throw new Error('A month is locked after it is over (from the 1st of the next month)')
  const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(hrPayslips).where(eq(hrPayslips.runId, id))
  if (!n) throw new Error('This payroll has no payslips')
  await tx.update(hrPayrollRuns).set({ status: 'locked', lockedBy: actor.userId, lockedAt: new Date(), updatedAt: new Date() }).where(eq(hrPayrollRuns.id, id))
  await tx.update(hrPayslips).set({ released: true }).where(eq(hrPayslips.runId, id))
  await audit(tx, actor, { action: 'approve', entity: 'hr_payroll', entityId: id, after: { month: r.month, branchId: r.branchId, payslips: Number(n) } })
  return { payslips: Number(n) }
}

/** Unlocks a locked month to correct it (payroll:cancel, head office by default), with the reason. */
export async function unlockPayroll(tx: Tx, actor: Actor, id: string, reason: string) {
  assertCan(actor, 'cancel', 'payroll')
  const why = String(reason ?? '').trim()
  if (why.length < 3) throw new Error('Write why it is unlocked (at least 3 letters)')
  const r = await runById(tx, id)
  if (r.status !== 'locked') throw new Error('This payroll is not locked')
  await tx.update(hrPayrollRuns).set({ status: 'draft', lockedBy: null, lockedAt: null, updatedAt: new Date() }).where(eq(hrPayrollRuns.id, id))
  await tx.update(hrPayslips).set({ released: false }).where(eq(hrPayslips.runId, id))
  await audit(tx, actor, { action: 'cancel', entity: 'hr_payroll', entityId: id, after: { month: r.month, branchId: r.branchId, reason: why.slice(0, 300) } })
}

/** Deletes a draft (payroll:create). */
export async function deletePayroll(tx: Tx, actor: Actor, id: string) {
  assertCan(actor, 'create', 'payroll')
  const r = await runById(tx, id)
  if (r.status === 'locked') throw new Error('A locked payroll cannot be deleted')
  const [d] = await tx.delete(hrPayrollRuns).where(and(eq(hrPayrollRuns.id, id), eq(hrPayrollRuns.status, 'draft'))).returning({ id: hrPayrollRuns.id })
  if (!d) throw new Error('You cannot delete this payroll')
  await audit(tx, actor, { action: 'delete', entity: 'hr_payroll', entityId: id, before: { month: r.month, branchId: r.branchId } })
}

// ---- payslips ------------------------------------------------------------------------------------------------------

export type MyPayslip = { id: string; month: string; netPay: number; paidDays: number; monthDays: number }

/** One's own released payslips, newest first (no tick: RLS shows only one's own released ones). */
export async function myPayslips(tx: Tx, actor: Actor): Promise<MyPayslip[]> {
  const rows = await tx.select({ id: hrPayslips.id, month: hrPayslips.month, netPay: hrPayslips.netPay, paidDays: hrPayslips.paidDays, monthDays: hrPayslips.monthDays })
    .from(hrPayslips).where(and(eq(hrPayslips.userId, actor.userId), eq(hrPayslips.released, true))).orderBy(sql`${hrPayslips.month} desc`).limit(36)
  return rows.map((r) => ({ ...r, paidDays: Number(r.paidDays) }))
}

export type PayslipView = PayslipRow & { branchName: string; branchAddress: string | null; branchPhone: string | null; lockedAt: string | null }

/** One payslip: one's own once released, or anyone's with "See payroll" (RLS decides which rows exist at all). */
export async function getPayslip(tx: Tx, actor: Actor, id: string): Promise<PayslipView | null> {
  if (!UUID.test(id)) return null
  const [r] = await tx.select({ s: hrPayslips, b: { name: branches.name, address: branches.address, phone: branches.phone, city: branches.city } })
    .from(hrPayslips).innerJoin(branches, eq(branches.id, hrPayslips.branchId)).where(eq(hrPayslips.id, id))
  if (!r) return null
  if (r.s.userId !== actor.userId) assertCan(actor, 'read', 'payroll')
  else if (!r.s.released && !can(actor, 'read', 'payroll')) return null
  const [run] = await tx.select({ lockedAt: hrPayrollRuns.lockedAt }).from(hrPayrollRuns).where(eq(hrPayrollRuns.id, r.s.runId))
  return { ...r.s, branchName: r.b.name, branchAddress: [r.b.address, r.b.city].filter(Boolean).join(', ') || null, branchPhone: r.b.phone ?? null, lockedAt: run?.lockedAt ? run.lockedAt.toISOString() : null }
}

function csvCell(v: unknown) {
  let s = String(v ?? '')
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const amt = (paise: number) => (paise / 100).toFixed(2)

/** The month's payroll as a CSV sheet (payroll:export). */
export async function payrollSheet(tx: Tx, actor: Actor, p: { month?: string | null; branchId?: string | null; scope?: PayScope | null }) {
  assertCan(actor, 'export', 'payroll')
  const m = await payrollMonth(tx, actor, p)
  if (!m.run) throw new Error('This month has no payroll yet')
  const head = ['Employee Code', 'Employee Name', 'Designation', 'Department', 'Pay Days', 'Paid Days', 'Loss of Pay Days', 'Absent', 'Unpaid Leave', 'Paid Leave', 'Half Days', 'Short Days', 'Late Days', 'Late LOP Days',
    'Basic', 'HRA', 'Conveyance', 'Fuel Allowance', 'Other Allowances', 'Gross', 'Earned', 'Loss of Pay', 'Bonus', 'PF', 'ESI', 'Professional Tax', 'Income Tax (TDS)', 'Other Deduction', 'Note', 'Net Pay', 'Mode']
  const lines = m.slips.map((s) => [s.empCode, s.name, s.designation ?? '', s.department ?? '', s.monthDays, s.paidDays, s.lopDays, s.absentDays, s.unpaidLeaveDays, s.paidLeaveDays, s.halfDays, s.shortDays, s.lateDays, s.lateLopDays,
    amt(s.basic), amt(s.hra), amt(s.conveyance), amt(s.fuel), amt(s.allowances), amt(s.gross), amt(s.earned), amt(s.lopAmount), amt(s.bonus), amt(s.pf), amt(s.esi), amt(s.profTax), amt(s.tds), amt(s.otherDeduction), s.adjustNote ?? '', amt(s.netPay), PAY_MODES[s.payMode as PayMode] ?? s.payMode])
  await audit(tx, actor, { action: 'export', entity: 'hr_payroll', entityId: m.run.id, after: { month: m.month, branchId: m.branchId, rows: lines.length } })
  return { csv: '﻿' + [head, ...lines].map((l) => l.map(csvCell).join(',')).join('\r\n'), name: `payroll_${m.month}${m.scope === 'head' ? '_head-office' : ''}.csv` }
}
