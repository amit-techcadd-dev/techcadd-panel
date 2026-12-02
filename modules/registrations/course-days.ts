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
