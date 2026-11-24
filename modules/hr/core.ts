// HR building blocks used by every HR screen and by the card readers / kiosk: the branch's rules, finding an employee
// by card, code or e-mail, and the one place a check-in / check-out is recorded (recordTap).
import { and, eq, inArray, sql } from 'drizzle-orm'
import { hrAttendance, hrEmployees, hrHolidays, hrLeaves, hrLeaveTypes, hrSettings, hrShiftDays, users } from '@/lib/db/schema'
import type { Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { daysBetween, normalizeCard, TAP_GAP_SECONDS, type LeaveOnDay } from './days'

/** graceMins: a check-in at most this many minutes late is On time (0 = to the minute). */
/** leaveRecommenders: the roles whose people allow a leave before HR decides (the leave chain, 0139). */
export type HrRules = { weeklyOff: number[]; paidLeavesYear: number; graceMins: number; leaveRecommenders: string[] }
export const DEFAULT_RULES: HrRules = { weeklyOff: [0], paidLeavesYear: 12, graceMins: 0, leaveRecommenders: ['counselor', 'academic_manager'] }

/** India time now: the day (YYYY-MM-DD) and the time of day (HH:MM:SS). The server clock decides, never the device. */
export function nowIST(at: Date = new Date()) {
  const s = new Date(at.getTime() + 330 * 60_000).toISOString()
  return { day: todayIST(at), time: s.slice(11, 19) }
}

export async function branchRules(tx: Tx, branchId: string): Promise<HrRules> {
  const [r] = await tx.select().from(hrSettings).where(eq(hrSettings.branchId, branchId))
  return r ? { weeklyOff: r.weeklyOff.map(Number), paidLeavesYear: Number(r.paidLeavesYear), graceMins: Number(r.graceMins ?? 0), leaveRecommenders: r.leaveRecommenders ?? [] } : { ...DEFAULT_RULES, leaveRecommenders: [...DEFAULT_RULES.leaveRecommenders] }
}

/** Holidays of a branch (its own and every branch's) between two days: day -> name. */
export async function holidaysBetween(tx: Tx, branchId: string, from: string, to: string): Promise<Map<string, string>> {
  const rows = await tx.select({ day: hrHolidays.day, name: hrHolidays.name }).from(hrHolidays)
    .where(sql`(${hrHolidays.branchId} IS NULL OR ${hrHolidays.branchId} = ${branchId}) AND ${hrHolidays.day} BETWEEN ${from} AND ${to}`)
  return new Map(rows.map((r) => [String(r.day), r.name]))
}

export type EmployeeHit = { userId: string; branchId: string; name: string; empCode: string; cardUid: string | null; isActive: boolean }

/** An active employee of the branch by card number, employee code or login e-mail (what the kiosk accepts). */
export async function findEmployee(tx: Tx, branchId: string, raw: string): Promise<EmployeeHit | null> {
  const q = String(raw ?? '').trim()
  if (!q) return null
  const card = normalizeCard(q)
  const rows = await tx.select({ userId: hrEmployees.userId, branchId: hrEmployees.branchId, name: users.name, empCode: hrEmployees.empCode, cardUid: hrEmployees.cardUid, isActive: hrEmployees.isActive })
    .from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId))
    .where(and(eq(hrEmployees.branchId, branchId), sql`${users.deletedAt} IS NULL AND ${users.isActive}`,
      sql`(lower(${hrEmployees.empCode}) = lower(${q}) OR lower(${users.email}) = lower(${q}) OR (${card.length >= 4} AND ${hrEmployees.cardUid} = ${card}))`))
    .limit(2)
  return rows.length === 1 && rows[0].isActive ? rows[0] : null
}

export type TapResult = { result: 'IN' | 'OUT' | 'DONE' | 'TOO_SOON'; time: string; day: string; checkIn: string | null; checkOut: string | null }

/**
 * Records a tap for today: no record -> check-in; checked in -> check-out; both -> "already done". A second tap within
 * TAP_GAP_SECONDS of the last one is ignored (a card left on the reader). The row is locked, so two readers tapped at
 * once cannot both check in. Runs as the kiosk (RLS), staff, or the system (card readers).
 */
export async function recordTap(tx: Tx, p: {
  userId: string; branchId: string; source: 'reader' | 'kiosk' | 'manual'; readerId?: string | null
  lat?: number | null; lng?: number | null; photoId?: string | null; at?: Date
}): Promise<TapResult> {
  const { day, time } = nowIST(p.at)
  const loc = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const [cur] = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, p.userId), eq(hrAttendance.day, day))).for('update')
  const secs = (t: string) => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + s }
  const last = cur?.checkOut ?? cur?.checkIn
  if (last && secs(time) - secs(last) < TAP_GAP_SECONDS && secs(time) >= secs(last)) return { result: 'TOO_SOON', time, day, checkIn: cur!.checkIn, checkOut: cur!.checkOut }

  if (!cur || !cur.checkIn) {
    const v = { checkIn: time, inSource: p.source, inReaderId: p.readerId ?? null, inLat: loc(p.lat), inLng: loc(p.lng), inPhotoId: p.photoId ?? null }
    if (cur) await tx.update(hrAttendance).set(v).where(eq(hrAttendance.id, cur.id))
    else await tx.insert(hrAttendance).values({ userId: p.userId, branchId: p.branchId, day, ...v })
    return { result: 'IN', time, day, checkIn: time, checkOut: null }
  }
  if (!cur.checkOut) {
    await tx.update(hrAttendance).set({ checkOut: time, outSource: p.source, outReaderId: p.readerId ?? null, outLat: loc(p.lat), outLng: loc(p.lng), outPhotoId: p.photoId ?? null }).where(eq(hrAttendance.id, cur.id))
    return { result: 'OUT', time, day, checkIn: cur.checkIn, checkOut: time }
  }
  return { result: 'DONE', time, day, checkIn: cur.checkIn, checkOut: cur.checkOut }
}

/** Approved leaves of these people overlapping from..to: userId -> day -> the leave on that day. */
export async function leavesBetween(tx: Tx, userIds: string[], from: string, to: string): Promise<Map<string, Map<string, NonNullable<LeaveOnDay>>>> {
  const out = new Map<string, Map<string, NonNullable<LeaveOnDay>>>()
  if (!userIds.length) return out
  const rows = await tx.select({ userId: hrLeaves.userId, fromDay: hrLeaves.fromDay, toDay: hrLeaves.toDay, kind: hrLeaves.kind, halfDay: hrLeaves.halfDay, typeName: hrLeaveTypes.name }).from(hrLeaves)
    .innerJoin(hrLeaveTypes, eq(hrLeaveTypes.id, hrLeaves.leaveTypeId))
    .where(sql`${hrLeaves.status} = 'approved' AND ${inArray(hrLeaves.userId, userIds)} AND ${hrLeaves.fromDay} <= ${to} AND ${hrLeaves.toDay} >= ${from}`)
  for (const r of rows) {
    const m = out.get(r.userId) ?? new Map()
    for (const d of daysBetween(String(r.fromDay) < from ? from : String(r.fromDay), String(r.toDay) > to ? to : String(r.toDay))) m.set(d, { kind: r.kind as 'paid' | 'unpaid', halfDay: r.halfDay, typeName: r.typeName })
    out.set(r.userId, m)
  }
  return out
}

/** Special-day shifts of these people between from..to: userId -> day -> shift. */
export async function shiftDaysBetween(tx: Tx, userIds: string[], from: string, to: string): Promise<Map<string, Map<string, { shiftStart: string; shiftEnd: string }>>> {
  const out = new Map<string, Map<string, { shiftStart: string; shiftEnd: string }>>()
  if (!userIds.length) return out
  const rows = await tx.select().from(hrShiftDays).where(sql`${inArray(hrShiftDays.userId, userIds)} AND ${hrShiftDays.day} BETWEEN ${from} AND ${to}`)
  for (const r of rows) {
    const m = out.get(r.userId) ?? new Map()
    m.set(String(r.day), { shiftStart: r.shiftStart, shiftEnd: r.shiftEnd })
    out.set(r.userId, m)
  }
  return out
}

/** The paid leaves a year one employee gets: their own number, else the branch's. */
export const allowanceOf = (emp: { paidLeavesYear: number | null }, rules: HrRules) => (emp.paidLeavesYear ?? rules.paidLeavesYear)

/** Approved paid-leave days taken (and pending) by each person in a calendar year. */
export async function paidLeaveUsed(tx: Tx, userIds: string[], year: number): Promise<Map<string, { used: number; pending: number }>> {
  const out = new Map<string, { used: number; pending: number }>()
  if (!userIds.length) return out
  const rows = await tx.select({ userId: hrLeaves.userId, status: hrLeaves.status, days: sql<number>`sum(${hrLeaves.days})::float` }).from(hrLeaves)
    .where(sql`${hrLeaves.kind} = 'paid' AND ${hrLeaves.status} IN ('approved', 'pending') AND ${inArray(hrLeaves.userId, userIds)} AND extract(year FROM ${hrLeaves.fromDay}) = ${year}`)
    .groupBy(hrLeaves.userId, hrLeaves.status)
  for (const r of rows) {
    const v = out.get(r.userId) ?? { used: 0, pending: 0 }
    if (r.status === 'approved') v.used += Number(r.days); else v.pending += Number(r.days)
    out.set(r.userId, v)
  }
  return out
}
