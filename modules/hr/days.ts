// HR day maths, shared by the server and the browser (no imports from the database). Ported from the old attendance
// system's shifts.js, plus what it lacked: weekly off days, holidays and leaves are never "Absent", and a day an admin
// marked Present counts as present. Times are India time text: "HH:MM" shifts, "HH:MM:SS" check-in / out.

/** breakStart / breakEnd: free time inside the shift (0180), e.g. 16:00-18:00 in 09:00-20:00 (works 9-4 and 6-8) */
/** custom: a special-day shift; season: the name of the season timing that set this day's shift (0191) */
export type Shift = { start: string; end: string; custom: boolean; breakStart?: string | null; breakEnd?: string | null; season?: string | null }
/** a shift's times as the maths needs them (the free time optional) */
export type ShiftTimes = { start: string; end: string; breakStart?: string | null; breakEnd?: string | null }
export type DayRecord = { checkIn: string | null; checkOut: string | null; markedPresent?: boolean
  /** a shift with free time (0180): checked out for it, and checked in again after it */
  breakOut?: string | null; breakIn?: string | null
  /** a card check-in never confirmed from the phone in time (it no longer counts) */
  unconfirmed?: boolean } | null

/**
 * A day's record as it counts: a card check-in (or check-out) that waited for the phone's confirmation and was not
 * confirmed in time is dropped (the day then shows "Location Not Confirmed" for HR to decide).
 */
export function countedRecord(r: { checkIn: string | null; checkOut: string | null; markedPresent?: boolean | null; breakOut?: string | null; breakIn?: string | null
  inConfirmBy?: Date | null; inConfirmedAt?: Date | null; outConfirmBy?: Date | null; outConfirmedAt?: Date | null } | null | undefined, now: Date = new Date()): DayRecord {
  if (!r) return null
  const gone = (by?: Date | null, ok?: Date | null) => !!by && !ok && by < now
  const inGone = !!r.checkIn && gone(r.inConfirmBy, r.inConfirmedAt)
  return { checkIn: inGone ? null : r.checkIn, checkOut: inGone || gone(r.outConfirmBy, r.outConfirmedAt) ? null : r.checkOut, markedPresent: !!r.markedPresent, unconfirmed: inGone,
    breakOut: inGone ? null : r.breakOut ?? null, breakIn: inGone ? null : r.breakIn ?? null }
}
export type LeaveOnDay = { kind: 'paid' | 'unpaid'; halfDay: boolean; /** the leave type's name (Casual Leave…) */ typeName?: string
  /** a special leave of some hours (0144): not a day off; it excuses that much of a late check-in or early leaving */
  hours?: number | null } | null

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

/** "9:00 AM - 8:00 PM", or with free time "9:00 AM - 4:00 PM, 6:00 PM - 8:00 PM" */
export const formatShift = (s: ShiftTimes) => (hasBreak(s) ? `${ampm(s.start)} - ${ampm(s.breakStart)}, ${ampm(s.breakEnd)} - ${ampm(s.end)}` : `${ampm(s.start)} - ${ampm(s.end)}`)

export function duration(mins: number): string {
  const h = Math.floor(mins / 60), m = mins % 60
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m} min`
}

/** The working minutes of a shift: start to end, less its free time. */
export function shiftLength(s: ShiftTimes): number {
  const a = toMinutes(s.start), b0 = toMinutes(s.end)
  if (a === null || b0 === null) return 0
  const b = breakSpan(s)
  return (b0 <= a ? b0 + 1440 : b0) - a - (b ? b.e - b.s : 0)
}

/**
 * The shift's free time as minutes on the shift's own clock (a time before the start counts as the next day), or null
 * when it has none or it does not lie inside the shift.
 */
export function breakSpan(s: ShiftTimes): { s: number; e: number } | null {
  const a = toMinutes(s.start), z0 = toMinutes(s.end), bs0 = toMinutes(s.breakStart), be0 = toMinutes(s.breakEnd)
  if (a === null || z0 === null || bs0 === null || be0 === null) return null
  const on = (m: number) => (m < a ? m + 1440 : m)
  const z = z0 <= a ? z0 + 1440 : z0, bs = on(bs0), be = on(be0)
  return a < bs && bs < be && be < z ? { s: bs, e: be } : null
}
export const hasBreak = (s: ShiftTimes) => breakSpan(s) !== null

/** Free time that lies inside a shift: null when none, else the error to show. */
export function breakError(start: string, end: string, bs: string | null | undefined, be: string | null | undefined): string | null {
  if (!bs && !be) return null
  if (!validShiftTime(bs) || !validShiftTime(be)) return 'Free time: pick both the start and the end'
  return hasBreak({ start, end, breakStart: bs, breakEnd: be }) ? null : 'Free time must start after the shift starts and end before the shift ends'
}

/** The shift on a day: that day's special shift (with its own free time, if any), else the employee's own. */
export function shiftFor(emp: { shiftStart: string; shiftEnd: string; breakStart?: string | null; breakEnd?: string | null }, special?: { shiftStart: string; shiftEnd: string; breakStart?: string | null; breakEnd?: string | null; season?: string | null } | null): Shift {
  const withBreak = (x: Shift, bs?: string | null, be?: string | null): Shift => (hasBreak({ ...x, breakStart: bs, breakEnd: be }) ? { ...x, breakStart: bs, breakEnd: be } : x)
  // a season's timing (0191) comes in the same way as a special day, marked with the season's name
  if (special && validShiftTime(special.shiftStart) && validShiftTime(special.shiftEnd)) return withBreak(special.season ? { start: special.shiftStart, end: special.shiftEnd, custom: false, season: special.season } : { start: special.shiftStart, end: special.shiftEnd, custom: true }, special.breakStart, special.breakEnd)
  return withBreak({ start: validShiftTime(emp.shiftStart) ? emp.shiftStart : DEFAULT_SHIFT.start, end: validShiftTime(emp.shiftEnd) ? emp.shiftEnd : DEFAULT_SHIFT.end, custom: false }, emp.breakStart, emp.breakEnd)
}

/** Minutes between two moments on the shift's clock, less any free time between them. */
function workBetween(a: number, b: number, br: { s: number; e: number } | null): number {
  if (b <= a) return 0
  return b - a - (br ? Math.max(0, Math.min(b, br.e) - Math.max(a, br.s)) : 0)
}

/** breakEarlyMins / breakLateMins: a shift with free time - checked out for it before it began / back after it ended */
export type Timing = { lateMins: number; earlyArrivalMins: number; earlyLeaveMins: number; overtimeMins: number; hasIn: boolean; hasOut: boolean; breakEarlyMins?: number; breakLateMins?: number }

/**
 * A day's check-in / check-out against its shift, to the minute (overnight shifts handled). graceMins: a check-in at
 * most this late is On time (the branch's attendance policy); later than that, the whole delay counts.
 */
export function timing(rec: DayRecord, shift: ShiftTimes, graceMins = 0): Timing {
  const r: Timing = { lateMins: 0, earlyArrivalMins: 0, earlyLeaveMins: 0, overtimeMins: 0, hasIn: false, hasOut: false, breakEarlyMins: 0, breakLateMins: 0 }
  const s = toMinutes(shift.start)
  let e = toMinutes(shift.end)
  if (s === null || e === null) return r
  if (e <= s) e += 1440
  const br = breakSpan(shift)
  // a time on the shift's clock: past midnight on an overnight shift counts as the next day
  const clock = (t: string | null | undefined) => { const m = toMinutes(t); return m === null ? null : m < s && e > 1440 ? m + 1440 : m }
  const i = toMinutes(rec?.checkIn)
  // late: the working minutes missed (a check-in in the free time misses only the first part)
  if (i !== null) { r.hasIn = true; if (i > s) r.lateMins = i - s > graceMins ? workBetween(s, i, br) : 0; else r.earlyArrivalMins = s - i }
  const o = clock(rec?.checkOut)
  if (o !== null) {
    r.hasOut = true
    if (o < e) r.earlyLeaveMins = workBetween(o, e, br)
    else r.overtimeMins = o - e
  }
  if (br && i !== null) {
    const bo = clock(rec?.breakOut), bi = clock(rec?.breakIn)
    if (bo !== null && bo < br.s) r.breakEarlyMins = workBetween(Math.max(bo, i), br.s, null)
    if (bi !== null && bi > br.e && bi - br.e > graceMins) r.breakLateMins = Math.max(0, Math.min(bi, o ?? bi) - br.e)
  }
  return r
}

/** "Free time: left 20 min early · back 15 min late", or '' */
export const breakRemark = (t: Timing) => [t.breakEarlyMins ? `left ${duration(t.breakEarlyMins)} early` : '', t.breakLateMins ? `back ${duration(t.breakLateMins)} late` : ''].filter(Boolean).join(' · ')

export const inRemark = (t: Timing) => (!t.hasIn ? '' : t.lateMins > 0 ? `${duration(t.lateMins)} late` : t.earlyArrivalMins > 0 ? `${duration(t.earlyArrivalMins)} early` : 'On time')
export const outRemark = (t: Timing) => (!t.hasOut ? '' : t.earlyLeaveMins > 0 ? `Left ${duration(t.earlyLeaveMins)} early` : t.overtimeMins > 0 ? `${duration(t.overtimeMins)} overtime` : 'Full shift')

/**
 * Minutes worked: check-in to check-out, less the free time taken (checked out for it to checked in again). With a
 * shift's free time and no taps for it, the free time is not counted as worked either.
 */
export function workedMins(rec: DayRecord, shift?: ShiftTimes | null): number {
  const i0 = toMinutes(rec?.checkIn), o0 = toMinutes(rec?.checkOut)
  if (i0 === null || o0 === null) return 0
  const s = toMinutes(shift?.start), e = toMinutes(shift?.end)
  // the shift's clock: on an overnight shift a time before its start is the next day
  const night = s !== null && e !== null && e <= s
  const clock = (m: number) => (night && m < s! ? m + 1440 : m)
  const i = clock(i0)
  let o = clock(o0)
  if (o < i) o += 1440
  const br = shift ? breakSpan(shift) : null
  const at = (t: string | null | undefined) => { const m = toMinutes(t); return m === null ? null : clock(m) }
  let bo = at(rec?.breakOut)
  const bi = at(rec?.breakIn)
  if (bi !== null && bo === null && br) bo = Math.max(i, br.s) // came back without checking out for it: out from its start
  if (bo !== null && bi !== null && bi >= bo) return Math.max(0, o - i - Math.max(0, Math.min(bi, o) - Math.max(bo, i)))
  return workBetween(i, o, br)
}

export type DayType = 'Full Day' | 'Half Day' | 'Short Day' | 'Present' | 'On Free Time' | 'No Check-Out' | 'Absent' | 'Not In Yet' | 'Weekly Off' | 'Holiday' | 'Paid Leave' | 'Unpaid Leave' | 'Half-Day Leave' | 'Marked Present' | 'Location Not Confirmed' | ''
export type Tone = 'done' | 'info' | 'late' | 'error' | 'off' | 'leave' | ''
/** awayMins: time out on short leave (off the hours worked); overstayMins: of it, past the short leave's hours (deducted) */
export type DayInfo = { type: DayType; tone: Tone; timing: Timing; deductionMins: number; workedMins: number; holiday?: string; awayMins: number; overstayMins: number }

/** A short leave on a day: out and back (HH:MM, India time; back null = not back yet) and its hours. */
export type ShortOnDay = { out: string; back: string | null; hours: number }

/**
 * The time away on a day's short leaves: from going out to coming back (not back: to the check-out, if any). Over its
 * hours = overstay. usedMins: the part of the short leave hours spent away (the rest still excuses late / early).
 */
export function shortAway(list: readonly ShortOnDay[] | null | undefined, checkOut: string | null | undefined): { awayMins: number; overstayMins: number; usedMins: number } {
  const r = { awayMins: 0, overstayMins: 0, usedMins: 0 }
  const co = toMinutes(checkOut)
  for (const s of list ?? []) {
    const o = toMinutes(s.out)
    let b = toMinutes(s.back)
    if (b === null || (co !== null && b > co && co >= (o ?? 0))) b = co
    if (o === null || b === null || b < o) continue
    const m = b - o, h = Math.round(s.hours * 60)
    r.awayMins += m; r.overstayMins += Math.max(0, m - h); r.usedMins += Math.min(m, h)
  }
  return r
}

/** Monday 0 … Sunday 6 would be ISO; here 0 = Sunday … 6 = Saturday, as in JavaScript and hr_settings.weekly_off. */
export const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()

/**
 * What a day was for one employee. Order of precedence: a check-in (worked) > marked present > leave > holiday >
 * weekly off > absent. A day before they joined, or in the future, is blank. Deduction = late + early leave minutes
 * on a worked day; an absent working day deducts the whole shift (shown separately, not as minutes late).
 */
export function dayInfo(p: {
  day: string; today: string; rec: DayRecord; shift: ShiftTimes
  weeklyOff: readonly number[]; holiday?: string | null; leave?: LeaveOnDay; joined?: string | null
  /** the last day of work (exit date): later days are blank */
  exited?: string | null
  /** the branch's grace minutes for a late check-in */
  graceMins?: number
  /** short leaves that day (0152, 0158): the time away comes off the hours worked; past their hours is deducted */
  shortLeaves?: readonly ShortOnDay[] | null
}): DayInfo {
  // out for the free time and never back: on a day gone by, the day ended there (checked out then)
  const onBreak = !!p.rec?.checkIn && !!p.rec.breakOut && !p.rec.breakIn && !p.rec.checkOut
  if (onBreak && p.day < p.today) p = { ...p, rec: { ...p.rec!, checkOut: p.rec!.breakOut!, breakOut: null } }
  const t = timing(p.rec, p.shift, p.graceMins ?? 0)
  const sl = p.rec?.checkIn ? shortAway(p.shortLeaves, p.rec.checkOut) : { awayMins: 0, overstayMins: 0, usedMins: 0 }
  // a special leave of some hours (and short leave): the day is a working day as usual, with that much of the shift
  // excused; what of it was not spent away on short leave excuses being late / leaving early
  const excuse = p.leave?.hours ? Math.round(p.leave.hours * 60) : 0
  const leave = excuse ? null : p.leave
  const forTiming = Math.max(0, excuse - sl.usedMins)
  if (forTiming) {
    let left = forTiming
    const take = (k: 'lateMins' | 'breakLateMins' | 'breakEarlyMins' | 'earlyLeaveMins') => { const x = Math.min(t[k] ?? 0, left); t[k] = (t[k] ?? 0) - x; left -= x }
    take('lateMins'); take('breakLateMins'); take('breakEarlyMins'); take('earlyLeaveMins')
  }
  const brk = (t.breakEarlyMins ?? 0) + (t.breakLateMins ?? 0)
  const worked = Math.max(0, workedMins(p.rec, p.shift) - (p.rec?.checkOut ? sl.awayMins : 0))
  const base = { timing: t, deductionMins: 0, workedMins: worked, awayMins: sl.awayMins, overstayMins: sl.overstayMins }
  if ((p.joined && p.day < p.joined) || (p.exited && p.day > p.exited)) return { ...base, type: '', tone: '' }
  if (p.rec?.checkIn) {
    // late + left early + back late from short leave
    const deduction = t.lateMins + t.earlyLeaveMins + brk + sl.overstayMins
    if (onBreak && p.day >= p.today) return { ...base, deductionMins: t.lateMins + brk + sl.overstayMins, type: 'On Free Time', tone: 'info' }
    if (!p.rec.checkOut) return p.day < p.today ? { ...base, deductionMins: t.lateMins + brk + sl.overstayMins, type: 'No Check-Out', tone: 'late' } : { ...base, deductionMins: t.lateMins + brk + sl.overstayMins, type: 'Present', tone: 'info' }
    const len = shiftLength(p.shift) - excuse
    if (worked >= len - FULL_DAY_TOLERANCE_MINS) return { ...base, deductionMins: deduction, type: 'Full Day', tone: 'done' }
    if (worked >= len / 2) return { ...base, deductionMins: deduction, type: 'Half Day', tone: 'late' }
    return { ...base, deductionMins: deduction, type: 'Short Day', tone: 'error' }
  }
  if (p.rec?.markedPresent) return { ...base, type: 'Marked Present', tone: 'done' }
  if (p.rec?.unconfirmed && !leave) return { ...base, type: 'Location Not Confirmed', tone: 'error' }
  if (leave) return { ...base, type: leave.halfDay ? 'Half-Day Leave' : leave.kind === 'paid' ? 'Paid Leave' : 'Unpaid Leave', tone: 'leave' }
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

// ---- the leave year: April to March (0144) -------------------------------------------------------------------------
/** The leave year a day falls in, by the year it starts: 2026 = 1 April 2026 to 31 March 2027. */
export const leaveYearOf = (day: string) => { const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7)); return m >= 4 ? y : y - 1 }
/** First and last day of a leave year. */
export const leaveYearRange = (y: number) => ({ from: `${y}-04-01`, to: `${y + 1}-03-31` })
/** "2026-27" */
export const leaveYearLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`
/** Months of a leave year counted up to a day's month, from April or (joined later) the joining month: 1 … 12. */
export function monthsEarned(y: number, upTo: string, joined?: string | null): number {
  const idx = (d: string) => (Number(d.slice(0, 4)) - y) * 12 + Number(d.slice(5, 7)) - 4 // April of y = 0
  const end = Math.min(11, idx(upTo))
  const start = joined && joined > `${y}-04-01` ? Math.max(0, idx(joined)) : 0
  return end < start ? 0 : end - start + 1
}

/**
 * A week's report (Monday..Sunday) is due on the 8th day, the next Monday, by 12:00 noon India time. Missing after
 * that: overdue, counted in days (the first day overdue = 1); sent after it: late by so many days.
 */
export function reportDue(week: string): Date {
  const d = new Date(`${week}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 7)
  return new Date(`${d.toISOString().slice(0, 10)}T12:00:00+05:30`)
}
export function reportLateness(week: string, submittedAt: Date | string | null, now: Date = new Date()): { dueAt: string; overdueDays: number; lateDays: number } {
  const due = reportDue(week)
  // days counted by the calendar (India time): the due day after noon = 1, the next day = 2, ...
  const dayOf = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10)
  const count = (at: Date) => (at > due ? Math.round((Date.parse(dayOf(at)) - Date.parse(dayOf(due))) / 86_400_000) + 1 : 0)
  if (submittedAt) return { dueAt: due.toISOString(), overdueDays: 0, lateDays: count(new Date(submittedAt)) }
  return { dueAt: due.toISOString(), overdueDays: count(now), lateDays: 0 }
}

/** A season timing (0191): every year from fromMd to toMd ("MM-DD", both days in; may run over the new year). */
export type SeasonTimes = { name: string; branchId: string | null; fromMd: string; toMd: string; shiftStart: string; shiftEnd: string; breakStart: string | null; breakEnd: string | null }
export const MD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
/** Is the day (YYYY-MM-DD) inside the season? */
export const inSeason = (day: string, s: Pick<SeasonTimes, 'fromMd' | 'toMd'>) => {
  const md = day.slice(5, 10)
  return s.fromMd <= s.toMd ? md >= s.fromMd && md <= s.toMd : md >= s.fromMd || md <= s.toMd
}
/** The season on a day for a branch: the branch's own wins over an every-branch one. */
export function seasonOn<T extends Pick<SeasonTimes, 'branchId' | 'fromMd' | 'toMd'>>(seasons: T[], branchId: string, day: string): T | null {
  return seasons.find((s) => s.branchId === branchId && inSeason(day, s)) ?? seasons.find((s) => s.branchId === null && inSeason(day, s)) ?? null
}
/** Do two seasons share a day? (checked on a leap year, so 29 Feb counts) */
export function seasonsOverlap(a: Pick<SeasonTimes, 'fromMd' | 'toMd'>, b: Pick<SeasonTimes, 'fromMd' | 'toMd'>): boolean {
  return daysBetween('2028-01-01', '2028-12-31').some((d) => inSeason(d, a) && inSeason(d, b))
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "04-01" -> "1 Apr" */
export const mdText = (md: string) => (MD.test(md) ? `${Number(md.slice(3))} ${MONTHS[Number(md.slice(0, 2)) - 1]}` : md)
