// HR day maths, shared by the server and the browser (no imports from the database). Ported from the old attendance
// system's shifts.js, plus what it lacked: weekly off days, holidays and leaves are never "Absent", and a day an admin
// marked Present counts as present. Times are India time text: "HH:MM" shifts, "HH:MM:SS" check-in / out.

export type Shift = { start: string; end: string; custom: boolean }
export type DayRecord = { checkIn: string | null; checkOut: string | null; markedPresent?: boolean
  /** a card check-in never confirmed from the phone in time (it no longer counts) */
  unconfirmed?: boolean } | null

/**
 * A day's record as it counts: a card check-in (or check-out) that waited for the phone's confirmation and was not
 * confirmed in time is dropped (the day then shows "Location Not Confirmed" for HR to decide).
 */
export function countedRecord(r: { checkIn: string | null; checkOut: string | null; markedPresent?: boolean | null
  inConfirmBy?: Date | null; inConfirmedAt?: Date | null; outConfirmBy?: Date | null; outConfirmedAt?: Date | null } | null | undefined, now: Date = new Date()): DayRecord {
  if (!r) return null
  const gone = (by?: Date | null, ok?: Date | null) => !!by && !ok && by < now
  const inGone = !!r.checkIn && gone(r.inConfirmBy, r.inConfirmedAt)
  return { checkIn: inGone ? null : r.checkIn, checkOut: inGone || gone(r.outConfirmBy, r.outConfirmedAt) ? null : r.checkOut, markedPresent: !!r.markedPresent, unconfirmed: inGone }
}
export type LeaveOnDay = { kind: 'paid' | 'unpaid'; halfDay: boolean; /** the leave type's name (Casual Leave…) */ typeName?: string } | null

export const DEFAULT_SHIFT = { start: '09:00', end: '18:00' }
/** A completed day is a Full Day when the hours worked are at most this far below the shift length. */
export const FULL_DAY_TOLERANCE_MINS = 60
/** Two taps of the same person closer than this are one tap (a card held on the reader, a double click). */
export const TAP_GAP_SECONDS = 60

export const validShiftTime = (v: unknown) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)

export function toMinutes(t: string | null | undefined): number | null {
  if (!t) return null
  const [h, m] = t.split(':').map(Number)
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null
}

export function ampm(t: string | null | undefined): string {
  const m = toMinutes(t)
  if (m === null) return ''
  const h = Math.floor(m / 60), mm = m % 60
  return `${h % 12 || 12}:${String(mm).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}

export const formatShift = (s: { start: string; end: string }) => `${ampm(s.start)} - ${ampm(s.end)}`

export function duration(mins: number): string {
  const h = Math.floor(mins / 60), m = mins % 60
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m} min`
}

export function shiftLength(s: { start: string; end: string }): number {
  const a = toMinutes(s.start), b0 = toMinutes(s.end)
  if (a === null || b0 === null) return 0
  return (b0 <= a ? b0 + 1440 : b0) - a
}

/** The shift on a day: that day's special shift, else the employee's own. */
export function shiftFor(emp: { shiftStart: string; shiftEnd: string }, special?: { shiftStart: string; shiftEnd: string } | null): Shift {
  if (special && validShiftTime(special.shiftStart) && validShiftTime(special.shiftEnd)) return { start: special.shiftStart, end: special.shiftEnd, custom: true }
  return { start: validShiftTime(emp.shiftStart) ? emp.shiftStart : DEFAULT_SHIFT.start, end: validShiftTime(emp.shiftEnd) ? emp.shiftEnd : DEFAULT_SHIFT.end, custom: false }
}

export type Timing = { lateMins: number; earlyArrivalMins: number; earlyLeaveMins: number; overtimeMins: number; hasIn: boolean; hasOut: boolean }

/**
 * A day's check-in / check-out against its shift, to the minute (overnight shifts handled). graceMins: a check-in at
 * most this late is On time (the branch's attendance policy); later than that, the whole delay counts.
 */
export function timing(rec: DayRecord, shift: { start: string; end: string }, graceMins = 0): Timing {
  const r: Timing = { lateMins: 0, earlyArrivalMins: 0, earlyLeaveMins: 0, overtimeMins: 0, hasIn: false, hasOut: false }
  const s = toMinutes(shift.start)
  let e = toMinutes(shift.end)
  if (s === null || e === null) return r
  if (e <= s) e += 1440
  const i = toMinutes(rec?.checkIn)
  if (i !== null) { r.hasIn = true; if (i > s) r.lateMins = i - s > graceMins ? i - s : 0; else r.earlyArrivalMins = s - i }
  let o = toMinutes(rec?.checkOut)
  if (o !== null) {
    r.hasOut = true
    if (o < s && e > 1440) o += 1440
    if (o < e) r.earlyLeaveMins = e - o
    else r.overtimeMins = o - e
  }
  return r
}

export const inRemark = (t: Timing) => (!t.hasIn ? '' : t.lateMins > 0 ? `${duration(t.lateMins)} late` : 'On time')
export const outRemark = (t: Timing) => (!t.hasOut ? '' : t.earlyLeaveMins > 0 ? `Left ${duration(t.earlyLeaveMins)} early` : t.overtimeMins > 0 ? `${duration(t.overtimeMins)} overtime` : 'Full shift')

export function workedMins(rec: DayRecord): number {
  const i = toMinutes(rec?.checkIn), o = toMinutes(rec?.checkOut)
  if (i === null || o === null) return 0
  return o >= i ? o - i : o + 1440 - i
}

export type DayType = 'Full Day' | 'Half Day' | 'Short Day' | 'Present' | 'No Check-Out' | 'Absent' | 'Not In Yet' | 'Weekly Off' | 'Holiday' | 'Paid Leave' | 'Unpaid Leave' | 'Half-Day Leave' | 'Marked Present' | 'Location Not Confirmed' | ''
export type Tone = 'done' | 'info' | 'late' | 'error' | 'off' | 'leave' | ''
export type DayInfo = { type: DayType; tone: Tone; timing: Timing; deductionMins: number; workedMins: number; holiday?: string }

/** Monday 0 … Sunday 6 would be ISO; here 0 = Sunday … 6 = Saturday, as in JavaScript and hr_settings.weekly_off. */
export const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()

/**
 * What a day was for one employee. Order of precedence: a check-in (worked) > marked present > leave > holiday >
 * weekly off > absent. A day before they joined, or in the future, is blank. Deduction = late + early leave minutes
 * on a worked day; an absent working day deducts the whole shift (shown separately, not as minutes late).
 */
export function dayInfo(p: {
  day: string; today: string; rec: DayRecord; shift: { start: string; end: string }
  weeklyOff: readonly number[]; holiday?: string | null; leave?: LeaveOnDay; joined?: string | null
  /** the last day of work (exit date): later days are blank */
  exited?: string | null
  /** the branch's grace minutes for a late check-in */
  graceMins?: number
}): DayInfo {
  const t = timing(p.rec, p.shift, p.graceMins ?? 0)
  const worked = workedMins(p.rec)
  const base = { timing: t, deductionMins: 0, workedMins: worked }
  if ((p.joined && p.day < p.joined) || (p.exited && p.day > p.exited)) return { ...base, type: '', tone: '' }
  if (p.rec?.checkIn) {
    const deduction = t.lateMins + t.earlyLeaveMins
    if (!p.rec.checkOut) return p.day < p.today ? { ...base, deductionMins: t.lateMins, type: 'No Check-Out', tone: 'late' } : { ...base, deductionMins: t.lateMins, type: 'Present', tone: 'info' }
    const len = shiftLength(p.shift)
    if (worked >= len - FULL_DAY_TOLERANCE_MINS) return { ...base, deductionMins: deduction, type: 'Full Day', tone: 'done' }
    if (worked >= len / 2) return { ...base, deductionMins: deduction, type: 'Half Day', tone: 'late' }
    return { ...base, deductionMins: deduction, type: 'Short Day', tone: 'error' }
  }
  if (p.rec?.markedPresent) return { ...base, type: 'Marked Present', tone: 'done' }
  if (p.rec?.unconfirmed && !p.leave) return { ...base, type: 'Location Not Confirmed', tone: 'error' }
  if (p.leave) return { ...base, type: p.leave.halfDay ? 'Half-Day Leave' : p.leave.kind === 'paid' ? 'Paid Leave' : 'Unpaid Leave', tone: 'leave' }
  if (p.holiday) return { ...base, type: 'Holiday', tone: 'off', holiday: p.holiday }
  if (p.weeklyOff.includes(weekday(p.day))) return { ...base, type: 'Weekly Off', tone: 'off' }
  if (p.day > p.today) return { ...base, type: '', tone: '' }
  if (p.day === p.today) return { ...base, type: 'Not In Yet', tone: '' }
  return { ...base, type: 'Absent', tone: 'error' }
}

/** Every date from..to (inclusive), at most `max`. */
export function daysBetween(from: string, to: string, max = 400): string[] {
  const out: string[] = []
  const d = new Date(`${from}T00:00:00Z`), end = new Date(`${to}T00:00:00Z`)
  while (d <= end && out.length < max) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1) }
  return out
}

/** Working days a leave covers: weekly off days and holidays are not counted; a half day is 0.5. */
export function leaveDays(from: string, to: string, halfDay: boolean, weeklyOff: readonly number[], holidays: ReadonlySet<string>): number {
  if (halfDay) return 0.5
  return daysBetween(from, to, 400).filter((d) => !weeklyOff.includes(weekday(d)) && !holidays.has(d)).length
}

/** The Monday of the week a date falls in (weekly reports). */
export function weekStartOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

/** A card number as typed or read: upper-case hex only (spaces, colons and dashes dropped). */
export const normalizeCard = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-F0-9]/g, '')
