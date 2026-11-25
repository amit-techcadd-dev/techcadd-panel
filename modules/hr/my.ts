// My HR: what one employee sees of themselves. Profile, today's in / out, a month's calendar (weekly off, holidays,
// leaves, marked present and special-day shifts all counted, days before joining blank), the month's totals, the
// paid-leave balance and their leave applications. Needs no tick: only one's own rows are read (RLS).
import { and, eq, sql } from 'drizzle-orm'
import { hrAttendance, hrEmployees, hrLeaves, hrLeaveTypes, hrShiftDays, users } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { branchRules, holidaysBetween } from './core'
import { countedRecord, dayInfo, daysBetween, leaveYearOf, shiftFor, type DayInfo, type LeaveOnDay, type Shift } from './days'
import { leaveBalances, listLeaves, typesFor, type Balance, type LeaveRow } from './leaves'

export type MyDay = DayInfo & { day: string; checkIn: string | null; checkOut: string | null; shift: Shift; presentReason: string | null }
export type MyTotals = { full: number; half: number; short: number; absent: number; leave: number; late: number; deductionMins: number; workedMins: number; present: number }
export type MyHr = {
  profile: { name: string; email: string; empCode: string; cardUid: string | null; designation: string | null; department: string | null; joiningDate: string | null; shift: Shift; isActive: boolean }
  today: string; month: string
  todayRec: { checkIn: string | null; checkOut: string | null } | null
  days: MyDay[]; totals: MyTotals; weeklyOff: number[]
  balance: Balance | null; leaves: LeaveRow[]
  /** the kinds of leave one may apply for, with one's own days left of each */
  leaveTypes: { id: string; name: string; paid: boolean; left: number | null }[]
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

export async function myHr(tx: Tx, actor: Actor, month?: string | null): Promise<MyHr | null> {
  const [p] = await tx.select({
    branchId: hrEmployees.branchId, empCode: hrEmployees.empCode, cardUid: hrEmployees.cardUid, designation: hrEmployees.designation, department: hrEmployees.department,
    joiningDate: hrEmployees.joiningDate, exitDate: hrEmployees.exitDate, probationEnd: hrEmployees.probationEnd, confirmedOn: hrEmployees.confirmedOn, shiftStart: hrEmployees.shiftStart, shiftEnd: hrEmployees.shiftEnd, isActive: hrEmployees.isActive, name: users.name, email: users.email,
    since: sql<string>`coalesce(${hrEmployees.joiningDate}, (${hrEmployees.createdAt} at time zone 'Asia/Kolkata')::date)::text`,
  }).from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId)).where(eq(hrEmployees.userId, actor.userId))
  if (!p) return null

  const today = todayIST()
  const ym = month && MONTH.test(month) ? month : today.slice(0, 7)
  const [y, m] = ym.split('-').map(Number)
  const from = `${ym}-01`
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  const rules = await branchRules(tx, p.branchId)
  // one after another: a transaction is one connection
  const recs = await tx.select({ day: hrAttendance.day, checkIn: hrAttendance.checkIn, checkOut: hrAttendance.checkOut, markedPresent: hrAttendance.markedPresent, presentReason: hrAttendance.presentReason,
    inConfirmBy: hrAttendance.inConfirmBy, inConfirmedAt: hrAttendance.inConfirmedAt, outConfirmBy: hrAttendance.outConfirmBy, outConfirmedAt: hrAttendance.outConfirmedAt })
    .from(hrAttendance).where(and(eq(hrAttendance.userId, actor.userId), sql`${hrAttendance.day} BETWEEN ${from} AND ${to}`))
  const hol = await holidaysBetween(tx, p.branchId, from, to)
  const leaves = await tx.select({ fromDay: hrLeaves.fromDay, toDay: hrLeaves.toDay, kind: hrLeaves.kind, halfDay: hrLeaves.halfDay, typeName: hrLeaveTypes.name }).from(hrLeaves)
    .innerJoin(hrLeaveTypes, eq(hrLeaveTypes.id, hrLeaves.leaveTypeId))
    .where(and(eq(hrLeaves.userId, actor.userId), eq(hrLeaves.status, 'approved'), sql`${hrLeaves.fromDay} <= ${to} AND ${hrLeaves.toDay} >= ${from}`))
  const specials = await tx.select({ day: hrShiftDays.day, shiftStart: hrShiftDays.shiftStart, shiftEnd: hrShiftDays.shiftEnd }).from(hrShiftDays)
    .where(and(eq(hrShiftDays.userId, actor.userId), sql`${hrShiftDays.day} BETWEEN ${from} AND ${to}`))
  const byDay = new Map(recs.map((r) => [String(r.day), r]))
  const myLeaves = new Map<string, NonNullable<LeaveOnDay>>()
  for (const l of leaves) for (const d of daysBetween(String(l.fromDay) < from ? from : String(l.fromDay), String(l.toDay) > to ? to : String(l.toDay))) myLeaves.set(d, { kind: l.kind as 'paid' | 'unpaid', halfDay: l.halfDay, typeName: l.typeName })
  const mySpecial = new Map(specials.map((s) => [String(s.day), { shiftStart: s.shiftStart, shiftEnd: s.shiftEnd }]))
  const joined = p.joiningDate ? String(p.joiningDate) : null

  const totals: MyTotals = { full: 0, half: 0, short: 0, absent: 0, leave: 0, late: 0, deductionMins: 0, workedMins: 0, present: 0 }
  const days: MyDay[] = daysBetween(from, to).map((day) => {
    const r = byDay.get(day) ?? null
    const shift = shiftFor(p, mySpecial.get(day))
    const info = dayInfo({ day, today, rec: countedRecord(r), shift, weeklyOff: rules.weeklyOff, graceMins: rules.graceMins, holiday: hol.get(day) ?? null, leave: myLeaves.get(day) ?? null, joined: p.since, exited: p.exitDate ? String(p.exitDate) : null })
    if (info.type === 'Full Day') totals.full++
    if (info.type === 'Half Day') totals.half++
    if (info.type === 'Short Day') totals.short++
    if (info.type === 'Absent') totals.absent++
    if (info.type === 'Paid Leave' || info.type === 'Unpaid Leave') totals.leave++
    if (info.type === 'Half-Day Leave') totals.leave += 0.5
    if ((r?.checkIn && info.type !== 'Location Not Confirmed') || info.type === 'Marked Present') totals.present++
    if (info.timing.lateMins > 0) totals.late++
    totals.deductionMins += info.deductionMins
    totals.workedMins += info.workedMins
    return { ...info, day, checkIn: r?.checkIn ?? null, checkOut: r?.checkOut ?? null, shift, presentReason: r?.presentReason ?? null }
  })

  const todayRow = byDay.get(today) ?? (ym === today.slice(0, 7) ? null : (await tx.select({ checkIn: hrAttendance.checkIn, checkOut: hrAttendance.checkOut }).from(hrAttendance)
    .where(and(eq(hrAttendance.userId, actor.userId), eq(hrAttendance.day, today))))[0] ?? null)
  // one's own only, whatever ticks the person also holds (no ticks = the own-rows path of the leave functions)
  const self: Actor = { ...actor, perms: [] }
  const [balance] = await leaveBalances(tx, self, leaveYearOf(`${ym}-01`))
  const leaves2 = await listLeaves(tx, self, {})
  const types = await typesFor(tx, p.branchId)

  return {
    profile: { name: p.name, email: p.email, empCode: p.empCode, cardUid: p.cardUid, designation: p.designation, department: p.department, joiningDate: joined, shift: shiftFor(p, null), isActive: p.isActive },
    today, month: ym,
    todayRec: todayRow ? { checkIn: todayRow.checkIn, checkOut: todayRow.checkOut } : null,
    days, totals, weeklyOff: rules.weeklyOff,
    balance: balance ?? null, leaves: leaves2,
    leaveTypes: types.filter((t) => t.key !== 'special').map((t) => ({ id: t.id, name: t.name, paid: t.paid, left: balance?.types.find((b) => b.typeId === t.id)?.left ?? null })),
  }
}
