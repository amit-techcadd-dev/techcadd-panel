// Class ratings: a student rates the day's class (1 to 5 stars) from the portal home; under 4 stars a remark is needed.
// One rating a day per course (changed freely that day). Only "See class ratings" (classrating:read: the branch manager
// and head office by default) sees them: never the trainer who taught the class. The database keeps a student to their
// own ratings and staff to their branch (head office: every branch).
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { assertCan } from '@/lib/auth/permissions'
import { todayIST } from '@/lib/ist'
import type { Actor, Tx } from '@/lib/db/withTenant'

export const ratingInput = z.object({
  registrationId: z.string().uuid(),
  stars: z.number().int().min(1, 'Choose 1 to 5 stars').max(5, 'Choose 1 to 5 stars'),
  remark: z.string().trim().max(1000).optional().nullable(),
}).refine((r) => r.stars >= 4 || (r.remark ?? '').length >= 3, { message: 'Under 4 stars, please tell us what went wrong (a remark is needed)', path: ['remark'] })
export type RatingInput = z.input<typeof ratingInput>

export type MyRating = { registrationId: string; stars: number; remark: string | null }

/** The student rates today's class of one of their courses (again the same day: the rating is changed). */
export async function rateMyClass(tx: Tx, actor: Actor, raw: RatingInput) {
  if (actor.role !== 'student' || !actor.personId) throw new Error('Forbidden: student portal')
  const v = ratingInput.parse(raw)
  const [reg] = (await tx.execute<{ id: string; branch_id: string; person_id: string }>(sql`select id, branch_id, person_id from registrations where id = ${v.registrationId}`)).rows
  if (!reg || reg.person_id !== actor.personId) throw new Error('Registration not found')
  await tx.execute(sql`
    insert into class_ratings (branch_id, registration_id, person_id, day, stars, remark)
    values (${reg.branch_id}, ${reg.id}, ${reg.person_id}, ${todayIST()}::date, ${v.stars}, ${v.remark || null})
    on conflict (registration_id, day) do update set stars = excluded.stars, remark = excluded.remark, updated_at = now()`)
}

/** Today's ratings the student already gave (one per course). */
export async function myTodayRatings(tx: Tx, actor: Actor): Promise<MyRating[]> {
  if (actor.role !== 'student') return []
  const rows = (await tx.execute<{ registration_id: string; stars: number; remark: string | null }>(sql`
    select registration_id, stars, remark from class_ratings where day = ${todayIST()}::date`)).rows
  return rows.map((r) => ({ registrationId: r.registration_id, stars: r.stars, remark: r.remark }))
}

export type RatingRow = {
  id: string; day: string; stars: number; remark: string | null; student: string; phone: string | null; regNo: string | null
  course: string | null; batch: string | null; trainer: string | null; branch: string; at: string
}
export type RatingSummary = { count: number; avg: number | null; low: number; todayCount: number; todayAvg: number | null }

/** Ratings of the last `days` days, newest first; `low` = under 4 stars only. Branch staff: their branch; head office: all, or the working branch. */
export async function listClassRatings(tx: Tx, actor: Actor, opts: { days?: number; low?: boolean; branchId?: string | null } = {}) {
  assertCan(actor, 'read', 'classrating')
  const days = [1, 7, 30, 90].includes(opts.days ?? 0) ? opts.days! : 7
  const branch = actor.role === 'super_admin' ? opts.branchId ?? actor.branchId ?? null : null
  const where = sql`c.day > ${todayIST()}::date - ${days}::int and (${branch}::uuid is null or c.branch_id = ${branch}::uuid)`
  const rows = (await tx.execute<{ id: string; day: string; stars: number; remark: string | null; student: string; phone: string | null; reg_no: string | null; course: string | null; batch: string | null; trainer: string | null; branch: string; at: string }>(sql`
    select c.id, c.day::text, c.stars, c.remark, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as student, p.phone, r.reg_no,
      coalesce(co.title, r.custom_course_title, d.name) as course,
      (select string_agg(bt.name, ', ') from batch_members m join batches bt on bt.id = m.batch_id where m.registration_id = r.id) as batch,
      (select string_agg(distinct u.name, ', ') from batch_members m join batches bt on bt.id = m.batch_id join users u on u.id = bt.trainer_id where m.registration_id = r.id) as trainer,
      b.name as branch, c.updated_at::text as at
    from class_ratings c join registrations r on r.id = c.registration_id join persons p on p.id = c.person_id join branches b on b.id = c.branch_id
      left join courses co on co.id = r.course_id left join departments d on d.id = r.department_id
    where ${where} ${opts.low ? sql`and c.stars < 4` : sql``}
    order by c.day desc, c.stars, c.updated_at desc limit 500`)).rows
  const [s] = (await tx.execute<{ count: number; avg: string | null; low: number; today_count: number; today_avg: string | null }>(sql`
    select count(*)::int as count, round(avg(c.stars), 1)::text as avg, count(*) filter (where c.stars < 4)::int as low,
      count(*) filter (where c.day = ${todayIST()}::date)::int as today_count, round(avg(c.stars) filter (where c.day = ${todayIST()}::date), 1)::text as today_avg
    from class_ratings c where ${where}`)).rows
  const summary: RatingSummary = { count: s?.count ?? 0, avg: s?.avg ? Number(s.avg) : null, low: s?.low ?? 0, todayCount: s?.today_count ?? 0, todayAvg: s?.today_avg ? Number(s.today_avg) : null }
  return {
    days, summary,
    rows: rows.map((r): RatingRow => ({ id: r.id, day: r.day, stars: r.stars, remark: r.remark, student: r.student, phone: r.phone, regNo: r.reg_no, course: r.course, batch: r.batch, trainer: r.trainer, branch: r.branch, at: r.at })),
  }
}

/** Ratings under 4 stars given today (the dashboard tile of whoever sees class ratings). */
export async function lowRatingsToday(tx: Tx, actor: Actor) {
  const branch = actor.role === 'super_admin' ? actor.branchId ?? null : null
  const [r] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from class_ratings where day = ${todayIST()}::date and stars < 4 and (${branch}::uuid is null or branch_id = ${branch}::uuid)`)).rows
  return r?.n ?? 0
}
