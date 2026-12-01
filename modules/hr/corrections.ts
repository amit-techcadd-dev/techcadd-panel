// Attendance corrections (migration 0134): an employee asks from My HR to fix a day they forgot to tap or the reader was
// off; someone with "Approve corrections" approves (the times are written like Edit times, source 'edit') or turns it
// down. Nobody decides their own. Also the Monthly summary of Staff Attendance (one row per employee for a month).
import { and, eq, inArray, sql } from 'drizzle-orm'
import { assertCan, can } from '@/lib/auth/permissions'
import { audit } from '@/lib/audit'
import { hrCorrections, hrEmployees } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { applyTimes, assertNotHead, buildRows, cleanTime, employeeOf, listEmployees } from './attendance'
import { duration } from './days'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f-]{36}$/i

export type CorrectionRow = {
  id: string; userId: string; name: string; empCode: string; branchId: string; day: string
  checkIn: string | null; checkOut: string | null; reason: string; status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  requestedAt: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null
  /** what the day holds now (to compare with what is asked) */
  nowIn: string | null; nowOut: string | null
}

async function rowsOf(tx: Tx, where: ReturnType<typeof sql>, limit = 200): Promise<CorrectionRow[]> {
  const res = await tx.execute<Record<string, unknown>>(sql`
    select c.id, c.user_id, u.name, e.emp_code, c.branch_id, c.day::text as day, c.check_in, c.check_out, c.reason, c.status,
      to_json(c.requested_at) #>> '{}' as requested_at, d.name as decided_by, to_json(c.decided_at) #>> '{}' as decided_at, c.decision_note,
      a.check_in as now_in, a.check_out as now_out
    from hr_corrections c join users u on u.id = c.user_id left join hr_employees e on e.user_id = c.user_id
      left join users d on d.id = c.decided_by left join hr_attendance a on a.user_id = c.user_id and a.day = c.day
    where ${where}
    order by (c.status = 'pending') desc, c.day desc, c.requested_at desc limit ${limit}`)
  return res.rows.map((r) => ({
    id: String(r.id), userId: String(r.user_id), name: String(r.name), empCode: String(r.emp_code ?? ''), branchId: String(r.branch_id), day: String(r.day),
    checkIn: (r.check_in as string) ?? null, checkOut: (r.check_out as string) ?? null, reason: String(r.reason), status: r.status as CorrectionRow['status'],
    requestedAt: String(r.requested_at), decidedBy: (r.decided_by as string) ?? null, decidedAt: (r.decided_at as string) ?? null, decisionNote: (r.decision_note as string) ?? null,
    nowIn: (r.now_in as string) ?? null, nowOut: (r.now_out as string) ?? null,
  }))
}

/** One's own requests (My HR). */
export async function myCorrections(tx: Tx, actor: Actor) {
  return rowsOf(tx, sql`c.user_id = ${actor.userId}`, 50)
}

/** The branch's requests for Staff Attendance (staff:read, staff:attendance or staff:correct): waiting first, then the last 60 days. */
export async function listCorrections(tx: Tx, actor: Actor, p: { branchId?: string | null } = {}) {
  if (!can(actor, 'correct', 'staff') && !can(actor, 'attendance', 'staff')) assertCan(actor, 'read', 'staff')
  const branch = actor.role === 'super_admin' ? (p.branchId && UUID.test(p.branchId) ? p.branchId : null) : actor.branchId
  const since = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10)
  return rowsOf(tx, sql`(c.status = 'pending' or c.day >= ${since}) ${branch ? sql`and c.branch_id = ${branch}` : sql``}`)
}

/** An employee asks to fix one of their own days (no tick: anyone with an HR profile, for themselves). */
export async function requestCorrection(tx: Tx, actor: Actor, p: { day: string; checkIn?: string | null; checkOut?: string | null; reason: string }) {
  if (!ISO.test(p.day)) throw new Error('Pick the day')
  if (p.day > todayIST()) throw new Error('That day has not come yet')
  const [me] = await tx.select({ branchId: hrEmployees.branchId, isActive: hrEmployees.isActive }).from(hrEmployees).where(eq(hrEmployees.userId, actor.userId))
  if (!me) throw new Error('You have no HR profile: ask HR')
  const checkIn = cleanTime(p.checkIn, 'Check-in'), checkOut = cleanTime(p.checkOut, 'Check-out')
  if (!checkIn && !checkOut) throw new Error('Give the check-in and / or the check-out time')
  if (checkIn && checkOut && checkOut <= checkIn) throw new Error('The check-out must be after the check-in')
  const reason = String(p.reason ?? '').trim()
  if (reason.length < 3) throw new Error('Say why (at least 3 letters)')
  const [open] = await tx.select({ id: hrCorrections.id }).from(hrCorrections).where(and(eq(hrCorrections.userId, actor.userId), eq(hrCorrections.day, p.day), eq(hrCorrections.status, 'pending')))
  if (open) throw new Error('You already asked to correct this day: wait for HR, or cancel that request first')
  const [c] = await tx.insert(hrCorrections).values({ userId: actor.userId, branchId: me.branchId, day: p.day, checkIn, checkOut, reason: reason.slice(0, 500) }).returning({ id: hrCorrections.id })
  await audit(tx, actor, { action: 'create', entity: 'hr_correction', entityId: c.id, after: { day: p.day, checkIn, checkOut, reason } })
  return c
}

export async function cancelCorrection(tx: Tx, actor: Actor, id: string) {
  if (!UUID.test(id)) throw new Error('Request not found')
  const [c] = await tx.select().from(hrCorrections).where(eq(hrCorrections.id, id)).for('update')
  if (!c || c.userId !== actor.userId) throw new Error('Request not found')
  if (c.status !== 'pending') throw new Error('Only a waiting request can be cancelled')
  await tx.update(hrCorrections).set({ status: 'cancelled', decidedAt: new Date() }).where(eq(hrCorrections.id, id))
  await audit(tx, actor, { action: 'cancel', entity: 'hr_correction', entityId: id })
}

/**
 * Approve (the times asked for are written: what was not asked keeps the day's current time) or turn down (note
 * required). staff:correct; never one's own request.
 */
export async function decideCorrection(tx: Tx, actor: Actor, p: { id: string; approve: boolean; note?: string | null }) {
  assertCan(actor, 'correct', 'staff')
  if (!UUID.test(p.id)) throw new Error('Request not found')
  const [c] = await tx.select().from(hrCorrections).where(eq(hrCorrections.id, p.id)).for('update')
  if (!c) throw new Error('Request not found')
  if (c.userId === actor.userId) throw new Error('Nobody decides their own correction: someone else in HR or head office does')
  if (c.status !== 'pending') throw new Error('This request has already been decided')
  await assertNotHead(tx, actor, c.userId, 'their attendance corrections')
  const note = String(p.note ?? '').trim().slice(0, 500) || null
  const day = String(c.day)
  if (p.approve) {
    const e = await employeeOf(tx, c.userId)
    const [cur] = await tx.execute<{ check_in: string | null; check_out: string | null }>(sql`select check_in, check_out from hr_attendance where user_id = ${c.userId} and day = ${day}`).then((r) => r.rows)
    const checkIn = c.checkIn ?? cur?.check_in ?? null
    const checkOut = c.checkOut ?? cur?.check_out ?? null
    if (checkIn && checkOut && checkOut <= checkIn) throw new Error('With this correction the check-out would come before the check-in: turn it down, or fix the day with Edit times')
    await applyTimes(tx, actor, e, day, checkIn, checkOut, `Correction approved: ${c.reason}`.slice(0, 500))
  } else if (!note) {
    throw new Error('Say why it is turned down')
  }
  await tx.update(hrCorrections).set({ status: p.approve ? 'approved' : 'rejected', decidedBy: actor.userId, decidedAt: new Date(), decisionNote: note }).where(eq(hrCorrections.id, c.id))
  await audit(tx, actor, { action: p.approve ? 'approve' : 'reject', entity: 'hr_correction', entityId: c.id, after: { day, note } })
  return { day }
}

/** Waiting requests (the bell): those the actor may decide. */
export async function waitingCorrections(tx: Tx, actor: Actor) {
  const all = actor.role === 'super_admin' && !actor.branchId
  const r = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from hr_corrections where status = 'pending' and user_id <> ${actor.userId} and (${all} or branch_id = ${actor.branchId})`)).rows[0]
  return Number(r?.n ?? 0)
}

// ---- Monthly summary ---------------------------------------------------------------------------------------------

export type MonthRow = {
  userId: string; name: string; empCode: string; branch: string; department: string | null
  present: number; full: number; half: number; short: number; absent: number; noCheckOut: number; off: number
  leave: Record<string, number>; leaveDays: number; late: number; deductionMins: number; workedMins: number; corrections: number
}
export type MonthSummary = { month: string; from: string; to: string; branchId: string | null; rows: MonthRow[]; leaveKinds: string[] }

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

/** One row per employee for a month (staff:read or staff:attendance): days of each kind, leave by type, late days, time deducted and worked. */
export async function monthlySummary(tx: Tx, actor: Actor, p: { month?: string | null; branchId?: string | null }): Promise<MonthSummary> {
  if (!can(actor, 'attendance', 'staff')) assertCan(actor, 'read', 'staff')
  const today = todayIST()
  const month = p.month && MONTH.test(p.month) && p.month <= today.slice(0, 7) ? p.month : today.slice(0, 7)
  const [y, m] = month.split('-').map(Number)
  const from = `${month}-01`
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  const to = last > today ? today : last
  const branchId = actor.role === 'super_admin' ? (p.branchId && UUID.test(p.branchId) ? p.branchId : null) : actor.branchId
  const emps = await listEmployees(tx, actor, branchId)
  const rows = await buildRows(tx, emps, from, to, today)
  const ids = emps.map((e) => e.userId)
  const fixes = ids.length ? await tx.select({ userId: hrCorrections.userId, n: sql<number>`count(*)::int` }).from(hrCorrections)
    .where(and(inArray(hrCorrections.userId, ids), eq(hrCorrections.status, 'approved'), sql`${hrCorrections.day} BETWEEN ${from} AND ${to}`)).groupBy(hrCorrections.userId) : []
  const fixBy = new Map(fixes.map((f) => [f.userId, Number(f.n)]))
  const kinds = new Set<string>()
  const out = new Map<string, MonthRow>(emps.map((e) => [e.userId, {
    userId: e.userId, name: e.name, empCode: e.empCode, branch: e.branch, department: e.department,
    present: 0, full: 0, half: 0, short: 0, absent: 0, noCheckOut: 0, off: 0, leave: {}, leaveDays: 0, late: 0, deductionMins: 0, workedMins: 0, corrections: fixBy.get(e.userId) ?? 0,
  }]))
  for (const r of rows) {
    const o = out.get(r.userId)!
    const t = r.info.type
    if ((r.checkIn && t !== 'Location Not Confirmed') || t === 'Marked Present') o.present++
    if (t === 'Full Day') o.full++
    if (t === 'Half Day') o.half++
    if (t === 'Short Day') o.short++
    if (t === 'Absent') o.absent++
    if (t === 'No Check-Out') o.noCheckOut++
    if (r.info.tone === 'off') o.off++
    if (r.info.tone === 'leave' && r.leave) {
      const k = r.leave.typeName ?? (r.leave.kind === 'paid' ? 'Paid leave' : 'Unpaid leave')
      const n = r.leave.halfDay ? 0.5 : 1
      o.leave[k] = (o.leave[k] ?? 0) + n
      o.leaveDays += n
      kinds.add(k)
    }
    if (r.info.timing.lateMins > 0) o.late++
    o.deductionMins += r.info.deductionMins
    o.workedMins += r.info.workedMins
  }
  return { month, from, to, branchId, rows: [...out.values()].sort((a, b) => a.name.localeCompare(b.name)), leaveKinds: [...kinds].sort() }
}

function csvCell(v: unknown) {
  let s = String(v ?? '')
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** The monthly summary as a CSV sheet (staff:export). */
export async function monthlySummarySheet(tx: Tx, actor: Actor, p: { month?: string | null; branchId?: string | null }) {
  assertCan(actor, 'export', 'staff')
  const s = await monthlySummary(tx, actor, p)
  const head = ['Employee Code', 'Employee Name', 'Branch', 'Department', 'Days Present', 'Full Days', 'Half Days', 'Short Days', 'Absent', 'No Check-Out', 'Weekly Off / Holiday',
    ...s.leaveKinds, 'Leave Days', 'Late Days', 'Time Deducted (min)', 'Time Deducted', 'Hours Worked', 'Corrections Approved']
  const lines = s.rows.map((r) => [r.empCode, r.name, r.branch, r.department ?? '', r.present, r.full, r.half, r.short, r.absent, r.noCheckOut, r.off,
    ...s.leaveKinds.map((k) => r.leave[k] ?? 0), r.leaveDays, r.late, r.deductionMins, r.deductionMins ? duration(r.deductionMins) : '', duration(r.workedMins), r.corrections])
  await audit(tx, actor, { action: 'export', entity: 'hr_month_summary', after: { month: s.month, branchId: s.branchId, rows: lines.length } })
  return { csv: '﻿' + [head, ...lines].map((l) => l.map(csvCell).join(',')).join('\r\n'), name: `attendance-summary_${s.month}.csv` }
}

