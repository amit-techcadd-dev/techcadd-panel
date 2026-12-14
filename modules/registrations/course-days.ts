// A registration's expected finish date: the joining date plus the course's length, never on a Saturday or Sunday.
// Pure (no database), so the registration forms and the server work it out the same way.

const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

/** Calendar days the course runs: its hours at the daily class time, on the class days of the week. 0 when unknown. */
export function courseRunDays(courseHours: number | null | undefined, minutesPerDay: number | null | undefined, daysPerWeek: number | null | undefined): number {
  if (!courseHours || !minutesPerDay || !daysPerWeek) return 0
  const classDays = Math.ceil(courseHours * 60 / minutesPerDay)
  return Math.ceil(classDays / daysPerWeek * 7)
}

/** A finish date on a Saturday or Sunday moves to the Monday after. */
export function weekdayOrMonday(iso: string): string {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay()
  return dow === 6 ? addDays(iso, 2) : dow === 0 ? addDays(iso, 1) : iso
}

/** Joining date + run days, moved off the weekend. '' without a joining date or a course length. */
export function finishDate(joiningDate: string | null | undefined, runDays: number): string {
  return joiningDate && runDays > 0 ? weekdayOrMonday(addDays(joiningDate, runDays)) : ''
}

/** A registration's course length in calendar days: from its hours, else from its old dates. 0 when unknown. */
export function registrationRunDays(r: { courseHours: number | null; classMinutesPerDay: number | null; classDaysPerWeek: number | null; joiningDate: string | null; expectedEndDate: string | null }): number {
  const fromCourse = courseRunDays(r.courseHours, r.classMinutesPerDay, r.classDaysPerWeek)
  if (fromCourse) return fromCourse
  return r.joiningDate && r.expectedEndDate ? Math.max(0, Math.round((Date.parse(r.expectedEndDate) - Date.parse(r.joiningDate)) / 86400000)) : 0
}

// ---- a course whose length head office set in months (weeks, days) ----
// Its stated length is at the usual class time, 2 hours a day on 6 days a week (12 hours a week). A student who sits
// longer each day finishes sooner: a 4 month course at 4 hours a day takes 2 months. A month course ends on the same
// day of the month: joined 10 January, a 1 month course ends 10 February (never moved off the weekend).

/** The usual class time a course's stated length assumes, in minutes a week (2 hours a day, 6 days). */
export const BASE_MINUTES_PER_WEEK = 12 * 60

export type CourseLength = { value: number | null | undefined; unit: string | null | undefined }

/** How many times the usual class time the student sits: 4 h a day on 6 days = 2. Unknown = 1. */
export function classPace(minutesPerDay: number | null | undefined, daysPerWeek: number | null | undefined): number {
  return minutesPerDay && daysPerWeek ? (minutesPerDay * daysPerWeek) / BASE_MINUTES_PER_WEEK : 1
}

/** A calendar length (months, weeks, days); null for hours or nothing. */
const calendar = (len: CourseLength | null | undefined): { value: number; unit: 'months' | 'weeks' | 'days' } | null =>
  len?.value && (len.unit === 'months' || len.unit === 'weeks' || len.unit === 'days') ? { value: len.value, unit: len.unit } : null

/** The course's length at this pace: 4 months at pace 2 = 2 months; 3 months at pace 2 = 45 days. null for hours. */
export function lengthAtPace(len: CourseLength | null | undefined, pace: number): { value: number; unit: 'months' | 'weeks' | 'days' } | null {
  const c = calendar(len)
  if (!c) return null
  const v = c.value / (pace > 0 ? pace : 1)
  if (Math.abs(v - Math.round(v)) < 0.01 && Math.round(v) >= 1) return { value: Math.round(v), unit: c.unit }
  const perUnit = c.unit === 'months' ? 30 : c.unit === 'weeks' ? 7 : 1
  return { value: Math.max(1, Math.round(v * perUnit)), unit: 'days' }
}

/** The date a number of calendar months on: 31 January + 1 month = 28 (29) February. */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1 + n, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(d, last))
  return first.toISOString().slice(0, 10)
}

/** The last day of a calendar length from start: 1 month from 10 Jan = 10 Feb; 45 days = 24 Feb. '' without either. */
export function endAfter(start: string | null | undefined, len: CourseLength | null | undefined): string {
  const c = calendar(len)
  if (!start || !c) return ''
  return c.unit === 'months' ? addMonths(start, c.value) : addDays(start, c.unit === 'weeks' ? c.value * 7 : c.value)
}

/**
 * A registration's finish date. A course set in months: the joining date plus its months at the student's class time
 * (1 month: the same day next month; 4 months at 4 hours a day: 2 months). Any other: its hours at the class time, off
 * the weekend (finishDate). '' when it cannot be worked out.
 */
export function courseEndDate(start: string | null | undefined, len: CourseLength | null | undefined, courseHours: number | null | undefined, minutesPerDay: number | null | undefined, daysPerWeek: number | null | undefined): string {
  if (len?.value && len.unit === 'months') return endAfter(start, lengthAtPace(len, classPace(minutesPerDay, daysPerWeek)))
  return finishDate(start, courseRunDays(courseHours, minutesPerDay, daysPerWeek))
}
