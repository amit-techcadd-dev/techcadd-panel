// A student's attendance over the whole course, the same everywhere it is shown (My Classes / Class Management,
// Students -> Batches, the attendance calendar, the student portal, the student profile):
//   from   the joining date (else the registration date)
//   to     the course's end date, or today while the course is still running
//   class days  every day in that time on which a batch of theirs meets (its weekdays, not before the batch started),
//               any day a class of their batch was held, and any day they were marked: each day once
//   present     days marked present; a class day not marked counts as not present
// plus what was carried from a branch they were transferred from (prior_sessions / prior_present).
// The counting is the database function app_course_attendance (migration 0130r); the registrations passed to it are
// first read under the caller's own rules, so nobody gets the numbers of a student they cannot see.
import { sql } from 'drizzle-orm'
import type { Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'

export type CourseAttendance = { classDays: number; presentDays: number; markedDays: number; pct: number; from: string; to: string }

export async function courseAttendance(tx: Tx, ids: string[], today = todayIST()): Promise<Map<string, CourseAttendance>> {
  const out = new Map<string, CourseAttendance>()
  const list = [...new Set(ids)].filter((x) => /^[0-9a-f-]{36}$/i.test(x))
  if (!list.length) return out
  const rows = (await tx.execute<{ registration_id: string; start_on: string; stop_on: string; class_days: number; present_days: number; marked_days: number; prior_sessions: number; prior_present: number }>(sql`
    select registration_id, start_on::text, stop_on::text, class_days, present_days, marked_days, prior_sessions, prior_present
    from app_course_attendance(array(select id from registrations where id = any(${`{${list.join(',')}}`}::uuid[])), ${today}::date)`)).rows
  for (const r of rows) {
    const classDays = Number(r.class_days) + Number(r.prior_sessions ?? 0)
    const presentDays = Math.min(classDays, Number(r.present_days) + Number(r.prior_present ?? 0))
    const markedDays = Math.min(classDays, Number(r.marked_days) + Number(r.prior_sessions ?? 0))
    out.set(r.registration_id, { classDays, presentDays, markedDays, pct: classDays ? Math.round((100 * presentDays) / classDays) : 0, from: r.start_on, to: r.stop_on })
  }
  return out
}
