// Staff attendance (HR): the day-by-day sheet of every employee (absent days too), changing recorded times (head
// office), marking a leave / absent day present with a remark, marking in / out by hand, the branch's HR rules and
// holidays, the CSV sheet, and the kiosk's tap. The database (RLS) has the last word on who sees and changes what.
import { and, between, eq, inArray, sql } from 'drizzle-orm'
import { assertCan, can } from '@/lib/auth/permissions'
import { audit } from '@/lib/audit'
import { branches, hrAttendance, hrAttendancePhotos, hrEmployees, hrHolidays, hrLeaves, hrSettings, roles, userRoles, users } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { branchRules, countedFrom, findEmployee, holidaysBetween, leavesBetween, nowIST, recordTap, shiftDaysBetween, shiftOn, shortLeavesBetween, type HrRules, type TapResult } from './core'
import { listSeasons, type SeasonRow } from './seasons'
import { ampm, breakRemark, countedRecord, daysBetween, dayInfo, duration, shortAway, normalizeCard, formatShift, inRemark, leaveDays, outRemark, shiftFor, weekday, type DayInfo, type LeaveOnDay, type Shift } from './days'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f-]{36}$/i
/** At most this many days in one sheet (one row per employee per day). */
const tomorrowIST = () => new Date(Date.parse(`${todayIST()}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

export const MAX_DAYS = 62
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export type HrEmployeeLite = { userId: string; branchId: string; branch: string; name: string; empCode: string; designation: string | null; department: string | null; cardUid: string | null; joiningDate: string | null; exitDate: string | null; shiftStart: string; shiftEnd: string
  /** free time inside the shift (0180); null = none */
  breakStart?: string | null; breakEnd?: string | null
  /** the branch's season timings are their shift (0191) */
  followSeason?: boolean
  /** the first day that counts: the joining date, else the day their HR profile was made (never absent before it) */
  since: string }

export type AttRow = {
  userId: string; name: string; empCode: string; department: string | null; branchId: string; branch: string
  day: string; weekday: string; shift: Shift
  checkIn: string | null; checkOut: string | null; inSource: string | null; outSource: string | null
  /** a shift with free time (0180): checked out for it and in again after it, how and where */
  /** the employee's own remark with each tap (0181), e.g. travelling */
  remarks: { in: string | null; out: string | null; breakOut: string | null; breakIn: string | null }
  breakOut: string | null; breakIn: string | null; breakOutSource: string | null; breakInSource: string | null
  breakOutLoc: { lat: number; lng: number } | null; breakInLoc: { lat: number; lng: number } | null; breakOutPhotoId: string | null; breakInPhotoId: string | null
  inLoc: { lat: number; lng: number } | null; outLoc: { lat: number; lng: number } | null
  inPhotoId: string | null; outPhotoId: string | null
  markedPresent: boolean; presentReason: string | null; editReason: string | null; editedAt: string | null; editedByName: string | null
  /** short leaves that day (0152): hours, out and back (HH:MM, India time), minutes later than the hours */
  shortLeaves: { hours: number; out: string; back: string | null; overstayMins: number; awayMins: number | null; via: string; backPhotoId: string | null }[]
  /** 0161: the employee checked in from home */
  wfh: boolean
  leave: LeaveOnDay; holiday: string | null; info: DayInfo
  /** a card tap's phone confirmation: waiting, confirmed, or lapsed (no longer counts); null = nothing to confirm */
  confirm: { in: ConfirmState; out: ConfirmState }
}
export type ConfirmState = 'pending' | 'confirmed' | 'lapsed' | null
const confirmState = (by: Date | null | undefined, ok: Date | null | undefined): ConfirmState => (!by ? null : ok ? 'confirmed' : by < new Date() ? 'lapsed' : 'pending')

export type AttSummary = {
  employees: number; days: number; present: number; absent: number; onLeave: number; off: number; deductionMins: number; workedMins: number
  /** days with a late check-in, and the minutes late in all */
  late: number; lateMins: number
  /** days checked in before the shift began, and those minutes */
  earlyIn: number; earlyInMins: number
  /** days checked out before the shift ended, and those minutes */
  earlyOut: number; earlyOutMins: number
  /** days checked out after the shift ended, and those minutes */
  overtime: number; overtimeMins: number
}

export type AttReport = {
  from: string; to: string; today: string; branchId: string | null; userId: string | null; q: string
  employees: HrEmployeeLite[]; rows: AttRow[]; summary: AttSummary
  /** the rules and holidays of the branch the page is on (the HR rules form); null when head office looks at every branch */
  rules: (HrRules & { branchId: string; holidays: { id: string; day: string; name: string; everyBranch: boolean }[]; seasons: SeasonRow[] }) | null
}

const loc = (lat: number | null, lng: number | null) => (lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null)

/** The active employees the actor may see (RLS: their branch; head office every branch, or the one picked). */
export async function listEmployees(tx: Tx, actor: Actor, branchId: string | null): Promise<HrEmployeeLite[]> {
  const rows = await tx.select({
    userId: hrEmployees.userId, branchId: hrEmployees.branchId, branch: branches.name, name: users.name, empCode: hrEmployees.empCode,
    designation: hrEmployees.designation, department: hrEmployees.department, cardUid: hrEmployees.cardUid, joiningDate: hrEmployees.joiningDate, exitDate: hrEmployees.exitDate,
    shiftStart: hrEmployees.shiftStart, shiftEnd: hrEmployees.shiftEnd, breakStart: hrEmployees.breakStart, breakEnd: hrEmployees.breakEnd, followSeason: hrEmployees.followSeason,
    since: sql<string>`coalesce(${hrEmployees.joiningDate}, (${hrEmployees.createdAt} at time zone 'Asia/Kolkata')::date)::text`,
  }).from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId)).innerJoin(branches, eq(branches.id, hrEmployees.branchId))
    .where(and(eq(hrEmployees.isActive, true), sql`${users.deletedAt} IS NULL`, branchId ? eq(hrEmployees.branchId, branchId) : undefined))
    .orderBy(users.name)
  return rows.map((r) => ({ ...r, joiningDate: r.joiningDate ? String(r.joiningDate) : null, exitDate: r.exitDate ? String(r.exitDate) : null }))
}

function cleanPeriod(from?: string | null, to?: string | null) {
  const today = todayIST()
  const f = from && ISO.test(from) && from <= today ? from : today
  let t = to && ISO.test(to) && to >= f ? to : f
  if (t > today) t = today
  const max = daysBetween(f, t, MAX_DAYS)
  return { today, from: f, to: max[max.length - 1] ?? f }
}

/**
 * Builds the rows of a set of employees over a period: their records, special shifts, approved leaves, the holidays
 * and weekly off of their branch, through dayInfo().
 */
export async function buildRows(tx: Tx, emps: HrEmployeeLite[], from: string, to: string, today: string): Promise<AttRow[]> {
  if (!emps.length) return []
  const ids = emps.map((e) => e.userId)
  const recs = await tx.select().from(hrAttendance).where(and(inArray(hrAttendance.userId, ids), between(hrAttendance.day, from, to)))
  const byKey = new Map(recs.map((r) => [`${r.userId}|${String(r.day)}`, r]))
  // short leaves (tablet or their own login): out, back, the time away and past their hours
  const shortRaw = await shortLeavesBetween(tx, ids, from, to)
  const editors = [...new Set(recs.map((r) => r.editedBy).filter((x): x is string => !!x))]
  const editorName = new Map(editors.length ? (await tx.execute<{ id: string; name: string }>(sql`select u as id, app_task_name(u) as name from unnest(${`{${editors.join(',')}}`}::uuid[]) as u`)).rows.map((x) => [x.id, x.name]) : [])
  const [leaves, specials] = await Promise.all([leavesBetween(tx, ids, from, to), shiftDaysBetween(tx, ids, from, to)])
  const branchIds = [...new Set(emps.map((e) => e.branchId))]
  const rules = new Map<string, HrRules>(), hols = new Map<string, Map<string, string>>()
  for (const b of branchIds) { rules.set(b, await branchRules(tx, b)); hols.set(b, await holidaysBetween(tx, b, from, to)) }
  const days = daysBetween(from, to, MAX_DAYS)
  const rows: AttRow[] = []
  for (const day of days) {
    for (const e of emps) {
      const r = byKey.get(`${e.userId}|${day}`)
      const shift = shiftFor(e, specials.get(e.userId)?.get(day))
      const leave = leaves.get(e.userId)?.get(day) ?? null
      const holiday = hols.get(e.branchId)?.get(day) ?? null
      // a card tap never confirmed from the phone in time does not count
      const rec = countedRecord(r)
      const br = rules.get(e.branchId)!
      const sl = shortRaw.get(`${e.userId}|${day}`) ?? []
      const info = dayInfo({ day, today, rec, shift, weeklyOff: br.weeklyOff, graceMins: br.graceMins, holiday, leave, joined: countedFrom(e.since, br.attendanceFrom), exited: e.exitDate, shortLeaves: sl })
      rows.push({
        userId: e.userId, name: e.name, empCode: e.empCode, department: e.department, branchId: e.branchId, branch: e.branch,
        day, weekday: WEEKDAYS[weekday(day)], shift,
        checkIn: r?.checkIn ?? null, checkOut: r?.checkOut ?? null, inSource: r?.inSource ?? null, outSource: r?.outSource ?? null,
        remarks: { in: r?.inRemark ?? null, out: r?.outRemark ?? null, breakOut: r?.breakOutRemark ?? null, breakIn: r?.breakInRemark ?? null },
        breakOut: r?.breakOut ?? null, breakIn: r?.breakIn ?? null, breakOutSource: r?.breakOutSource ?? null, breakInSource: r?.breakInSource ?? null,
        breakOutLoc: r ? loc(r.breakOutLat, r.breakOutLng) : null, breakInLoc: r ? loc(r.breakInLat, r.breakInLng) : null, breakOutPhotoId: r?.breakOutPhotoId ?? null, breakInPhotoId: r?.breakInPhotoId ?? null,
        inLoc: r ? loc(r.inLat, r.inLng) : null, outLoc: r ? loc(r.outLat, r.outLng) : null, inPhotoId: r?.inPhotoId ?? null, outPhotoId: r?.outPhotoId ?? null, wfh: !!r?.wfh,
        markedPresent: !!r?.markedPresent, presentReason: r?.presentReason ?? null, editReason: r?.editReason ?? null, editedAt: r?.editedAt ? r.editedAt.toISOString() : null, editedByName: r?.editedBy ? editorName.get(r.editedBy) ?? null : null, shortLeaves: sl.map((x) => { const a = shortAway([x], rec?.checkOut); const ended = !!x.back || !!rec?.checkOut
          return { hours: x.hours, out: x.out, back: x.back ?? (ended ? rec!.checkOut!.slice(0, 5) : null), via: x.via, backPhotoId: x.backPhotoId, awayMins: ended ? a.awayMins : null, overstayMins: ended ? a.overstayMins : 0 } }),
        leave, holiday, info,
        confirm: { in: r ? confirmState(r.inConfirmBy, r.inConfirmedAt) : null, out: r ? confirmState(r.outConfirmBy, r.outConfirmedAt) : null },
      })
    }
  }
  return rows.sort((a, b) => (a.day === b.day ? a.name.localeCompare(b.name) : b.day.localeCompare(a.day)))
}

function summarize(rows: AttRow[], employees: number, days: number): AttSummary {
  const s: AttSummary = { employees, days, present: 0, absent: 0, onLeave: 0, off: 0, deductionMins: 0, workedMins: 0,
    late: 0, lateMins: 0, earlyIn: 0, earlyInMins: 0, earlyOut: 0, earlyOutMins: 0, overtime: 0, overtimeMins: 0 }
  for (const r of rows) {
    const t = r.info.type, tm = r.info.timing
    if ((r.checkIn && t !== 'Location Not Confirmed') || t === 'Marked Present') s.present++
    if (tm.lateMins > 0) { s.late++; s.lateMins += tm.lateMins }
    if (tm.earlyArrivalMins > 0) { s.earlyIn++; s.earlyInMins += tm.earlyArrivalMins }
    if (tm.earlyLeaveMins > 0) { s.earlyOut++; s.earlyOutMins += tm.earlyLeaveMins }
    if (tm.overtimeMins > 0) { s.overtime++; s.overtimeMins += tm.overtimeMins }
    if (t === 'Absent') s.absent++
    if (r.info.tone === 'leave') s.onLeave++
    if (r.info.tone === 'off') s.off++
    s.deductionMins += r.info.deductionMins
    s.workedMins += r.info.workedMins
  }
  return s
}

/** staff:read or the lighter staff:attendance (view only) */
const canSeeAttendance = (actor: Actor) => can(actor, 'read', 'staff') || can(actor, 'attendance', 'staff')
const assertCanSeeAttendance = (actor: Actor) => { if (!canSeeAttendance(actor)) assertCan(actor, 'read', 'staff') }

/** The Staff Attendance sheet (staff:read or staff:attendance). Head office: one branch or all; a branch: its own. */
export async function attendanceReport(tx: Tx, actor: Actor, p: { from?: string | null; to?: string | null; branchId?: string | null; userId?: string | null; q?: string | null }): Promise<AttReport> {
  assertCanSeeAttendance(actor)
  const { today, from, to } = cleanPeriod(p.from, p.to)
  const isSuper = actor.role === 'super_admin'
  const branchId = isSuper ? (p.branchId && UUID.test(p.branchId) ? p.branchId : null) : actor.branchId
  let all = await listEmployees(tx, actor, branchId)
  // super admin's attendance is visible only to other super admins
  if (!isSuper) {
    const superIds = new Set((await tx.select({ userId: userRoles.userId }).from(userRoles).innerJoin(roles, eq(roles.key, userRoles.role)).where(eq(roles.kind, 'super'))).map((r) => r.userId))
    all = all.filter((e) => !superIds.has(e.userId))
  }
  const q = String(p.q ?? '').trim().toLowerCase()
  const userId = p.userId && UUID.test(p.userId) ? p.userId : null
  const emps = all.filter((e) => (!userId || e.userId === userId) && (!q || `${e.name} ${e.empCode} ${e.department ?? ''} ${e.designation ?? ''}`.toLowerCase().includes(q)))
  const rows = await buildRows(tx, emps, from, to, today)
  const rulesBranch = branchId ?? (isSuper ? null : actor.branchId)
  let rules: AttReport['rules'] = null
  if (rulesBranch) {
    const r = await branchRules(tx, rulesBranch)
    const hol = await tx.select().from(hrHolidays).where(sql`(${hrHolidays.branchId} IS NULL OR ${hrHolidays.branchId} = ${rulesBranch}) AND ${hrHolidays.day} >= ${`${today.slice(0, 4)}-01-01`}`).orderBy(hrHolidays.day)
    rules = { ...r, branchId: rulesBranch, holidays: hol.map((h) => ({ id: h.id, day: String(h.day), name: h.name, everyBranch: h.branchId === null })), seasons: await listSeasons(tx, rulesBranch) }
  }
  return { from, to, today, branchId, userId, q: p.q ?? '', employees: all, rows, summary: summarize(rows, emps.length, daysBetween(from, to, MAX_DAYS).length), rules }
}

/** One employee's month (calendar): staff with "See" or "View attendance", or the employee themself. */
export async function employeeMonth(tx: Tx, actor: Actor, userId: string, ym: string) {
  if (!UUID.test(userId) || !/^\d{4}-\d{2}$/.test(ym)) throw new Error('Pick an employee and a month')
  if (userId !== actor.userId) {
    assertCanSeeAttendance(actor)
    // super admin's attendance visible only to super admins
    if (actor.role !== 'super_admin') {
      const [isTarget] = (await tx.select({ k: roles.kind }).from(userRoles).innerJoin(roles, eq(roles.key, userRoles.role)).where(and(eq(userRoles.userId, userId), eq(roles.kind, 'super')))).slice(0, 1)
      if (isTarget) throw new Error('Employee not found')
    }
  }
  const today = todayIST()
  const [y, m] = ym.split('-').map(Number)
  const from = `${ym}-01`, to = `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
  const emp = (await listEmployees(tx, actor, null)).find((e) => e.userId === userId)
  if (!emp) throw new Error('Employee not found')
  // dayInfo leaves future working days blank, and still shows a future weekly off, holiday or approved leave
  const rows = (await buildRows(tx, [emp], from, to, today)).sort((a, b) => a.day.localeCompare(b.day))
  return { employee: emp, ym, from, to, today, rows, summary: summarize(rows.filter((r) => r.day <= today), 1, rows.length) }
}

/** An employee under head office: only head office decides what changes their pay (leaves, corrections, present). */
export async function assertNotHead(tx: Tx, actor: Actor, userId: string, what: string) {
  if (actor.role === 'super_admin') return
  const head = (await tx.execute<{ h: boolean }>(sql`select hr_is_head(${userId}::uuid) as h`)).rows[0]?.h
  if (head) throw new Error(`This is a core employee (under head office): head office decides ${what}`)
}

export async function employeeOf(tx: Tx, userId: string) {
  if (!UUID.test(userId)) throw new Error('Employee not found')
  const [e] = await tx.select({ userId: hrEmployees.userId, branchId: hrEmployees.branchId, name: users.name, isActive: hrEmployees.isActive })
    .from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId)).where(eq(hrEmployees.userId, userId))
  if (!e) throw new Error('Employee not found')
  return e
}

export const cleanTime = (v: string | null | undefined, label: string) => {
  const s = String(v ?? '').trim()
  if (!s) return null
  const m = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(s)
  if (!m) throw new Error(`${label}: enter a time like 09:30`)
  return `${m[1]}:${m[2]}:${m[3] ?? '00'}`
}
const cleanReason = (v: string | null | undefined) => {
  const r = String(v ?? '').trim()
  if (r.length < 3) throw new Error('Write a remark saying why (at least 3 letters)')
  return r.slice(0, 500)
}
const cleanDay = (day: string) => {
  if (!ISO.test(day)) throw new Error('Pick a day')
  if (day > todayIST()) throw new Error('That day has not come yet')
  return day
}

/**
 * Changes (or clears) one day's check-in / check-out (staff:times, head office by default). A remark is kept with the
 * day; head office may leave it out, anyone else given the tick must write one.
 */
/** Who may change a day's check-in / check-out: head office, "Edit in / out times", or HR who decide corrections. */
export const mayEditTimes = (actor: Actor) => actor.role === 'super_admin' || can(actor, 'times', 'staff') || can(actor, 'correct', 'staff')

/**
 * Changes a day's check-in / check-out. Head office: no reason needed, and the change leaves no mark on the day (the
 * logs keep it). Anyone else (HR): a reason is required, and the day shows "Times edited by <name>: <reason>".
 */
export async function editTimes(tx: Tx, actor: Actor, p: { userId: string; day: string; checkIn?: string | null; checkOut?: string | null
  /** a shift with free time (0180): out for it / back from it; left out = kept as they are */
  breakOut?: string | null; breakIn?: string | null; reason?: string | null }) {
  if (!mayEditTimes(actor)) assertCan(actor, 'times', 'staff')
  const day = cleanDay(p.day)
  const head = actor.role === 'super_admin'
  const reason = head && !String(p.reason ?? '').trim() ? null : cleanReason(p.reason)
  const checkIn = cleanTime(p.checkIn, 'Check-in'), checkOut = cleanTime(p.checkOut, 'Check-out')
  const e = await employeeOf(tx, p.userId)
  const brk = p.breakOut === undefined && p.breakIn === undefined ? undefined : { breakOut: cleanTime(p.breakOut, 'Out for free time'), breakIn: cleanTime(p.breakIn, 'Back from free time') }
  return applyTimes(tx, actor, e, day, checkIn, checkOut, reason, { quiet: head, brk })
}

/**
 * Writes one day's times (the caller has checked who may): a changed time becomes source 'edit', the editor and the
 * reason are kept. Used by Edit times and by an approved attendance correction.
 */
export async function applyTimes(tx: Tx, actor: Actor, e: { userId: string; branchId: string; name: string }, day: string, checkIn: string | null, checkOut: string | null, reason: string | null, opts: { quiet?: boolean; brk?: { breakOut: string | null; breakIn: string | null } } = {}) {
  if (checkOut && !checkIn) throw new Error('Set the check-in before the check-out')
  const b = opts.brk
  if (b && (b.breakOut || b.breakIn)) {
    if (!checkIn) throw new Error('Set the check-in before the free time')
    if (b.breakOut && b.breakOut < checkIn) throw new Error('Out for free time must be after the check-in')
    if (b.breakIn && b.breakIn < (b.breakOut ?? checkIn)) throw new Error('Back from free time must be after going out for it')
    if (checkOut && checkOut > checkIn && (b.breakIn ?? b.breakOut)! > checkOut) throw new Error('The free time must be before the check-out')
  }
  const [cur] = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, day))).for('update')
  if (!cur && !checkIn) throw new Error('Nothing to change: this day has no times')
  // quiet (head office): the times change and the day keeps its source and any earlier note - nothing shows it was edited
  const v = opts.quiet ? {
    checkIn, checkOut,
    inSource: checkIn ? cur?.inSource ?? 'manual' : null,
    outSource: checkOut ? cur?.outSource ?? cur?.inSource ?? 'manual' : null,
  } : {
    checkIn, checkOut,
    inSource: checkIn ? (cur?.checkIn === checkIn ? cur.inSource : 'edit') : null,
    outSource: checkOut ? (cur?.checkOut === checkOut ? cur.outSource : 'edit') : null,
    editedBy: actor.userId, editedAt: new Date(), editReason: reason,
  }
  // the free time: as given, or (no check-in left) cleared with the day's times
  const bv = !checkIn ? { breakOut: null, breakIn: null, breakOutSource: null, breakInSource: null }
    : b ? { breakOut: b.breakOut, breakIn: b.breakIn,
      breakOutSource: b.breakOut ? (cur?.breakOut === b.breakOut ? cur.breakOutSource : opts.quiet ? cur?.breakOutSource ?? 'manual' : 'edit') : null,
      breakInSource: b.breakIn ? (cur?.breakIn === b.breakIn ? cur.breakInSource : opts.quiet ? cur?.breakInSource ?? 'manual' : 'edit') : null } : {}
  if (cur) await tx.update(hrAttendance).set({ ...v, ...bv }).where(eq(hrAttendance.id, cur.id))
  else await tx.insert(hrAttendance).values({ userId: e.userId, branchId: e.branchId, day, ...v, ...bv })
  await audit(tx, actor, { action: 'update', entity: 'hr_attendance_times', entityId: e.userId, before: cur ? { day, checkIn: cur.checkIn, checkOut: cur.checkOut, ...(b ? { breakOut: cur.breakOut, breakIn: cur.breakIn } : {}) } : { day }, after: { day, checkIn, checkOut, ...(b ? b : {}), reason } })
  return { name: e.name, day, checkIn, checkOut }
}

/**
 * Sets the times of many old days at once (as Edit times, for each day): the employees picked, every working day in
 * from..to (weekly offs, holidays and full-day leaves are left alone). "shift": each day's own shift times (season
 * timings and special days included); "custom": the times given, a blank one keeps what the day has. onlyEmpty (the
 * default): only days with no check-in and not marked present, so nothing recorded is overwritten.
 */
export async function bulkSetTimes(tx: Tx, actor: Actor, p: { userIds: string[]; from: string; to: string; mode: 'shift' | 'custom'; checkIn?: string | null; checkOut?: string | null; onlyEmpty?: boolean; reason?: string | null }) {
  if (!mayEditTimes(actor)) assertCan(actor, 'times', 'staff')
  const from = cleanDay(p.from), to = cleanDay(p.to || p.from)
  if (to < from) throw new Error('The last day cannot be before the first')
  if (daysBetween(from, to, MAX_DAYS + 1).length > MAX_DAYS) throw new Error(`At most ${MAX_DAYS} days at a time`)
  const head = actor.role === 'super_admin'
  const reason = head && !String(p.reason ?? '').trim() ? null : cleanReason(p.reason)
  const mode = p.mode === 'custom' ? 'custom' : 'shift'
  const ci = mode === 'custom' ? cleanTime(p.checkIn, 'Check-in') : null, co = mode === 'custom' ? cleanTime(p.checkOut, 'Check-out') : null
  if (mode === 'custom' && !ci && !co) throw new Error('Enter the check-in, the check-out or both')
  const onlyEmpty = p.onlyEmpty !== false
  const ids = new Set(p.userIds.map(String))
  const emps = (await listEmployees(tx, actor, head ? null : actor.branchId)).filter((e) => ids.has(e.userId))
  if (!emps.length) throw new Error('Pick the employees')
  const today = todayIST(), now = nowIST().time
  const rows = await buildRows(tx, emps, from, to, today)
  let changed = 0, skipped = 0
  for (const x of rows) {
    const dayOff = x.info.tone === 'off' || x.info.tone === 'leave' || !x.info.type
    if ((!x.checkIn && dayOff) || (onlyEmpty && (x.checkIn || x.markedPresent))) { skipped++; continue }
    const inT = mode === 'shift' ? `${x.shift.start}:00` : ci ?? x.checkIn
    let outT = mode === 'shift' ? `${x.shift.end}:00` : co ?? x.checkOut
    if (!inT) { skipped++; continue }
    // today: no check-out that has not happened yet
    if (x.day === today && outT && outT > now) outT = null
    if (x.day === today && inT > now) { skipped++; continue }
    if (outT && outT < inT && !(x.shift.end < x.shift.start)) outT = null
    await applyTimes(tx, actor, { userId: x.userId, branchId: x.branchId, name: x.name }, x.day, inT, outT, reason, { quiet: head })
    changed++
  }
  await audit(tx, actor, { action: 'update', entity: 'hr_attendance_bulk', after: { from, to, mode, checkIn: ci, checkOut: co, onlyEmpty, userIds: [...ids], changed, skipped, reason } })
  return { changed, skipped }
}

/** Deletes one day's record altogether (head office only): its times, marked-present and edit history for that day. */
export async function deleteDay(tx: Tx, actor: Actor, p: { userId: string; day: string }) {
  if (actor.role !== 'super_admin') throw new Error('Forbidden: only head office deletes an attendance record')
  assertCan(actor, 'times', 'staff')
  if (!ISO.test(p.day)) throw new Error('Pick a day')
  const e = await employeeOf(tx, p.userId)
  const [cur] = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, p.day))).for('update')
  if (!cur) throw new Error('There is no record on this day')
  await tx.delete(hrAttendance).where(eq(hrAttendance.id, cur.id))
  await audit(tx, actor, { action: 'delete', entity: 'hr_attendance', entityId: e.userId, before: { day: p.day, checkIn: cur.checkIn, checkOut: cur.checkOut, inSource: cur.inSource, outSource: cur.outSource, markedPresent: cur.markedPresent, presentReason: cur.presentReason } })
  return { name: e.name, day: p.day }
}

export type CoreToday = { userId: string; name: string; empCode: string; present: boolean }
/**
 * The branch's employees under admin (core, hidden from HR): only whether they are present today - no times, pictures
 * or anything else (staff:read; head office: any branch).
 */
export async function coreToday(tx: Tx, actor: Actor, branchId: string | null): Promise<CoreToday[]> {
  if (!canSeeAttendance(actor)) return []
  const b = actor.role === 'super_admin' ? branchId : actor.branchId
  if (!b || !UUID.test(b)) return []
  const res = await tx.execute<{ user_id: string; name: string; emp_code: string; present: boolean }>(sql`select * from hr_core_today(${b}::uuid, app_is_super())`)
  return res.rows.map((r) => ({ userId: r.user_id, name: r.name, empCode: r.emp_code, present: !!r.present }))
}

/**
 * Resets a branch's attendance (head office only): it starts afresh from a day. Every record of the branch before that
 * day is deleted and its waiting corrections are closed; days before it are no longer counted anywhere (not absent in
 * reports or My HR, not cut from pay). Leaves, salaries and payslips already made stay. `from` = null undoes the start
 * day (deleted records do not come back).
 */
export async function resetAttendance(tx: Tx, actor: Actor, p: { branchId: string; from: string | null; confirm?: string }) {
  if (actor.role !== 'super_admin') throw new Error('Forbidden: only head office resets attendance')
  assertCan(actor, 'times', 'staff')
  if (!UUID.test(p.branchId)) throw new Error('Pick a branch')
  const [br] = await tx.select({ name: branches.name }).from(branches).where(eq(branches.id, p.branchId))
  if (!br) throw new Error('Pick a branch')
  const cur = await branchRules(tx, p.branchId)
  if (p.from === null) {
    await tx.update(hrSettings).set({ attendanceFrom: null, updatedBy: actor.userId, updatedAt: new Date() }).where(eq(hrSettings.branchId, p.branchId))
    await audit(tx, actor, { action: 'update', entity: 'hr_settings', entityId: p.branchId, before: { attendanceFrom: cur.attendanceFrom }, after: { attendanceFrom: null } })
    return { branch: br.name, from: null, deleted: 0 }
  }
  if (!ISO.test(p.from)) throw new Error('Pick the day attendance starts from')
  // tomorrow = everything so far (today too) is reset
  if (p.from > tomorrowIST()) throw new Error('The start day can be tomorrow at the latest (tomorrow = reset everything so far, today too)')
  if ((p.confirm ?? '').trim().toUpperCase() !== 'RESET') throw new Error('Type RESET to confirm')
  const gone = await tx.delete(hrAttendance).where(and(eq(hrAttendance.branchId, p.branchId), sql`${hrAttendance.day} < ${p.from}::date`)).returning({ id: hrAttendance.id })
  const closed = await tx.execute(sql`update hr_corrections set status = 'cancelled', decided_by = ${actor.userId}, decided_at = now(), decision_note = 'Attendance reset by head office'
    where branch_id = ${p.branchId} and status = 'pending' and day < ${p.from}::date`)
  // counted from the start day; "everything so far" (tomorrow) deletes today's records too, and today still counts from now
  const countFrom = p.from > todayIST() ? todayIST() : p.from
  await tx.insert(hrSettings).values({ branchId: p.branchId, weeklyOff: cur.weeklyOff, paidLeavesYear: cur.paidLeavesYear, graceMins: cur.graceMins, leaveRecommenders: cur.leaveRecommenders, attendanceFrom: countFrom, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: hrSettings.branchId, set: { attendanceFrom: countFrom, updatedBy: actor.userId, updatedAt: new Date() } })
  await audit(tx, actor, { action: 'reset', entity: 'hr_attendance', entityId: p.branchId, before: { attendanceFrom: cur.attendanceFrom }, after: { attendanceFrom: p.from, deletedRecords: gone.length, closedCorrections: closed.rowCount ?? 0 } })
  return { branch: br.name, from: p.from, deleted: gone.length }
}

/**
 * Marks a leave or absent day Present (staff:present), always with a remark. If an approved leave covers that day it
 * is shortened in the same transaction (that day no longer counts), which also needs "Approve leaves". `undo` takes
 * the mark back (with a remark too).
 */
export async function markPresent(tx: Tx, actor: Actor, p: { userId: string; day: string; reason: string; undo?: boolean }) {
  assertCan(actor, 'present', 'staff')
  const day = cleanDay(p.day)
  const reason = cleanReason(p.reason)
  const e = await employeeOf(tx, p.userId)
  await assertNotHead(tx, actor, e.userId, 'marking them present')
  const [cur] = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, day))).for('update')
  if (p.undo) {
    if (!cur?.markedPresent) throw new Error('This day is not marked present')
    await tx.update(hrAttendance).set({ markedPresent: false, presentReason: `Undone: ${reason}`, presentBy: actor.userId }).where(eq(hrAttendance.id, cur.id))
    await audit(tx, actor, { action: 'undo', entity: 'hr_marked_present', entityId: e.userId, before: { day, reason: cur.presentReason }, after: { day, reason } })
    return { name: e.name, day, leaveChanged: false }
  }
  if (cur?.checkIn) throw new Error('This day already has a check-in: it counts as worked')
  if (cur?.markedPresent) throw new Error('This day is already marked present')

  // an approved leave covering the day gives the day back
  const [leave] = await tx.select().from(hrLeaves).where(sql`${hrLeaves.userId} = ${e.userId} AND ${hrLeaves.status} = 'approved' AND ${hrLeaves.days} > 0 AND ${hrLeaves.fromDay} <= ${day} AND ${hrLeaves.toDay} >= ${day}`).for('update')
  let leaveChanged = false
  if (leave) {
    if (!can(actor, 'approve', 'staff')) throw new Error('This day is on an approved leave: marking it present changes the leave, which needs “Approve leaves” too')
    const rules = await branchRules(tx, e.branchId)
    const from = String(leave.fromDay), to = String(leave.toDay)
    const note = `Marked present on ${day}: ${reason}`
    const daysOf = async (f: string, t: string) => leaveDays(f, t, false, rules.weeklyOff, new Set((await holidaysBetween(tx, e.branchId, f, t)).keys()))
    const shift = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
    const before = { id: leave.id, from, to, days: leave.days, status: leave.status }
    if (from === to || leave.halfDay) {
      await tx.update(hrLeaves).set({ status: 'cancelled', decidedBy: actor.userId, decidedAt: new Date(), decisionNote: note }).where(eq(hrLeaves.id, leave.id))
    } else {
      const parts: [string, string][] = []
      if (day > from) parts.push([from, shift(day, -1)])
      if (day < to) parts.push([shift(day, 1), to])
      const counted = await Promise.all(parts.map(async ([f, t]) => ({ f, t, days: await daysOf(f, t) })))
      const keep = counted.filter((c) => c.days > 0)
      const joined = [leave.decisionNote, note].filter(Boolean).join(' · ')
      if (!keep.length) {
        await tx.update(hrLeaves).set({ status: 'cancelled', decidedBy: actor.userId, decidedAt: new Date(), decisionNote: joined }).where(eq(hrLeaves.id, leave.id))
      } else {
        await tx.update(hrLeaves).set({ fromDay: keep[0].f, toDay: keep[0].t, days: keep[0].days, decisionNote: joined }).where(eq(hrLeaves.id, leave.id))
        if (keep[1]) {
          await tx.insert(hrLeaves).values({
            userId: leave.userId, branchId: leave.branchId, fromDay: keep[1].f, toDay: keep[1].t, halfDay: false, kind: leave.kind, leaveTypeId: leave.leaveTypeId, days: keep[1].days,
            reason: leave.reason, status: 'approved', appliedBy: actor.userId, decidedBy: actor.userId, decidedAt: new Date(), decisionNote: `Rest of a leave split when ${note.charAt(0).toLowerCase()}${note.slice(1)}`,
          })
        }
      }
    }
    leaveChanged = true
    await audit(tx, actor, { action: 'shorten', entity: 'hr_leave', entityId: leave.id, before, after: { markedPresent: day, reason } })
  }

  if (cur) await tx.update(hrAttendance).set({ markedPresent: true, presentReason: reason, presentBy: actor.userId }).where(eq(hrAttendance.id, cur.id))
  else await tx.insert(hrAttendance).values({ userId: e.userId, branchId: e.branchId, day, markedPresent: true, presentReason: reason, presentBy: actor.userId })
  await audit(tx, actor, { action: 'create', entity: 'hr_marked_present', entityId: e.userId, after: { day, reason, leaveChanged } })
  return { name: e.name, day, leaveChanged }
}

/** Marks an employee in (or out) now, typed by staff (staff:update): the same rules as a card tap. */
export async function manualTap(tx: Tx, actor: Actor, userId: string): Promise<TapResult & { name: string }> {
  assertCan(actor, 'update', 'staff')
  const e = await employeeOf(tx, userId)
  if (!e.isActive) throw new Error('This employee is switched off')
  const r = await recordTap(tx, { userId: e.userId, branchId: e.branchId, source: 'manual' })
  await audit(tx, actor, { action: 'tap', entity: 'hr_attendance', entityId: e.userId, after: { result: r.result, day: r.day, time: r.time, source: 'manual' } })
  return { ...r, name: e.name }
}

/** The branch's weekly off days and grace minutes (staff:plan) and paid leaves a year (staff:leave). */
export async function saveRules(tx: Tx, actor: Actor, p: { branchId: string; weeklyOff?: number[]; paidLeavesYear?: number; graceMins?: number; leaveRecommenders?: string[]; shortLeaveHours?: number }) {
  const branchId = actor.role === 'super_admin' ? p.branchId : actor.branchId
  if (!branchId || !UUID.test(branchId)) throw new Error('Pick a branch')
  const cur = await branchRules(tx, branchId)
  const next = { ...cur }
  if (p.weeklyOff !== undefined) {
    assertCan(actor, 'plan', 'staff')
    const w = [...new Set(p.weeklyOff.map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort()
    if (w.length > 3) throw new Error('At most three weekly off days')
    next.weeklyOff = w
  }
  if (p.graceMins !== undefined) {
    assertCan(actor, 'plan', 'staff')
    const g = Number(p.graceMins)
    if (!Number.isInteger(g) || g < 0 || g > 120) throw new Error('Grace minutes: a whole number from 0 to 120')
    next.graceMins = g
  }
  if (p.leaveRecommenders !== undefined) {
    // the leave chain: who allows a leave before HR decides (Leave allowance tick)
    assertCan(actor, 'leave', 'staff')
    const keys = [...new Set(p.leaveRecommenders.map(String))].filter((k) => /^[a-z][a-z0-9_]{1,40}$/.test(k))
    if (keys.length > 4) throw new Error('At most four roles in the leave chain')
    const known = new Set((await tx.execute<{ key: string }>(sql`select key from roles where kind = 'staff'`)).rows.map((r) => r.key))
    const bad = keys.find((k) => !known.has(k))
    if (bad) throw new Error(`Unknown role: ${bad}`)
    next.leaveRecommenders = keys
  }
  if (p.shortLeaveHours !== undefined) {
    assertCan(actor, 'leave', 'staff')
    const h = Math.round(Number(p.shortLeaveHours) * 2) / 2
    if (!Number.isFinite(h) || h < 0 || h > 24) throw new Error('Short leave hours a month: 0 to 24')
    next.shortLeaveHours = h
  }
  if (p.paidLeavesYear !== undefined) {
    assertCan(actor, 'leave', 'staff')
    const n = Math.round(Number(p.paidLeavesYear) * 2) / 2
    if (!Number.isFinite(n) || n < 0 || n > 365) throw new Error('Paid leaves a year: a number from 0 to 365')
    next.paidLeavesYear = n
  }
  await tx.insert(hrSettings).values({ branchId, weeklyOff: next.weeklyOff, paidLeavesYear: next.paidLeavesYear, graceMins: next.graceMins, leaveRecommenders: next.leaveRecommenders, shortLeaveHours: next.shortLeaveHours, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: hrSettings.branchId, set: { weeklyOff: next.weeklyOff, paidLeavesYear: next.paidLeavesYear, graceMins: next.graceMins, leaveRecommenders: next.leaveRecommenders, shortLeaveHours: next.shortLeaveHours, updatedBy: actor.userId, updatedAt: new Date() } })
  await audit(tx, actor, { action: 'update', entity: 'hr_settings', entityId: branchId, before: cur, after: next })
  return next
}

/** Adds a holiday (staff:plan): the branch's own, or (head office) every branch's. */
export async function addHoliday(tx: Tx, actor: Actor, p: { branchId: string | null; day: string; name: string; everyBranch?: boolean }) {
  assertCan(actor, 'plan', 'staff')
  if (!ISO.test(p.day)) throw new Error('Pick the day')
  const name = String(p.name ?? '').trim().slice(0, 80)
  if (!name) throw new Error('Name the holiday')
  const every = actor.role === 'super_admin' && !!p.everyBranch
  const branchId = every ? null : actor.role === 'super_admin' ? p.branchId : actor.branchId
  if (!every && (!branchId || !UUID.test(branchId))) throw new Error('Pick a branch')
  const clash = await tx.select({ id: hrHolidays.id }).from(hrHolidays).where(sql`coalesce(${hrHolidays.branchId}, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(${branchId}::uuid, '00000000-0000-0000-0000-000000000000'::uuid) AND ${hrHolidays.day} = ${p.day}`)
  if (clash.length) throw new Error('There is already a holiday on that day')
  const [h] = await tx.insert(hrHolidays).values({ branchId, day: p.day, name, createdBy: actor.userId }).returning()
  await audit(tx, actor, { action: 'create', entity: 'hr_holiday', entityId: h.id, after: { day: p.day, name, branchId } })
  return h
}

export async function deleteHoliday(tx: Tx, actor: Actor, id: string) {
  assertCan(actor, 'plan', 'staff')
  if (!UUID.test(id)) throw new Error('Holiday not found')
  const [h] = await tx.delete(hrHolidays).where(eq(hrHolidays.id, id)).returning()
  if (!h) throw new Error('Holiday not found (or not yours to remove)')
  await audit(tx, actor, { action: 'delete', entity: 'hr_holiday', entityId: id, before: { day: h.day, name: h.name, branchId: h.branchId } })
}

/** A kiosk picture, if the actor may see it (RLS: the person, their branch's HR with "See", head office). */
export async function getPhoto(tx: Tx, _actor: Actor, id: string) {
  if (!UUID.test(id)) return null
  const [p] = await tx.select({ mime: hrAttendancePhotos.mime, data: hrAttendancePhotos.data }).from(hrAttendancePhotos).where(eq(hrAttendancePhotos.id, id))
  return p ?? null
}

// ---- CSV sheet --------------------------------------------------------------------------------------------------
const SHEET_HEADER = ['Date', 'Day', 'Branch', 'Employee Code', 'Employee Name', 'Department', 'Shift', 'Shift Type', 'Check In', 'In Source', 'Check Out', 'Out Source',
  'Status', 'WFH', 'Late (min)', 'Arrival', 'Early Leave (min)', 'Overtime (min)', 'Departure', 'Worked', 'Deduction (min)', 'Remark']

function csvCell(v: unknown) {
  let s = String(v ?? '')
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}` // keep spreadsheet apps from running text as a formula
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** The period as a CSV sheet (staff:export): one line per employee per day, absent days too. */
export async function attendanceSheet(tx: Tx, actor: Actor, p: Parameters<typeof attendanceReport>[2]) {
  assertCan(actor, 'export', 'staff')
  const r = await attendanceReport(tx, actor, p)
  const lines = [...r.rows].sort((a, b) => (a.day === b.day ? a.name.localeCompare(b.name) : a.day.localeCompare(b.day))).map((x) => [
    x.day, x.weekday, x.branch, x.empCode, x.name, x.department ?? '', formatShift(x.shift), x.shift.custom ? 'Special' : 'Default',
    ampm(x.checkIn), x.inSource ?? '', ampm(x.checkOut), x.outSource ?? '', x.info.type || '', x.wfh ? 'Yes' : '',
    x.info.timing.hasIn ? x.info.timing.lateMins : '', inRemark(x.info.timing), x.info.timing.hasOut ? x.info.timing.earlyLeaveMins : '', x.info.timing.hasOut ? x.info.timing.overtimeMins : '', outRemark(x.info.timing),
    x.info.workedMins ? duration(x.info.workedMins) : '', x.info.deductionMins, [x.wfh && 'Work from Home', tapRemarks(x), freeTimeNote(x), x.holiday, x.presentReason && `Present: ${x.presentReason}`, x.editReason && `Edited: ${x.editReason}`,
      ...x.shortLeaves.map((sl) => `Short leave ${ampm(sl.out)} - ${sl.back ? ampm(sl.back) : 'not back'}${sl.awayMins ? ` (${duration(sl.awayMins)} away${sl.overstayMins ? `, ${duration(sl.overstayMins)} over` : ''})` : ''}`)].filter(Boolean).join('; '),
  ])
  await audit(tx, actor, { action: 'export', entity: 'hr_attendance', after: { from: r.from, to: r.to, branchId: r.branchId, rows: lines.length } })
  return { csv: '﻿' + [SHEET_HEADER, ...lines].map((l) => l.map(csvCell).join(',')).join('\r\n'), name: `staff-attendance_${r.from}_to_${r.to}.csv` }
}

/** "In remark: Travelling to Ludhiana; Out remark: ..." (the employee's own remarks with the taps, 0181), or '' */
export function tapRemarks(x: Pick<AttRow, 'remarks'>): string {
  const r = x.remarks
  return [r.in && `In remark: ${r.in}`, r.breakOut && `Free-time out remark: ${r.breakOut}`, r.breakIn && `Free-time back remark: ${r.breakIn}`, r.out && `Out remark: ${r.out}`].filter(Boolean).join('; ')
}

/** "Free time: out 4:02 PM, back 6:10 PM (back 10 min late)", or '' (a shift with free time, 0180) */
export function freeTimeNote(x: Pick<AttRow, 'breakOut' | 'breakIn' | 'info'>): string {
  if (!x.breakOut && !x.breakIn) return ''
  const rem = breakRemark(x.info.timing)
  return `Free time: out ${x.breakOut ? ampm(x.breakOut) : 'not marked'}, back ${x.breakIn ? ampm(x.breakIn) : 'not back'}${rem ? ` (${rem})` : ''}`
}

const VIA: Record<string, string> = { reader: 'Card reader', kiosk: 'Kiosk', manual: 'By hand', edit: 'Edited', face: 'Tablet', phone: 'Own login (phone)' }
const mapLink = (l: { lat: number; lng: number } | null) => (l ? `https://maps.google.com/?q=${l.lat.toFixed(6)},${l.lng.toFixed(6)}` : '')
const hrs = (m: number) => (m ? duration(m) : '')

/**
 * One employee's month as a sheet (Staff Attendance -> the employee's month -> Download; My HR -> Download my month):
 * who and the month, the month's totals, then every day - shift, status, in / out with how and where, late, early,
 * overtime, each short leave (out, back, time away, over), hours worked, time deducted, leave, holiday and remarks.
 * The employee themself, or staff with "Download" (staff:export).
 */
export async function employeeMonthSheet(tx: Tx, actor: Actor, userId: string, ym: string) {
  if (userId !== actor.userId) assertCan(actor, 'export', 'staff')
  const m = await employeeMonth(tx, actor, userId, ym)
  const e = m.employee
  const past = m.rows.filter((x) => x.day <= m.today)
  const sum = (f: (x: AttRow) => number) => past.reduce((n, x) => n + f(x), 0)
  const count = (f: (x: AttRow) => boolean) => past.filter(f).length
  const shortList = past.flatMap((x) => x.shortLeaves)
  const label = new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const working = count((x) => x.info.type !== 'Weekly Off' && x.info.type !== 'Holiday' && x.info.type !== '')
  const lines: unknown[][] = [
    ['Attendance', label],
    ['Employee', e.name], ['Employee Code', e.empCode], ['Branch', e.branch], ['Designation', e.designation ?? ''], ['Department', e.department ?? ''],
    ['Shift', formatShift(shiftFor(e, null))], ['Counted up to', m.today < m.to ? m.today : m.to],
    [],
    ['Summary'],
    ['Working days', working],
    ['Present days', m.summary.present],
    ['Full days', count((x) => x.info.type === 'Full Day')],
    ['Half days', count((x) => x.info.type === 'Half Day')],
    ['Short days', count((x) => x.info.type === 'Short Day')],
    ['No check-out', count((x) => x.info.type === 'No Check-Out')],
    ['Marked present', count((x) => x.info.type === 'Marked Present')],
    ['Absent', m.summary.absent],
    ['Paid leave days', count((x) => x.info.type === 'Paid Leave') + count((x) => x.info.type === 'Half-Day Leave') * 0.5],
    ['Unpaid leave days', count((x) => x.info.type === 'Unpaid Leave')],
    ['Weekly off days', count((x) => x.info.type === 'Weekly Off')],
    ['Holidays', count((x) => x.info.type === 'Holiday')],
    ['Late days', m.summary.late],
    ['Late (total)', hrs(sum((x) => x.info.timing.lateMins))],
    ['Left early days', count((x) => x.info.timing.earlyLeaveMins > 0)],
    ['Left early (total)', hrs(sum((x) => x.info.timing.earlyLeaveMins))],
    ['Overtime (total)', hrs(sum((x) => x.info.timing.overtimeMins))],
    ['Short leaves taken', shortList.length],
    ['Short leave time away (taken off hours worked)', hrs(sum((x) => x.info.awayMins))],
    ['Over short leave (deducted)', hrs(sum((x) => x.info.overstayMins))],
    ['Hours worked', hrs(sum((x) => x.info.workedMins)) || '0 min'],
    ['Time deducted (late + left early + over short leave)', hrs(m.summary.deductionMins) || '0 min'],
    ['Time deducted (minutes)', m.summary.deductionMins],
    [],
    ['Date', 'Day', 'Shift', 'Status', 'WFH', 'Check In', 'In Via', 'In Location', 'Check Out', 'Out Via', 'Out Location', 'Late (min)', 'Arrival', 'Early Leave (min)', 'Overtime (min)', 'Departure',
      'Short Leaves', 'Short Leave Away (min)', 'Over Short Leave (min)', 'Worked', 'Worked (min)', 'Deducted (min)', 'Leave', 'Holiday', 'Remarks'],
    ...m.rows.map((x) => {
      const t = x.info.timing
      return [
        x.day, x.weekday, formatShift(x.shift) + (x.shift.custom ? ' (special)' : ''), x.info.type || (x.day > m.today ? 'Upcoming' : ''), x.wfh ? 'Yes' : '',
        ampm(x.checkIn), x.checkIn ? VIA[x.inSource ?? ''] ?? x.inSource ?? '' : '', mapLink(x.inLoc),
        ampm(x.checkOut), x.checkOut ? VIA[x.outSource ?? ''] ?? x.outSource ?? '' : '', mapLink(x.outLoc),
        t.hasIn ? t.lateMins : '', inRemark(t), t.hasOut ? t.earlyLeaveMins : '', t.hasOut ? t.overtimeMins : '', outRemark(t),
        x.shortLeaves.map((sl) => `${ampm(sl.out)} - ${sl.back ? ampm(sl.back) : 'not back'}${sl.via === 'phone' ? ' (own login)' : ' (tablet)'}`).join('; '),
        x.info.awayMins || '', x.info.overstayMins || '',
        x.info.workedMins ? duration(x.info.workedMins) : '', x.info.workedMins || '', x.info.deductionMins || '',
        x.leave && !x.leave.hours ? `${x.leave.typeName ?? (x.leave.kind === 'paid' ? 'Paid leave' : 'Unpaid leave')}${x.leave.halfDay ? ' (half day)' : ''}` : x.leave?.hours ? `${x.leave.typeName ?? 'Leave'} ${x.leave.hours} h` : '',
        x.holiday ?? '',
        [tapRemarks(x), freeTimeNote(x), x.presentReason && `Marked present: ${x.presentReason}`, x.editReason && `Times edited${x.editedByName ? ` by ${x.editedByName}` : ''}: ${x.editReason}`,
          x.confirm.in === 'lapsed' ? 'Check-in location not confirmed' : '', x.confirm.out === 'lapsed' ? 'Check-out location not confirmed' : ''].filter(Boolean).join('; '),
      ]
    }),
  ]
  await audit(tx, actor, { action: 'export', entity: 'hr_attendance', entityId: userId, after: { month: ym, employee: true } })
  const safe = `${e.empCode || e.name}`.replace(/[^A-Za-z0-9_-]+/g, '-')
  return { csv: '﻿' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n'), name: `attendance_${safe}_${ym}.csv` }
}

// ---- Kiosk ------------------------------------------------------------------------------------------------------
export type KioskResult = { ok: true; name: string; result: TapResult['result']; time: string; lateBy: string | null; confirmBy?: string | null } | { ok: false; message: string }

/**
 * The kiosk's tap (kiosk:create): an employee of the kiosk's branch by code, card or e-mail, with their picture and,
 * when allowed, the location. Returns only that person's name and result — never anyone else's data.
 */
export async function kioskTap(tx: Tx, actor: Actor, p: { who: string; photo: Buffer | null; mime: string | null; lat: number | null; lng: number | null; deviceId?: string | null }): Promise<KioskResult> {
  assertCan(actor, 'create', 'kiosk')
  if (!actor.branchId) throw new Error('This kiosk login has no branch')
  const who = String(p.who ?? '').trim().slice(0, 120)
  if (!who) return { ok: false, message: 'Type your employee code or tap your card' }
  const e = await findEmployee(tx, actor.branchId, who)
  if (!e) return { ok: false, message: 'Not found. Check your employee code (or card) and try again, or ask HR.' }
  // typed here: a card only (a USB card reader types it); a code goes through the face scan (Check in / Check out)
  if (!e.cardUid || normalizeCard(who) !== e.cardUid) return { ok: false, message: 'Type your employee code and press Check in or Check out, then look at the camera.' }
  if (e.attendanceMode === 'face') return { ok: false, message: `${e.name.split(' ')[0]}, you mark attendance with your face: type your employee code and press Check in or Check out.` }
  // the tablet / kiosk keeps the location only: no picture, even if an older page sends one (0154)
  const photoId: string | null = null
  const lat = p.lat != null && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90 ? p.lat : null
  const lng = p.lng != null && Number.isFinite(p.lng) && Math.abs(p.lng) <= 180 ? p.lng : null
  const r = await recordTap(tx, { userId: e.userId, branchId: e.branchId, source: 'kiosk', lat: lat ?? null, lng: lat == null ? null : lng, photoId, card: true, deviceId: p.deviceId ?? null })
  let lateBy: string | null = null
  if (r.result === 'IN') {
    const { graceMins } = await branchRules(tx, e.branchId)
    const t = dayInfo({ day: r.day, today: r.day, rec: { checkIn: r.time, checkOut: null }, shift: await shiftOn(tx, e.userId, r.day), weeklyOff: [], graceMins }).timing
    if (t.lateMins > 0) lateBy = duration(t.lateMins)
  }
  await audit(tx, actor, { action: 'tap', entity: 'hr_attendance', entityId: e.userId, after: { result: r.result, day: r.day, time: r.time, source: 'kiosk', photo: !!photoId, located: lat != null } })
  return { ok: true, name: e.name, result: r.result, time: r.time, lateBy, confirmBy: r.confirmBy ?? null }
}

/** The branch name of the kiosk (its header). */
export async function kioskBranch(tx: Tx, actor: Actor) {
  assertCan(actor, 'create', 'kiosk')
  if (!actor.branchId) return null
  const [b] = await tx.select({ name: branches.name }).from(branches).where(eq(branches.id, actor.branchId))
  return b?.name ?? null
}
