// My HR: what one employee sees of themselves. Profile, today's in / out, a month's calendar (weekly off, holidays,
// leaves, marked present and special-day shifts all counted, days before joining blank), the month's totals, the
// paid-leave balance and their leave applications. Needs no tick: only one's own rows are read (RLS).
import { and, eq, sql } from 'drizzle-orm'
import { hrAttendance, hrEmployees, hrShiftDays, users } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { branchRules, countedFrom, holidaysBetween, lapsed, leavesBetween, shiftOn, shortLeaveLeft, shortLeavesBetween, type ShortLeaveRow } from './core'
import { countedRecord, dayInfo, daysBetween, leaveYearOf, shiftFor, shiftLength, type DayInfo, type LeaveOnDay, type Shift } from './days'
import { lateCutDays, lateRuleFor, payrollRules } from './payroll'
import { leaveBalances, listLeaves, typesFor, type Balance, type LeaveRow } from './leaves'

export type MyDay = DayInfo & { day: string; checkIn: string | null; checkOut: string | null; breakOut: string | null; breakIn: string | null; shift: Shift; presentReason: string | null
  /** short leaves that day: out, back (HH:MM) and the hours counted */
  shortLeaves: ShortLeaveRow[] }
/** lateCut: the days of pay the month's late days cost (the branch's late rules, or every N late days = half a day). */
/** awayMins: time out on short leave in the month (off the hours worked) */
export type MyTotals = { full: number; half: number; short: number; absent: number; leave: number; late: number; deductionMins: number; workedMins: number; present: number; lateCut: number; awayMins: number }
export type MyHr = {
  /** short leave this month (0152): hours allowed, used, left */
  shortLeave: { allowed: number; used: number; left: number }
  /** out on a short leave right now (taken today, not back yet): since when (HH:MM) and how it was taken */
  shortNow: { out: string; via: string } | null
  /** today's short leaves */
  shortToday: ShortLeaveRow[]
  profile: { name: string; email: string; empCode: string; cardUid: string | null; designation: string | null; department: string | null; joiningDate: string | null; shift: Shift; isActive: boolean }
  today: string; month: string
  /** their own login (for Download month) */
  me: string
  todayRec: { checkIn: string | null; checkOut: string | null; wfh?: boolean
    /** a shift with free time (0180): out for it / back, and today's free time (HH:MM; null = none today) */
    breakOut?: string | null; breakIn?: string | null; freeTime?: { start: string; end: string } | null } | null
  days: MyDay[]; totals: MyTotals; weeklyOff: number[]
  balance: Balance | null; leaves: LeaveRow[]
  /** how late days cost pay at the branch: its own late rules (how many), every N late days, or nothing */
  lateRule: { rules: number; perN: number }
  /** the kinds of leave one may apply for, with one's own days left of each */
  leaveTypes: { id: string; name: string; paid: boolean; left: number | null }[]
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

export async function myHr(tx: Tx, actor: Actor, month?: string | null): Promise<MyHr | null> {
  const [p] = await tx.select({
    branchId: hrEmployees.branchId, empCode: hrEmployees.empCode, cardUid: hrEmployees.cardUid, designation: hrEmployees.designation, department: hrEmployees.department,
    joiningDate: hrEmployees.joiningDate, exitDate: hrEmployees.exitDate, probationEnd: hrEmployees.probationEnd, confirmedOn: hrEmployees.confirmedOn, shiftStart: hrEmployees.shiftStart, shiftEnd: hrEmployees.shiftEnd, breakStart: hrEmployees.breakStart, breakEnd: hrEmployees.breakEnd, isActive: hrEmployees.isActive, name: users.name, email: users.email,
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
  const recs = await tx.select({ day: hrAttendance.day, checkIn: hrAttendance.checkIn, checkOut: hrAttendance.checkOut, breakOut: hrAttendance.breakOut, breakIn: hrAttendance.breakIn, markedPresent: hrAttendance.markedPresent, presentReason: hrAttendance.presentReason,
    inConfirmBy: hrAttendance.inConfirmBy, inConfirmedAt: hrAttendance.inConfirmedAt, outConfirmBy: hrAttendance.outConfirmBy, outConfirmedAt: hrAttendance.outConfirmedAt })
    .from(hrAttendance).where(and(eq(hrAttendance.userId, actor.userId), sql`${hrAttendance.day} BETWEEN ${from} AND ${to}`))
  const hol = await holidaysBetween(tx, p.branchId, from, to)
  // approved leaves, with the hours of short leave taken (as Staff Attendance counts them)
  const myLeaves = (await leavesBetween(tx, [actor.userId], from, to)).get(actor.userId) ?? new Map<string, NonNullable<LeaveOnDay>>()
  const shorts = await shortLeavesBetween(tx, [actor.userId], from, today > to ? to : today)
  const todayShorts = today >= from && today <= to ? shorts.get(`${actor.userId}|${today}`) ?? [] : (await shortLeavesBetween(tx, [actor.userId], today, today)).get(`${actor.userId}|${today}`) ?? []
  const specials = await tx.select({ day: hrShiftDays.day, shiftStart: hrShiftDays.shiftStart, shiftEnd: hrShiftDays.shiftEnd, breakStart: hrShiftDays.breakStart, breakEnd: hrShiftDays.breakEnd }).from(hrShiftDays)
    .where(and(eq(hrShiftDays.userId, actor.userId), sql`${hrShiftDays.day} BETWEEN ${from} AND ${to}`))
  const byDay = new Map(recs.map((r) => [String(r.day), r]))
  const mySpecial = new Map(specials.map((s) => [String(s.day), { shiftStart: s.shiftStart, shiftEnd: s.shiftEnd, breakStart: s.breakStart, breakEnd: s.breakEnd }]))
  const joined = p.joiningDate ? String(p.joiningDate) : null

  const totals: MyTotals = { full: 0, half: 0, short: 0, absent: 0, leave: 0, late: 0, deductionMins: 0, workedMins: 0, present: 0, lateCut: 0, awayMins: 0 }
  const shortLeave = await shortLeaveLeft(tx, { userId: actor.userId, branchId: p.branchId }, today)
  const pay = await payrollRules(tx, p.branchId)
  const days: MyDay[] = daysBetween(from, to).map((day) => {
    const r = byDay.get(day) ?? null
    const shift = shiftFor(p, mySpecial.get(day))
    const sl = shorts.get(`${actor.userId}|${day}`) ?? []
    const info = dayInfo({ day, today, rec: countedRecord(r), shift, weeklyOff: rules.weeklyOff, graceMins: rules.graceMins, holiday: hol.get(day) ?? null, leave: myLeaves.get(day) ?? null, joined: countedFrom(p.since, rules.attendanceFrom), exited: p.exitDate ? String(p.exitDate) : null, shortLeaves: sl })
    if (info.type === 'Full Day') totals.full++
    if (info.type === 'Half Day') totals.half++
    if (info.type === 'Short Day') totals.short++
    if (info.type === 'Absent') totals.absent++
    if (info.type === 'Paid Leave' || info.type === 'Unpaid Leave') totals.leave++
    if (info.type === 'Half-Day Leave') totals.leave += 0.5
    if ((r?.checkIn && info.type !== 'Location Not Confirmed') || info.type === 'Marked Present') totals.present++
    if (info.timing.lateMins > 0) {
      totals.late++
      if (r?.checkIn && info.type !== 'Location Not Confirmed') totals.lateCut += lateCutDays(lateRuleFor(pay.lateRules, actor.userId, info.timing.lateMins), info.timing.lateMins, shiftLength(shift))
    }
    totals.deductionMins += info.deductionMins
    totals.workedMins += info.workedMins
    totals.awayMins += info.awayMins
    return { ...info, day, checkIn: r?.checkIn ?? null, checkOut: r?.checkOut ?? null, breakOut: r?.breakOut ?? null, breakIn: r?.breakIn ?? null, shift, presentReason: r?.presentReason ?? null, shortLeaves: sl }
  })

  // without late rules: every N late days cost half a day (as payroll counts them)
  totals.lateCut = Math.round((pay.lateRules.length ? totals.lateCut : pay.latesPerHalfDay > 0 ? Math.floor(totals.late / pay.latesPerHalfDay) * 0.5 : 0) * 100) / 100
  // today as the server counts it: a card check-in / check-out never confirmed from the phone in time is not there
  // (else the screen offers Check out to someone the server sees as not in, and they are stuck for the day)
  const [raw] = await tx.select({ checkIn: hrAttendance.checkIn, checkOut: hrAttendance.checkOut, breakOut: hrAttendance.breakOut, breakIn: hrAttendance.breakIn, wfh: hrAttendance.wfh, inBy: hrAttendance.inConfirmBy, inAt: hrAttendance.inConfirmedAt, outBy: hrAttendance.outConfirmBy, outAt: hrAttendance.outConfirmedAt })
    .from(hrAttendance).where(and(eq(hrAttendance.userId, actor.userId), eq(hrAttendance.day, today)))
  const inLive = !!raw?.checkIn && !lapsed(raw.inBy, raw.inAt)
  const outLive = inLive && !!raw?.checkOut && !lapsed(raw.outBy, raw.outAt)
  const todayRow = raw ? { checkIn: inLive ? raw.checkIn : null, checkOut: outLive ? raw.checkOut : null, wfh: !!raw.wfh, breakOut: inLive ? raw.breakOut : null, breakIn: inLive ? raw.breakIn : null } : null
  const todayShift = await shiftOn(tx, actor.userId, today)
  // one's own only, whatever ticks the person also holds (no ticks = the own-rows path of the leave functions)
  const self: Actor = { ...actor, perms: [] }
  const [balance] = await leaveBalances(tx, self, leaveYearOf(`${ym}-01`))
  const leaves2 = await listLeaves(tx, self, {})
  const types = await typesFor(tx, p.branchId)

  const openNow = todayRow?.checkIn && !todayRow.checkOut ? todayShorts.find((x) => !x.back) : null
  return {
    shortLeave, shortToday: todayShorts, shortNow: openNow ? { out: openNow.out, via: openNow.via } : null,
    profile: { name: p.name, email: p.email, empCode: p.empCode, cardUid: p.cardUid, designation: p.designation, department: p.department, joiningDate: joined, shift: shiftFor(p, null), isActive: p.isActive },
    today, month: ym, me: actor.userId, lateRule: { rules: pay.lateRules.length, perN: pay.latesPerHalfDay },
    todayRec: todayRow ? { checkIn: todayRow.checkIn, checkOut: todayRow.checkOut, wfh: todayRow.wfh, breakOut: todayRow.breakOut, breakIn: todayRow.breakIn,
      freeTime: todayShift.breakStart && todayShift.breakEnd ? { start: todayShift.breakStart, end: todayShift.breakEnd } : null } : null,
    days, totals, weeklyOff: rules.weeklyOff,
    balance: balance ?? null, leaves: leaves2,
    leaveTypes: types.filter((t) => t.key !== 'special' && t.key !== 'short').map((t) => ({ id: t.id, name: t.name, paid: t.paid, left: balance?.types.find((b) => b.typeId === t.id)?.left ?? null })),
  }
}
