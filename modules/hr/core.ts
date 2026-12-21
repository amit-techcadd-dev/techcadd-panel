// HR building blocks used by every HR screen and by the card readers / kiosk: the branch's rules, finding an employee
// by card, code or e-mail, and the one place a check-in / check-out is recorded (recordTap).
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { hrAttendance, hrEmployees, hrHolidays, hrLeaves, hrLeaveTypes, hrSeasons, hrSettings, hrShiftDays, hrShortLeaves, users } from '@/lib/db/schema'
import type { Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { breakSpan, daysBetween, normalizeCard, seasonOn, shiftFor, TAP_GAP_SECONDS, toMinutes, type LeaveOnDay, type SeasonTimes, type Shift } from './days'

/** graceMins: a check-in at most this many minutes late is On time (0 = to the minute). */
/** leaveRecommenders: the roles whose people allow a leave before HR decides (the leave chain, 0139). */
/** geo: the branch's location for confirming card taps from the phone (null = not set: card taps need no confirming). */
export type HrRules = { weeklyOff: number[]; paidLeavesYear: number; graceMins: number; leaveRecommenders: string[]; geo: { lat: number; lng: number; radiusM: number } | null; attendanceFrom: string | null; leavesFrom: string | null; reportsFrom: string | null; shortLeaveHours: number }
export const DEFAULT_RULES: HrRules = { weeklyOff: [0], paidLeavesYear: 12, graceMins: 0, leaveRecommenders: ['counselor', 'academic_manager'], geo: null, attendanceFrom: null, leavesFrom: null, reportsFrom: null, shortLeaveHours: 2 }
/** The first day counted for an employee: joining, or the branch's attendance reset if later. */
export const countedFrom = (since: string | null, attendanceFrom: string | null) => (since && attendanceFrom ? (since > attendanceFrom ? since : attendanceFrom) : since ?? attendanceFrom)
/** How long a card tap waits for the phone's "I am at the branch". */
export const CONFIRM_MINUTES = 15

/** India time now: the day (YYYY-MM-DD) and the time of day (HH:MM:SS). The server clock decides, never the device. */
export function nowIST(at: Date = new Date()) {
  const s = new Date(at.getTime() + 330 * 60_000).toISOString()
  return { day: todayIST(at), time: s.slice(11, 19) }
}

export async function branchRules(tx: Tx, branchId: string): Promise<HrRules> {
  const [r] = await tx.select().from(hrSettings).where(eq(hrSettings.branchId, branchId))
  return r ? { weeklyOff: r.weeklyOff.map(Number), paidLeavesYear: Number(r.paidLeavesYear), graceMins: Number(r.graceMins ?? 0), leaveRecommenders: r.leaveRecommenders ?? [],
    geo: r.geoLat != null && r.geoLng != null ? { lat: r.geoLat, lng: r.geoLng, radiusM: r.geoRadiusM ?? 150 } : null, attendanceFrom: r.attendanceFrom ? String(r.attendanceFrom) : null, leavesFrom: r.leavesFrom ? String(r.leavesFrom) : null, reportsFrom: r.reportsFrom ? String(r.reportsFrom) : null, shortLeaveHours: Number(r.shortLeaveHours ?? 2) } : { ...DEFAULT_RULES, leaveRecommenders: [...DEFAULT_RULES.leaveRecommenders] }
}

/** Holidays of a branch (its own and every branch's) between two days: day -> name. */
export async function holidaysBetween(tx: Tx, branchId: string, from: string, to: string): Promise<Map<string, string>> {
  const rows = await tx.select({ day: hrHolidays.day, name: hrHolidays.name }).from(hrHolidays)
    .where(sql`(${hrHolidays.branchId} IS NULL OR ${hrHolidays.branchId} = ${branchId}) AND ${hrHolidays.day} BETWEEN ${from} AND ${to}`)
  return new Map(rows.map((r) => [String(r.day), r.name]))
}

/** attendanceMode: how they mark attendance (0144): card, face, or both. */
export type EmployeeHit = { userId: string; branchId: string; name: string; empCode: string; cardUid: string | null; isActive: boolean; attendanceMode: string }

/** An active employee of the branch by card number, employee code or login e-mail (what the kiosk accepts). */
export async function findEmployee(tx: Tx, branchId: string, raw: string): Promise<EmployeeHit | null> {
  const q = String(raw ?? '').trim()
  if (!q) return null
  const card = normalizeCard(q)
  const rows = await tx.select({ userId: hrEmployees.userId, branchId: hrEmployees.branchId, name: users.name, empCode: hrEmployees.empCode, cardUid: hrEmployees.cardUid, isActive: hrEmployees.isActive, attendanceMode: hrEmployees.attendanceMode })
    .from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId))
    .where(and(eq(hrEmployees.branchId, branchId), sql`${users.deletedAt} IS NULL AND ${users.isActive}`,
      sql`(lower(${hrEmployees.empCode}) = lower(${q}) OR lower(${users.email}) = lower(${q}) OR (${card.length >= 4} AND ${hrEmployees.cardUid} = ${card}))`))
    .limit(2)
  return rows.length === 1 && rows[0].isActive ? rows[0] : null
}

/** BREAK_OUT / BREAK_IN: a shift with free time (0180) - checked out for the free time / checked in again after it;
 *  ON_BREAK: "Check out" pressed while out for the free time (press Check in when back) */
export type TapResult = { result: 'IN' | 'OUT' | 'DONE' | 'TOO_SOON' | 'ALREADY_IN' | 'NOT_IN' | 'BREAK_OUT' | 'BREAK_IN' | 'ON_BREAK'; time: string; day: string; checkIn: string | null; checkOut: string | null
  /** a card tap: confirm from the phone by this time (null = nothing to confirm) */
  confirmBy?: string | null }

/** An employee's shift on a day: that day's special shift, else the season's timing (if they follow it), else their own. */
export async function shiftOn(tx: Tx, userId: string, day: string): Promise<Shift> {
  const [emp] = await tx.select({ shiftStart: hrEmployees.shiftStart, shiftEnd: hrEmployees.shiftEnd, breakStart: hrEmployees.breakStart, breakEnd: hrEmployees.breakEnd }).from(hrEmployees).where(eq(hrEmployees.userId, userId))
  const sp = (await shiftDaysBetween(tx, [userId], day, day)).get(userId)?.get(day)
  return shiftFor(emp ?? { shiftStart: '09:00', shiftEnd: '18:00' }, sp ?? null)
}

/** A check-in / check-out that waited for the phone and was never confirmed in time does not count. */
export const lapsed = (by: Date | null | undefined, confirmed: Date | null | undefined, now: Date = new Date()) => !!by && !confirmed && by < now

/**
 * Records a tap for today: no record -> check-in; checked in -> check-out; both -> "already done". A shift with free time
 * (0180) has four: check-in, out for the free time (BREAK_OUT), back (BREAK_IN), check-out. Out for the free time and
 * never back: the day ended then (days.ts dayInfo). A second tap within
 * TAP_GAP_SECONDS of the last one is ignored (a card left on the reader). The row is locked, so two readers tapped at
 * once cannot both check in. Runs as the kiosk (RLS), staff, or the system (card readers).
 */
export async function recordTap(tx: Tx, p: {
  userId: string; branchId: string; source: 'reader' | 'kiosk' | 'manual' | 'face' | 'phone'; readerId?: string | null
  lat?: number | null; lng?: number | null; photoId?: string | null; at?: Date
  /** a card (reader, or typed at the kiosk): confirmed from the phone when the branch has its location set */
  card?: boolean
  /** the kiosk's buttons: what the person asked for (refused when it does not fit the day) */
  expect?: 'in' | 'out'
  faceDistance?: number | null; deviceId?: string | null
  /** the employee's remark with this tap (0181), e.g. "Travelling to Ludhiana" */
  remark?: string | null
}): Promise<TapResult> {
  const remark = String(p.remark ?? '').trim().slice(0, 300) || null
  const at = p.at ?? new Date()
  const { day, time } = nowIST(at)
  const loc = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const [cur] = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, p.userId), eq(hrAttendance.day, day))).for('update')
  const secs = (t: string) => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + s }
  // a card check-in / check-out never confirmed from the phone in time does not count: as if it never happened
  const inLive = !!cur?.checkIn && !lapsed(cur.inConfirmBy, cur.inConfirmedAt, at)
  const outLive = inLive && !!cur?.checkOut && !lapsed(cur.outConfirmBy, cur.outConfirmedAt, at)
  const boLive = inLive && !outLive && !!cur?.breakOut, biLive = inLive && !outLive && !!cur?.breakIn
  const last = outLive ? cur!.checkOut : biLive ? cur!.breakIn : boLive ? cur!.breakOut : inLive ? cur!.checkIn : null
  if (last && secs(time) - secs(last) < TAP_GAP_SECONDS && secs(time) >= secs(last)) return { result: 'TOO_SOON', time, day, checkIn: cur!.checkIn, checkOut: cur!.checkOut }

  // a shift with free time, checked in and not out: out for the free time, back from it, or the check-out
  if (inLive && !outLive) {
    const shift = await shiftOn(tx, p.userId, day)
    const br = breakSpan(shift)
    if (br || boLive || biLive) {
      const s0 = toMinutes(shift.start)!, e0 = toMinutes(shift.end)!
      const now = toMinutes(time)! + (e0 <= s0 && toMinutes(time)! < s0 ? 1440 : 0) // the shift's clock
      const where = { lat: loc(p.lat), lng: loc(p.lat) == null ? null : loc(p.lng) }
      const breakIn = async (): Promise<TapResult> => {
        await tx.update(hrAttendance).set({ breakIn: time, breakInRemark: remark, breakInSource: p.source, breakInLat: where.lat, breakInLng: where.lng, breakInPhotoId: p.photoId ?? null }).where(eq(hrAttendance.id, cur!.id))
        return { result: 'BREAK_IN', time, day, checkIn: cur!.checkIn, checkOut: null }
      }
      const breakOut = async (): Promise<TapResult> => {
        await tx.update(hrAttendance).set({ breakOut: time, breakOutRemark: remark, breakOutSource: p.source, breakOutLat: where.lat, breakOutLng: where.lng, breakOutPhotoId: p.photoId ?? null }).where(eq(hrAttendance.id, cur!.id))
        await closeShortLeave(tx, p.userId, day, at, where.lat != null && where.lng != null ? { lat: where.lat, lng: where.lng } : null)
        return { result: 'BREAK_OUT', time, day, checkIn: cur!.checkIn, checkOut: null }
      }
      if (boLive && !biLive) return p.expect === 'out' ? { result: 'ON_BREAK', time, day, checkIn: cur!.checkIn, checkOut: null } : breakIn()
      if (!boLive && !biLive && br) {
        // "Check in" (or a card) after the free time began, never checked out for it: back from it
        if (p.expect === 'in') { if (now >= br.s) return breakIn(); return { result: 'ALREADY_IN', time, day, checkIn: cur!.checkIn, checkOut: null } }
        // before the free time ends: out for it (not back = the day ended then)
        if (now < br.e) return breakOut()
        // a card after the free time, before the shift ends: back from it (a missed tap); "Check out": the check-out
        if (!p.expect && now < (e0 <= s0 ? e0 + 1440 : e0)) return breakIn()
      }
    }
  }
  if (p.expect === 'in' && inLive) return { result: outLive ? 'DONE' : 'ALREADY_IN', time, day, checkIn: cur!.checkIn, checkOut: outLive ? cur!.checkOut : null }
  if (p.expect === 'out' && !inLive) return { result: 'NOT_IN', time, day, checkIn: null, checkOut: null }
  const confirmBy = p.card && (await branchRules(tx, p.branchId)).geo ? new Date(at.getTime() + CONFIRM_MINUTES * 60_000) : null

  if (!inLive) {
    const v = { checkIn: time, inRemark: remark, outRemark: null, breakOutRemark: null, breakInRemark: null, inSource: p.source, inReaderId: p.readerId ?? null, inLat: loc(p.lat), inLng: loc(p.lng), inPhotoId: p.photoId ?? null,
      inConfirmBy: confirmBy, inConfirmedAt: null, inFaceDistance: p.faceDistance ?? null, inDeviceId: p.deviceId ?? null,
      checkOut: null, outSource: null, outConfirmBy: null, outConfirmedAt: null, outFaceDistance: null, outDeviceId: null,
      breakOut: null, breakIn: null, breakOutSource: null, breakInSource: null, breakOutPhotoId: null, breakInPhotoId: null }
    if (cur) await tx.update(hrAttendance).set(v).where(eq(hrAttendance.id, cur.id))
    else await tx.insert(hrAttendance).values({ userId: p.userId, branchId: p.branchId, day, ...v })
    return { result: 'IN', time, day, checkIn: time, checkOut: null, confirmBy: confirmBy?.toISOString() ?? null }
  }
  if (!outLive) {
    await tx.update(hrAttendance).set({ checkOut: time, outRemark: remark, outSource: p.source, outReaderId: p.readerId ?? null, outLat: loc(p.lat), outLng: loc(p.lng), outPhotoId: p.photoId ?? null,
      outConfirmBy: confirmBy, outConfirmedAt: null, outFaceDistance: p.faceDistance ?? null, outDeviceId: p.deviceId ?? null }).where(eq(hrAttendance.id, cur!.id))
    // out on a short leave and checking out (not coming back): the short leave ends here
    await closeShortLeave(tx, p.userId, day, at, loc(p.lat) != null && loc(p.lng) != null ? { lat: loc(p.lat)!, lng: loc(p.lng)! } : null)
    return { result: 'OUT', time, day, checkIn: cur!.checkIn, checkOut: time, confirmBy: confirmBy?.toISOString() ?? null }
  }
  return { result: 'DONE', time, day, checkIn: cur!.checkIn, checkOut: cur!.checkOut }
}

/** Approved leaves of these people overlapping from..to: userId -> day -> the leave on that day. */
export async function leavesBetween(tx: Tx, userIds: string[], from: string, to: string): Promise<Map<string, Map<string, NonNullable<LeaveOnDay>>>> {
  const out = new Map<string, Map<string, NonNullable<LeaveOnDay>>>()
  if (!userIds.length) return out
  const rows = await tx.select({ userId: hrLeaves.userId, fromDay: hrLeaves.fromDay, toDay: hrLeaves.toDay, kind: hrLeaves.kind, halfDay: hrLeaves.halfDay, hours: hrLeaves.hours, typeName: hrLeaveTypes.name }).from(hrLeaves)
    .innerJoin(hrLeaveTypes, eq(hrLeaveTypes.id, hrLeaves.leaveTypeId))
    .where(sql`${hrLeaves.status} = 'approved' AND ${inArray(hrLeaves.userId, userIds)} AND ${hrLeaves.fromDay} <= ${to} AND ${hrLeaves.toDay} >= ${from}`)
  for (const r of rows) {
    const m = out.get(r.userId) ?? new Map()
    for (const d of daysBetween(String(r.fromDay) < from ? from : String(r.fromDay), String(r.toDay) > to ? to : String(r.toDay))) if (!(r.hours && m.has(d))) m.set(d, { kind: r.kind as 'paid' | 'unpaid', halfDay: r.halfDay, typeName: r.typeName, hours: r.hours === null ? null : Number(r.hours) })
    out.set(r.userId, m)
  }
  // short leave taken at the tablet (0152): its hours excuse late / early minutes that day, like a special leave of hours
  for (const s of await shortLeaveHoursBetween(tx, userIds, from, to)) {
    const m = out.get(s.userId) ?? new Map()
    const cur = m.get(s.day)
    if (!cur) m.set(s.day, { kind: 'paid', halfDay: false, typeName: 'Short Leave', hours: s.hours })
    else if (cur.hours) m.set(s.day, { ...cur, hours: cur.hours + s.hours })
    out.set(s.userId, m)
  }
  return out
}

/**
 * Ends the open short leave of a day (back, or checked out while out). One taken from their own login (0158) counts
 * the time actually away, rounded up to 6 minutes, within the hours it was allowed when they went out; one taken at
 * the tablet keeps the hours chosen. Returns the minutes away and those past its hours (null = none open).
 */
export async function closeShortLeave(tx: Tx, userId: string, day: string, at: Date, where: { lat: number; lng: number } | null = null, photoId: string | null = null): Promise<{ awayMins: number; hours: number; overstayMins: number; via: string } | null> {
  const [open] = await tx.select().from(hrShortLeaves).where(and(eq(hrShortLeaves.userId, userId), eq(hrShortLeaves.day, day), isNull(hrShortLeaves.backAt)))
  if (!open) return null
  const awayMins = Math.max(0, Math.round((at.getTime() - open.outAt.getTime()) / 60_000))
  const hours = open.via === 'phone' ? Math.min(Number(open.hours), Math.max(0.1, Math.ceil(awayMins / 6) / 10)) : Number(open.hours)
  await tx.update(hrShortLeaves).set({ backAt: at, hours, backLat: where?.lat ?? null, backLng: where?.lng ?? null, ...(photoId ? { backPhotoId: photoId } : {}) }).where(eq(hrShortLeaves.id, open.id))
  return { awayMins, hours, overstayMins: Math.max(0, awayMins - Math.round(hours * 60)), via: open.via }
}

/** The short leaves of these people between from..to, oldest first: userId|day -> list (out / back as HH:MM India time). */
/** backPhotoId: the picture taken on "I am back" from their own login (0160) */
export type ShortLeaveRow = { out: string; back: string | null; hours: number; via: string; backPhotoId: string | null }
export async function shortLeavesBetween(tx: Tx, userIds: string[], from: string, to: string): Promise<Map<string, ShortLeaveRow[]>> {
  const out = new Map<string, ShortLeaveRow[]>()
  if (!userIds.length) return out
  const hm = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(11, 16)
  const rows = await tx.select().from(hrShortLeaves).where(and(inArray(hrShortLeaves.userId, userIds), sql`${hrShortLeaves.day} between ${from} and ${to}`)).orderBy(hrShortLeaves.outAt)
  for (const x of rows) {
    const k = `${x.userId}|${String(x.day)}`
    out.set(k, [...(out.get(k) ?? []), { out: hm(x.outAt), back: x.backAt ? hm(x.backAt) : null, hours: Number(x.hours), via: x.via, backPhotoId: x.backPhotoId ?? null }])
  }
  return out
}

/** Hours of short leave per person per day between from..to. */
export async function shortLeaveHoursBetween(tx: Tx, userIds: string[], from: string, to: string): Promise<{ userId: string; day: string; hours: number }[]> {
  if (!userIds.length) return []
  const rows = await tx.select({ userId: hrShortLeaves.userId, day: hrShortLeaves.day, hours: sql<number>`sum(${hrShortLeaves.hours})::float` }).from(hrShortLeaves)
    .where(and(inArray(hrShortLeaves.userId, userIds), sql`${hrShortLeaves.day} between ${from} and ${to}`)).groupBy(hrShortLeaves.userId, hrShortLeaves.day)
  return rows.map((r) => ({ userId: r.userId, day: String(r.day), hours: Number(r.hours) }))
}

/** An employee's short leave a month (their own hours, else the branch's), used this month, and what is left. */
export async function shortLeaveLeft(tx: Tx, e: { userId: string; branchId: string }, day: string): Promise<{ allowed: number; used: number; left: number }> {
  const [own] = await tx.select({ h: hrEmployees.shortLeaveHours }).from(hrEmployees).where(eq(hrEmployees.userId, e.userId))
  const allowed = own?.h != null ? Number(own.h) : (await branchRules(tx, e.branchId)).shortLeaveHours
  const month = day.slice(0, 7)
  const [u] = await tx.select({ h: sql<number>`coalesce(sum(${hrShortLeaves.hours}), 0)::float` }).from(hrShortLeaves)
    .where(and(eq(hrShortLeaves.userId, e.userId), sql`to_char(${hrShortLeaves.day}, 'YYYY-MM') = ${month}`))
  const used = Number(u?.h ?? 0)
  return { allowed, used, left: Math.max(0, Math.round((allowed - used) * 10) / 10) }
}

/** The season timings (0191) a branch uses: its own and every branch's. */
export async function seasonsOf(tx: Tx, branchIds: string[]): Promise<SeasonTimes[]> {
  if (!branchIds.length) return []
  const rows = await tx.select().from(hrSeasons).where(sql`${hrSeasons.branchId} IS NULL OR ${inArray(hrSeasons.branchId, branchIds)}`).orderBy(hrSeasons.fromMd)
  return rows.map((r) => ({ name: r.name, branchId: r.branchId, fromMd: r.fromMd, toMd: r.toMd, shiftStart: r.shiftStart, shiftEnd: r.shiftEnd, breakStart: r.breakStart ?? null, breakEnd: r.breakEnd ?? null }))
}

/**
 * The shifts that replace these people's own between from..to: userId -> day -> shift. A special day (set for one
 * employee) first; else, for those who follow season timings, the season of their branch on that day (season = its name).
 */
export type ShiftDay = { shiftStart: string; shiftEnd: string; breakStart: string | null; breakEnd: string | null; season?: string | null }
export async function shiftDaysBetween(tx: Tx, userIds: string[], from: string, to: string): Promise<Map<string, Map<string, ShiftDay>>> {
  const out = new Map<string, Map<string, ShiftDay>>()
  if (!userIds.length) return out
  const rows = await tx.select().from(hrShiftDays).where(sql`${inArray(hrShiftDays.userId, userIds)} AND ${hrShiftDays.day} BETWEEN ${from} AND ${to}`)
  for (const r of rows) {
    const m = out.get(r.userId) ?? new Map()
    m.set(String(r.day), { shiftStart: r.shiftStart, shiftEnd: r.shiftEnd, breakStart: r.breakStart ?? null, breakEnd: r.breakEnd ?? null })
    out.set(r.userId, m)
  }
  const followers = await tx.select({ userId: hrEmployees.userId, branchId: hrEmployees.branchId }).from(hrEmployees)
    .where(and(inArray(hrEmployees.userId, userIds), eq(hrEmployees.followSeason, true)))
  const seasons = await seasonsOf(tx, [...new Set(followers.map((f) => f.branchId))])
  if (!seasons.length) return out
  const days = daysBetween(from, to)
  for (const f of followers) {
    const m = out.get(f.userId) ?? new Map<string, ShiftDay>()
    for (const day of days) {
      if (m.has(day)) continue
      const s = seasonOn(seasons, f.branchId, day)
      if (s) m.set(day, { shiftStart: s.shiftStart, shiftEnd: s.shiftEnd, breakStart: s.breakStart, breakEnd: s.breakEnd, season: s.name })
    }
    if (m.size) out.set(f.userId, m)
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
