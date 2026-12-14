// The course length a certificate prints, chosen when it is issued (migration 0187). A course's stated length assumes
// the usual class time, 2 hours a day on 6 days a week. A student who sat 4 hours a day finished a 4 month course in
// 2 months: the issuer picks which the certificate says, "4 months" (the course) or "2 months" (by their class hours).
// The course period printed runs from the joining date to that length on (1 month from 10 Jan: 10 Feb).
import { sql } from 'drizzle-orm'
import { durationLabel } from '@/lib/course-duration'
import type { Tx } from '@/lib/db/withTenant'
import { BASE_MINUTES_PER_WEEK, classPace, endAfter, lengthAtPace, type CourseLength } from '@/modules/registrations/course-days'

export type CertDurationKey = 'course' | 'class'
export type CertDurationChoice = {
  key: CertDurationKey
  /** what the certificate prints: "4 months" */
  label: string
  /** the course period's last day: the joining date plus that length ('' = the issue date, as before) */
  endsOn: string
  /** why: "the course's length" / "4 hours a day, 6 days a week" */
  note: string
}
export type CertDurationChoices = { joined: string; choices: CertDurationChoice[] }

const hoursText = (m: number) => `${Number.isInteger(m / 60) ? m / 60 : (m / 60).toFixed(1)} hour${m === 60 ? '' : 's'}`

/** The lengths the certificate of this registration can print: the course's, and (when the student's class time is not
 * the usual 2 hours, 6 days) the one at their class hours. */
export async function certificateDurationChoices(tx: Tx, registrationId: string): Promise<CertDurationChoices> {
  const [r] = (await tx.execute<{ joined: string; min: number | null; days: number | null; value: number | null; unit: string | null; weeks: number | null }>(sql`
    select coalesce(r.joining_date, r.enrollment_date)::text as joined, r.class_minutes_per_day as min, r.class_days_per_week as days,
      c.duration_value as value, c.duration_unit as unit, coalesce(c.duration_weeks, (r.custom_course->>'durationWeeks')::int) as weeks
    from registrations r left join courses c on c.id = r.course_id where r.id = ${registrationId}::uuid`)).rows
  if (!r) throw new Error('Registration not found')
  // the course's length: as head office set it, else its weeks
  const len: CourseLength | null = r.value && r.unit ? { value: r.value, unit: r.unit } : r.weeks ? { value: r.weeks, unit: 'weeks' } : null
  const choices: CertDurationChoice[] = []
  const label = len ? durationLabel(len.value, len.unit) : null
  if (!len || !label) return { joined: r.joined, choices }
  choices.push({ key: 'course', label, endsOn: endAfter(r.joined, len), note: "the course's length" })
  const pace = classPace(r.min, r.days)
  const atPace = pace !== 1 ? lengthAtPace(len, pace) : null
  const paceLabel = atPace ? durationLabel(atPace.value, atPace.unit) : null
  if (atPace && paceLabel && paceLabel !== label)
    choices.push({ key: 'class', label: paceLabel, endsOn: endAfter(r.joined, atPace),
      note: `by class hours: ${hoursText(r.min!)} a day, ${r.days} day${r.days === 1 ? '' : 's'} a week (the course assumes ${hoursText(BASE_MINUTES_PER_WEEK / 6)} a day, 6 days)` })
  return { joined: r.joined, choices }
}
